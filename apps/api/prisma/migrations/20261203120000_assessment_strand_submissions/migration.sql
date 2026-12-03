ALTER TABLE "assessment_entry_submissions"
  ADD COLUMN "subjectStrandId" TEXT,
  ADD COLUMN "scopeKey" TEXT NOT NULL DEFAULT 'ALL';

DROP INDEX IF EXISTS "assessment_submission_sheet_key";
CREATE UNIQUE INDEX "assessment_submission_scope_key"
  ON "assessment_entry_submissions"("templateId", "classId", "subjectId", "termId", "scopeKey");

ALTER TABLE "assessment_mark_corrections"
  ADD COLUMN "subjectStrandId" TEXT,
  ADD COLUMN "scopeKey" TEXT NOT NULL DEFAULT 'ALL';

DROP INDEX IF EXISTS "assessment_corrections_sheet_status_idx";
CREATE INDEX "assessment_corrections_sheet_status_idx"
  ON "assessment_mark_corrections"("templateId", "classId", "subjectId", "scopeKey", "status");
DROP INDEX IF EXISTS "assessment_mark_corrections_one_pending_per_sheet";
CREATE UNIQUE INDEX "assessment_mark_corrections_one_pending_per_sheet"
  ON "assessment_mark_corrections"("templateId", "classId", "subjectId", "termId", "scopeKey")
  WHERE "status" = 'PENDING';
ALTER TABLE "assessment_entry_submissions"
  ADD CONSTRAINT "assessment_entry_submissions_subjectStrandId_fkey"
  FOREIGN KEY ("subjectStrandId") REFERENCES "subject_strands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment_entry_submissions"
  ADD CONSTRAINT "assessment_entry_submissions_scope_check"
  CHECK ("scopeKey" = COALESCE("subjectStrandId", 'ALL'));
ALTER TABLE "assessment_mark_corrections"
  ADD CONSTRAINT "assessment_mark_corrections_subjectStrandId_fkey"
  FOREIGN KEY ("subjectStrandId") REFERENCES "subject_strands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment_mark_corrections"
  ADD CONSTRAINT "assessment_mark_corrections_scope_check"
  CHECK ("scopeKey" = COALESCE("subjectStrandId", 'ALL'));
-- Preserve existing whole-subject sign-offs when the template already has teaching-area columns.
INSERT INTO "assessment_entry_submissions" (
  "id", "schoolId", "templateId", "classId", "subjectId", "subjectStrandId", "scopeKey",
  "termId", "submittedById", "submittedAt", "note", "excusedStudentIds"
)
SELECT DISTINCT ON (submission."id", component."subjectStrandId")
  md5(submission."id" || ':' || component."subjectStrandId"), submission."schoolId", submission."templateId",
  submission."classId", submission."subjectId", component."subjectStrandId", component."subjectStrandId",
  submission."termId", submission."submittedById", submission."submittedAt", submission."note", submission."excusedStudentIds"
FROM "assessment_entry_submissions" submission
JOIN "assessment_components" component ON component."templateId" = submission."templateId"
JOIN "subject_strands" strand ON strand."id" = component."subjectStrandId" AND strand."subjectId" = submission."subjectId"
WHERE submission."scopeKey" = 'ALL' AND component."subjectStrandId" IS NOT NULL
ORDER BY submission."id", component."subjectStrandId"
ON CONFLICT ("templateId", "classId", "subjectId", "termId", "scopeKey") DO NOTHING;
