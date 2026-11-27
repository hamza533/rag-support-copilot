"use client";

import { Loader2 } from "lucide-react";

import { AppShell } from "@/components/shell/app-shell";
import { ErrorAlert } from "@/components/states";
import { AuthProvider } from "@/lib/auth";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider
      fallback={({ loading, error, retry }) => (
        <div className="flex min-h-dvh items-center justify-center p-6">
          {loading || !error ? (
            <div className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Loading…
            </div>
          ) : (
            <div className="w-full max-w-md">
              <ErrorAlert message={error} onRetry={retry} />
            </div>
          )}
        </div>
      )}
    >
      <AppShell>{children}</AppShell>
    </AuthProvider>
  );
}
