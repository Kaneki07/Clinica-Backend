import type { User } from '@prisma/client';
import type { preHandlerHookHandler } from 'fastify';
import type { Permission } from '../lib/constants.js';
import '@fastify/jwt';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role: string; sessionVersion?: number };
    user: { sub: string; role: string; sessionVersion?: number };
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    currentUser: User;
  }

  interface FastifyInstance {
    authenticate: preHandlerHookHandler;
    requireRoles: (...roles: string[]) => preHandlerHookHandler;
    requirePermission: (...permissions: Permission[]) => preHandlerHookHandler;
  }
}
