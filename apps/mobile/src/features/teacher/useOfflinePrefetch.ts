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
import { registerDate } from "./register";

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
    let active = true;
    const keep = <T>(
      parts: readonly unknown[],
      load: (signal: AbortSignal) => Promise<T>,
    ) =>
      client.prefetchQuery({
        ...offlineQuery,
        queryKey: teacherKey(subdomain, ...parts),
        queryFn: ({ signal }) => load(signal),
      });
    for (const klass of data.classes) {
      const id = klass.id;
      void keep(["roster", id], (signal) =>
        getRoster({ signal, params: { id } }),
      );
    }
    const termId = data.term?.id;
    const homerooms = data.classes.filter((klass) => klass.isClassTeacher);
    if (termId && homerooms.length) {
      // The register can only be read for a day inside the term, so learn the
      // term first rather than asking the server for a date it will refuse.
      void client
        .fetchQuery({
          ...offlineQuery,
          queryKey: teacherKey(subdomain, "calendar", termId),
          queryFn: ({ signal }) =>
            getRegisterCalendar({ signal, params: { termId } }),
          staleTime: 5 * 60_000,
        })
        .then((calendar) => {
          if (!active) return;
          const date = registerDate(todayIso(), calendar.term);
          for (const { id } of homerooms)
            void keep(["register", id, date], (signal) =>
              getRegister({ signal, params: { classId: id }, query: { date } }),
            );
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [client, data, offline, subdomain]);
}
