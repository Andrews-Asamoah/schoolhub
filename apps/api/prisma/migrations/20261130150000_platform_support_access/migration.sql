CREATE TYPE "SupportRequestChannel" AS ENUM ('PORTAL', 'PHONE', 'VERBAL', 'IN_PERSON');
CREATE TYPE "SupportIdentityCheck" AS ENUM ('SCHOOL_ID', 'KNOWN_PHONE', 'IN_PERSON_RECOGNITION', 'STAFF_CONFIRMATION', 'OTHER');
CREATE TYPE "SupportAccessLevel" AS ENUM ('READ_ONLY', 'MANAGE');

ALTER TABLE "support_tickets"
  ADD COLUMN "createdById" TEXT,
  ADD COLUMN "requestChannel" "SupportRequestChannel" NOT NULL DEFAULT 'PORTAL',
  ADD COLUMN "identityCheck" "SupportIdentityCheck",
  ADD COLUMN "identityCheckNotes" TEXT,
  ADD COLUMN "identityVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "verifiedById" TEXT,
  ADD COLUMN "requestedAccessLevel" "SupportAccessLevel";

CREATE TABLE "platform_support_accesses" (
    "id" TEXT NOT NULL,
    "superAdminId" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "level" "SupportAccessLevel" NOT NULL,
    "reason" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    CONSTRAINT "platform_support_accesses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_support_accesses_superAdminId_fkey" FOREIGN KEY ("superAdminId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "platform_support_accesses_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "platform_support_accesses_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "platform_support_accesses_superAdminId_schoolId_expiresAt_idx"
ON "platform_support_accesses"("superAdminId", "schoolId", "expiresAt");
CREATE INDEX "platform_support_accesses_schoolId_startedAt_idx"
ON "platform_support_accesses"("schoolId", "startedAt" DESC);
CREATE INDEX "platform_support_accesses_ticketId_idx"
ON "platform_support_accesses"("ticketId");

CREATE TABLE "user_support_impersonations" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "requestChannel" "SupportRequestChannel" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "authSessionId" TEXT,
    CONSTRAINT "user_support_impersonations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_support_impersonations_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "user_support_impersonations_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "user_support_impersonations_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "user_support_impersonations_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "user_support_impersonations_actorId_targetUserId_expiresAt_idx"
ON "user_support_impersonations"("actorId", "targetUserId", "expiresAt");
CREATE INDEX "user_support_impersonations_schoolId_startedAt_idx"
ON "user_support_impersonations"("schoolId", "startedAt" DESC);
CREATE INDEX "user_support_impersonations_ticketId_idx"
ON "user_support_impersonations"("ticketId");

CREATE INDEX "support_tickets_schoolId_isInternal_status_updatedAt_idx"
ON "support_tickets"("schoolId", "isInternal", "status", "updatedAt" DESC);
CREATE INDEX "support_tickets_submittedById_isInternal_updatedAt_idx"
ON "support_tickets"("submittedById", "isInternal", "updatedAt" DESC);

ALTER TABLE "support_tickets"
  ADD CONSTRAINT "support_tickets_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "support_tickets_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Better Auth's Admin plugin uses a global role; mirror only school owner/admin
-- memberships to a restricted role with impersonation permission.
UPDATE "users" AS u
SET "role" = 'schoolSupportAdmin'
WHERE u."role" IN ('user', 'owner', 'admin')
  AND EXISTS (
    SELECT 1 FROM "members" AS m
    WHERE m."userId" = u."id"
      AND (m."role" IN ('owner', 'admin') OR m."roles" && ARRAY['owner', 'admin']::TEXT[])
  );
