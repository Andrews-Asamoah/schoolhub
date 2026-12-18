import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Drives pull-to-refresh so the spinner only shows for a pull, not for the
 * background refetches that run on reconnect or returning to the app.
 */
export function usePullRefresh(refetch: () => unknown) {
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(refetch);
  useEffect(() => {
    latest.current = refetch;
  });
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.resolve(latest.current())
      .catch(() => undefined)
      .finally(() => setRefreshing(false));
  }, []);
  return { refreshing, onRefresh };
}
