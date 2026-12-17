import AsyncStorage from "@react-native-async-storage/async-storage";
import { secureBox } from "./secure-box";

/**
 * Unsaved teacher work (register marks and score sheets), kept so that leaving a
 * screen or the app being killed does not lose it. Same rules as the offline
 * register queue: encrypted at rest, ids and values only (no names), wiped on
 * sign-out, session expiry and role change (`wipeQueryCache`), expires after 14
 * days and holds at most 40 drafts (oldest dropped first).
 */
export const DRAFTS_KEY = "schoolhub:drafts";
const box = secureBox(DRAFTS_KEY, "schoolhub.drafts-key");
const MAX_DRAFTS = 40;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

type Stored = Record<string, { at: number; value: unknown }>;

// Serialised so that quick successive edits cannot overwrite each other.
let chain: Promise<unknown> = Promise.resolve();
function locked<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task, task);
  chain = run.catch(() => undefined);
  return run;
}

async function load(): Promise<Stored> {
  const text = await box.read();
  if (!text) return {};
  const all = JSON.parse(text) as Stored;
  const cutoff = Date.now() - MAX_AGE_MS;
  return Object.fromEntries(
    Object.entries(all).filter(([, draft]) => draft.at >= cutoff),
  );
}

async function store(drafts: Stored) {
  const newest = Object.entries(drafts)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX_DRAFTS);
  if (!newest.length) {
    await AsyncStorage.removeItem(DRAFTS_KEY);
    return;
  }
  await box.write(JSON.stringify(Object.fromEntries(newest)));
}

export const draftKey = (subdomain: string, ...parts: string[]) =>
  [subdomain, ...parts].join("|");

export function readDraft<T>(key: string): Promise<T | null> {
  return locked(async () => ((await load())[key]?.value as T) ?? null);
}

/** `null` removes the draft. */
export function writeDraft(key: string, value: unknown): Promise<void> {
  return locked(async () => {
    const drafts = await load();
    if (value === null) delete drafts[key];
    else drafts[key] = { at: Date.now(), value };
    await store(drafts);
  });
}

export function draftCount(subdomain: string): Promise<number> {
  return locked(
    async () =>
      Object.keys(await load()).filter((key) => key.startsWith(`${subdomain}|`))
        .length,
  );
}

export function clearDrafts(): Promise<void> {
  return locked(() => box.clear());
}
