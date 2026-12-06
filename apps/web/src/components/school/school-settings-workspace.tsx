import { useCallback, useEffect, useMemo, useState } from "react";
import { DeliveryHistorySection, DeliveryPreferencesSection, SchoolDeliveryControlsSection } from "@/components/portal/notification-delivery-workspace";
import { SchoolLogoUploader } from "@/components/school/school-logo-uploader";
import { useSchoolRole } from "@/components/school/school-role-switcher";
import { SchoolSettingsForm, type SchoolDetails } from "@/components/school/school-settings-form";
import { SyncDevicesPanel } from "@/components/school/sync-devices-panel";
import { nextTabIndex } from "@/lib/tabs";
import { settingsTabFromHash, settingsTabsFor, type SettingsTabId } from "@/lib/settings-tabs";
import { cn } from "@/lib/utils";

/**
 * The school's settings, one section at a time. A section loads its data the first time it is opened, so the
 * page no longer fires every request at once, and it stays mounted afterwards so a half-finished edit survives
 * a trip to another tab. Links such as /settings#notifications open the right section.
 */
export function SchoolSettingsWorkspace({ school }: { school: SchoolDetails & { logo?: string | null } }) {
  const { activeRole } = useSchoolRole();
  const tabs = useMemo(() => settingsTabsFor(activeRole), [activeRole]);
  const [selected, setSelected] = useState<SettingsTabId>(() => settingsTabFromHash(window.location.hash, tabs));
  const [visited, setVisited] = useState<ReadonlySet<SettingsTabId>>(() => new Set([selected]));
  // The role can change under the page; never sit on a section the new role does not have.
  const active = tabs.some((tab) => tab.id === selected) ? selected : tabs[0]!.id;

  const select = useCallback((id: SettingsTabId, updateUrl = true) => {
    setSelected(id);
    setVisited((current) => (current.has(id) ? current : new Set(current).add(id)));
    if (updateUrl) window.history.replaceState(window.history.state, "", `#${id}`);
  }, []);

  useEffect(() => {
    const onHashChange = () => select(settingsTabFromHash(window.location.hash, tabs), false);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [select, tabs]);

  const mounted = (id: SettingsTabId) => id === active || visited.has(id);
  const panel = (id: SettingsTabId) => ({ id: `settings-panel-${id}`, role: "tabpanel" as const, "aria-labelledby": `settings-tab-${id}`, hidden: active !== id });

  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label="School settings"
        className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl border border-border/80 bg-card p-1.5"
        onKeyDown={(event) => {
          const next = nextTabIndex(event.key, tabs.findIndex((tab) => tab.id === active), tabs.length);
          if (next === null) return;
          event.preventDefault();
          select(tabs[next]!.id);
          document.getElementById(`settings-tab-${tabs[next]!.id}`)?.focus();
        }}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`settings-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={active === tab.id}
            aria-controls={`settings-panel-${tab.id}`}
            tabIndex={active === tab.id ? 0 : -1}
            onClick={() => select(tab.id)}
            className={cn("shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition", active === tab.id ? "bg-primary text-primary-foreground shadow-md" : "text-muted-foreground hover:bg-muted")}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {mounted("profile") && (
        <div {...panel("profile")} className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6">
          <SchoolLogoUploader logo={school.logo} />
          <SchoolSettingsForm school={school} />
        </div>
      )}
      {mounted("notifications") && (
        <div {...panel("notifications")} className="space-y-4">
          <DeliveryPreferencesSection />
          <SchoolDeliveryControlsSection />
        </div>
      )}
      {mounted("history") && (
        <div {...panel("history")}>
          <DeliveryHistorySection />
        </div>
      )}
      {mounted("devices") && tabs.some((tab) => tab.id === "devices") && (
        <div {...panel("devices")}>
          <SyncDevicesPanel scope="school" />
        </div>
      )}
    </div>
  );
}
