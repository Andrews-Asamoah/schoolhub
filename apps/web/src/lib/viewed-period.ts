import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSchoolRole } from "@/components/school/school-role-switcher";
import { apiFetch } from "@/lib/api";
import { sessionPreferences } from "@/lib/browser-storage";

const KEY = "schoolhub-accountant-academic-view";
export const VIEWED_PERIOD_EVENT = "schoolhub:viewed-period";

interface Term { id: string; name: string; startDate: string; endDate: string; isCurrent: boolean }
interface Year { id: string; name: string; startDate: string; endDate: string; isCurrent: boolean; terms: Term[] }

function subscribe(changed: () => void) {
  window.addEventListener(VIEWED_PERIOD_EVENT, changed);
  return () => window.removeEventListener(VIEWED_PERIOD_EVENT, changed);
}

/** The term on screen: an accountant's chosen view, otherwise the school's current term. */
export function useViewedPeriod() {
  const { activeRole } = useSchoolRole();
  const stored = useSyncExternalStore(subscribe, () => sessionPreferences.getItem(KEY), () => null);
  const years = useQuery({ queryKey: ["schools", "academic-years"], queryFn: () => apiFetch<Year[]>("/schools/academic-years"), retry: false, meta: { silent: true } });
  const context = useQuery({
    queryKey: ["schools", "academic-context"],
    queryFn: () => apiFetch<{ academicYear: { id: string }; term: { id: string } } | null>("/schools/academic-context"),
    retry: false,
    meta: { silent: true },
  });
  let chosen: { academicYearId?: string; termId?: string } = {};
  if (activeRole === "accountant" && stored) {
    try { chosen = JSON.parse(stored) as typeof chosen; } catch { /* fall back to the school's term */ }
  }
  const all = years.data ?? [];
  const find = (yearId?: string, termId?: string) => {
    const year = all.find((item) => item.id === yearId);
    const term = year?.terms.find((item) => item.id === termId);
    return year && term ? { year, term } : undefined;
  };
  const period = find(chosen.academicYearId, chosen.termId) ?? find(context.data?.academicYear.id, context.data?.term.id);
  return { year: period?.year, term: period?.term, ready: !years.isPending && !context.isPending };
}
