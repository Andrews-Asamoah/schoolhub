-- CreateEnum
CREATE TYPE "HealthConditionKind" AS ENUM ('ALLERGY', 'CONDITION', 'MEDICATION', 'DIETARY');

-- CreateEnum
CREATE TYPE "HealthSeverity" AS ENUM ('MILD', 'MODERATE', 'SEVERE');

-- CreateEnum
CREATE TYPE "SickbayOutcome" AS ENUM ('RETURNED_TO_CLASS', 'RESTED_IN_SICKBAY', 'SENT_HOME', 'REFERRED', 'EMERGENCY');

-- CreateEnum
CREATE TYPE "SickbayVisitStatus" AS ENUM ('OPEN', 'CLOSED');

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'HEALTH_RECORD_VIEWED';

-- CreateTable
CREATE TABLE "student_health_profiles" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "bloodGroup" TEXT,
    "physicianName" TEXT,
    "physicianPhone" TEXT,
    "consentFirstAid" BOOLEAN NOT NULL DEFAULT false,
    "consentReferral" BOOLEAN NOT NULL DEFAULT false,
    "consentRecordedAt" TIMESTAMP(3),
    "consentRecordedById" TEXT,
    "notes" TEXT,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_health_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_health_conditions" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "kind" "HealthConditionKind" NOT NULL,
    "name" TEXT NOT NULL,
    "severity" "HealthSeverity" NOT NULL,
    "actionPlan" TEXT,
    "showToTeachers" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "endedAt" TIMESTAMP(3),
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_health_conditions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sickbay_visits" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "visitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "complaint" TEXT NOT NULL,
    "symptoms" TEXT,
    "temperatureC" DECIMAL(4,1),
    "pulseBpm" INTEGER,
    "weightKg" DECIMAL(5,2),
    "assessment" TEXT,
    "treatment" TEXT,
    "outcome" "SickbayOutcome",
    "status" "SickbayVisitStatus" NOT NULL DEFAULT 'OPEN',
    "attendedById" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "guardianNotifiedAt" TIMESTAMP(3),
    "guardianNotifiedById" TEXT,
    "guardianNotifiedVia" TEXT,
    "followUpOn" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sickbay_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sickbay_medications" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "drugName" TEXT NOT NULL,
    "dose" TEXT NOT NULL,
    "route" TEXT,
    "givenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "givenById" TEXT NOT NULL,
    "overrideReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sickbay_medications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "student_health_profiles_studentId_key" ON "student_health_profiles"("studentId");

-- CreateIndex
CREATE INDEX "student_health_profiles_schoolId_idx" ON "student_health_profiles"("schoolId");

-- CreateIndex
CREATE INDEX "student_health_conditions_schoolId_studentId_isActive_idx" ON "student_health_conditions"("schoolId", "studentId", "isActive");

-- CreateIndex
CREATE INDEX "student_health_conditions_schoolId_showToTeachers_isActive_idx" ON "student_health_conditions"("schoolId", "showToTeachers", "isActive");

-- CreateIndex
CREATE INDEX "sickbay_visits_schoolId_visitedAt_idx" ON "sickbay_visits"("schoolId", "visitedAt");

-- CreateIndex
CREATE INDEX "sickbay_visits_schoolId_status_idx" ON "sickbay_visits"("schoolId", "status");

-- CreateIndex
CREATE INDEX "sickbay_visits_studentId_visitedAt_idx" ON "sickbay_visits"("studentId", "visitedAt");

-- CreateIndex
CREATE INDEX "sickbay_medications_visitId_idx" ON "sickbay_medications"("visitId");

-- AddForeignKey
ALTER TABLE "student_health_profiles" ADD CONSTRAINT "student_health_profiles_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_health_profiles" ADD CONSTRAINT "student_health_profiles_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_health_profiles" ADD CONSTRAINT "student_health_profiles_consentRecordedById_fkey" FOREIGN KEY ("consentRecordedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "student_health_profiles" ADD CONSTRAINT "student_health_profiles_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "student_health_conditions" ADD CONSTRAINT "student_health_conditions_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_health_conditions" ADD CONSTRAINT "student_health_conditions_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_health_conditions" ADD CONSTRAINT "student_health_conditions_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sickbay_visits" ADD CONSTRAINT "sickbay_visits_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sickbay_visits" ADD CONSTRAINT "sickbay_visits_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sickbay_visits" ADD CONSTRAINT "sickbay_visits_attendedById_fkey" FOREIGN KEY ("attendedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sickbay_visits" ADD CONSTRAINT "sickbay_visits_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sickbay_visits" ADD CONSTRAINT "sickbay_visits_guardianNotifiedById_fkey" FOREIGN KEY ("guardianNotifiedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sickbay_medications" ADD CONSTRAINT "sickbay_medications_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "sickbay_visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sickbay_medications" ADD CONSTRAINT "sickbay_medications_givenById_fkey" FOREIGN KEY ("givenById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Hand-written guard rails (Prisma cannot express CHECK constraints).
ALTER TABLE "student_health_profiles" ADD CONSTRAINT "student_health_profiles_blood_group_check"
  CHECK ("bloodGroup" IS NULL OR "bloodGroup" IN ('A+','A-','B+','B-','AB+','AB-','O+','O-'));
-- Implausible vitals are data-entry mistakes, not measurements.
ALTER TABLE "sickbay_visits" ADD CONSTRAINT "sickbay_visits_vitals_check" CHECK (
  ("temperatureC" IS NULL OR "temperatureC" BETWEEN 30 AND 45) AND
  ("pulseBpm" IS NULL OR "pulseBpm" BETWEEN 20 AND 250) AND
  ("weightKg" IS NULL OR "weightKg" BETWEEN 1 AND 300));
-- An open visit has no outcome; a closed visit always has one and a close time.
ALTER TABLE "sickbay_visits" ADD CONSTRAINT "sickbay_visits_state_check" CHECK (
  ("status" = 'OPEN' AND "closedAt" IS NULL AND "outcome" IS NULL) OR
  ("status" = 'CLOSED' AND "closedAt" IS NOT NULL AND "outcome" IS NOT NULL));
-- A condition is active exactly until it is ended.
ALTER TABLE "student_health_conditions" ADD CONSTRAINT "student_health_conditions_state_check"
  CHECK (("isActive" AND "endedAt" IS NULL) OR (NOT "isActive" AND "endedAt" IS NOT NULL));
