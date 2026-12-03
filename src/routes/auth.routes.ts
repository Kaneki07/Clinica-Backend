import type { FastifyInstance, FastifyReply } from 'fastify';
import bcrypt from 'bcryptjs';
import { env } from '../env.js';
import { DEFAULT_ROLE_PERMISSIONS } from '../lib/constants.js';
import { prisma } from '../lib/prisma.js';
import {
  generateRecoveryCode,
  generateTemporaryPassword,
  normalizeRecoveryCode,
} from '../lib/recovery.js';
import { toUserDto } from '../lib/serializers.js';
import { normalizeEmail } from '../lib/validation.js';
import type { User } from '@prisma/client';

interface LoginBody {
  email: string;
  password: string;
  role?: string;
}

interface SetupAccountBody {
  ci: string;
  name: string;
  lastName: string;
  email: string;
  password: string;
  phone?: string;
  area?: string;
}

interface SetupBody {
  jefe: SetupAccountBody;
  admin?: SetupAccountBody;
}

interface RecoverBody {
  email: string;
  recoveryCode: string;
  newPassword: string;
}

interface RecoveryRequestBody {
  email: string;
}

interface ResolveRecoveryBody {
  action: 'approve' | 'reject';
  newPassword?: string;
  note?: string;
}

interface ChangePasswordBody {
  currentPassword: string;
  newPassword: string;
}

const cookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: env.COOKIE_SAME_SITE,
  path: '/',
} as const;

function authCookie(token: string) {
  return {
    ...cookieOptions,
    maxAge: env.COOKIE_MAX_AGE_SECONDS,
  };
}

async function issueSession(
  reply: FastifyReply,
  user: User,
): Promise<{ user: ReturnType<typeof toUserDto>; token: string }> {
  const token = await reply.jwtSign(
    {
      sub: user.id,
      role: user.role,
      sessionVersion: user.sessionVersion,
    },
    { expiresIn: env.JWT_EXPIRES_IN },
  );

  reply.setCookie(env.COOKIE_NAME, token, authCookie(token));

  return { user: toUserDto(user), token };
}

const loginSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', minLength: 3, maxLength: 120 },
        password: { type: 'string', minLength: 1, maxLength: 200 },
        role: {
          type: 'string',
          enum: ['jefe', 'admin', 'doctor', 'recepcion'],
        },
      },
  },
} as const;

const setupAccountSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['ci', 'name', 'lastName', 'email', 'password'],
  properties: {
    ci: { type: 'string', minLength: 3, maxLength: 30 },
    name: { type: 'string', minLength: 1, maxLength: 80 },
    lastName: { type: 'string', minLength: 1, maxLength: 80 },
    email: { type: 'string', minLength: 5, maxLength: 120 },
    password: { type: 'string', minLength: 8, maxLength: 200 },
    phone: { type: 'string', maxLength: 30 },
    area: { type: 'string', maxLength: 80 },
  },
} as const;

const setupSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['jefe'],
    properties: {
      jefe: setupAccountSchema,
      admin: setupAccountSchema,
    },
  },
} as const;

const recoverSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['email', 'recoveryCode', 'newPassword'],
    properties: {
      email: { type: 'string', minLength: 3, maxLength: 120 },
      recoveryCode: { type: 'string', minLength: 4, maxLength: 40 },
      newPassword: { type: 'string', minLength: 8, maxLength: 200 },
    },
  },
} as const;

const recoveryRequestSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['email'],
    properties: {
      email: { type: 'string', minLength: 3, maxLength: 120 },
    },
  },
} as const;

const resolveRecoverySchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['action'],
    properties: {
      action: { type: 'string', enum: ['approve', 'reject'] },
      newPassword: { type: 'string', minLength: 8, maxLength: 200 },
      note: { type: 'string', maxLength: 300 },
    },
  },
} as const;

const changePasswordSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['currentPassword', 'newPassword'],
    properties: {
      currentPassword: { type: 'string', minLength: 1, maxLength: 200 },
      newPassword: { type: 'string', minLength: 8, maxLength: 200 },
    },
  },
} as const;

