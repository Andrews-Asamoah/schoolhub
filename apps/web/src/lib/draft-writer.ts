/**
 * Writes a mark draft to storage after typing pauses, instead of on every keystroke. Whatever is
 * waiting is written at once when `flush` is called (leaving the page, switching sheet), and an
 * emptied draft is removed immediately so a cleared sheet never comes back.
 */
export function createDraftWriter(
  storage: { setItem(key: string, value: string): void; removeItem(key: string): void },
  delay = 300,
  now: () => number = Date.now,
) {
  let pending: { key: string; value: Record<string, unknown> } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush() {
    clearTimeout(timer);
    const job = pending;
    pending = null;
    if (!job) return;
    try {
      if (Object.keys(job.value).length) storage.setItem(job.key, JSON.stringify({ at: now(), value: job.value }));
      else storage.removeItem(job.key);
    } catch { /* A storage quota failure must not prevent in-memory mark entry. */ }
  }

  function schedule(key: string, value: Record<string, unknown>) {
    // A different sheet's draft still waiting is written first, so switching sheets loses nothing.
    if (pending && pending.key !== key) flush();
    pending = { key, value };
    clearTimeout(timer);
    if (Object.keys(value).length === 0) flush();
    else timer = setTimeout(flush, delay);
  }

  return { schedule, flush };
}
