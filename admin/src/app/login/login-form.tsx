"use client";

import { AlertCircle, Clock, Loader2, Send, Sparkles } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, authApi, errorMessage } from "@/lib/api";
import { safeNext } from "@/lib/auth";
import { APP_NAME } from "@/lib/config";

type LoginError = { kind: "credentials" | "rate_limited" | "other"; message: string };

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<LoginError | null>(null);
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    authApi
      .demoAvailable()
      .then((r) => setDemo(r.available))
      .catch(() => setDemo(false));
  }, []);

  async function exploreDemo() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await authApi.demoLogin();
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError({
        kind: err instanceof ApiError && err.status === 429 ? "rate_limited" : "other",
        message: errorMessage(err),
      });
      setBusy(false);
    }
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await authApi.login(email.trim(), password);
      router.replace(next);
      router.refresh();
    } catch (err) {
      setPassword("");
      if (err instanceof ApiError && err.status === 401) {
        setError({ kind: "credentials", message: err.message });
      } else if (err instanceof ApiError && err.status === 429) {
        setError({ kind: "rate_limited", message: err.message });
      } else if (err instanceof ApiError && err.status === 422) {
        setError({
          kind: "credentials",
          message: "Enter a valid email address and your password.",
        });
      } else {
        setError({ kind: "other", message: errorMessage(err) });
      }
      setBusy(false);
    }
  }

  return (
    <Card className="shadow-card w-full max-w-sm rounded-xl">
      <CardHeader className="items-center gap-3 text-center">
        <span className="bg-primary text-primary-foreground mx-auto flex size-11 items-center justify-center rounded-xl shadow-sm">
          <Send className="size-5" aria-hidden />
        </span>
        <div>
          <CardTitle className="font-heading text-xl">Sign in to {APP_NAME}</CardTitle>
          <CardDescription>Admin console for your support bot</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        {demo && (
          <div className="mb-5 flex flex-col gap-2">
            <Button
              type="button"
              className="w-full"
              disabled={busy}
              onClick={exploreDemo}
              data-testid="demo-login"
            >
              <Sparkles className="size-4" aria-hidden />
              Explore the demo dashboard
            </Button>
            <p className="text-muted-foreground text-center text-xs">
              Read-only, no account needed. Customer contact details are hidden.{" "}
              <a
                href="/demo"
                className="text-primary font-medium underline-offset-2 hover:underline"
              >
                Or try the chat on the demo store
              </a>
            </p>
            <div className="text-muted-foreground mt-3 flex items-center gap-3 text-xs">
              <span className="bg-border h-px flex-1" />
              or sign in
              <span className="bg-border h-px flex-1" />
            </div>
          </div>
        )}
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {error && (
            <Alert
              variant={error.kind === "rate_limited" ? "default" : "destructive"}
              data-testid="login-error"
            >
              {error.kind === "rate_limited" ? (
                <Clock className="size-4" aria-hidden />
              ) : (
                <AlertCircle className="size-4" aria-hidden />
              )}
              <AlertTitle>
                {error.kind === "credentials"
                  ? "Couldn't sign you in"
                  : error.kind === "rate_limited"
                    ? "Too many attempts"
                    : "Something went wrong"}
              </AlertTitle>
              <AlertDescription>{error.message}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              required
              autoFocus={!demo}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy} className="mt-2">
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {busy ? "Signing in…" : "Sign in"}
          </Button>
          {!demo && (
            <p className="text-muted-foreground text-center text-xs">
              Accounts are created by an admin (first admin: <code>make create-admin</code>).
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
