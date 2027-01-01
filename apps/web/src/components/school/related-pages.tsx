import { Link } from "@tanstack/react-router";
import { Pin, PinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSchoolRole } from "@/components/school/school-role-switcher";
import { toNavEntries } from "@/lib/navigation-hubs";
import { usePinnedPages } from "@/lib/pinned-pages";
import { getSchoolNavGroupsForRole } from "@/lib/school-navigation";
import { cn } from "@/lib/utils";

/** Tabs for the pages that share a sidebar entry, plus the control to pin the current page. */
export function RelatedPages({ activePage }: { activePage: string }) {
  const { activeRole } = useSchoolRole();
  const { pinned, toggle } = usePinnedPages(activeRole);
  const entry = getSchoolNavGroupsForRole(activeRole ?? undefined)
    .flatMap((group) => toNavEntries(group.items))
    .find((candidate) => candidate.pages.some((page) => page.id === activePage));
  if (!entry) return null;
  const isPinned = pinned.includes(activePage);
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
      {entry.pages.length > 1 ? (
        <nav aria-label={`${entry.label} pages`} className="flex min-w-0 max-w-full gap-1 overflow-x-auto border-b border-border">
          {entry.pages.map((page) => (
            <Link key={page.id} to="/$page" params={{ page: page.id }} aria-current={page.id === activePage ? "page" : undefined}
              className={cn("shrink-0 border-b-2 px-3 py-2 text-sm font-medium",
                page.id === activePage ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {page.label}
            </Link>
          ))}
        </nav>
      ) : <span />}
      <Button type="button" variant="ghost" size="sm" aria-pressed={isPinned} onClick={() => toggle(activePage)}>
        {isPinned ? <PinOff className="size-4" aria-hidden="true" /> : <Pin className="size-4" aria-hidden="true" />}
        {isPinned ? "Unpin" : "Pin page"}
      </Button>
    </div>
  );
}
