-- CreateEnum
CREATE TYPE "DormitoryGender" AS ENUM ('BOYS', 'GIRLS', 'MIXED');

-- CreateEnum
CREATE TYPE "ResidencyType" AS ENUM ('BOARDER', 'DAY');

-- CreateEnum
CREATE TYPE "ExeatType" AS ENUM ('EXEAT', 'WEEKEND_LEAVE', 'MEDICAL', 'OTHER');

-- CreateEnum
CREATE TYPE "ExeatStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'SIGNED_OUT', 'RETURNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RollCallSession" AS ENUM ('MORNING', 'EVENING', 'NIGHT');

-- CreateEnum
CREATE TYPE "RollCallStatus" AS ENUM ('PRESENT', 'ABSENT', 'ON_EXEAT', 'SICKBAY');

-- CreateTable
CREATE TABLE "dormitories" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gender" "DormitoryGender" NOT NULL,
    "capacity" INTEGER NOT NULL,
    "wardenTeacherId" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dormitories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "residency_placements" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "type" "ResidencyType" NOT NULL,
    "dormitoryId" TEXT,
    "bedLabel" TEXT,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "residency_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "boarding_exeats" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "type" "ExeatType" NOT NULL,
    "reason" TEXT NOT NULL,
    "departAt" TIMESTAMP(3) NOT NULL,
    "expectedReturnAt" TIMESTAMP(3) NOT NULL,
    "status" "ExeatStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "guardianConfirmedAt" TIMESTAMP(3),
    "escortName" TEXT,
    "escortPhone" TEXT,
    "signedOutAt" TIMESTAMP(3),
    "signedOutById" TEXT,
    "returnedAt" TIMESTAMP(3),
    "receivedById" TEXT,
    "returnNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "boarding_exeats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "boarding_roll_calls" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "dormitoryId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "session" "RollCallSession" NOT NULL,
    "takenById" TEXT NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,

    CONSTRAINT "boarding_roll_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "boarding_roll_call_entries" (
    "id" TEXT NOT NULL,
    "rollCallId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "status" "RollCallStatus" NOT NULL,
    "note" TEXT,

    CONSTRAINT "boarding_roll_call_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dormitories_schoolId_isActive_idx" ON "dormitories"("schoolId", "isActive");

-- CreateIndex
CREATE INDEX "dormitories_wardenTeacherId_idx" ON "dormitories"("wardenTeacherId");

-- CreateIndex
CREATE UNIQUE INDEX "dormitories_school_name_key" ON "dormitories"("schoolId", "name");

-- CreateIndex
CREATE INDEX "residency_placements_schoolId_studentId_effectiveFrom_idx" ON "residency_placements"("schoolId", "studentId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "residency_placements_dormitoryId_effectiveTo_idx" ON "residency_placements"("dormitoryId", "effectiveTo");

-- CreateIndex
CREATE INDEX "boarding_exeats_schoolId_status_departAt_idx" ON "boarding_exeats"("schoolId", "status", "departAt");

-- CreateIndex
CREATE INDEX "boarding_exeats_studentId_departAt_idx" ON "boarding_exeats"("studentId", "departAt");

-- CreateIndex
CREATE INDEX "boarding_roll_calls_schoolId_date_idx" ON "boarding_roll_calls"("schoolId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "boarding_roll_calls_dorm_date_session_key" ON "boarding_roll_calls"("dormitoryId", "date", "session");

-- CreateIndex
CREATE INDEX "boarding_roll_call_entries_studentId_idx" ON "boarding_roll_call_entries"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "boarding_roll_call_entries_roll_call_student_key" ON "boarding_roll_call_entries"("rollCallId", "studentId");

-- AddForeignKey
ALTER TABLE "dormitories" ADD CONSTRAINT "dormitories_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dormitories" ADD CONSTRAINT "dormitories_wardenTeacherId_fkey" FOREIGN KEY ("wardenTeacherId") REFERENCES "teachers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "residency_placements" ADD CONSTRAINT "residency_placements_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "residency_placements" ADD CONSTRAINT "residency_placements_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "residency_placements" ADD CONSTRAINT "residency_placements_dormitoryId_fkey" FOREIGN KEY ("dormitoryId") REFERENCES "dormitories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "residency_placements" ADD CONSTRAINT "residency_placements_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "boarding_exeats" ADD CONSTRAINT "boarding_exeats_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boarding_exeats" ADD CONSTRAINT "boarding_exeats_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boarding_exeats" ADD CONSTRAINT "boarding_exeats_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "boarding_exeats" ADD CONSTRAINT "boarding_exeats_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "boarding_exeats" ADD CONSTRAINT "boarding_exeats_signedOutById_fkey" FOREIGN KEY ("signedOutById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "boarding_exeats" ADD CONSTRAINT "boarding_exeats_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "boarding_roll_calls" ADD CONSTRAINT "boarding_roll_calls_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boarding_roll_calls" ADD CONSTRAINT "boarding_roll_calls_dormitoryId_fkey" FOREIGN KEY ("dormitoryId") REFERENCES "dormitories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boarding_roll_calls" ADD CONSTRAINT "boarding_roll_calls_takenById_fkey" FOREIGN KEY ("takenById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "boarding_roll_call_entries" ADD CONSTRAINT "boarding_roll_call_entries_rollCallId_fkey" FOREIGN KEY ("rollCallId") REFERENCES "boarding_roll_calls"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boarding_roll_call_entries" ADD CONSTRAINT "boarding_roll_call_entries_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written guard rails (Prisma cannot express CHECK constraints or partial indexes).
-- A boarder always lives in a dormitory; a day pupil never does.
ALTER TABLE "residency_placements" ADD CONSTRAINT "residency_placements_type_dormitory_check"
  CHECK (("type" = 'BOARDER') = ("dormitoryId" IS NOT NULL));
ALTER TABLE "residency_placements" ADD CONSTRAINT "residency_placements_dates_check"
  CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");
-- At most one open (current) placement per pupil.
CREATE UNIQUE INDEX "residency_placements_one_open_per_student"
  ON "residency_placements"("studentId") WHERE "effectiveTo" IS NULL;
ALTER TABLE "boarding_exeats" ADD CONSTRAINT "boarding_exeats_return_after_departure_check"
  CHECK ("expectedReturnAt" > "departAt");
ALTER TABLE "dormitories" ADD CONSTRAINT "dormitories_capacity_check" CHECK ("capacity" > 0);
