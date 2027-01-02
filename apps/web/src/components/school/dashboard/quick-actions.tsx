import { Link } from "@tanstack/react-router";
import { canRoleAccessPage, getSchoolNavItem } from "@/lib/school-navigation";
import { quickActions } from "./quick-actions-config";

/** The few things each role does most, one tap from the dashboard. */
export function QuickActions({ role }: { role: string }) {
  const actions = (quickActions[role] ?? []).flatMap(([page, label]) => {
    const item = canRoleAccessPage(role, page) ? getSchoolNavItem(page) : undefined;
    return item ? [{ page, label, icon: item.icon }] : [];
  });
  if (!actions.length) return null;
  return (
    <nav aria-label="Quick actions" className="mb-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {actions.map(({ page, label, icon: Icon }) => (
        <Link key={page} to="/$page" params={{ page }} className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground shadow-sm transition hover:border-primary/40 hover:bg-primary/5">
          <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
