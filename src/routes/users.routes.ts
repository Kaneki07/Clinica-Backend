import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import type { CreatableRole } from '../lib/constants.js';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  WORK_DAYS,
  type Permission,
} from '../lib/constants.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/http-errors.js';
import { prisma } from '../lib/prisma.js';
import { generateRecoveryCode } from '../lib/recovery.js';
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
  workDays?: string[];
}

interface UpdateUserBody {
  active?: boolean;
  permissions?: Permission[];
  patientLimit?: number | null;
  workDays?: string[];
  specialty?: string;
  phone?: string;
  name?: string;
  lastName?: string;
  email?: string;
  ci?: string;
  password?: string;
}

const workDaysSchema = {
  type: 'array',
  items: { type: 'string', enum: [...WORK_DAYS] },
  uniqueItems: true,
} as const;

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
        uniqueItems: true,
      },
      patientLimit: {
        type: ['integer', 'null'],
        minimum: 0,
        maximum: 100000,
      },
      workDays: workDaysSchema,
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
        uniqueItems: true,
      },
      patientLimit: {
        type: ['integer', 'null'],
        minimum: 0,
        maximum: 100000,
      },
      workDays: workDaysSchema,
      specialty: { type: 'string', maxLength: 80 },
      phone: { type: 'string', maxLength: 30 },
      name: { type: 'string', minLength: 1, maxLength: 80 },
      lastName: { type: 'string', minLength: 1, maxLength: 80 },
      email: { type: 'string', minLength: 5, maxLength: 120 },
      ci: { type: 'string', minLength: 3, maxLength: 30 },
      password: { type: 'string', minLength: 8, maxLength: 200 },
    },
  },
} as const;

function assertCanManageTarget(
  requesterRole: string,
  targetRole: string,
): void {
  if (requesterRole === 'jefe') return;
  if (targetRole === 'jefe' || targetRole === 'admin') {
    throw forbidden(
      'Solo el jefe del departamento puede gestionar cuentas de departamento.',
    );
  }
}

export async function usersRoutes(app: FastifyInstance) {
  app.get(
    '/users',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('users.manage'),
      ],
    },
    async (request) => {
      const canSeeDepartment = request.currentUser.role === 'jefe';
      const users = await prisma.user.findMany({
        where: canSeeDepartment
          ? {}
          : { role: { in: ['doctor', 'recepcion'] } },
        orderBy: [{ role: 'asc' }, { name: 'asc' }],
      });
      return users.map((user) => toUserDto(user));
    },
  );

  app.post<{ Body: CreateUserBody }>(
    '/users',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('users.manage'),
      ],
      schema: createUserSchema,
    },
    async (request, reply) => {
      const body = request.body;
      const requester = request.currentUser;
      const email = normalizeEmail(body.email);
      const ci = body.ci.trim();

      if (body.role === 'admin' && requester.role !== 'jefe') {
        throw forbidden(
          'Solo el jefe del departamento puede crear cuentas de departamento.',
        );
      }

      if (body.permissions !== undefined && requester.role !== 'jefe') {
        throw forbidden(
          'Solo el jefe del departamento puede asignar permisos a las cuentas.',
        );
      }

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
            `Solo se permiten ${settings.maxAdminAccounts} cuentas departamentales activas.`,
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
      const recoveryCode = generateRecoveryCode();
      const recoveryCodeHash = await bcrypt.hash(recoveryCode, 12);
      const permissions =
        body.role === 'doctor' || body.role === 'recepcion'
          ? body.permissions && body.permissions.length > 0
            ? body.permissions
            : DEFAULT_ROLE_PERMISSIONS[body.role]
          : body.permissions && body.permissions.length > 0
            ? body.permissions
            : [...PERMISSIONS];

      const user = await prisma.user.create({
        data: {
          ci,
          name: body.name.trim(),
          lastName: body.lastName.trim(),
          email,
          passwordHash,
          recoveryCodeHash,
          role: body.role,
          specialty:
            body.role === 'doctor' ? body.specialty?.trim() : undefined,
          area:
            body.role === 'recepcion'
              ? body.area?.trim() || 'Recepción'
              : body.role === 'admin'
                ? body.area?.trim() || 'Departamento'
                : undefined,
          phone: body.phone?.trim() || undefined,
          active: true,
          permissions,
          patientLimit: body.patientLimit ?? null,
          workDays: body.role === 'doctor' ? (body.workDays ?? []) : [],
        },
      });

      return reply.code(201).send({
        ...toUserDto(user),
        recoveryCode,
      });
    },
  );

  app.patch<{ Params: { id: string }; Body: UpdateUserBody }>(
    '/users/:id',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('users.manage'),
      ],
      schema: updateUserSchema,
    },
    async (request, reply) => {
      const { id } = request.params;
      const body = request.body;
      const requester = request.currentUser;

      if (body.permissions !== undefined && requester.role !== 'jefe') {
        throw forbidden(
          'Solo el jefe del departamento puede asignar permisos a las cuentas.',
        );
      }

      const user = await prisma.user.findUnique({ where: { id } });
      if (!user) {
        throw notFound('La cuenta indicada no existe.');
      }

      assertCanManageTarget(requester.role, user.role);

      if (user.id === requester.id && body.active === false) {
        throw badRequest('No puedes desactivar tu propia cuenta.');
      }

      if (user.role === 'jefe') {
        throw forbidden('La cuenta del jefe del departamento no se edita aquí.');
      }

      const data: Record<string, unknown> = {};

      if (body.active !== undefined) data.active = body.active;
      if (body.permissions !== undefined) data.permissions = body.permissions;
      if (body.patientLimit !== undefined) data.patientLimit = body.patientLimit;
      if (body.specialty !== undefined) {
        data.specialty = body.specialty.trim() || null;
      }
      if (body.phone !== undefined) data.phone = body.phone.trim() || null;
      if (body.name !== undefined) data.name = body.name.trim();
      if (body.lastName !== undefined) data.lastName = body.lastName.trim();
      if (body.email !== undefined) data.email = normalizeEmail(body.email);
      if (body.ci !== undefined) data.ci = body.ci.trim();

      if (body.workDays !== undefined) {
        if (user.role !== 'doctor') {
          throw badRequest('Los días de trabajo solo aplican a doctores.');
        }
        data.workDays = body.workDays;
      }

      let recoveryCode: string | null = null;

      if (body.password !== undefined) {
        recoveryCode = generateRecoveryCode();
        data.passwordHash = await bcrypt.hash(body.password, 12);
        data.recoveryCodeHash = await bcrypt.hash(recoveryCode, 12);
        data.mustChangePassword = true;
        data.sessionVersion = { increment: 1 };
      }

      await prisma.user.update({ where: { id }, data });

      if (recoveryCode) {
        return reply.send({ recoveryCode });
      }

      return reply.code(204).send();
    },
  );
}

