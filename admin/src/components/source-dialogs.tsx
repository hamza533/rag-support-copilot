"use client";

import { Globe, Loader2, ShieldCheck, Upload, UploadCloud } from "lucide-react";
import {
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { ActionButton } from "@/components/action-button";
import { useShell } from "@/components/shell/shell-context";
import { IconChip } from "@/components/status";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { runAction } from "@/lib/actions";
import { useAuth } from "@/lib/auth";
import { formatInt } from "@/lib/format";
import { cn } from "@/lib/utils";

const DEFAULT_MAX_UPLOAD_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB) || 20;
const ACCEPT =
  ".pdf,.docx,.md,.markdown,.txt,application/pdf,text/markdown,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const ALLOWED_EXT = /\.(pdf|docx|md|markdown|txt)$/i;
const PAGE_LIMITS = [25, 50, 100, 200];

function useMaxUploadMb(): number {
  return useShell().settings?.max_upload_mb || DEFAULT_MAX_UPLOAD_MB;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function validateFile(f: File, maxMb: number): string | null {
  if (!ALLOWED_EXT.test(f.name)) return "Supported files: PDF, DOCX, Markdown (.md) and TXT.";
  if (f.size > maxMb * 1024 * 1024) return `The file is larger than ${maxMb} MB.`;
  if (f.size === 0) return "The file is empty.";
  return null;
}

// ------------------------------------------------------------------ Add URL

/** A read-only row styled like a toggle that is on: the crawler always does this. */
function FixedToggle({ label, hint }: { label: string; hint: string }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
      <div className="min-w-0">
        <div className="font-heading text-sm font-medium">{label}</div>
        <div className="text-muted-foreground text-xs">{hint}</div>
      </div>
      <span
        role="switch"
        aria-checked="true"
        aria-disabled="true"
        aria-label={`${label} (always on)`}
        className="bg-primary/70 relative inline-flex h-5 w-9 shrink-0 cursor-not-allowed items-center rounded-full"
      >
        <span className="absolute right-0.5 size-4 rounded-full bg-white shadow-sm" />
      </span>
    </div>
  );
}

export function AddUrlDialog({
  onAdded,
  open: openProp,
  onOpenChange,
  trigger,
}: {
  onAdded?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Rendered as the dialog trigger; omit when the dialog is controlled from elsewhere. */
  trigger?: ReactNode;
}) {
  const { api } = useAuth();
  const { settings } = useShell();
  const maxPagesAllowed = settings?.crawl_max_pages ?? 200;
  const limits = PAGE_LIMITS.filter((n) => n <= maxPagesAllowed);
  if (!limits.length) limits.push(maxPagesAllowed);
  const defaultLimit = limits.includes(100) ? 100 : limits[limits.length - 1]!;

  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (o: boolean) => {
    setOpenState(o);
    onOpenChange?.(o);
  };
  const [url, setUrl] = useState("");
  const [pages, setPages] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const limit = pages ?? defaultLimit;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
    } catch {
      setError(
        "Enter a full URL, for example https://docs.example.com/ or https://example.com/sitemap.xml",
      );
      return;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      setError("Only http and https URLs can be crawled.");
      return;
    }
    setBusy(true);
    const ok = await runAction(() => api.addUrlSource(parsed.href, limit), {
      success: "Crawl queued. Progress shows on Knowledge sources.",
    });
    setBusy(false);
    if (ok) {
      setOpen(false);
      setUrl("");
      setPages(null);
      onAdded?.();
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader className="flex-row items-start gap-3 text-left">
            <IconChip icon={Globe} className="size-10" />
            <div className="flex flex-col gap-1">
              <DialogTitle>Add Website URL to Knowledge Base</DialogTitle>
              <DialogDescription>
                Crawls one domain, respects robots.txt and extracts the main content.
              </DialogDescription>
            </div>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="source-url">Website or sitemap URL</Label>
            <Input
              id="source-url"
              type="url"
              inputMode="url"
              placeholder="https://docs.example.com/"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              data-testid="add-url-input"
              aria-describedby="source-url-hint"
            />
            <p id="source-url-hint" className="text-muted-foreground text-xs">
              Sitemap or root URL
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="source-max-pages">Crawl page limit</Label>
            <Select value={String(limit)} onValueChange={(v) => setPages(Number(v))}>
              <SelectTrigger id="source-max-pages" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {limits.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n} pages{n === 100 ? " (Recommended)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-muted-foreground text-xs">
              Server maximum: {formatInt(maxPagesAllowed)} (CRAWL_MAX_PAGES).
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <FixedToggle
              label="Restrict to same domain"
              hint="Links to other domains are never followed."
            />
            <FixedToggle label="Respect robots.txt" hint="Disallowed pages are skipped." />
          </div>
          <div className="bg-secondary text-secondary-foreground flex items-start gap-3 rounded-lg p-3 text-sm">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div>
              <div className="font-heading font-medium">Estimated ingestion footprint</div>
              <div className="text-xs opacity-90">
                Up to {formatInt(limit)} pages, about {formatInt(limit * 3)}–{formatInt(limit * 6)}{" "}
                chunks. The current version stays live until the new one is ready.
              </div>
            </div>
          </div>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy} data-testid="add-url-submit">
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Start crawl &amp; ingestion
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Upload

/** Drag-and-drop area wrapping a real file input (keyboard and screen-reader friendly). */
function Dropzone({
  onFile,
  inputRef,
  disabled,
  testId,
  children,
  compact = false,
}: {
  onFile: (f: File | null) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  disabled?: boolean;
  testId: string;
  children?: ReactNode;
  compact?: boolean;
}) {
  const maxMb = useMaxUploadMb();
  const [over, setOver] = useState(false);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!disabled) onFile(e.dataTransfer.files?.[0] ?? null);
  };
  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed text-center transition-colors",
        compact ? "px-4 py-6" : "px-6 py-10",
        over
          ? "border-primary bg-secondary"
          : "border-border hover:border-primary/50 hover:bg-muted/40",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <IconChip icon={UploadCloud} className="size-10" />
      <span className="font-heading text-sm font-medium">
        Drop PDF, DOCX, MD or TXT — up to {maxMb} MB
      </span>
      <span className="text-muted-foreground text-xs">or click to choose a file</span>
      {children}
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        disabled={disabled}
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
        data-testid={testId}
      />
    </label>
  );
}

