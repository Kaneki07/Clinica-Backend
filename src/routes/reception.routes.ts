import type { FastifyInstance } from 'fastify';
import type { CiType } from '../lib/constants.js';
import { badRequest, notFound } from '../lib/http-errors.js';
import { prisma } from '../lib/prisma.js';
import {
  toAppointmentDto,
  toPatientDto,
} from '../lib/serializers.js';
import {
  normalizeCi,
  parseDateOnly,
  todayDateOnly,
} from '../lib/validation.js';

interface CheckInBody {
  ci: string;
  ciType?: CiType;
  date?: string;
}

const checkInSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['ci'],
    properties: {
      ci: { type: 'string', minLength: 1, maxLength: 30 },
      ciType: { type: 'string', enum: ['V', 'E', 'J', 'P', 'NP'] },
      date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    },
  },
} as const;

export async function receptionRoutes(app: FastifyInstance) {
  app.post<{ Body: CheckInBody }>(
    '/reception/check-in',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('reception.checkin'),
      ],
      schema: checkInSchema,
    },
    async (request, reply) => {
      const body = request.body;
      const ci = normalizeCi(body.ci);

      if (!ci) {
        throw badRequest('Ingresa la cédula del paciente.');
      }

      const candidates = new Set<string>([ci, ci.replace(/^[A-Z]-?/i, '')]);
      if (body.ciType) {
        candidates.add(`${body.ciType}-${ci}`);
        candidates.add(`${body.ciType}${ci}`);
      }

      const patient = await prisma.patient.findFirst({
        where: { ci: { in: [...candidates] } },
        include: {
          registeredByUser: { select: { name: true, lastName: true } },
        },
      });

      if (!patient) {
        throw notFound('No existe un paciente con esa cédula.');
      }

      const date = parseDateOnly(body.date ?? todayDateOnly());
      const appointment = await prisma.appointment.findFirst({
        where: {
          patientId: patient.id,
          date,
          status: { notIn: ['cancelada', 'no_asistio'] },
        },
        include: {
          patient: {
            select: { name: true, lastName: true, ci: true, ciType: true },
          },
          doctor: {
            select: { name: true, lastName: true, specialty: true },
          },
          createdByUser: { select: { name: true, lastName: true } },
        },
        orderBy: { time: 'asc' },
      });

      if (!appointment) {
        throw notFound('El paciente no tiene citas registradas para ese día.');
      }

      const alreadyPresent = ['confirmada', 'en_sala', 'atendida'].includes(
        appointment.status,
      );

      const updated =
        appointment.status === 'pendiente'
          ? await prisma.appointment.update({
              where: { id: appointment.id },
              data: { status: 'confirmada' },
              include: {
                patient: {
                  select: {
                    name: true,
                    lastName: true,
                    ci: true,
                    ciType: true,
                  },
                },
                doctor: {
                  select: { name: true, lastName: true, specialty: true },
                },
                createdByUser: { select: { name: true, lastName: true } },
              },
            })
          : appointment;

      return reply.send({
        patient: toPatientDto(patient),
        appointment: toAppointmentDto(updated),
        alreadyPresent,
      });
    },
  );
}
