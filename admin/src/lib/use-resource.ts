"use client";

/**
 * Load data from the API, optionally polling with setInterval (no data-fetching library).
 *
 *   const { data, error, loading, reload } = useResource(
 *     `jobs:${status}`,                       // re-fetches when the key changes
 *     (signal) => api.jobs({ status }, signal),
 *     { intervalMs: 2000, while: (jobs) => jobs.some(isActive) },
 *   );
 *
 * Polling pauses while the tab is hidden, never overlaps requests and ignores stale responses.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { errorMessage } from "./api";
import { useAuth } from "./auth";

interface PollOptions<T> {
  intervalMs: number;
  /** Poll only while this returns true for the latest data (default: always). */
  while?: (data: T) => boolean;
}

export interface Resource<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
}

export function useResource<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  poll?: PollOptions<T>,
): Resource<T> {
  const { handleError } = useAuth();
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadRef = useRef(load);
  loadRef.current = load;
  const whileRef = useRef(poll?.while);
  whileRef.current = poll?.while;
  const dataRef = useRef<T | undefined>(undefined);
  const seq = useRef(0);
  const inFlight = useRef<AbortController | null>(null);

  const run = useCallback(
    async (background: boolean) => {
      if (background && inFlight.current) return; // don't stack polls
      inFlight.current?.abort();
      const ctrl = new AbortController();
      inFlight.current = ctrl;
      const id = ++seq.current;
      if (!background) setLoading(true);
      try {
        const result = await loadRef.current(ctrl.signal);
        if (id !== seq.current) return;
        dataRef.current = result;
        setData(result);
        setError(null);
      } catch (err) {
        if (ctrl.signal.aborted || id !== seq.current) return;
        handleError(err);
        setError(errorMessage(err));
      } finally {
        if (inFlight.current === ctrl) inFlight.current = null;
        if (id === seq.current) setLoading(false);
      }
    },
    [handleError],
  );

  useEffect(() => {
    void run(false);
    return () => {
      inFlight.current?.abort();
      inFlight.current = null;
    };
  }, [key, run]);

  const intervalMs = poll?.intervalMs;
  useEffect(() => {
    if (!intervalMs) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      const current = dataRef.current;
      const cond = whileRef.current;
      if (cond && (current === undefined || !cond(current))) return;
      void run(true);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [key, intervalMs, run]);

  const reload = useCallback(() => run(true), [run]);
  return { data, error, loading, reload };
}
