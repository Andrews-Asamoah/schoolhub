ALTER TABLE "subject_strands" RENAME COLUMN "examWeightPercent" TO "contributionPercent";
ALTER TABLE "subject_strands" ADD COLUMN "teacherId" TEXT;

WITH "active_area_shares" AS (
  SELECT "id", "subjectId",
         COUNT(*) OVER (PARTITION BY "subjectId") AS area_count,
         ROW_NUMBER() OVER (PARTITION BY "subjectId" ORDER BY "sortOrder", "id") AS area_rank
  FROM "subject_strands"
  WHERE "isActive" = TRUE
), "subjects_without_shares" AS (
  SELECT "subjectId"
  FROM "subject_strands"
  WHERE "isActive" = TRUE
  GROUP BY "subjectId"
  HAVING SUM("contributionPercent") = 0
)
UPDATE "subject_strands" ss
SET "contributionPercent" = CASE
  WHEN shares.area_rank = 1 THEN 100 - ROUND(100.0 / shares.area_count, 2) * (shares.area_count - 1)
  ELSE ROUND(100.0 / shares.area_count, 2)
END
FROM "active_area_shares" shares
JOIN "subjects_without_shares" zeroes ON zeroes."subjectId" = shares."subjectId"
WHERE ss."id" = shares."id";

-- Promote the teacher assigned in the most classes to the area-wide default.
-- Existing class assignments that differ from that default remain as overrides.
WITH "ranked_teachers" AS (
  SELECT cssa."subjectStrandId", cssa."teacherId",
         ROW_NUMBER() OVER (
           PARTITION BY cssa."subjectStrandId"
           ORDER BY COUNT(*) DESC, cssa."teacherId" ASC
         ) AS rank
  FROM "class_subject_strand_assignments" cssa
  GROUP BY cssa."subjectStrandId", cssa."teacherId"
)
UPDATE "subject_strands" ss
SET "teacherId" = ranked."teacherId"
FROM "ranked_teachers" ranked
WHERE ranked."subjectStrandId" = ss."id" AND ranked.rank = 1;

DELETE FROM "class_subject_strand_assignments" cssa
USING "subject_strands" ss
WHERE cssa."subjectStrandId" = ss."id" AND cssa."teacherId" = ss."teacherId";

ALTER TABLE "subject_strands"
  ADD CONSTRAINT "subject_strands_teacherId_fkey"
  FOREIGN KEY ("teacherId") REFERENCES "teachers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "subject_strands_teacherId_idx" ON "subject_strands"("teacherId");
