import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { IconChip } from "./status";

type ChipColor = "indigo" | "green" | "red" | "violet" | "amber" | "slate";

/** Green pill for a change that is good, red for one that is bad. */
export function DeltaPill({
  value,
  goodWhenUp = true,
  suffix = "%",
}: {
  value: number;
  goodWhenUp?: boolean;
  suffix?: string;
}) {
  const up = value >= 0;
  const good = up === goodWhenUp || value === 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
        good ? "bg-success/12 text-success" : "bg-destructive/10 text-destructive",
      )}
    >
      <Icon className="size-3" aria-hidden />
      {up ? "+" : ""}
      {value.toFixed(suffix === "%" ? 0 : 1)}
      {suffix}
    </span>
  );
}

/** Tiny inline SVG sparkline (no chart library). */
export function Sparkline({
  values,
  className,
  color = "var(--primary)",
}: {
  values: number[];
  className?: string;
  color?: string;
}) {
  if (values.length < 2) return null;
  const w = 100;
  const h = 28;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const pts = values.map(
    (v, i) => [(i / (values.length - 1)) * w, h - 2 - ((v - min) / span) * (h - 4)] as const,
  );
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className={cn("h-7 w-full", className)}
      aria-hidden
    >
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={color} opacity={0.08} />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  icon,
  chip = "indigo",
  delta,
  spark,
  sparkColor,
  testId,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  chip?: ChipColor;
  delta?: ReactNode;
  spark?: number[];
  sparkColor?: string;
  testId?: string;
}) {
  return (
    <Card className="shadow-card gap-0 rounded-xl p-5" data-testid={testId}>
      <div className="flex items-start justify-between gap-3">
        <span className="font-heading text-muted-foreground text-sm font-medium">{label}</span>
        {icon && <IconChip icon={icon} color={chip} />}
      </div>
      <div className="font-heading mt-2 text-3xl font-semibold tracking-tight tabular-nums">
        {value}
      </div>
      {(delta || hint) && (
        <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-2 text-xs">
          {delta}
          {hint}
        </div>
      )}
      {spark && <Sparkline values={spark} className="mt-3" color={sparkColor} />}
    </Card>
  );
}

/** Compact secondary metric (label over value) for the telemetry row. */
export function MiniStat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="font-heading text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
        {label}
      </span>
      <span className="text-base font-semibold tabular-nums">{value}</span>
      {hint && <span className="text-muted-foreground truncate text-xs">{hint}</span>}
    </div>
  );
}
