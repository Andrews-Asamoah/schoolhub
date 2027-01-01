import type { SchoolNavItem } from "@/lib/school-navigation";

/**
 * Related pages share one sidebar entry and are switched with tabs. Hubs only
 * arrange pages a role can already open: they never grant access, and page IDs
 * and URLs are unchanged.
 */
export const navigationHubs: readonly { label: string; pages: readonly string[] }[] = [
  { label: "Enrolment", pages: ["admissions", "enrollments"] },
  { label: "Teachers & staff", pages: ["teachers", "staff"] },
  { label: "Class setup", pages: ["classes", "subjects", "academic-years"] },
  { label: "Timetables", pages: ["timetable", "exam-timetable"] },
  { label: "Assessments & reports", pages: ["assessments", "assessment-tracking", "report-approvals", "report-cards", "mock-analysis", "external-exams"] },
  { label: "Student life", pages: ["houses", "clubs", "boarding"] },
  { label: "Fee setup", pages: ["fees", "concessions", "bus-users"] },
  { label: "Collections", pages: ["payments", "invoices", "outstanding", "fee-reminders", "student-statements"] },
  { label: "Spending", pages: ["expenses", "payroll"] },
  { label: "Finance review", pages: ["finance-reports", "term-end-review", "finance-audit"] },
  { label: "Team & approvals", pages: ["team", "signatures", "finance-approvals"] },
];

export interface NavEntry {
  label: string;
  icon: SchoolNavItem["icon"];
  /** The page the sidebar entry opens: the first one this role may use. */
  page: string;
  pages: SchoolNavItem[];
}

/** Collapses a role's already-filtered pages into sidebar entries, keeping their order. */
export function toNavEntries(items: readonly SchoolNavItem[]): NavEntry[] {
  const done = new Set<string>();
  const entries: NavEntry[] = [];
  for (const item of items) {
    if (done.has(item.id)) continue;
    const hub = navigationHubs.find((candidate) => candidate.pages.includes(item.id));
    const pages = hub
      ? hub.pages.flatMap((id) => items.find((entry) => entry.id === id) ?? [])
      : [item];
    pages.forEach((page) => done.add(page.id));
    const first = pages[0]!;
    // A hub with a single permitted page is shown as that page.
    entries.push({ label: hub && pages.length > 1 ? hub.label : first.label, icon: first.icon, page: first.id, pages });
  }
  return entries;
}
