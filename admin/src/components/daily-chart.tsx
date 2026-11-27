import { formatDay, formatInt } from "@/lib/format";
import type { DailyPoint } from "@/lib/types";

/** Fills days with no answers so the x-axis is continuous (the API only returns active days). */
export function fillDays(points: DailyPoint[], days: number, today = new Date()): DailyPoint[] {
  const byDay = new Map(points.map((p) => [p.day, p]));
  const out: DailyPoint[] = [];
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(end - i * 86_400_000).toISOString().slice(0, 10);
    out.push(byDay.get(day) ?? { day, answers: 0, idk: 0 });
  }
  return out;
}

export type ChartMode = "all" | "grounded" | "fallbacks";

/**
 * Questions volume & answer distribution, plain SVG: stacked bars (chart-1 = answered with
 * citations, chart-2 = "I don't know") and a chart-3 line for the daily total.
 */
export function DailyChart({ points, mode = "all" }: { points: DailyPoint[]; mode?: ChartMode }) {
  const W = 640;
  const H = 220;
  const PAD = { top: 12, right: 8, bottom: 24, left: 32 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const value = (p: DailyPoint) =>
    mode === "grounded" ? p.answers - p.idk : mode === "fallbacks" ? p.idk : p.answers;
  const max = Math.max(1, ...points.map(value));
  const niceMax = max <= 4 ? max : Math.ceil(max / 4) * 4;
  const y = (v: number) => PAD.top + innerH - (v / niceMax) * innerH;
  const slot = innerW / Math.max(1, points.length);
  const barW = Math.max(2, Math.min(28, slot * 0.6));
  const x = (i: number) => PAD.left + slot * i + slot / 2;
  const labelEvery = points.length > 14 ? Math.ceil(points.length / 8) : 1;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(niceMax * f));
  const line = points
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.answers).toFixed(1)}`)
    .join(" ");

  return (
    <figure className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4 text-xs">
        {mode !== "fallbacks" && (
          <span className="flex items-center gap-1.5">
            <span className="bg-chart-1 size-2.5 rounded-sm" aria-hidden /> Answered with sources
          </span>
        )}
        {mode !== "grounded" && (
          <span className="flex items-center gap-1.5">
            <span className="bg-chart-2 size-2.5 rounded-sm" aria-hidden /> &ldquo;I don&apos;t
            know&rdquo;
          </span>
        )}
        {mode === "all" && (
          <span className="flex items-center gap-1.5">
            <span className="bg-chart-3 h-0.5 w-3 rounded" aria-hidden /> Total questions
          </span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-56 w-full"
        role="img"
        aria-label="Questions per day"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--border)"
              strokeDasharray={t ? "3 3" : undefined}
            />
            <text
              x={PAD.left - 6}
              y={y(t) + 3}
              textAnchor="end"
              fontSize={10}
              fill="var(--muted-foreground)"
            >
              {formatInt(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const grounded = Math.max(0, p.answers - p.idk);
          const showGrounded = mode !== "fallbacks";
          const showIdk = mode !== "grounded";
          const gTop = y(showGrounded ? grounded : 0);
          const iTop = y((showGrounded ? grounded : 0) + (showIdk ? p.idk : 0));
          return (
            <g key={p.day}>
              <title>{`${formatDay(p.day)}: ${p.answers} questions, ${grounded} answered with sources, ${p.idk} "I don't know"`}</title>
              {showGrounded && grounded > 0 && (
                <rect
                  x={x(i) - barW / 2}
                  y={gTop}
                  width={barW}
                  height={y(0) - gTop}
                  fill="var(--chart-1)"
                  rx={2}
                />
              )}
              {showIdk && p.idk > 0 && (
                <rect
                  x={x(i) - barW / 2}
                  y={iTop}
                  width={barW}
                  height={gTop - iTop}
                  fill="var(--chart-2)"
                  rx={2}
                />
              )}
              {i % labelEvery === 0 && (
                <text
                  x={x(i)}
                  y={H - 6}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--muted-foreground)"
                >
                  {formatDay(p.day)}
                </text>
              )}
            </g>
          );
        })}
        {mode === "all" && points.length > 1 && (
          <>
            <path
              d={line}
              fill="none"
              stroke="var(--chart-3)"
              strokeWidth={2}
              strokeLinejoin="round"
            />
            {points.map((p, i) => (
              <circle
                key={p.day}
                cx={x(i)}
                cy={y(p.answers)}
                r={2.5}
                fill="var(--card)"
                stroke="var(--chart-3)"
                strokeWidth={1.5}
              />
            ))}
          </>
        )}
      </svg>
    </figure>
  );
}
