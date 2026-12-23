-- Set by the web app on real user activity. NULL (mobile, desktop, scripts) means the session is not idle-tracked.
ALTER TABLE "sessions" ADD COLUMN "lastActiveAt" TIMESTAMP(3);
