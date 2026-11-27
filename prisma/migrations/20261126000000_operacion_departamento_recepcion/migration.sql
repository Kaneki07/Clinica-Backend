-- AlterTable
ALTER TABLE "users" ADD COLUMN     "patientLimit" INTEGER,
ADD COLUMN     "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "patients" ADD COLUMN     "ciType" TEXT,
ADD COLUMN     "registeredBy" TEXT;

-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "recurrence" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "recurrenceEnd" TIMESTAMP(3),
ADD COLUMN     "seriesId" TEXT;

-- AlterTable
ALTER TABLE "doctor_statuses" DROP COLUMN "status",
ADD COLUMN     "inConsultation" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "specialties" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "specialties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "dailyPatientLimit" INTEGER NOT NULL DEFAULT 30,
    "maxAdminAccounts" INTEGER NOT NULL DEFAULT 2,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinic_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "specialties_name_key" ON "specialties"("name");

-- CreateIndex
CREATE INDEX "patients_registeredBy_idx" ON "patients"("registeredBy");

-- CreateIndex
CREATE INDEX "appointments_seriesId_idx" ON "appointments"("seriesId");

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_registeredBy_fkey" FOREIGN KEY ("registeredBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
