CREATE INDEX "support_tickets_school_inbox_updated_idx"
ON "support_tickets" ("schoolId", "isInternal", "updatedAt" DESC, "id" DESC);

CREATE INDEX "support_tickets_platform_inbox_updated_idx"
ON "support_tickets" ("updatedAt" DESC, "id" DESC);