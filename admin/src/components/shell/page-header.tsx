import type { ReactNode } from "react";

/** Stitch page header: uppercase indigo eyebrow (+ optional live dot), H1, muted subtitle, actions. */
export function PageHeader({
  eyebrow,
  live = false,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  live?: boolean;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <div className="font-heading mb-2 flex items-center gap-3 text-xs font-semibold tracking-wider uppercase">
            <span className="text-primary">{eyebrow}</span>
            {live && (
              <span className="text-success flex items-center gap-1.5 normal-case tracking-normal">
                <span className="relative flex size-2" aria-hidden>
                  <span className="bg-success absolute inline-flex size-full animate-ping rounded-full opacity-60" />
                  <span className="bg-success relative inline-flex size-2 rounded-full" />
                </span>
                Live
              </span>
            )}
          </div>
        )}
        <h1 className="text-foreground text-[28px] leading-tight font-semibold tracking-tight">
          {title}
        </h1>
        {description && <p className="text-muted-foreground mt-1.5 text-sm">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
