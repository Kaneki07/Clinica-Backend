import type { FastifyInstance } from 'fastify';
import { badRequest } from '../lib/http-errors.js';
import { prisma } from '../lib/prisma.js';
import { getClinicSettings } from '../lib/settings.js';

interface UpdateSettingsBody {
  dailyPatientLimit?: number;
  maxAdminAccounts?: number;
}

const updateSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    properties: {
      dailyPatientLimit: { type: 'integer', minimum: 1, maximum: 10000 },
      maxAdminAccounts: { type: 'integer', minimum: 1, maximum: 10 },
    },
  },
} as const;

export async function settingsRoutes(app: FastifyInstance) {
  app.get(
    '/settings',
    { preHandler: [app.authenticate] },
    async () => {
      const settings = await getClinicSettings();
      return {
        ...settings,
        updatedAt: settings.updatedAt.toISOString(),
      };
    },
  );

  app.patch<{ Body: UpdateSettingsBody }>(
    '/settings',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('settings.manage'),
      ],
      schema: updateSchema,
    },
    async (request, reply) => {
      if (request.body.maxAdminAccounts !== undefined) {
        const adminCount = await prisma.user.count({
          where: { role: 'admin', active: true },
        });

        if (request.body.maxAdminAccounts < adminCount) {
          throw badRequest(
            `No puedes configurar menos administradores que los ${adminCount} activos.`,
          );
        }
      }

      const settings = await prisma.clinicSettings.upsert({
        where: { id: 'default' },
        update: {
          ...(request.body.dailyPatientLimit !== undefined
            ? { dailyPatientLimit: request.body.dailyPatientLimit }
            : {}),
          ...(request.body.maxAdminAccounts !== undefined
            ? { maxAdminAccounts: request.body.maxAdminAccounts }
            : {}),
        },
        create: {
          id: 'default',
          ...(request.body.dailyPatientLimit !== undefined
            ? { dailyPatientLimit: request.body.dailyPatientLimit }
            : {}),
          ...(request.body.maxAdminAccounts !== undefined
            ? { maxAdminAccounts: request.body.maxAdminAccounts }
            : {}),
        },
      });

      return reply.send({
        ...settings,
        updatedAt: settings.updatedAt.toISOString(),
      });
    },
  );
}


