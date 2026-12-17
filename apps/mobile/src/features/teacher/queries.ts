import { useQuery } from "@tanstack/react-query";
import { offlineQuery } from "@/lib/query-client";
import { useSession } from "@/lib/session";
export const teacherKey = (
  school: string | null,
  ...parts: readonly unknown[]
) => ["school", school, "teacher", "teacher-app", ...parts] as const;
// Needed to teach without a connection. Pupil profiles, marks and pay are not.
const offlineParts = new Set([
  "overview",
  "timetable",
  "roster",
  "register",
  "calendar",
]);

/** Teacher records live in memory unless listed above. */
export function useTeacherQuery<T>(
  parts: readonly unknown[],
  load: (signal: AbortSignal) => Promise<T>,
  enabled = true,
) {
  const session = useSession();
  return useQuery({
    queryKey: teacherKey(session.subdomain, ...parts),
    queryFn: ({ signal }) => load(signal),
    enabled:
      enabled && session.status === "ready" && session.activeRole === "teacher",
    ...(offlineParts.has(String(parts[0]))
      ? offlineQuery
      : { meta: { persist: false } }),
  });
}
