-- Deleting an organization must never cascade into a school and its records.
ALTER TABLE "schools" DROP CONSTRAINT "schools_organizationId_fkey";
ALTER TABLE "schools" ADD CONSTRAINT "schools_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
