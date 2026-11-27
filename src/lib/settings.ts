import { prisma } from './prisma.js';

export async function getClinicSettings() {
  return prisma.clinicSettings.upsert({
    where: { id: 'default' },
    update: {},
    create: { id: 'default' },
  });
}
