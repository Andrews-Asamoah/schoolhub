import { useCallback, useSyncExternalStore } from "react";
import { localPreferences } from "@/lib/browser-storage";
import { canRoleAccessPage } from "@/lib/school-navigation";

const MAX_PINNED = 5;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** This browser's pinned pages for one role, filtered by what the role may open now. */
export function usePinnedPages(role: string | null | undefined) {
  const key = `schoolhub-pinned-pages:${role ?? ""}`;
  const saved = useSyncExternalStore(subscribe, () => localPreferences.getItem(key) ?? "", () => "");
  const pinned = saved.split(",").filter((id) => id && canRoleAccessPage(role, id));
  const toggle = useCallback((id: string) => {
    const current = (localPreferences.getItem(key) ?? "").split(",").filter(Boolean);
    const next = current.includes(id)
      ? current.filter((entry) => entry !== id)
      : [...current, id].slice(-MAX_PINNED);
    localPreferences.setItem(key, next.join(","));
    listeners.forEach((listener) => listener());
  }, [key]);
  return { pinned, toggle };
}
