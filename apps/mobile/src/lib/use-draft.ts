import { useCallback, useEffect, useState } from "react";
import { readDraft, writeDraft } from "./drafts";

type State<T> = {
  key: string;
  value: T;
  /** The user has changed `value` since it was loaded. */
  touched: boolean;
  restored: boolean;
};

/**
 * `useState` for unsaved work that survives leaving the screen. `empty` and
 * `isEmpty` must be stable (module-level) values. Storage failures are ignored:
 * the draft then lives in memory only, which is no worse than before.
 */
export function useDraft<T>(
  key: string,
  empty: T,
  isEmpty: (value: T) => boolean,
) {
  const fresh = (): State<T> => ({
    key,
    value: empty,
    touched: false,
    restored: false,
  });
  const [state, setState] = useState(fresh);
  // Reset while rendering so one record's marks never flash under another.
  if (state.key !== key) setState(fresh());

  useEffect(() => {
    let active = true;
    void readDraft<T>(key)
      .then((stored) => {
        if (!active || stored === null) return;
        setState((current) =>
          current.key !== key || current.touched
            ? current
            : { key, value: stored, touched: false, restored: true },
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [key]);

  useEffect(() => {
    if (!state.touched) return;
    void writeDraft(state.key, isEmpty(state.value) ? null : state.value).catch(
      () => undefined,
    );
  }, [state, isEmpty]);

  const setValue = useCallback(
    (next: T | ((previous: T) => T)) =>
      setState((current) => ({
        ...current,
        touched: true,
        value:
          typeof next === "function"
            ? (next as (previous: T) => T)(current.value)
            : next,
      })),
    [],
  );
  // Writes directly, so it still works if the screen closed during a save.
  const discard = useCallback(() => {
    setState((current) =>
      current.key === key
        ? { key, value: empty, touched: false, restored: false }
        : current,
    );
    void writeDraft(key, null).catch(() => undefined);
  }, [key, empty]);

  return {
    value: state.key === key ? state.value : empty,
    setValue,
    discard,
    restored: state.key === key && state.restored,
  };
}
