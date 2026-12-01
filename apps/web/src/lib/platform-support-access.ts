export const PLATFORM_SUPPORT_ACCESS_KEY = "schoolhub-platform-support-access";

export interface PlatformSupportAccessContext {
  id: string;
  schoolId: string;
  schoolName: string;
  subdomain: string;
  reason: string;
  ticketId: string;
  level: "READ_ONLY" | "MANAGE";
  expiresAt: string;
}

export function getPlatformSupportAccess(): PlatformSupportAccessContext | null {
  if (typeof window === "undefined") return null;
  try {
    const value = JSON.parse(window.sessionStorage.getItem(PLATFORM_SUPPORT_ACCESS_KEY) ?? "null") as Partial<PlatformSupportAccessContext> | null;
    if (!value || ![value.id, value.schoolId, value.schoolName, value.subdomain, value.reason, value.expiresAt, value.ticketId].every((part) => typeof part === "string")) return null;
    if (value.level !== "READ_ONLY" && value.level !== "MANAGE") return null;
    if (Date.parse(value.expiresAt!) <= Date.now()) {
      clearPlatformSupportAccess();
      return null;
    }
    return value as PlatformSupportAccessContext;
  } catch {
    clearPlatformSupportAccess();
    return null;
  }
}

export function setPlatformSupportAccess(value: PlatformSupportAccessContext) {
  window.sessionStorage.setItem(PLATFORM_SUPPORT_ACCESS_KEY, JSON.stringify(value));
}

export function clearPlatformSupportAccess() {
  if (typeof window === "undefined") return;
  try { window.sessionStorage.removeItem(PLATFORM_SUPPORT_ACCESS_KEY); }
  catch { /* Support context is unavailable when browser storage is denied. */ }
}
