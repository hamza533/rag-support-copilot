"use client";

/**
 * Session state for the admin pages: the signed-in user, the CSRF token (kept only in React
 * state, re-fetched from /api/auth/me on every page load) and demo mode.
 */
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ApiError, authApi, createAdminApi, errorMessage, type AdminApi } from "./api";
import type { Me } from "./types";

type AuthStatus =
  { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; me: Me };

interface AuthValue {
  me: Me;
  api: AdminApi;
  isAdmin: boolean;
  /** True in the public demo: mutation buttons are disabled (the API refuses them anyway). */
  readOnly: boolean;
  signOut: () => Promise<void>;
  /** Call with any API error; a 401 sends the user to the sign-in page. */
  handleError: (err: unknown) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function loginPath(next: string | null | undefined): string {
  return next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login";
}

/** Only same-site relative paths are accepted as a post-login redirect (no open redirects). */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (next.startsWith("/login")) return "/";
  return next;
}

export function AuthProvider({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: (state: { loading: boolean; error?: string; retry: () => void }) => ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const [status, setStatus] = useState<AuthStatus>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  const toLogin = useCallback(() => {
    router.replace(loginPath(pathRef.current));
  }, [router]);

  useEffect(() => {
    const ctrl = new AbortController();
    authApi
      .me(ctrl.signal)
      .then((me) => setStatus({ kind: "ready", me }))
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          toLogin();
          return;
        }
        setStatus({ kind: "error", message: errorMessage(err) });
      });
    return () => ctrl.abort();
  }, [attempt, toLogin]);

  const me = status.kind === "ready" ? status.me : null;
  const csrf = me?.csrf_token ?? null;
  const api = useMemo(() => createAdminApi(csrf), [csrf]);

  const handleError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) toLogin();
    },
    [toLogin],
  );

  const signOut = useCallback(async () => {
    try {
      if (csrf) await authApi.logout(csrf);
    } catch {
      /* the session may already be gone; sign out locally anyway */
    }
    router.replace("/login");
    router.refresh();
  }, [csrf, router]);

  const value = useMemo<AuthValue | null>(
    () =>
      me
        ? {
            me,
            api,
            isAdmin: me.user.role === "admin",
            readOnly: me.demo_mode,
            signOut,
            handleError,
          }
        : null,
    [me, api, signOut, handleError],
  );

  if (!value) {
    return (
      <>
        {fallback({
          loading: status.kind === "loading",
          error: status.kind === "error" ? status.message : undefined,
          retry: () => {
            setStatus({ kind: "loading" });
            setAttempt((n) => n + 1);
          },
        })}
      </>
    );
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
