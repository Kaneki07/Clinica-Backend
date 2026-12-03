import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { CiType } from '../lib/constants.js';
import { accountHasPermission, isCiType } from '../lib/constants.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/http-errors.js';
import { prisma } from '../lib/prisma.js';
import { toPatientDto } from '../lib/serializers.js';
import {
  ageFromDate,
  normalizeCi,
  parseDateOnly,
  todayDateOnly,
} from '../lib/validation.js';

interface CreatePatientBody {
  ci?: string;
  ciType?: CiType;
  name: string;
  lastName: string;
  birthDate?: string;
  area: string;
  phone?: string;
  isMinor?: boolean;
  guardianName?: string;
  guardianCi?: string;
  childNumber?: number;
}

const createPatientSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'lastName', 'area'],
    properties: {
      ci: { type: 'string', maxLength: 30 },
      ciType: { type: 'string', enum: ['V', 'E', 'M', 'N', 'SC'] },
      name: { type: 'string', minLength: 1, maxLength: 80 },
      lastName: { type: 'string', minLength: 1, maxLength: 80 },
      birthDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      area: { type: 'string', minLength: 1, maxLength: 80 },
      phone: { type: 'string', maxLength: 30 },
      isMinor: { type: 'boolean' },
      guardianName: { type: 'string', maxLength: 120 },
      guardianCi: { type: 'string', maxLength: 30 },
      childNumber: { type: 'integer', minimum: 1, maximum: 50 },
    },
  },
} as const;

function guardianNumber(value: string): string {
  const normalized = normalizeCi(value) ?? '';
  return normalized.replace(/^[A-Za-z]-?/, '');
}

async function generateScCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = `SC-${randomUUID().slice(0, 8).toUpperCase()}`;
    const existing = await prisma.patient.findUnique({ where: { ci: code } });
    if (!existing) return code;
  }

  throw conflict('No se pudo generar un código único para el paciente.');
}

async function countTodayRegistrations(userId: string): Promise<number> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  return prisma.patient.count({
    where: { registeredBy: userId, createdAt: { gte: start } },
  });
}

export async function patientsRoutes(app: FastifyInstance) {
  app.get(
    '/patients',
    { preHandler: [app.authenticate] },
    async (request) => {
      const user = request.currentUser;

      if (user.role === 'recepcion') {
        throw forbidden(
          'Recepción no puede consultar la lista de pacientes. Usa la búsqueda por cédula o código.',
        );
      }

      const canSeeAll =
        user.role === 'jefe' ||
        user.role === 'admin' ||
        accountHasPermission(user, 'patients.viewAll');

      const today = parseDateOnly(todayDateOnly());
      const patients = await prisma.patient.findMany({
        where: canSeeAll
          ? {}
          : {
              appointments: {
                some: {
                  date: today,
                  status: { notIn: ['no_asistio'] },
                },
              },
            },
        orderBy: { createdAt: 'desc' },
        include: {
          registeredByUser: { select: { name: true, lastName: true } },
        },
      });

      return patients.map(toPatientDto);
    },
  );

  app.post<{ Body: CreatePatientBody }>(
    '/patients',
    {
      preHandler: [app.authenticate, app.requirePermission('patients.create')],
      schema: createPatientSchema,
    },
    async (request, reply) => {
      const body = request.body;
      const currentUser = request.currentUser;
      const ciType = body.ciType ?? 'V';

      if (!isCiType(ciType)) {
        throw badRequest('El tipo de cédula indicado no es válido.');
      }

      const isMinorType = ciType === 'M' || ciType === 'N';
      let ci: string | null = null;

      if (ciType === 'SC') {
        ci = await generateScCode();
      } else if (isMinorType) {
        if (!body.guardianCi?.trim()) {
          throw badRequest(
            'Indica la cédula del representante para un menor de edad.',
          );
        }
        const base = guardianNumber(body.guardianCi);
        if (!base) {
          throw badRequest('La cédula del representante no es válida.');
        }
        const childNumber = body.childNumber ?? 1;
        ci = `${ciType}-${base}${childNumber > 1 ? `-${childNumber}` : ''}`;
      } else {
        ci = normalizeCi(body.ci);
        if (!ci) {
          throw badRequest(
            'Indica el número de cédula o selecciona "SC — Sin cédula".',
          );
        }
      }

      const birthDate = body.birthDate
        ? parseDateOnly(body.birthDate)
        : null;
      const isMinor =
        isMinorType ||
        body.isMinor ||
        (birthDate ? ageFromDate(birthDate) < 18 : false);

      if (isMinor && !body.guardianName?.trim()) {
        throw badRequest(
          'Debes indicar el nombre del representante para un menor de edad.',
        );
      }

      if (
        currentUser.role !== 'jefe' &&
        currentUser.patientLimit != null
      ) {
        const registeredToday = await countTodayRegistrations(currentUser.id);

        if (registeredToday >= currentUser.patientLimit) {
          throw forbidden(
            `Esta cuenta alcanzó su cupo diario de ${currentUser.patientLimit} registros.`,
          );
        }
      }

      if (ci) {
        const existing = await prisma.patient.findUnique({ where: { ci } });
        if (existing) {
          throw conflict(
            isMinorType
              ? 'Ya existe un menor registrado con ese número de hijo. Ajusta el número de hijo.'
              : 'Ya existe un paciente con esa cédula o código.',
          );
        }
      }

      const patient = await prisma.patient.create({
        data: {
          ci,
          ciType,
          name: body.name.trim(),
          lastName: body.lastName.trim(),
          birthDate,
          area: body.area.trim(),
          phone: body.phone?.trim() || undefined,
          isMinor,
          guardianName: isMinor
            ? body.guardianName?.trim() || undefined
            : undefined,
          guardianCi: isMinor
            ? body.guardianCi?.trim() || undefined
            : undefined,
          registeredBy: currentUser.id,
        },
        include: {
          registeredByUser: { select: { name: true, lastName: true } },
        },
      });

      return reply.code(201).send(toPatientDto(patient));
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/patients/:id',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('patients.delete'),
      ],
    },
    async (request, reply) => {
      const patient = await prisma.patient.findUnique({
        where: { id: request.params.id },
      });

      if (!patient) {
        throw notFound('El paciente indicado no existe.');
      }

      await prisma.patient.delete({ where: { id: patient.id } });
      return reply.code(204).send();
    },
  );
}
