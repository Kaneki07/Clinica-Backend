import type { FastifyInstance } from 'fastify';
import type { CiType } from '../lib/constants.js';
import {
  accountHasPermission,
  isCiType,
} from '../lib/constants.js';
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
}

const createPatientSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'lastName', 'area'],
    properties: {
      ci: { type: 'string', maxLength: 30 },
      ciType: { type: 'string', enum: ['V', 'E', 'J', 'P', 'NP'] },
      name: { type: 'string', minLength: 1, maxLength: 80 },
      lastName: { type: 'string', minLength: 1, maxLength: 80 },
      birthDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      area: { type: 'string', minLength: 1, maxLength: 80 },
      phone: { type: 'string', maxLength: 30 },
      isMinor: { type: 'boolean' },
      guardianName: { type: 'string', maxLength: 120 },
      guardianCi: { type: 'string', maxLength: 30 },
    },
  },
} as const;

export async function patientsRoutes(app: FastifyInstance) {
  app.get(
    '/patients',
    { preHandler: [app.authenticate] },
    async (request) => {
      const user = request.currentUser;
      const canSeeAll =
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
                  status: {
                    notIn: ['cancelada', 'no_asistio'],
                  },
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
      const ciType = body.ciType ?? 'V';
      if (!isCiType(ciType)) {
        throw badRequest('El tipo de cédula indicado no es válido.');
      }

      const ci = ciType === 'NP' ? null : normalizeCi(body.ci);
      const birthDate = body.birthDate
        ? parseDateOnly(body.birthDate)
        : null;
      const isMinor =
        body.isMinor ??
        (birthDate ? ageFromDate(birthDate) < 18 : false);

      if (ciType !== 'NP' && !ci) {
        throw badRequest('Indica el número de cédula o selecciona "No posee".');
      }

      if (isMinor && !body.guardianName?.trim()) {
        throw badRequest(
          'Debes indicar el nombre del representante para un menor de edad.',
        );
      }

      const currentUser = request.currentUser;
      if (currentUser.patientLimit != null) {
        const registeredCount = await prisma.patient.count({
          where: { registeredBy: currentUser.id },
        });

        if (registeredCount >= currentUser.patientLimit) {
          throw forbidden(
            `Esta cuenta alcanzó su límite de ${currentUser.patientLimit} pacientes registrados.`,
          );
        }
      }

      if (ci) {
        const existing = await prisma.patient.findUnique({ where: { ci } });
        if (existing) {
          throw conflict('Ya existe un paciente con esa cédula.');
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
