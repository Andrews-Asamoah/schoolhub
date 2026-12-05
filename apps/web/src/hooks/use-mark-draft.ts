import { localPreferences } from "@/lib/browser-storage";
import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import { createDraftWriter } from "@/lib/draft-writer";
import { useBlocker } from "@tanstack/react-router";
import { useSession } from "@/lib/auth-client";
import { confirmAction } from "@/components/ui/confirm-host";

const dirtyEditors = new Set<symbol>();
export function hasUnsavedMarks() { return dirtyEditors.size > 0; }
export async function confirmLeavingDrafts(): Promise<boolean> {
  if (dirtyEditors.size === 0) return true;
  return confirmAction({
    title: "Leave with unsaved marks?",
    description: "You have unsaved marks. Your draft will remain available in this tab for 24 hours.",
    confirmLabel: "Leave",
  });
}

/** Tab-local recovery, scoped to principal, school, role, term and sheet. */
export function useMarkDraft<T>(sheetKey: string, valid: (value: unknown) => value is T) {
  const { data: session } = useSession();
  const key = "schoolhub-draft:" + JSON.stringify([session?.user.id, session?.session.activeOrganizationId,
    localPreferences.getItem("schoolhub-active-role"), sheetKey]);
  // The latest key and validator, so the setter below can keep one identity for the life of the screen.
  const keyRef = useRef(key);
  keyRef.current = key;
  const validRef = useRef(valid);
  validRef.current = valid;
  const load = (forKey: string): Record<string, T> => {
    try {
      const raw = JSON.parse(sessionStorage.getItem(forKey) ?? "null") as { at?: number; value?: Record<string, unknown> } | null;
      if (!raw || typeof raw.at !== "number" || Date.now() - raw.at > 86400000 || !raw.value ||
        !Object.values(raw.value).every(validRef.current)) return {};
      return raw.value as Record<string, T>;
    } catch { return {}; }
  };
  const [state, setState] = useState(() => ({ key, value: load(key) }));
  const value = state.key === key ? state.value : load(key);
  const setValue = useCallback((action: SetStateAction<Record<string, T>>) => {
    setState(previous => {
      const current = previous.key === keyRef.current ? previous.value : load(keyRef.current);
      return { key: keyRef.current, value: typeof action === "function" ? action(current) : action };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load only reads refs
  }, []);

  const writer = useRef<ReturnType<typeof createDraftWriter>>(null);
  writer.current ??= createDraftWriter({ setItem: (k, v) => sessionStorage.setItem(k, v), removeItem: (k) => sessionStorage.removeItem(k) });
  useEffect(() => {
    if (state.key !== key) { writer.current!.flush(); setState({ key, value: load(key) }); return; }
    writer.current!.schedule(key, state.value);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load only reads refs
  }, [key, state]);
  // Typing is saved once it pauses; leaving the page or the screen writes whatever is waiting.
  useEffect(() => {
    const flush = () => writer.current?.flush();
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []);

  const dirty = Object.keys(value).length > 0;
  const token = useRef(Symbol("mark-editor"));
  useEffect(() => {
    const id = token.current;
    if (dirty) dirtyEditors.add(id); else dirtyEditors.delete(id);
    return () => { dirtyEditors.delete(id); };
  }, [dirty]);
  useBlocker({ disabled: !dirty, enableBeforeUnload: dirty, shouldBlockFn: async () => !(await confirmLeavingDrafts()) });
  return [value, setValue] as const;
}
