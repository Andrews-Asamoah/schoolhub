import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { clearDrafts, draftCount, readDraft, writeDraft } from "@/lib/drafts";

// Reversible stand-in: the real cipher is native.
jest.mock("expo-crypto", () => {
  const key = { encoded: async () => "secret" };
  return {
    AESKeySize: { AES256: 256 },
    AESEncryptionKey: { generate: async () => key, import: async () => key },
    AESSealedData: { fromCombined: (text: string) => text },
    aesEncryptAsync: async (bytes: Uint8Array) => ({
      combined: async () => Buffer.from(bytes).toString("base64"),
    }),
    aesDecryptAsync: async (text: string) =>
      new Uint8Array(Buffer.from(text, "base64")),
  };
});

const values = new Map<string, string>();
beforeEach(() => {
  values.clear();
  for (const [store, get, set, remove] of [
    [AsyncStorage, "getItem", "setItem", "removeItem"],
    [SecureStore, "getItemAsync", "setItemAsync", "deleteItemAsync"],
  ] as const) {
    const mock = store as unknown as Record<string, jest.Mock>;
    mock[get]!.mockImplementation(async (k: string) => values.get(k) ?? null);
    mock[set]!.mockImplementation(async (k: string, v: string) => {
      values.set(k, v);
    });
    mock[remove]!.mockImplementation(async (k: string) => {
      values.delete(k);
    });
  }
});

test("drafts round-trip, are counted per school and can be removed", async () => {
  await writeDraft("school|register|c|2026-01-05", { p: "ABSENT" });
  await writeDraft("other|register|c|2026-01-05", { p: "LATE" });
  expect(await readDraft("school|register|c|2026-01-05")).toEqual({
    p: "ABSENT",
  });
  expect(await draftCount("school")).toBe(1);
  await writeDraft("school|register|c|2026-01-05", null);
  expect(await readDraft("school|register|c|2026-01-05")).toBeNull();
  await clearDrafts();
  expect(await draftCount("other")).toBe(0);
});

test("drafts older than two weeks are ignored", async () => {
  const now = jest.spyOn(Date, "now").mockReturnValue(0);
  await writeDraft("school|a", { p: 1 });
  now.mockReturnValue(15 * 24 * 60 * 60 * 1000);
  expect(await readDraft("school|a")).toBeNull();
  now.mockRestore();
});
