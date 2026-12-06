import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui/toaster";
import { ApiError, errorText } from "./api";

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: {
      /** Set when a failed refresh of this query must not toast (the screen reports it, or it does not matter). */
      silent?: boolean;
    };
    mutationMeta: {
      /** Toast shown when the mutation succeeds. */
      success?: string;
      /** Set when the screen already shows its own error, so no toast is added. */
      silent?: boolean;
    };
  }
}

/** No point retrying a request the server refused on purpose. */
const NO_RETRY_STATUSES = new Set([401, 403, 404]);

/**
 * What to tell the person when a query fails, or null to stay quiet. A failed first load is shown
 * by the screen itself, in place of the content; only a refresh that fails while older data is still
 * on screen has nowhere to appear, so that is what gets a toast.
 */
export function queryErrorToast(
  error: unknown,
  query: { state: { data: unknown }; meta?: { silent?: boolean } },
  online = typeof navigator === "undefined" || navigator.onLine,
): string | null {
  if (query.meta?.silent || query.state.data === undefined || !online) return null;
  // 401 is handled by the session-expiry redirect with its own message.
  if (error instanceof ApiError && error.status === 401) return null;
  return `Could not refresh this page. ${errorText(error)}`;
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        retry: (failureCount, error) =>
          !(error instanceof ApiError && NO_RETRY_STATUSES.has(error.status)) && failureCount < 1,
      },
    },
    queryCache: new QueryCache({
      onError: (error, query) => {
        const message = queryErrorToast(error, query);
        if (message) toast.error(message);
      },
    }),
    mutationCache: new MutationCache({
      onSuccess: (_data, _vars, _ctx, mutation) => {
        const message = mutation.meta?.success;
        if (message) toast.success(message);
      },
      onError: (error, _vars, _ctx, mutation) => {
        // Screens that handle their own errors (an onError callback or meta.silent) are left alone.
        if (mutation.meta?.silent || mutation.options.onError) return;
        // 401 is handled by the session-expiry redirect with its own message.
        if (error instanceof ApiError && error.status === 401) return;
        toast.error(errorText(error));
      },
    }),
  });
}
/** Live active-context reference for diagnostics and non-component integrations. */
export let queryClient = createQueryClient();
export function activateQueryClient(client: QueryClient) { queryClient = client; }
