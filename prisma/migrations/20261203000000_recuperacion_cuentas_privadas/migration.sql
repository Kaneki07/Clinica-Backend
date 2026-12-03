-- Recuperación sin correo: códigos de recuperación, solicitudes y bloqueo de sesiones.
ALTER TABLE "users" ADD COLUMN "recoveryCodeHash" TEXT,
ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- Se deja de almacenar la contraseña en texto plano.
ALTER TABLE "users" DROP COLUMN IF EXISTS "passwordView";

-- CreateTable
CREATE TABLE "password_recovery_requests" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedBy" TEXT,

    CONSTRAINT "password_recovery_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "password_recovery_requests_status_createdAt_idx" ON "password_recovery_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "password_recovery_requests_userId_idx" ON "password_recovery_requests"("userId");

-- AddForeignKey
ALTER TABLE "password_recovery_requests" ADD CONSTRAINT "password_recovery_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