export function UploadDialog({ onUploaded }: { onUploaded?: () => void }) {
  const { api } = useAuth();
  const maxMb = useMaxUploadMb();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [canonicalUrl, setCanonicalUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function reset() {
    setFile(null);
    setCanonicalUrl("");
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function pick(f: File | null) {
    setFile(f);
    setError(f ? validateFile(f, maxMb) : null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file || error) return;
    let canonical: string | undefined;
    if (canonicalUrl.trim()) {
      try {
        const u = new URL(canonicalUrl.trim());
        if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("scheme");
        canonical = u.href;
      } catch {
        setError("The public URL must be a full http(s) URL.");
        return;
      }
    }
    setBusy(true);
    const ok = await runAction(() => api.uploadSource(file, canonical), {
      success: `Uploaded ${file.name}. Indexing has started.`,
    });
    setBusy(false);
    if (ok) {
      setOpen(false);
      reset();
      onUploaded?.();
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return;
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <ActionButton variant="outline" data-testid="upload-button">
          <Upload className="size-4" aria-hidden />
          Upload file
        </ActionButton>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader className="flex-row items-start gap-3 text-left">
            <IconChip icon={Upload} className="size-10" />
            <div className="flex flex-col gap-1">
              <DialogTitle>Upload a document</DialogTitle>
              <DialogDescription>
                The type is checked from the file&apos;s content. A file with the same name replaces
                the earlier upload.
              </DialogDescription>
            </div>
          </DialogHeader>
          <Dropzone onFile={pick} inputRef={inputRef} disabled={busy} testId="upload-input" compact>
            {file && (
              <span className="bg-muted mt-1 rounded-md px-2 py-1 text-xs">
                {file.name} · {formatSize(file.size)}
              </span>
            )}
          </Dropzone>
          <div className="flex flex-col gap-2">
            <Label htmlFor="source-canonical">Public URL for citations (optional)</Label>
            <Input
              id="source-canonical"
              type="url"
              placeholder="https://example.com/returns-policy"
              value={canonicalUrl}
              onChange={(e) => setCanonicalUrl(e.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              If set, answers link to this page instead of naming the file.
            </p>
          </div>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy || !file || !!error} data-testid="upload-submit">
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Upload
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Inline dropzone card: dropping or choosing a file uploads it straight away. */
export function UploadDropzoneCard({ onUploaded }: { onUploaded?: () => void }) {
  const { api, readOnly } = useAuth();
  const maxMb = useMaxUploadMb();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function upload(f: File | null) {
    if (!f) return;
    const problem = validateFile(f, maxMb);
    setError(problem);
    if (problem) return;
    setBusy(true);
    const ok = await runAction(() => api.uploadSource(f), {
      success: `Uploaded ${f.name}. Indexing has started.`,
    });
    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
    if (ok) onUploaded?.();
  }

  return (
    <div className="flex flex-col gap-2">
      <Dropzone
        onFile={(f) => void upload(f)}
        inputRef={inputRef}
        disabled={busy || readOnly}
        testId="dropzone-input"
      >
        {busy && (
          <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <Loader2 className="size-3 animate-spin" aria-hidden /> Uploading…
          </span>
        )}
        {readOnly && (
          <span className="text-muted-foreground text-xs">
            Uploads are disabled in the public demo.
          </span>
        )}
      </Dropzone>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
