import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { PERMISSIONS, DEFAULT_ROLE_PERMISSIONS } from '../src/lib/constants.js';

const prisma = new PrismaClient();

const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@clinica.hidalgo')
  .trim()
  .toLowerCase();
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin1234!';
const adminName = process.env.SEED_ADMIN_NAME ?? 'Lucía';
const adminLastName = process.env.SEED_ADMIN_LASTNAME ?? 'Herrera';
const adminCi = process.env.SEED_ADMIN_CI ?? '12345678';
const forceUpdate = process.env.SEED_ADMIN_FORCE_UPDATE === 'true';

const jefeEmail = (process.env.SEED_JEFE_EMAIL ?? 'jefe@clinica.hidalgo')
  .trim()
  .toLowerCase();
const jefePassword = process.env.SEED_JEFE_PASSWORD ?? 'Jefe1234!';
const jefeName = process.env.SEED_JEFE_NAME ?? 'Jefe';
const jefeLastName = process.env.SEED_JEFE_LASTNAME ?? 'Departamento';
const jefeCi = process.env.SEED_JEFE_CI ?? '99999999';

const DEFAULT_SPECIALTIES = [
  'Medicina General',
  'Pediatría',
  'Cardiología',
  'Ginecología',
  'Odontología',
  'Dermatología',
  'Oftalmología',
  'Traumatología',
  'Laboratorio',
];

async function main() {
  await prisma.clinicSettings.upsert({
    where: { id: 'default' },
    update: {},
    create: { id: 'default' },
  });

  for (const name of DEFAULT_SPECIALTIES) {
    await prisma.specialty.upsert({
      where: { name },
      update: { active: true },
      create: { name },
    });
  }

  const accounts = await prisma.user.findMany({
    where: { role: { not: 'admin' } },
  });

  for (const account of accounts) {
    if (account.permissions.length === 0) {
      const permissions =
        DEFAULT_ROLE_PERMISSIONS[account.role as 'doctor' | 'recepcion' | 'admin'] ??
        [];
      await prisma.user.update({
        where: { id: account.id },
        data: { permissions },
      });
      console.log(
        `Permisos iniciales asignados a ${account.email}: ${permissions.join(', ')}`,
      );
    }
  }

  const jefeExisting = await prisma.user.findUnique({
    where: { email: jefeEmail },
  });

  if (!jefeExisting) {
    const jefePasswordHash = await bcrypt.hash(jefePassword, 12);
    const jefe = await prisma.user.create({
      data: {
        ci: jefeCi,
        name: jefeName,
        lastName: jefeLastName,
        email: jefeEmail,
        passwordHash: jefePasswordHash,
        passwordView: jefePassword,
        role: 'jefe',
        area: 'Departamento',
        active: true,
        permissions: [...PERMISSIONS],
        patientLimit: null,
      },
    });
    console.log(`Cuenta de jefe creada: ${jefe.email} (${jefe.id})`);
  }

  const existing = await prisma.user.findUnique({
    where: { email: adminEmail },
  });

  if (existing && !forceUpdate) {
    const patch: Record<string, unknown> = {};
    if (!existing.passwordView) patch.passwordView = adminPassword;
    if (existing.permissions.length === 0) patch.permissions = [...PERMISSIONS];

    if (Object.keys(patch).length > 0) {
      await prisma.user.update({ where: { id: existing.id }, data: patch });
    }

    console.log(`La cuenta administrativa ya existe: ${existing.email}`);
    return;
  }

  const passwordHash = await bcrypt.hash(adminPassword, 12);
  const data = {
    ci: adminCi,
    name: adminName,
    lastName: adminLastName,
    passwordHash,
    passwordView: adminPassword,
    role: 'admin',
    area: 'Historias Médicas',
    active: true,
    permissions: [...PERMISSIONS],
    patientLimit: null,
  };

  const admin = existing
    ? await prisma.user.update({ where: { email: adminEmail }, data })
    : await prisma.user.create({ data: { ...data, email: adminEmail } });

  console.log(
    `Cuenta administrativa ${existing ? 'actualizada' : 'creada'}: ${admin.email} (${admin.id})`,
  );
  console.log(
    'La contraseña se configura con SEED_ADMIN_PASSWORD. Para forzar el cambio en un admin existente, usa SEED_ADMIN_FORCE_UPDATE=true.',
  );
}

main()
  .catch((error) => {
    console.error('Error ejecutando el seed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
