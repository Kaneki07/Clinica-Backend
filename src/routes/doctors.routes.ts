import type { FastifyInstance } from 'fastify';
import { badRequest, forbidden, notFound } from '../lib/http-errors.js';
import { prisma } from '../lib/prisma.js';
import {
  toDoctorStatusDto,
  toUserDto,
} from '../lib/serializers.js';

interface StatusBody {
  inConsultation: boolean;
}

const statusSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['inConsultation'],
    properties: {
      inConsultation: { type: 'boolean' },
    },
  },
} as const;

export async function doctorsRoutes(app: FastifyInstance) {
  app.get(
    '/doctors',
    { preHandler: [app.authenticate] },
    async () => {
      const doctors = await prisma.user.findMany({
        where: { role: 'doctor', active: true },
        orderBy: [{ lastName: 'asc' }, { name: 'asc' }],
      });
      return doctors.map((doctor) => toUserDto(doctor));
    },
  );

  app.get(
    '/doctors/status',
    { preHandler: [app.authenticate] },
    async () => {
      const statuses = await prisma.doctorStatus.findMany({
        orderBy: { updatedAt: 'desc' },
      });
      return statuses.map(toDoctorStatusDto);
    },
  );

  app.patch<{ Params: { id: string }; Body: StatusBody }>(
    '/doctors/:id/status',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('doctors.manage'),
      ],
      schema: statusSchema,
    },
    async (request, reply) => {
      const { id } = request.params;
      const doctor = await prisma.user.findUnique({ where: { id } });

      if (!doctor || doctor.role !== 'doctor') {
        throw notFound('El doctor indicado no existe.');
      }

      if (!doctor.active) {
        throw badRequest('El doctor no se encuentra activo.');
      }

      if (
        request.currentUser.role === 'doctor' &&
        request.currentUser.id !== id
      ) {
        throw forbidden('Solo puedes cambiar tu propia disponibilidad.');
      }

      if (request.currentUser.role === 'recepcion') {
        throw forbidden(
          'Recepción no puede cambiar la disponibilidad de los doctores.',
        );
      }

      await prisma.doctorStatus.upsert({
        where: { doctorId: id },
        update: { inConsultation: request.body.inConsultation },
        create: {
          doctorId: id,
          inConsultation: request.body.inConsultation,
        },
      });

      return reply.code(204).send();
    },
  );
}
