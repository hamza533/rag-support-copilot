// Shot 8 — odometer digit roll (data/odometer-digit-roll). Parameters kept from the demo:
// 0.85 rows/frame spin, digit i decelerates at 20+i·7f over 16f (outCubic) to +0.5 row, 6f
// snap back; two velocity-gated ghosts (0.25 / 0.12); lock pulse ink→black→ink + 1.035 scale
// over 8f; label fades in after the lock; hold ≥ 45f. The rolled digits are the real value
// (citation validity 100 %, eval/results.json, hybrid setup).
import React from 'react';
import { AbsoluteFill, Easing, interpolate, interpolateColors, useCurrentFrame } from 'remotion';
import { Backdrop, GEIST, INTER, T, clamp } from '../theme';

export const METRIC_DURATION = 165; // chips settle ≈ f98, then ≥ 45f true static + 14f hand-off
export const DIGITS = [1, 0, 0];
export const lockFrame = (i: number) => 20 + i * 7 + 22; // 42, 49, 56

const FS = 250;
const ROW = 276;
const DW = 158;
const SPIN = 0.85;

const posAt = (f: number, i: number): number => {
  const d = DIGITS[i];
  const s = 20 + i * 7;
  const p0 = SPIN * s;
  const target = Math.ceil((p0 + 6 - d) / 10) * 10 + d;
  if (f < s) return SPIN * Math.max(f, 0);
  if (f < s + 16)
    return interpolate(f, [s, s + 16], [p0, target + 0.5], { ...clamp, easing: Easing.out(Easing.cubic) });
  if (f < s + 22)
    return interpolate(f, [s + 16, s + 22], [target + 0.5, target], { ...clamp, easing: Easing.out(Easing.cubic) });
  return target;
};

const glyph: React.CSSProperties = {
  height: ROW,
  lineHeight: `${ROW}px`,
  textAlign: 'center',
  fontFamily: GEIST,
  fontSize: FS,
  fontWeight: 800,
  letterSpacing: '-0.04em',
  fontVariantNumeric: 'tabular-nums',
};

const Strip: React.FC<{ pos: number; color: string; opacity?: number; dy?: number }> = ({ pos, color, opacity = 1, dy = 0 }) => (
  <div style={{ position: 'absolute', left: 0, top: 0, width: DW, transform: `translateY(${-(pos % 10) * ROW + dy}px)`, opacity }}>
    {Array.from({ length: 20 }).map((_, k) => (
      <div key={k} style={{ ...glyph, width: DW, color }}>
        {k % 10}
      </div>
    ))}
  </div>
);

const Reel: React.FC<{ f: number; i: number; color: string }> = ({ f, i, color }) => {
  const pos = posAt(f, i);
  const speed = Math.abs(pos - posAt(f - 1, i));
  const gate = interpolate(speed, [0.06, 0.5], [0, 1], clamp);
  return (
    <div style={{ position: 'relative', width: DW, height: ROW, overflow: 'hidden' }}>
      {gate > 0.001 && (
        <>
          <Strip pos={pos} color={color} opacity={0.25 * gate} dy={ROW * 0.5} />
          <Strip pos={pos} color={color} opacity={0.12 * gate} dy={-ROW * 0.5} />
        </>
      )}
      <Strip pos={pos} color={color} />
    </div>
  );
};

// hybrid setup, eval/results.json: faithfulness 0.99583, citation validity 1.0, 10/10, 3/3
// eval/results.json (hybrid): citation validity 1.0, 10/10 unanswerable questions declined
const CHIPS = ['Said “I don’t know” to 10 of 10 questions it couldn’t answer'];

export const Metric: React.FC = () => {
  const f = useCurrentFrame();
  const L = lockFrame(DIGITS.length - 1);
  const ink = interpolateColors(f, [L, L + 4, L + 8], [T.primary, '#312E81', T.primary]);
  const pulse = interpolate(f, [L, L + 4, L + 8], [1, 1.035, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const eyebrow = interpolate(f, [4, 16], [0, 1], clamp);
  const label = interpolate(f, [L + 3, L + 21], [0, 1], { ...clamp, easing: Easing.out(Easing.quad) });
  return (
    <AbsoluteFill>
      <Backdrop />
      <div
        style={{
          position: 'absolute', top: 210, left: 0, right: 0, textAlign: 'center',
          fontFamily: GEIST, fontWeight: 600, fontSize: 36, letterSpacing: '0.14em', textTransform: 'uppercase',
          color: T.primary, opacity: eyebrow,
        }}
      >
        In our testing
      </div>
      <div
        style={{
          position: 'absolute', left: 0, top: 300, width: 1920, display: 'flex', justifyContent: 'center',
          transform: `scale(${pulse})`, transformOrigin: `960px ${ROW / 2}px`,
        }}
      >
        {DIGITS.map((_, i) => (
          <Reel key={i} f={f} i={i} color={ink} />
        ))}
        <div style={{ ...glyph, color: ink, paddingLeft: 6 }}>%</div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 620, textAlign: 'center', opacity: label, transform: `translateY(${(1 - label) * 16}px)` }}>
        <div style={{ fontFamily: GEIST, fontWeight: 700, fontSize: 64, letterSpacing: '-0.025em', color: T.ink }}>
          of the sources it cited were real
        </div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 780, display: 'flex', justifyContent: 'center', gap: 22 }}>
        {CHIPS.map((c, i) => {
          const t = interpolate(f, [L + 16 + i * 6, L + 30 + i * 6], [0, 1], { ...clamp, easing: Easing.bezier(0, 0, 0.2, 1) });
          return (
            <div
              key={c}
              style={{
                display: 'flex', alignItems: 'center', gap: 14, padding: '18px 30px', borderRadius: 999,
                background: '#fff', border: `1px solid ${T.border}`, boxShadow: '0 10px 30px rgba(15,23,42,.07)',
                fontFamily: INTER, fontWeight: 600, fontSize: 36, color: T.ink,
                opacity: t, transform: `translateY(${(1 - t) * 18}px)`, filter: `blur(${(1 - t) * 6}px)`,
              }}
            >
              <span style={{ width: 14, height: 14, borderRadius: 7, background: T.ok }} />
              {c}
            </div>
          );
        })}
      </div>
      <div
        style={{
          position: 'absolute', left: 0, right: 0, top: 920, textAlign: 'center',
          fontFamily: INTER, fontWeight: 400, fontSize: 28, color: T.muted,
          opacity: interpolate(f, [L + 34, L + 50], [0, 1], clamp),
        }}
      >
        Measured on 60 test questions.
      </div>
    </AbsoluteFill>
  );
};
