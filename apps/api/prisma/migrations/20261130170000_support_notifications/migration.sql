ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SUPPORT_UPDATE';

DROP INDEX IF EXISTS "notifications_schoolId_idx";
DROP INDEX IF EXISTS "notifications_userId_idx";
CREATE INDEX "notifications_schoolId_userId_createdAt_idx"
  ON "notifications"("schoolId", "userId", "createdAt" DESC);
CREATE INDEX "notifications_schoolId_userId_isRead_idx"
  ON "notifications"("schoolId", "userId", "isRead");
CREATE INDEX "notifications_userId_createdAt_idx"
  ON "notifications"("userId", "createdAt" DESC);
