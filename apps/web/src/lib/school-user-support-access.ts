export const SCHOOL_USER_SUPPORT_ACCESS_KEY = "schoolhub-school-user-support-access";

export interface SchoolUserSupportAccessContext {
  id: string;
  actorName: string;
  targetName: string;
  ticketId: string;
  subdomain: string;
  reason: string;
  expiresAt: string;
}

export function getSchoolUserSupportAccess(): SchoolUserSupportAccessContext | null {
  if (typeof window === "undefined") return null;
  try {
    const value = JSON.parse(window.sessionStorage.getItem(SCHOOL_USER_SUPPORT_ACCESS_KEY) ?? "null") as Partial<SchoolUserSupportAccessContext> | null;
    if (!value || ![value.id, value.actorName, value.targetName, value.ticketId, value.subdomain, value.reason, value.expiresAt].every((part) => typeof part === "string")) return null;
    return value as SchoolUserSupportAccessContext;
  } catch {
    clearSchoolUserSupportAccess();
    return null;
  }
}

export function setSchoolUserSupportAccess(value: SchoolUserSupportAccessContext) {
  window.sessionStorage.setItem(SCHOOL_USER_SUPPORT_ACCESS_KEY, JSON.stringify(value));
}

export function clearSchoolUserSupportAccess() {
  if (typeof window === "undefined") return;
  try { window.sessionStorage.removeItem(SCHOOL_USER_SUPPORT_ACCESS_KEY); }
  catch { /* Support context is unavailable when browser storage is denied. */ }
}
