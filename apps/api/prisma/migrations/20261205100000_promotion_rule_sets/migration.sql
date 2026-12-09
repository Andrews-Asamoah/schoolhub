-- CreateEnum
CREATE TYPE "PromotionRuleStatus" AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');

-- CreateTable
CREATE TABLE "promotion_rule_sets" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PromotionRuleStatus" NOT NULL DEFAULT 'DRAFT',
    "description" TEXT,
    "config" JSONB NOT NULL,
    "configHash" TEXT,
    "createdById" TEXT NOT NULL,
    "activatedById" TEXT,
    "activatedAt" TIMESTAMP(3),
    "retiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotion_rule_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_rule_runs" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "ruleSetId" TEXT NOT NULL,
    "ruleSetName" TEXT NOT NULL,
    "ruleSetVersion" INTEGER NOT NULL,
    "configHash" TEXT NOT NULL,
    "preview" BOOLEAN NOT NULL DEFAULT false,
    "fromYearId" TEXT NOT NULL,
    "fromTermId" TEXT NOT NULL,
    "toYearId" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "studentCount" INTEGER NOT NULL,
    "summary" JSONB NOT NULL,
    "results" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promotion_rule_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "promotion_rule_sets_schoolId_status_idx" ON "promotion_rule_sets"("schoolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "promotion_rule_sets_school_name_version_key" ON "promotion_rule_sets"("schoolId", "name", "version");

-- CreateIndex
CREATE INDEX "promotion_rule_runs_schoolId_createdAt_idx" ON "promotion_rule_runs"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "promotion_rule_runs_ruleSetId_idx" ON "promotion_rule_runs"("ruleSetId");

-- AddForeignKey
ALTER TABLE "promotion_rule_sets" ADD CONSTRAINT "promotion_rule_sets_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_rule_sets" ADD CONSTRAINT "promotion_rule_sets_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "promotion_rule_sets" ADD CONSTRAINT "promotion_rule_sets_activatedById_fkey" FOREIGN KEY ("activatedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "promotion_rule_runs" ADD CONSTRAINT "promotion_rule_runs_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_rule_runs" ADD CONSTRAINT "promotion_rule_runs_ruleSetId_fkey" FOREIGN KEY ("ruleSetId") REFERENCES "promotion_rule_sets"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "promotion_rule_runs" ADD CONSTRAINT "promotion_rule_runs_fromYearId_fkey" FOREIGN KEY ("fromYearId") REFERENCES "academic_years"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "promotion_rule_runs" ADD CONSTRAINT "promotion_rule_runs_fromTermId_fkey" FOREIGN KEY ("fromTermId") REFERENCES "terms"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "promotion_rule_runs" ADD CONSTRAINT "promotion_rule_runs_toYearId_fkey" FOREIGN KEY ("toYearId") REFERENCES "academic_years"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "promotion_rule_runs" ADD CONSTRAINT "promotion_rule_runs_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Hand-written guard rails (Prisma cannot express partial indexes or CHECK constraints).
-- A school has at most one ACTIVE rule set; activating another retires the previous one.
CREATE UNIQUE INDEX "promotion_rule_sets_one_active_per_school"
  ON "promotion_rule_sets"("schoolId") WHERE "status" = 'ACTIVE';

ALTER TABLE "promotion_rule_sets"
  ADD CONSTRAINT "promotion_rule_sets_version_check" CHECK ("version" >= 1);
