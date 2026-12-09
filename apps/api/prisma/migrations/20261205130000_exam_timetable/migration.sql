-- CreateEnum
CREATE TYPE "ExamKind" AS ENUM ('MID_TERM', 'END_OF_TERM', 'MOCK', 'OTHER');

-- CreateEnum
CREATE TYPE "ExamScheduleStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "InvigilatorRole" AS ENUM ('CHIEF', 'INVIGILATOR', 'RELIEF');

-- CreateTable
CREATE TABLE "exam_schedules" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "academicYearId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "ExamKind" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" "ExamScheduleStatus" NOT NULL DEFAULT 'DRAFT',
    "candidatesPerInvigilator" INTEGER NOT NULL DEFAULT 30,
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exam_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_sessions" (
    "id" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "venueId" TEXT,
    "paperName" TEXT,
    "instructions" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exam_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_session_classes" (
    "sessionId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,

    CONSTRAINT "exam_session_classes_pkey" PRIMARY KEY ("sessionId","classId")
);

-- CreateTable
CREATE TABLE "exam_invigilators" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "role" "InvigilatorRole" NOT NULL DEFAULT 'INVIGILATOR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exam_invigilators_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exam_schedules_schoolId_status_idx" ON "exam_schedules"("schoolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "exam_schedules_school_term_name_key" ON "exam_schedules"("schoolId", "termId", "name");

-- CreateIndex
CREATE INDEX "exam_sessions_scheduleId_date_idx" ON "exam_sessions"("scheduleId", "date");

-- CreateIndex
CREATE INDEX "exam_sessions_schoolId_date_venueId_idx" ON "exam_sessions"("schoolId", "date", "venueId");

-- CreateIndex
CREATE INDEX "exam_session_classes_classId_idx" ON "exam_session_classes"("classId");

-- CreateIndex
CREATE INDEX "exam_invigilators_teacherId_idx" ON "exam_invigilators"("teacherId");

-- CreateIndex
CREATE UNIQUE INDEX "exam_invigilators_session_teacher_key" ON "exam_invigilators"("sessionId", "teacherId");

-- AddForeignKey
ALTER TABLE "exam_schedules" ADD CONSTRAINT "exam_schedules_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_schedules" ADD CONSTRAINT "exam_schedules_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "academic_years"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "exam_schedules" ADD CONSTRAINT "exam_schedules_termId_fkey" FOREIGN KEY ("termId") REFERENCES "terms"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "exam_schedules" ADD CONSTRAINT "exam_schedules_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "exam_schedules" ADD CONSTRAINT "exam_schedules_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "exam_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "classrooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_session_classes" ADD CONSTRAINT "exam_session_classes_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "exam_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_session_classes" ADD CONSTRAINT "exam_session_classes_classId_fkey" FOREIGN KEY ("classId") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_invigilators" ADD CONSTRAINT "exam_invigilators_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "exam_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_invigilators" ADD CONSTRAINT "exam_invigilators_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "teachers"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written guard rails (Prisma cannot express CHECK constraints).
ALTER TABLE "exam_schedules" ADD CONSTRAINT "exam_schedules_dates_check" CHECK ("endDate" >= "startDate");
ALTER TABLE "exam_schedules" ADD CONSTRAINT "exam_schedules_ratio_check" CHECK ("candidatesPerInvigilator" BETWEEN 1 AND 500);
-- Times are 24-hour "HH:mm" and a paper ends after it starts.
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_time_format_check" CHECK (
  "startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "endTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_end_after_start_check" CHECK ("endTime" > "startTime");
