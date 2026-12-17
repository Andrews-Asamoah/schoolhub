import { clearDrafts } from "./drafts";
import { clearRegisterQueue } from "./register-queue";
import { secureBox } from "./secure-box";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { QueryClient } from "@tanstack/react-query";
import type { PersistQueryClientProviderProps } from "@tanstack/react-query-persist-client";
import { ApiError, SessionChangedError } from "./api-error";

export const queryClient = new QueryClient({
  defaultOptions: {
    mutations: { retry: false, networkMode: "always" },
    queries: {
      staleTime: 60_000,
      // Run while offline too, so screens show an error rather than loading
      // for ever; `query-lifecycle` supplies the reconnect signal.
      networkMode: "always",
      refetchOnReconnect: true,
      gcTime: 24 * 60 * 60 * 1000,
      retry: (count, error) => {
        if (error instanceof SessionChangedError) return false;
        // Auth and permission problems will not fix themselves on retry.
        if (error instanceof ApiError && [401, 403, 404].includes(error.status))
          return false;
        return count < 2;
      },
    },
  },
});

const STORAGE_KEY = "schoolhub:query-cache";
const box = secureBox(STORAGE_KEY, "schoolhub.cache-key");

/** How long school data stays readable, and a session usable, without a server check. */
export const OFFLINE_DAYS = 7;
const OFFLINE_MS = OFFLINE_DAYS * 24 * 60 * 60 * 1000;

/** Spread into a query to keep its data, encrypted, for reading offline. */
export const offlineQuery = {
  meta: { persist: true, privacy: "offline" },
  gcTime: OFFLINE_MS,
} as const;

export const persister = createAsyncStoragePersister({
  storage: {
    // An unreadable or pre-encryption cache is simply ignored.
    getItem: () => box.read().catch(() => null),
    setItem: (_key, value) => box.write(value),
    removeItem: () => box.clear(),
  },
  key: STORAGE_KEY,
});

/**
 * Only queries that opt in reach disk, always encrypted: public school
 * metadata, or `offlineQuery` (timetables, class lists, registers, notices and
 * own assignments). Never opt in fees, reports, marks or profile details.
 * The whole cache is wiped on sign-out, session expiry and role change.
 */
export const persistOptions: PersistQueryClientProviderProps["persistOptions"] =
  {
    persister,
    maxAge: OFFLINE_MS,
    buster: "offline-v1",
    dehydrateOptions: {
      shouldDehydrateMutation: () => false,
      shouldDehydrateQuery: (query) =>
        query.state.data !== undefined &&
        query.meta?.persist === true &&
        (query.meta.privacy === "offline" ||
          (query.meta.privacy === "public" &&
            query.queryKey[0] === "public-school")),
    },
  };

/**
 * Sign-out: drop everything in memory and on disk. Restoring the same session
 * passes `preserve` so offline work and cached records survive a restart.
 */
export async function wipeQueryCache(preserve = false) {
  await queryClient.cancelQueries();
  queryClient.clear();
  if (preserve) return;
  await Promise.all([box.clear(), clearRegisterQueue(), clearDrafts()]);
}
