import { assertMobileRole, mobileRoles, type MobileRole } from "./permissions";

export type SessionStatus =
  | "loading"
  | "signedOut"
  | "restoreUnavailable"
  | "needsRoleSelection"
  | "needsPasswordChange"
  | "needsTwoFactorSetup"
  | "subscriptionInactive"
  | "ready";
export type SessionEvent =
  | { type: "unauthorized" }
  | { type: "password-change-required" }
  | { type: "subscription-inactive"; reason: string }
  | { type: "two-factor-required"; audience: string };
export type SessionState = Readonly<{
  status: SessionStatus;
  token: string | null;
  subdomain: string | null;
  roles: readonly MobileRole[];
  activeRole: MobileRole | null;
  rememberedRole: MobileRole | null;
  /** Opened from a saved grant; the server has not been asked yet. */
  offline: boolean;
}>;
export type OfflineGrant = {
  subdomain: string;
  role: MobileRole;
  roles: readonly MobileRole[];
  verifiedAt: number;
};
export type SessionStorage = {
  readToken(): Promise<string | null>;
  writeToken(value: string | null): Promise<void>;
  readContext(): Promise<{ subdomain: string | null; role: string | null }>;
  writeContext(subdomain: string | null, role: string | null): Promise<void>;
  readGrant?(): Promise<OfflineGrant | null>;
  writeGrant?(grant: OfflineGrant | null): Promise<void>;
};
const initial = (): SessionState => ({
  status: "loading",
  token: null,
  subdomain: null,
  roles: [],
  activeRole: null,
  rememberedRole: null,
  offline: false,
});
export function createSessionStore(
  storage: SessionStorage,
  onScopeChange: (preserve?: boolean) => Promise<void> = async () => {},
  offlineMs = 0,
) {
  let state: SessionState = Object.freeze({
    ...initial(),
    roles: Object.freeze([]),
  });
  let epoch = 0;
  let hydrated = false;
  let hydration: Promise<void> | undefined;
  let writes: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();
  function publish(patch: Partial<SessionState>) {
    state = Object.freeze({
      ...state,
      ...patch,
      roles: Object.freeze([...(patch.roles ?? state.roles)]),
    });
    listeners.forEach((listener) => listener());
  }
  function persist(operation: () => Promise<void>) {
    writes = writes.then(operation, operation);
    return writes;
  }
  // A grant that cannot be saved only costs offline access.
  const saveGrant = (grant: OfflineGrant | null) =>
    persist(async () => storage.writeGrant?.(grant)).catch(() => undefined);
  const grantFor = (
    subdomain: string,
    role: MobileRole,
    roles: readonly MobileRole[],
  ) => saveGrant({ subdomain, role, roles, verifiedAt: Date.now() });
  const store = {
    getSnapshot: () => state,
    getRevision: () => epoch,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async hydrate() {
      if (hydrated) return;
      if (hydration) return hydration;
      const version = epoch;
      hydration = (async () => {
        try {
          const [token, context] = await Promise.all([
            storage.readToken(),
            storage.readContext(),
          ]);
          if (version !== epoch) return;
          // Disk context never proves membership. A restored token stays loading
          // until a server session and role discovery have both been checked.
          publish({
            token,
            subdomain: context.subdomain,
            rememberedRole: mobileRoles([context.role ?? ""])[0] ?? null,
            status: token ? "loading" : "signedOut",
            activeRole: null,
            roles: [],
          });
          hydrated = true;
        } catch {
          if (version === epoch) {
            publish({ ...initial(), status: "signedOut" });
            hydrated = true;
          }
        } finally {
          hydration = undefined;
        }
      })();
      return hydration;
    },
    async setToken(token: string | null) {
      if (token === state.token) return epoch;
      const version = ++epoch;
      publish({
        token,
        status: token ? "loading" : "signedOut",
        roles: [],
        activeRole: null,
        offline: false,
      });
      try {
        await persist(() => storage.writeToken(token));
      } catch {
        await store.clear();
        throw new Error("Unable to save the session securely.");
      }
      return version;
    },
    async setSubdomain(subdomain: string | null) {
      const next = subdomain?.trim().toLowerCase() || null;
      if (next !== state.subdomain && state.token) await store.clear();
      ++epoch;
      publish({ subdomain: next });
      const role = state.activeRole;
      await persist(() => storage.writeContext(next, role));
    },
    markRestoreUnavailable(revision: number) {
      if (revision === epoch && state.status === "loading" && state.token)
        publish({ status: "restoreUnavailable" });
    },
    /** Opens a saved session read-only-first when the server cannot be reached. */
    async openOffline(revision: number) {
      const grant = await storage.readGrant?.().catch(() => null);
      if (!grant || revision !== epoch) return;
      const age = Date.now() - grant.verifiedAt;
      if (
        !["loading", "restoreUnavailable"].includes(state.status) ||
        !state.token ||
        grant.subdomain !== state.subdomain ||
        grant.role !== state.rememberedRole ||
        !grant.roles.includes(grant.role) ||
        age < 0 ||
        age > offlineMs
      )
        return;
      publish({
        roles: mobileRoles(grant.roles),
        activeRole: grant.role,
        status: "ready",
        offline: true,
      });
    },
    async establish(input: {
      token: string;
      subdomain: string;
      roles: readonly string[];
      activeRole?: string | null;
      mustChangePassword?: boolean;
      restoring?: boolean;
    }) {
      const supported = mobileRoles(input.roles);
      if (!supported.length) {
        await store.clear();
        throw new Error("Use the web portal for this account role.");
      }
      if (!input.token || !input.subdomain.trim())
        throw new Error("A verified session and school context are required.");
      const requested =
        input.activeRole ?? (supported.length === 1 ? supported[0] : null);
      if (requested !== null && requested !== undefined) {
        assertMobileRole(requested);
        if (!supported.includes(requested))
          throw new Error("Role is not assigned to this account.");
      }
      const subdomain = input.subdomain.trim().toLowerCase();
      const preserve =
        input.restoring === true &&
        !!requested &&
        state.rememberedRole === requested &&
        state.token === input.token &&
        state.subdomain === subdomain &&
        !input.mustChangePassword;
      // Confirming an offline session must not unmount the screens in use.
      if (preserve && state.offline && state.activeRole === requested) {
        publish({ roles: supported, offline: false });
        await grantFor(subdomain, requested, supported);
        return;
      }
      const version = ++epoch;
      publish({ status: "loading", activeRole: null, offline: false });
      try {
        await onScopeChange(preserve);
        if (version !== epoch) return;
        await persist(async () => {
          await storage.writeToken(input.token);
          await storage.writeContext(subdomain, requested ?? null);
        });
        if (version !== epoch) return;
        publish({
          token: input.token,
          subdomain,
          roles: supported,
          activeRole: requested ?? null,
          rememberedRole: requested ?? null,
          status: input.mustChangePassword
            ? "needsPasswordChange"
            : requested
              ? "ready"
              : "needsRoleSelection",
        });
        await (requested && !input.mustChangePassword
          ? grantFor(subdomain, requested, supported)
          : saveGrant(null));
      } catch {
        if (version === epoch) await store.clear();
        throw new Error("Unable to save the session securely.");
      }
    },
    async selectRole(role: string | null) {
      assertMobileRole(role);
      if (!state.token || !state.subdomain || !state.roles.includes(role))
        throw new Error("Role is not assigned to this session.");
      if (!["ready", "needsRoleSelection"].includes(state.status))
        throw new Error("Complete the required account steps first.");
      const version = ++epoch;
      const subdomain = state.subdomain;
      publish({ status: "loading", activeRole: null });
      try {
        await onScopeChange();
        if (version !== epoch) return;
        await persist(() => storage.writeContext(subdomain, role));
        if (version === epoch) {
          publish({ activeRole: role, rememberedRole: role, status: "ready" });
          await grantFor(subdomain, role, mobileRoles(state.roles));
        }
      } catch {
        if (version === epoch) await store.clear();
        throw new Error("Unable to switch role securely.");
      }
    },
    async clear() {
      ++epoch;
      hydrated = true;
      const subdomain = state.subdomain;
      publish({
        token: null,
        roles: [],
        activeRole: null,
        rememberedRole: null,
        status: "signedOut",
        offline: false,
      });
      await Promise.all([
        saveGrant(null),
        onScopeChange(),
        persist(async () => {
          await storage.writeToken(null);
          await storage.writeContext(subdomain, null);
        }),
      ]);
    },
    async handleEvent(event: SessionEvent) {
      if (event.type === "unauthorized") return store.clear();
      ++epoch;
      const status = {
        "password-change-required": "needsPasswordChange",
        "two-factor-required": "needsTwoFactorSetup",
        "subscription-inactive": "subscriptionInactive",
      } as const;
      publish({ status: status[event.type], offline: false });
      await Promise.all([saveGrant(null), onScopeChange()]);
    },
  };
  return store;
}
