"use client";

import { useCallback, useEffect, useState } from "react";

interface FetchState<T> {
  data: T | null;
  error: string | null;
  completedKey: string;
}

/**
 * React 19-safe JSON fetch hook that derives loading from request key matching
 * instead of calling setState synchronously inside useEffect.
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
    const controller = new AbortController();

    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const json = (await res.json()) as T;
        if (controller.signal.aborted) return;
        if (!res.ok || !json.ok) {
          setState({
            data: json,
            error: json.error || fallbackError,
            completedKey: requestKey,
          });
          return;
        }
        setState({ data: json, error: null, completedKey: requestKey });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setState((prev) => ({
          data: prev.data,
          error: fallbackError,
          completedKey: requestKey,
        }));
      });

    return () => controller.abort();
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
