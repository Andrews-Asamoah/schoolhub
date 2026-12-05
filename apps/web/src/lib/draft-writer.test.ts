import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDraftWriter } from "./draft-writer";

function fakeStorage() {
  const data = new Map<string, string>();
  return { data, setItem: vi.fn((k: string, v: string) => void data.set(k, v)), removeItem: vi.fn((k: string) => void data.delete(k)) };
}

describe("createDraftWriter", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("writes once after typing pauses, not on every change", () => {
    const storage = fakeStorage();
    const writer = createDraftWriter(storage, 300, () => 1);
    writer.schedule("k", { a: 1 });
    writer.schedule("k", { a: 12 });
    writer.schedule("k", { a: 123 });
    expect(storage.setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.data.get("k")!)).toEqual({ at: 1, value: { a: 123 } });
  });
  it("writes what is waiting when flushed", () => {
    const storage = fakeStorage();
    const writer = createDraftWriter(storage);
    writer.schedule("k", { a: 1 });
    writer.flush();
    expect(storage.data.has("k")).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });
  it("removes an emptied draft straight away", () => {
    const storage = fakeStorage();
    const writer = createDraftWriter(storage);
    writer.schedule("k", { a: 1 });
    writer.flush();
    writer.schedule("k", {});
    expect(storage.data.has("k")).toBe(false);
  });
  it("saves the previous sheet's draft before taking another sheet's", () => {
    const storage = fakeStorage();
    const writer = createDraftWriter(storage);
    writer.schedule("one", { a: 1 });
    writer.schedule("two", { b: 2 });
    expect(storage.data.has("one")).toBe(true);
    expect(storage.data.has("two")).toBe(false);
    vi.advanceTimersByTime(300);
    expect(storage.data.has("two")).toBe(true);
  });
  it("carries on when storage refuses the write", () => {
    const writer = createDraftWriter({ setItem: () => { throw new Error("quota"); }, removeItem: () => {} });
    writer.schedule("k", { a: 1 });
    expect(() => writer.flush()).not.toThrow();
  });
});
