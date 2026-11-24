// Cursor from interaction/input-trigger-moves A (CursorPerformancePunchIn): cubic Bézier glide
// with a wrist overshoot (t → 1.05 at 24f, back to 1 by 30f), a 3px dip on click, and a ripple
// whose expansion (outCubic 22f, Ø60→380) and fade (linear 26f) are decoupled.
import React from 'react';
import { Easing, interpolate } from 'remotion';
import { T, clamp } from '../theme';

type P = { x: number; y: number };

export const cursorAt = (f: number, from: P, to: P, start: number): P => {
  // control points: dip then rise, like the demo's "sink then lift" arc
  const p1 = { x: from.x + (to.x - from.x) * 0.45, y: Math.max(from.y, to.y) + 70 };
  const p2 = { x: to.x + 120, y: to.y + (from.y - to.y) * 0.35 };
  const rel = f - start;
  const t =
    rel < 24
      ? interpolate(rel, [0, 24], [0, 1.05], { ...clamp, easing: Easing.out(Easing.cubic) })
      : interpolate(rel, [24, 30], [1.05, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const u = 1 - t;
  return {
    x: u * u * u * from.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * to.x,
    y: u * u * u * from.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * to.y,
  };
};

export const Cursor: React.FC<{ x: number; y: number; dip?: number; scale?: number }> = ({ x, y, dip = 0, scale = 1 }) => (
  <svg
    width={48 * scale}
    height={48 * scale}
    viewBox="0 0 28 28"
    style={{ position: 'absolute', left: x - 3.4 * scale, top: y - 1.7 * scale + dip, filter: 'drop-shadow(0 4px 7px rgba(15,23,42,0.35))' }}
  >
    <path d="M2 1 L2 23 L8 17.5 L11.5 25 L15.5 23.2 L12 15.8 L20 15 Z" fill="#ffffff" stroke={T.ink} strokeWidth={1.6} strokeLinejoin="round" />
  </svg>
);

// `size` scales the demo's screen-space ring (Ø60→380) when drawn inside a zoomed page.
export const Ripple: React.FC<{ f: number; at: number; x: number; y: number; color?: string; size?: number }> = ({ f, at, x, y, color = T.primary, size = 1 }) => {
  if (f < at || f >= at + 26) return null;
  const d = size * interpolate(f, [at, at + 22], [60, 380], { ...clamp, easing: Easing.out(Easing.cubic) });
  const op = interpolate(f, [at, at + 26], [0.9, 0], clamp);
  const bw = Math.max(1.5, size * interpolate(f, [at, at + 22], [9, 3], clamp));
  return (
    <div style={{ position: 'absolute', left: x - d / 2, top: y - d / 2, width: d, height: d, borderRadius: '50%', border: `${bw}px solid ${color}`, opacity: op }} />
  );
};
