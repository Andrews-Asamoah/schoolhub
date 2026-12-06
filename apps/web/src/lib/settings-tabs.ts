export type SettingsTabId = "profile" | "notifications" | "history" | "devices";

export interface SettingsTab {
  id: SettingsTabId;
  label: string;
}

/** Owners and admins manage the school's own delivery, SMS account and devices; everyone else sees their own. */
export const canManageSchoolSettings = (role: string | null | undefined) => role === "owner" || role === "admin";

/** The sections a role sees, so a section nobody can use is never offered (or loaded). */
export function settingsTabsFor(role: string | null | undefined): SettingsTab[] {
  const admin = canManageSchoolSettings(role);
  return [
    { id: "profile", label: "School profile" },
    { id: "notifications", label: admin ? "Notifications & SMS" : "My notifications" },
    { id: "history", label: admin ? "Delivery history" : "My deliveries" },
    ...(admin ? [{ id: "devices" as const, label: "Desktop devices" }] : []),
  ];
}

/** The tab a link such as /settings#notifications points at, or the first tab when it names none. */
export function settingsTabFromHash(hash: string, tabs: readonly SettingsTab[]): SettingsTabId {
  const wanted = hash.replace(/^#/, "");
  return tabs.find((tab) => tab.id === wanted)?.id ?? tabs[0]!.id;
}
