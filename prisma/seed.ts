import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/lib/constants.js';

const prisma = new PrismaClient();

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
        DEFAULT_ROLE_PERMISSIONS[account.role as 'doctor' | 'recepcion'] ?? [];
      await prisma.user.update({
        where: { id: account.id },
        data: { permissions },
      });
      console.log(
        `Permisos iniciales asignados a ${account.email}: ${permissions.join(', ')}`,
      );
    }
  }

  const [jefeCount, adminCount] = await Promise.all([
    prisma.user.count({ where: { role: 'jefe' } }),
    prisma.user.count({ where: { role: 'admin' } }),
  ]);

  if (jefeCount === 0 && adminCount === 0) {
    console.log(
      'No hay cuentas privilegiadas. Abre /setup en el frontend para crear el jefe y el administrador de forma privada.',
    );
  } else {
    console.log('Las cuentas privilegiadas ya están configuradas.');
  }
}

main()
  .catch((error) => {
    console.error('Error ejecutando el seed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
