import { CircleAlert } from "lucide-react";
import { errorText } from "@/lib/api";

/**
 * Shown in place of a list or page whose first load failed, so a failure is never mistaken for
 * "nothing here yet". Once data is on screen a failed refresh is toasted instead (see
 * lib/query-client.ts), so this stays out of the way then.
 */
export function QueryError({
  query,
  what,
}: {
  query: { isError: boolean; error: unknown; data: unknown; isFetching: boolean; refetch: () => unknown };
  /** What failed to load, e.g. "Announcements". */
  what: string;
}) {
  if (!query.isError || query.data !== undefined) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-xs text-destructive">
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 break-words">{what} could not be loaded. {errorText(query.error)}</span>
      <button
        type="button"
        onClick={() => void query.refetch()}
        disabled={query.isFetching}
        className="h-8 rounded-lg border border-destructive/30 px-3 font-semibold hover:bg-destructive/10 disabled:opacity-50"
      >
        {query.isFetching ? "Retrying…" : "Retry"}
      </button>
    </div>
  );
}
