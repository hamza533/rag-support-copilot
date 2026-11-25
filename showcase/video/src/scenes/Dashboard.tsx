// Shot 5 — dashboard crane (opening/crane-rise-reveal). From the demo: hold the close-up ≥ 20f,
// one camera move of 100f with Easing.out(quad) where focus point and scale share one progress,
// then a true static ≥ 30f. Each card row pulses once as it enters the view, solved per frame from
// the camera (not a fixed interval). Adaptation (SPEC §4): the close-up is the top KPI row, so rows
// enter from the bottom edge; the close-up is the whole KPI row at 1.52 (not 3.2: four cards must
// fit); on white cards the pulse is an ink deepening 0 → 0.15 → 0; the move ends at zoom 1.0.
import React from 'react';
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from 'remotion';
import layout from '../../public/layout.json';
import { PageCam } from '../lib/PageCam';
import { T, clamp } from '../theme';

export const DASHBOARD_DURATION = 175; // move ends f120 → 41f true static before the hand-off
const HOLD = 20;
const MOVE_END = 120;
const ease = Easing.out(Easing.quad);

const D = (layout as any).dashboard as { pageH: number; cards: { text: string; x: number; y: number; w: number; h: number }[]; kpiAnswered: { x: number; y: number; w: number; h: number } };
const K = D.kpiAnswered;
// close-up on the whole KPI row (all four headline numbers), not one card
const row = D.cards.filter((c) => c.y === K.y);
const F0 = { x: (Math.min(...row.map((c) => c.x)) + Math.max(...row.map((c) => c.x + c.w))) / 2, y: K.y + K.h / 2, zoom: 1.52 };
// full-bleed at zoom 1.0 (page edges never show); the page is 1920 wide, a little taller than 1080
// bottom-aligned: ends on the unanswered-questions table (what the help content is missing)
const F1 = { x: 960, y: D.pageH - 540, zoom: 1 };

const camAt = (f: number) => {
  const p = ease(Math.min(1, Math.max(0, (f - HOLD) / (MOVE_END - HOLD))));
  const zoom = F0.zoom + (F1.zoom - F0.zoom) * p;
  const cx = F0.x + (F1.x - F0.x) * p;
  const cy = F0.y + (F1.y - F0.y) * p;
  return { cx, cy, zoom, visBottom: cy + 540 / zoom };
};

// rows = cards grouped by top edge
const ROWS = Object.values(
  D.cards.reduce<Record<number, { x: number; y: number; w: number; h: number }[]>>((acc, c) => {
    (acc[c.y] ??= []).push(c);
    return acc;
  }, {}),
);
const trigger = (row: { y: number; h: number }[]) => {
  const mid = row[0].y + row[0].h * 0.5;
  for (let f = HOLD; f <= MOVE_END; f++) if (camAt(f).visBottom >= mid) return f;
  return MOVE_END;
};
const TRIGGERS = ROWS.map(trigger);

export const Dashboard: React.FC = () => {
  const f = useCurrentFrame();
  const { cx, cy, zoom } = camAt(f);
  return (
    <AbsoluteFill>
      <PageCam src="textures/dashboard-full.png" pageH={D.pageH} keys={[{ frame: 0, cx, cy, zoom }]}>
        {/* out of focus: latency/cost telemetry and the evaluation card are technical detail */}
        {D.cards
          .filter((c) => /TTFT|Evaluation/i.test(c.text))
          .map((c) => (
            <div
              key={c.text}
              style={{
                position: 'absolute', left: c.x - 4, top: c.y - 4, width: c.w + 8, height: c.h + 8, borderRadius: 18,
                backdropFilter: 'blur(9px)', WebkitBackdropFilter: 'blur(9px)', background: 'rgba(248,250,252,0.45)',
              }}
            />
          ))}
        {ROWS.map((row, i) => {
          const t = TRIGGERS[i];
          // rows already in view at the start (the hero row) do not pulse
          if (t <= HOLD) return null;
          const op = interpolate(f, [t, t + 4, t + 22], [0, 0.15, 0], clamp);
          if (op <= 0.001) return null;
          return row.map((c, j) => (
            <div key={`${i}-${j}`} style={{ position: 'absolute', left: c.x, top: c.y, width: c.w, height: c.h, borderRadius: 16, background: T.ink, opacity: op }} />
          ));
        })}
      </PageCam>
    </AbsoluteFill>
  );
};
