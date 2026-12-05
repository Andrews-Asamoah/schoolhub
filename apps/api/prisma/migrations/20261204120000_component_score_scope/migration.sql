-- A component with no teaching area of its own now applies to every area of a subject,
-- so a mark is identified by the area it was entered for as well as its component.
ALTER TABLE "component_scores" ADD COLUMN "scopeKey" TEXT NOT NULL DEFAULT 'ALL';

-- Marks on a component pinned to one area belong to that area.
UPDATE "component_scores" AS cs
SET "scopeKey" = ac."subjectStrandId"
FROM "assessment_components" AS ac
WHERE ac."id" = cs."componentId" AND ac."subjectStrandId" IS NOT NULL;

DROP INDEX IF EXISTS "component_scores_assessmentScoreId_componentId_occurrenceIn_key";
CREATE UNIQUE INDEX "component_scores_cell_scope_key"
  ON "component_scores"("assessmentScoreId", "componentId", "occurrenceIndex", "scopeKey");
