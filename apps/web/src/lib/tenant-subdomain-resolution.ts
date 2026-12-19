const RESERVED_SUBDOMAINS = new Set([
  "www", "app", "api", "admin", "staging", "demo", "mail", "docs",
]);

const validName = (value: string) =>
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(value) && !RESERVED_SUBDOMAINS.has(value);

export type TenantOptions = {
  /**
   * Domains whose first label is a school (`wesley.schoolhub.gh`). When given,
   * no other host names a school, which is what a shared free host such as
   * `mysite.netlify.app` needs. Omit it for the original behaviour.
   */
  rootDomains?: readonly string[] | null;
  /** A school chosen earlier with `?school=` in this browser tab. */
  remembered?: string | null;
};

/** Reads `VITE_TENANT_ROOT_DOMAINS`: a comma list, or `none` for no host-based schools. */
export function parseRootDomains(value: string | undefined | null): string[] | null {
  if (value === undefined || value === null || !value.trim()) return null;
  return value.split(",").map((part) => part.trim().toLowerCase())
    .filter((part) => part && part !== "none");
}

/** Shared by tenant branding and API headers so they always select one school. */
export function resolveTenantSubdomain(
  hostname: string,
  search = "",
  options: TenantOptions = {},
): string | null {
  const params = new URLSearchParams(search);
  const override = (params.get("school") || params.get("subdomain"))?.trim().toLowerCase();
  if (override && validName(override)) return override;

  const host = hostname.toLowerCase().replace(/\.$/, "");
  // IPv4/IPv6 addresses are central hosts, never school subdomains.
  if (/^\d+(?:\.\d+){3}$/.test(host) || host.includes(":")) return null;
  const parts = host.split(".");
  const first = parts[0];
  const fromHost = options.rootDomains
    ? options.rootDomains.some((root) => {
        const prefix = host.endsWith(`.${root}`) ? host.slice(0, -root.length - 1) : "";
        return prefix === first && !!first && validName(first);
      })
    : !!first && validName(first) && (host.endsWith(".localhost") || parts.length >= 3);
  if (fromHost) return first!;

  const remembered = options.remembered?.trim().toLowerCase();
  return remembered && validName(remembered) ? remembered : null;
}
