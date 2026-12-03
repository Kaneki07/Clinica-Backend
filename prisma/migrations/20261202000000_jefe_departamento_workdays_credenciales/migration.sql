-- Rol jefe del departamento, credenciales visibles y dias de trabajo.
ALTER TABLE "users" ADD COLUMN "passwordView" TEXT,
ADD COLUMN "workDays" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Simplificacion de estados: solo pendiente | asistio | no_asistio.
UPDATE "appointments"
SET "status" = 'asistio'
WHERE "status" IN ('confirmada', 'en_sala', 'atendida');

UPDATE "appointments"
SET "status" = 'pendiente'
WHERE "status" NOT IN ('pendiente', 'asistio', 'no_asistio');
