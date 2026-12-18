import { todayIso } from "@/lib/dates";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  getRegister,
  getRegisterCalendar,
  getRoster,
  getTeaching,
} from "@/api/teacher";
import { offlineQuery } from "@/lib/query-client";
import { useSession } from "@/lib/session";
import { teacherKey, useTeacherQuery } from "./queries";

/**
 * Fetches class lists, and today's register for the homeroom, ahead of time so
 * they can be opened without a connection even if never visited.
 */
export function useOfflinePrefetch() {
  const client = useQueryClient();
  const { subdomain, offline } = useSession();
  const { data } = useTeacherQuery(["overview"], (signal) =>
    getTeaching({ signal }),
  );

  useEffect(() => {
    if (!data || offline) return;
    const date = todayIso();
    const keep = <T>(
      parts: readonly unknown[],
      load: (signal: AbortSignal) => Promise<T>,
    ) =>
      void client.prefetchQuery({
        ...offlineQuery,
        queryKey: teacherKey(subdomain, ...parts),
        queryFn: ({ signal }) => load(signal),
      });
    for (const klass of data.classes) {
      const id = klass.id;
      keep(["roster", id], (signal) => getRoster({ signal, params: { id } }));
      if (klass.isClassTeacher)
        keep(["register", id, date], (signal) =>
          getRegister({ signal, params: { classId: id }, query: { date } }),
        );
    }
    const termId = data.term?.id;
    if (termId)
      keep(["calendar", termId], (signal) =>
        getRegisterCalendar({ signal, params: { termId } }),
      );
  }, [client, data, offline, subdomain]);
}
