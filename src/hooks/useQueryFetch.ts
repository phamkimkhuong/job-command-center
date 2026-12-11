"use client";

import { useCallback, useEffect, useState } from "react";

interface FetchState<T> {
  data: T | null;
  error: string | null;
  completedKey: string;
}

/**
 * React 19-safe JSON fetch hook using a cancellation boolean rather than
 * AbortController.abort() in effect cleanup, avoiding Next.js 16 dev StrictMode
 * unhandled AbortError warnings while still discarding stale responses.
 */
export function useQueryFetch<T extends { ok: boolean; error?: string }>(
  url: string,
  fallbackError: string
) {
  const [reloadNonce, setReloadNonce] = useState(0);
  const requestKey = `${url}::${reloadNonce}`;
  const [state, setState] = useState<FetchState<T>>({
    data: null,
    error: null,
    completedKey: "",
  });

  useEffect(() => {
    let cancelled = false;

    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json()) as T;
        if (cancelled) return;
        if (!res.ok || !json.ok) {
          setState({
            data: json,
            error: json.error || `${fallbackError} (HTTP ${res.status})`,
            completedKey: requestKey,
          });
          return;
        }
        setState({ data: json, error: null, completedKey: requestKey });
      })
      .catch(() => {
        if (cancelled) return;
        setState((prev) => ({
          data: prev.data,
          error: fallbackError,
          completedKey: requestKey,
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [url, reloadNonce, requestKey, fallbackError]);

  const reload = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  const setData = useCallback((updater: (prev: T | null) => T | null) => {
    setState((prev) => ({
      ...prev,
      data: updater(prev.data),
    }));
  }, []);

  return {
    data: state.data,
    error: state.error,
    loading: state.completedKey !== requestKey,
    reload,
    setData,
  };
}
