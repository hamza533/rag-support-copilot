"use client";

/**
 * The admin frame from the Stitch design: white sidebar (logo, nav, demo usage, docs link,
 * system status), top bar (search, user menu), demo banner and the content container.
 * Layout lives here and in nav.tsx / page-header.tsx; colors, radius and fonts come from the
 * tokens in src/app/globals.css.
 */
import { BookOpen, LogOut, Menu, Search, Send, ShieldAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useAuth } from "@/lib/auth";
import { API_URL, APP_NAME, APP_VERSION } from "@/lib/config";
import { formatInt } from "@/lib/format";
import { cn } from "@/lib/utils";

import { Nav } from "./nav";
import { ShellProvider, useShell } from "./shell-context";

function Brand() {
  const { readOnly } = useAuth();
  return (
    <div className="flex items-center gap-3 px-4">
      <span className="bg-primary text-primary-foreground flex size-9 shrink-0 items-center justify-center rounded-lg shadow-sm">
        <Send className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 leading-tight">
        <div className="flex items-center gap-1.5">
          <span className="font-heading truncate text-sm font-bold">{APP_NAME}</span>
          <span className="text-muted-foreground text-[10px] font-medium">{APP_VERSION}</span>
        </div>
        {readOnly && (
          <span className="bg-warning/15 text-warning mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold">
            Demo mode
          </span>
        )}
      </div>
    </div>
  );
}

type Readiness = "checking" | "ok" | "degraded";

/** Polls the API's readiness endpoint (database reachable and migrated). */
function useReadiness(): Readiness {
  const [state, setState] = useState<Readiness>("checking");
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const r = await fetch(`${API_URL}/ready`, {
          cache: "no-store",
          signal: AbortSignal.timeout(10_000),
        });
        if (!cancelled) setState(r.ok ? "ok" : "degraded");
      } catch {
        if (!cancelled) setState("degraded");
      }
    };
    void check();
    const t = setInterval(() => !document.hidden && void check(), 30_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);
  return state;
}

function SidebarFooter() {
  const { readOnly } = useAuth();
  const { settings } = useShell();
  const readiness = useReadiness();
  const used = settings?.demo_answers_used ?? 0;
  const limit = settings?.demo_daily_answers ?? 0;

  return (
    <div className="mt-auto flex flex-col gap-4 px-4">
      {readOnly && settings && limit > 0 && (
        <div className="bg-muted/60 flex flex-col gap-2 rounded-lg p-3" data-testid="demo-usage">
          <div className="flex items-center justify-between text-xs">
            <span className="font-heading font-medium">Daily answers</span>
            <span className="text-muted-foreground tabular-nums">
              {formatInt(used)}/{formatInt(limit)}
            </span>
          </div>
          <Progress
            value={Math.min(100, (used / limit) * 100)}
            className="h-1.5"
            aria-label="Daily answers used"
          />
        </div>
      )}
      {!readOnly && (
        <a
          href={`${API_URL}/docs`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sidebar-foreground hover:text-foreground flex items-center gap-2 text-sm"
        >
          <BookOpen className="size-4" aria-hidden />
          Documentation
        </a>
      )}
      <div className="flex items-center gap-2 text-xs" role="status" data-testid="system-status">
        <span
          className={cn(
            "size-2 rounded-full",
            readiness === "ok"
              ? "bg-success"
              : readiness === "degraded"
                ? "bg-destructive"
                : "bg-muted-foreground",
          )}
          aria-hidden
        />
        <span className="text-muted-foreground">
          {readiness === "ok"
            ? "All systems operational"
            : readiness === "degraded"
              ? "Degraded"
              : "Checking status…"}
        </span>
      </div>
    </div>
  );
}

export function DemoBanner() {
  return (
    <div
      role="status"
      data-testid="demo-banner"
      className="bg-warning/15 text-warning flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium"
    >
      <ShieldAlert className="size-4" aria-hidden />
      Public demo: changes are disabled
    </div>
  );
}

function UserMenu() {
  const { me, signOut } = useAuth();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-10 gap-2 rounded-full px-1.5 sm:pr-3"
          data-testid="user-menu"
        >
          <span className="bg-secondary text-secondary-foreground font-heading flex size-8 items-center justify-center rounded-full text-sm font-semibold uppercase">
            {me.user.email.slice(0, 1)}
          </span>
          <span className="hidden flex-col items-start leading-tight sm:flex">
            <span className="max-w-44 truncate text-sm font-medium">{me.user.email}</span>
            <span className="text-muted-foreground text-xs capitalize">{me.user.role}</span>
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <div className="truncate text-sm font-medium">{me.user.email}</div>
          <div className="text-muted-foreground text-xs capitalize">{me.user.role}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()} data-testid="sign-out">
          <LogOut className="size-4" aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SearchBox() {
  const { query, setQuery } = useShell();
  return (
    <div className="relative w-full max-w-md">
      <Search
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
        aria-hidden
      />
      <Input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search conversations or sources"
        aria-label="Filter the rows on this page"
        className="bg-muted/60 h-9 border-transparent pl-9 shadow-none"
      />
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { me, isAdmin, readOnly } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-dvh flex-col">
      {readOnly && <DemoBanner />}
      <div className="flex flex-1">
        <aside className="bg-sidebar border-sidebar-border sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-8 border-r py-5 md:flex">
          <Brand />
          <div className="px-3">
            <Nav isAdmin={isAdmin} />
          </div>
          <SidebarFooter />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="bg-background/85 sticky top-0 z-30 flex h-16 items-center gap-3 border-b px-4 backdrop-blur sm:px-6 lg:px-8">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="md:hidden"
                  aria-label="Open navigation"
                >
                  <Menu className="size-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="bg-sidebar w-72 gap-8 p-0 py-5">
                <SheetHeader className="p-0">
                  <SheetTitle className="sr-only">Navigation</SheetTitle>
                  <SheetDescription className="sr-only">Admin sections</SheetDescription>
                  <Brand />
                </SheetHeader>
                <div className="px-3">
                  <Nav isAdmin={isAdmin} onNavigate={() => setMobileOpen(false)} />
                </div>
                <div className="flex flex-1 flex-col pb-2">
                  <SidebarFooter />
                </div>
              </SheetContent>
            </Sheet>
            <div className="flex min-w-0 flex-1 items-center gap-4">
              <SearchBox />
              <span
                className="text-muted-foreground hidden truncate text-sm lg:inline"
                title="Product supported by the bot"
              >
                {me.product_name}
              </span>
            </div>
            <UserMenu />
          </header>
          <main
            id="main"
            className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
          >
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <ShellProvider>
      <Shell>{children}</Shell>
    </ShellProvider>
  );
}
