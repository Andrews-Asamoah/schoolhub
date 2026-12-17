import {
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
} from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Unsaved teacher work (register marks and score sheets), kept so that leaving a
 * screen or the app being killed does not lose it. Same rules as the offline
 * register queue: encrypted at rest, ids and values only (no names), wiped on
 * sign-out, session expiry and role change (`wipeQueryCache`), expires after 14
 * days and holds at most 40 drafts (oldest dropped first).
 */
export const DRAFTS_KEY = "schoolhub:drafts";
const SECRET_KEY = "schoolhub.drafts-key";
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
  const raw = await AsyncStorage.getItem(DRAFTS_KEY);
  if (!raw) return {};
  const secret = await SecureStore.getItemAsync(SECRET_KEY);
  if (!secret) return {};
  const key = await AESEncryptionKey.import(secret, "base64");
  const bytes = await aesDecryptAsync(AESSealedData.fromCombined(raw), key);
  const all = JSON.parse(new TextDecoder().decode(bytes)) as Stored;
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
  const secret = await SecureStore.getItemAsync(SECRET_KEY);
  const key = secret
    ? await AESEncryptionKey.import(secret, "base64")
    : await AESEncryptionKey.generate(AESKeySize.AES256);
  if (!secret)
    await SecureStore.setItemAsync(SECRET_KEY, await key.encoded("base64"));
  const sealed = await aesEncryptAsync(
    new TextEncoder().encode(JSON.stringify(Object.fromEntries(newest))),
    key,
  );
  await AsyncStorage.setItem(DRAFTS_KEY, await sealed.combined("base64"));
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
  return locked(async () => {
    await Promise.allSettled([
      AsyncStorage.removeItem(DRAFTS_KEY),
      SecureStore.deleteItemAsync(SECRET_KEY),
    ]);
  });
}
