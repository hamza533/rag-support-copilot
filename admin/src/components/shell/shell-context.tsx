"use client";

/**
 * Shell-wide state: the top-bar search query (pages filter their current rows with it) and
 * the environment-managed settings from GET /api/admin/settings (loaded once per page load).
 */
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { useAuth } from "@/lib/auth";
import type { Settings } from "@/lib/types";
import { useResource } from "@/lib/use-resource";

interface ShellValue {
  query: string;
  setQuery: (q: string) => void;
  /** null while loading or if the endpoint is unavailable. */
  settings: Settings | null;
  settingsError: string | null;
  reloadSettings: () => Promise<void>;
}

const ShellContext = createContext<ShellValue | null>(null);

export function ShellProvider({ children }: { children: ReactNode }) {
  const { api } = useAuth();
  const [query, setQuery] = useState("");
  const pathname = usePathname();
  useEffect(() => setQuery(""), [pathname]); // the filter applies to the current page only
  const { data, error, reload } = useResource("settings", (signal) => api.settings(signal), {
    intervalMs: 60_000,
  });
  const value = useMemo<ShellValue>(
    () => ({
      query,
      setQuery,
      settings: data ?? null,
      settingsError: error,
      reloadSettings: reload,
    }),
    [query, data, error, reload],
  );
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell(): ShellValue {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell must be used inside <ShellProvider>");
  return ctx;
}

/** Case-insensitive match of the top-bar query against any of the given fields. */
export function matchesQuery(query: string, ...fields: (string | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => f?.toLowerCase().includes(q));
}
