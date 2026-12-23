CREATE TABLE "scholarship_schemes" (
  "id" TEXT PRIMARY KEY, "schoolId" TEXT NOT NULL, "name" TEXT NOT NULL,
  "valueType" "ConcessionValueType" NOT NULL, "value" DECIMAL(12,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "scholarship_schemes_schoolId_name_key" ON "scholarship_schemes"("schoolId", "name");
ALTER TABLE "student_scholarships" ADD COLUMN "schemeId" TEXT REFERENCES "scholarship_schemes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
