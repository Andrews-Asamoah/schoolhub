import type { Platform } from "./types";
import {
  parseRootDomains,
  resolveTenantSubdomain,
} from "../tenant-subdomain-resolution";

const REMEMBERED_SCHOOL = "schoolhub-school";
const rootDomains = parseRootDomains(import.meta.env.VITE_TENANT_ROOT_DOMAINS);

/**
 * `?school=wesley` selects a school for this tab and sticks while you move
 * around the app; `?school=` (empty) forgets it, e.g. for the platform console.
 */
function rememberedSchool(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const asked = params.get("school") ?? params.get("subdomain");
    if (asked !== null) {
      const name = asked.trim().toLowerCase();
      if (name) window.sessionStorage.setItem(REMEMBERED_SCHOOL, name);
      else window.sessionStorage.removeItem(REMEMBERED_SCHOOL);
    }
    return window.sessionStorage.getItem(REMEMBERED_SCHOOL);
  } catch {
    return null;
  }
}

/** Browser behavior is preserved; native code is selected only by the desktop build. */
export const platform: Platform = {
  target: "web",
  apiBase: import.meta.env.VITE_API_URL ?? "/api",
  get authOrigin() {
    return window.location.origin;
  },
  authOptions: {},
  fetch: (input, init) => globalThis.fetch(input, init),
  tenantSubdomain: () =>
    typeof window === "undefined"
      ? null
      : resolveTenantSubdomain(
          window.location.hostname,
          window.location.search,
          {
            rootDomains,
            remembered: rootDomains
              ? rememberedSchool(window.location.search)
              : null,
          },
        ),
};
