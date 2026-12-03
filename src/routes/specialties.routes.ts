import type { FastifyInstance } from 'fastify';
import { conflict, notFound } from '../lib/http-errors.js';
import { prisma } from '../lib/prisma.js';

interface CreateSpecialtyBody {
  name: string;
}

interface UpdateSpecialtyBody {
  name: string;
}

const createSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['name'],
    properties: {
      name: { type: 'string', minLength: 2, maxLength: 80 },
    },
  },
} as const;

const updateSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['name'],
    properties: {
      name: { type: 'string', minLength: 2, maxLength: 80 },
    },
  },
} as const;

export async function specialtiesRoutes(app: FastifyInstance) {
  app.get(
    '/specialties',
    { preHandler: [app.authenticate] },
    async () => {
      const specialties = await prisma.specialty.findMany({
        where: { active: true },
        orderBy: { name: 'asc' },
      });
      return specialties.map((specialty) => ({
        ...specialty,
        createdAt: specialty.createdAt.toISOString(),
      }));
    },
  );

  app.post<{ Body: CreateSpecialtyBody }>(
    '/specialties',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('settings.manage'),
      ],
      schema: createSchema,
    },
    async (request, reply) => {
      const name = request.body.name.trim();
      const existing = await prisma.specialty.findUnique({ where: { name } });

      if (existing) {
        if (!existing.active) {
          const reactivated = await prisma.specialty.update({
            where: { id: existing.id },
            data: { active: true },
          });
          return reply.code(201).send({
            ...reactivated,
            createdAt: reactivated.createdAt.toISOString(),
          });
        }
        throw conflict('Esa especialidad ya existe.');
      }

      const specialty = await prisma.specialty.create({ data: { name } });
      return reply.code(201).send({
        ...specialty,
        createdAt: specialty.createdAt.toISOString(),
      });
    },
  );

  app.patch<{ Params: { id: string }; Body: UpdateSpecialtyBody }>(
    '/specialties/:id',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('settings.manage'),
      ],
      schema: updateSchema,
    },
    async (request, reply) => {
      const specialty = await prisma.specialty.findUnique({
        where: { id: request.params.id },
      });

      if (!specialty) {
        throw notFound('La especialidad indicada no existe.');
      }

      const name = request.body.name.trim();
      const duplicate = await prisma.specialty.findUnique({ where: { name } });
      if (duplicate && duplicate.id !== specialty.id) {
        throw conflict('Esa especialidad ya existe.');
      }

      const updated = await prisma.specialty.update({
        where: { id: specialty.id },
        data: { name, active: true },
      });

      return reply.send({
        ...updated,
        createdAt: updated.createdAt.toISOString(),
      });
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/specialties/:id',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('settings.manage'),
      ],
    },
    async (request, reply) => {
      const specialty = await prisma.specialty.findUnique({
        where: { id: request.params.id },
      });

      if (!specialty) {
        throw notFound('La especialidad indicada no existe.');
      }

      await prisma.specialty.update({
        where: { id: specialty.id },
        data: { active: false },
      });

      return reply.code(204).send();
    },
  );
}
