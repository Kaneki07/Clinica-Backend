import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import type { CreatableRole } from '../lib/constants.js';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  type Permission,
} from '../lib/constants.js';
import { badRequest, conflict, notFound } from '../lib/http-errors.js';
import { prisma } from '../lib/prisma.js';
import { toUserDto } from '../lib/serializers.js';
import { getClinicSettings } from '../lib/settings.js';
import { normalizeEmail } from '../lib/validation.js';

interface CreateUserBody {
  ci: string;
  name: string;
  lastName: string;
  email: string;
  role: CreatableRole;
  specialty?: string;
  area?: string;
  phone?: string;
  password: string;
  permissions?: Permission[];
  patientLimit?: number | null;
}

interface UpdateUserBody {
  active?: boolean;
  permissions?: Permission[];
  patientLimit?: number | null;
}

const createUserSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['ci', 'name', 'lastName', 'email', 'role', 'password'],
    properties: {
      ci: { type: 'string', minLength: 3, maxLength: 30 },
      name: { type: 'string', minLength: 1, maxLength: 80 },
      lastName: { type: 'string', minLength: 1, maxLength: 80 },
      email: { type: 'string', minLength: 5, maxLength: 120 },
      role: { type: 'string', enum: ['admin', 'doctor', 'recepcion'] },
      specialty: { type: 'string', maxLength: 80 },
      area: { type: 'string', maxLength: 80 },
      phone: { type: 'string', maxLength: 30 },
      password: { type: 'string', minLength: 8, maxLength: 200 },
      permissions: {
        type: 'array',
        items: { type: 'string', enum: [...PERMISSIONS] },
      },
      patientLimit: {
        type: ['integer', 'null'],
        minimum: 0,
        maximum: 100000,
      },
    },
  },
} as const;

const updateUserSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    properties: {
      active: { type: 'boolean' },
      permissions: {
        type: 'array',
        items: { type: 'string', enum: [...PERMISSIONS] },
      },
      patientLimit: {
        type: ['integer', 'null'],
        minimum: 0,
        maximum: 100000,
      },
    },
  },
} as const;

export async function usersRoutes(app: FastifyInstance) {
  app.get(
    '/users',
    { preHandler: [app.authenticate, app.requireRoles('admin')] },
    async () => {
      const users = await prisma.user.findMany({
        orderBy: [{ role: 'asc' }, { name: 'asc' }],
      });
      return users.map(toUserDto);
    },
  );

  app.post<{ Body: CreateUserBody }>(
    '/users',
    {
      preHandler: [app.authenticate, app.requireRoles('admin')],
      schema: createUserSchema,
    },
    async (request, reply) => {
      const body = request.body;
      const email = normalizeEmail(body.email);
      const ci = body.ci.trim();

      if (body.role === 'doctor' && !body.specialty?.trim()) {
        throw badRequest('La especialidad es obligatoria para un doctor.');
      }

      if (body.role === 'admin') {
        const settings = await getClinicSettings();
        const adminCount = await prisma.user.count({
          where: { role: 'admin', active: true },
        });

        if (adminCount >= settings.maxAdminAccounts) {
          throw badRequest(
            `Solo se permiten ${settings.maxAdminAccounts} cuentas de administrador activas.`,
          );
        }
      }

      const existing = await prisma.user.findFirst({
        where: {
          OR: [{ email }, { ci }],
        },
      });

      if (existing) {
        throw conflict(
          existing.email === email
            ? 'Ya existe una cuenta con ese correo.'
            : 'Ya existe una cuenta con esa cédula.',
        );
      }

      const passwordHash = await bcrypt.hash(body.password, 12);
      const permissions =
        body.role === 'admin'
          ? [...PERMISSIONS]
          : body.permissions && body.permissions.length > 0
            ? body.permissions
            : DEFAULT_ROLE_PERMISSIONS[body.role];

      const user = await prisma.user.create({
        data: {
          ci,
          name: body.name.trim(),
          lastName: body.lastName.trim(),
          email,
          passwordHash,
          role: body.role,
          specialty:
            body.role === 'doctor' ? body.specialty?.trim() : undefined,
          area:
            body.role === 'recepcion'
              ? body.area?.trim() || 'Recepción'
              : undefined,
          phone: body.phone?.trim() || undefined,
          active: true,
          permissions,
          patientLimit:
            body.role === 'admin' ? null : (body.patientLimit ?? null),
        },
      });

      return reply.code(201).send(toUserDto(user));
    },
  );

  app.patch<{ Params: { id: string }; Body: UpdateUserBody }>(
    '/users/:id',
    {
      preHandler: [app.authenticate, app.requireRoles('admin')],
      schema: updateUserSchema,
    },
    async (request, reply) => {
      const { id } = request.params;

      const user = await prisma.user.findUnique({ where: { id } });
      if (!user) {
        throw notFound('La cuenta indicada no existe.');
      }

      if (user.id === request.currentUser.id && request.body.active === false) {
        throw badRequest('No puedes desactivar tu propia cuenta.');
      }

      if (user.role === 'admin') {
        if (request.body.active === false) {
          throw badRequest(
            'Las cuentas administrativas no se pueden desactivar desde este panel.',
          );
        }

        if (
          request.body.permissions !== undefined ||
          request.body.patientLimit !== undefined
        ) {
          throw badRequest(
            'Los permisos de una cuenta administradora no se pueden modificar.',
          );
        }
      }

      await prisma.user.update({
        where: { id },
        data: {
          ...(request.body.active !== undefined
            ? { active: request.body.active }
            : {}),
          ...(request.body.permissions !== undefined &&
          user.role !== 'admin'
            ? { permissions: request.body.permissions }
            : {}),
          ...(request.body.patientLimit !== undefined &&
          user.role !== 'admin'
            ? { patientLimit: request.body.patientLimit }
            : {}),
        },
      });

      return reply.code(204).send();
    },
  );
}