export async function authRoutes(app: FastifyInstance) {
  app.post<{ Body: LoginBody }>(
    '/auth/login',
    {
      schema: loginSchema,
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const user = await prisma.user.findUnique({ where: { email } });

      if (!user || !user.active) {
        return reply
          .code(401)
          .send({ message: 'Correo o contraseña incorrectos.' });
      }

      const passwordMatches = await bcrypt.compare(
        request.body.password,
        user.passwordHash,
      );

      if (!passwordMatches) {
        return reply
          .code(401)
          .send({ message: 'Correo o contrase��a incorrectos.' });
      }

      if (request.body.role && request.body.role !== user.role) {
        return reply.code(403).send({
          message:
            'Esas credenciales no pertenecen al rol seleccionado. Elige el rol correcto o usa la cuenta correspondiente.',
        });
      }

      return issueSession(reply, user);
    },
  );

  app.get('/auth/setup/status', async () => {
    const [jefeCount, adminCount] = await Promise.all([
      prisma.user.count({ where: { role: 'jefe' } }),
      prisma.user.count({ where: { role: 'admin' } }),
    ]);

    return {
      required: jefeCount === 0 && adminCount === 0,
      jefeExists: jefeCount > 0,
      adminExists: adminCount > 0,
    };
  });

  app.post<{ Body: SetupBody }>(
    '/auth/setup',
    {
      schema: setupSchema,
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const [jefeCount, adminCount] = await Promise.all([
        prisma.user.count({ where: { role: 'jefe' } }),
        prisma.user.count({ where: { role: 'admin' } }),
      ]);

      if (jefeCount > 0 || adminCount > 0) {
        return reply.code(409).send({
          message:
            'La configuración inicial ya fue completada. Inicia sesión con la cuenta del jefe.',
        });
      }

      const jefeInput = request.body.jefe;
      const adminInput = request.body.admin;
      const jefeEmail = normalizeEmail(jefeInput.email);
      const adminEmail = adminInput
        ? normalizeEmail(adminInput.email)
        : undefined;

      if (adminEmail && adminEmail === jefeEmail) {
        return reply.code(400).send({
          message: 'El jefe y el administrador deben usar correos distintos.',
        });
      }

      const existing = await prisma.user.findFirst({
        where: {
          OR: [
            { email: jefeEmail },
            { ci: jefeInput.ci.trim() },
            ...(adminEmail ? [{ email: adminEmail }] : []),
            ...(adminInput ? [{ ci: adminInput.ci.trim() }] : []),
          ],
        },
      });

      if (existing) {
        return reply.code(409).send({
          message: 'Ya existe una cuenta con ese correo o cédula.',
        });
      }

      const jefeRecoveryCode = generateRecoveryCode();
      const adminRecoveryCode = adminInput ? generateRecoveryCode() : null;

      const jefe = await prisma.user.create({
        data: {
          ci: jefeInput.ci.trim(),
          name: jefeInput.name.trim(),
          lastName: jefeInput.lastName.trim(),
          email: jefeEmail,
          passwordHash: await bcrypt.hash(jefeInput.password, 12),
          recoveryCodeHash: await bcrypt.hash(jefeRecoveryCode, 12),
          role: 'jefe',
          area: jefeInput.area?.trim() || 'Departamento',
          phone: jefeInput.phone?.trim() || undefined,
          active: true,
          permissions: [...DEFAULT_ROLE_PERMISSIONS.jefe],
        },
      });

      const admin =
        adminInput && adminRecoveryCode
          ? await prisma.user.create({
              data: {
                ci: adminInput.ci.trim(),
                name: adminInput.name.trim(),
                lastName: adminInput.lastName.trim(),
                email: adminEmail as string,
                passwordHash: await bcrypt.hash(adminInput.password, 12),
                recoveryCodeHash: await bcrypt.hash(adminRecoveryCode, 12),
                role: 'admin',
                area: adminInput.area?.trim() || 'Departamento',
                phone: adminInput.phone?.trim() || undefined,
                active: true,
                permissions: [...DEFAULT_ROLE_PERMISSIONS.admin],
              },
            })
          : null;

      const session = await issueSession(reply, jefe);

      return reply.code(201).send({
        ...session,
        accounts: {
          jefe: toUserDto(jefe, {
            includeCredentials: true,
            recoveryCode: jefeRecoveryCode,
          }),
          admin: admin
            ? toUserDto(admin, {
                includeCredentials: true,
                recoveryCode: adminRecoveryCode as string,
              })
            : null,
        },
      });
    },
  );

  app.post<{ Body: RecoverBody }>(
    '/auth/recover',
    {
      schema: recoverSchema,
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const recoveryCode = normalizeRecoveryCode(request.body.recoveryCode);
      const user = await prisma.user.findUnique({ where: { email } });

      if (!user || !user.active || !user.recoveryCodeHash) {
        return reply
          .code(400)
          .send({ message: 'El código de recuperación no es válido.' });
      }

      const matches = await bcrypt.compare(
        recoveryCode,
        user.recoveryCodeHash,
      );

      if (!matches) {
        return reply
          .code(400)
          .send({ message: 'El código de recuperación no es válido.' });
      }

      const nextRecoveryCode = generateRecoveryCode();
      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await bcrypt.hash(request.body.newPassword, 12),
          recoveryCodeHash: await bcrypt.hash(nextRecoveryCode, 12),
          mustChangePassword: false,
          sessionVersion: { increment: 1 },
        },
      });

      return {
        message:
          'Contraseña actualizada. Guarda tu nuevo código de recuperación.',
        recoveryCode: nextRecoveryCode,
      };
    },
  );

  app.post<{ Body: RecoveryRequestBody }>(
    '/auth/recovery-requests',
    {
      schema: recoveryRequestSchema,
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const user = await prisma.user.findUnique({ where: { email } });

      if (user && user.active) {
        const pending = await prisma.passwordRecoveryRequest.findFirst({
          where: { userId: user.id, status: 'pending' },
        });

        if (!pending) {
          await prisma.passwordRecoveryRequest.create({
            data: { userId: user.id },
          });
        }
      }

      return reply.code(202).send({
        message:
          'Solicitud registrada. El jefe del departamento la revisará y te entregará una contraseña temporal.',
      });
    },
  );

  app.get(
    '/auth/recovery-requests',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      if (request.currentUser.role !== 'jefe') {
        return reply.code(403).send({
          message: 'Solo el jefe del departamento puede revisar solicitudes.',
        });
      }

      const requests = await prisma.passwordRecoveryRequest.findMany({
        where: { status: 'pending' },
        orderBy: { createdAt: 'asc' },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              lastName: true,
              email: true,
              ci: true,
              role: true,
            },
          },
        },
      });

      return requests.map((item) => ({
        id: item.id,
        status: item.status,
        note: item.note ?? undefined,
        createdAt: item.createdAt.toISOString(),
        user: item.user,
      }));
    },
  );

  app.patch<{ Params: { id: string }; Body: ResolveRecoveryBody }>(
    '/auth/recovery-requests/:id',
    {
      preHandler: [app.authenticate],
      schema: resolveRecoverySchema,
    },
    async (request, reply) => {
      const requester = request.currentUser;

      if (requester.role !== 'jefe') {
        return reply.code(403).send({
          message: 'Solo el jefe del departamento puede resolver solicitudes.',
        });
      }

      const recoveryRequest = await prisma.passwordRecoveryRequest.findUnique({
        where: { id: request.params.id },
        include: { user: true },
      });

      if (!recoveryRequest) {
        return reply
          .code(404)
          .send({ message: 'La solicitud indicada no existe.' });
      }

      if (recoveryRequest.status !== 'pending') {
        return reply
          .code(400)
          .send({ message: 'La solicitud ya fue resuelta.' });
      }

      if (request.body.action === 'reject') {
        await prisma.passwordRecoveryRequest.update({
          where: { id: recoveryRequest.id },
          data: {
            status: 'rejected',
            note: request.body.note?.trim() || undefined,
            resolvedAt: new Date(),
            resolvedBy: requester.id,
          },
        });

        return { message: 'Solicitud rechazada.' };
      }

      const temporaryPassword =
        request.body.newPassword?.trim() || generateTemporaryPassword();
      const recoveryCode = generateRecoveryCode();

      await prisma.$transaction([
        prisma.user.update({
          where: { id: recoveryRequest.userId },
          data: {
            passwordHash: await bcrypt.hash(temporaryPassword, 12),
            recoveryCodeHash: await bcrypt.hash(recoveryCode, 12),
            mustChangePassword: true,
            sessionVersion: { increment: 1 },
          },
        }),
        prisma.passwordRecoveryRequest.update({
          where: { id: recoveryRequest.id },
          data: {
            status: 'resolved',
            note: request.body.note?.trim() || undefined,
            resolvedAt: new Date(),
            resolvedBy: requester.id,
          },
        }),
      ]);

      return {
        message:
          'Solicitud aprobada. Entrega la contraseña temporal y el nuevo código de recuperación al trabajador.',
        temporaryPassword,
        recoveryCode,
      };
    },
  );

  app.post<{ Body: ChangePasswordBody }>(
    '/auth/change-password',
    {
      preHandler: [app.authenticate],
      schema: changePasswordSchema,
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const user = request.currentUser;
      const matches = await bcrypt.compare(
        request.body.currentPassword,
        user.passwordHash,
      );

      if (!matches) {
        return reply
          .code(400)
          .send({ message: 'La contraseña actual no es correcta.' });
      }

      const updated = await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await bcrypt.hash(request.body.newPassword, 12),
          mustChangePassword: false,
          sessionVersion: { increment: 1 },
        },
      });

      return issueSession(reply, updated);
    },
  );

  app.post('/auth/logout', async (_request, reply) => {
    reply.clearCookie(env.COOKIE_NAME, cookieOptions);
    return reply.code(204).send();
  });

  app.get(
    '/auth/me',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      return issueSession(reply, request.currentUser);
    },
  );
}
