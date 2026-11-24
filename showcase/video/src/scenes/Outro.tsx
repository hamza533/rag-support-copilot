// Shot 9 — outro group photo (outro/outro-group-photo-launch). Kept from the demo: fly-in cue
// every 3f from f4, 12f flights with bezier(0.34,1.4,0.44,1) (real overshoot), rotation ×2 →
// settled, scale ×1.12 → 1, ghost trail, landing glow 6f; wordmark letters at 42+i·1.8 (8f);
// cast recedes −12 % opacity / −8 % saturation at 42–50; crane rotateX 4°→0 + scale 1.06→1 over
// 40f then a slow push; opening light band; stage light behind the wordmark; deterministic motes;
// background page blurs to 14px; sign-off hold. Re-skinned to the product palette (indigo light,
// white/indigo motes instead of gold) — SPEC §4.
import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import layout from '../../public/layout.json';
import { PageCam } from '../lib/PageCam';
import { GEIST, INTER, Logo, T, clamp } from '../theme';

export const OUTRO_DURATION = 160;

const FLY = Easing.bezier(0.34, 1.4, 0.44, 1);
const CRANE = Easing.bezier(0.3, 0, 0.2, 1);

type El = {
  key: string;
  file: string;
  w: number;
  h: number;
  crop?: { x: number; y: number; stripW: number; stripH: number };
  cx: number;
  cy: number;
  scale: number;
  rot: number;
  dx: number;
  dy: number;
  radius: number;
};

// Built on first render: layout.json is filled by the capture script.
const elements = (): El[] => {
  const L = layout as any;
  const W = L.widget;
  const src0 = W.strip.src[0];
  return [
  { key: 'panel', file: 'panel-answer.png', w: W.panel.w, h: W.panel.h, cx: 250, cy: 560, scale: 0.82, rot: -4, dx: -520, dy: 40, radius: 16 },
  { key: 'kpi', file: 'kpi-answered.png', w: L.dashboard.kpiAnswered.w, h: L.dashboard.kpiAnswered.h, cx: 1590, cy: 250, scale: 0.95, rot: 3, dx: 500, dy: -120, radius: 18 },
  {
    key: 'source', file: 'strip-answer.png', w: src0.w, h: src0.h,
    crop: { x: src0.x, y: src0.y, stripW: W.strip.strip.w, stripH: W.strip.strip.h },
    cx: 1110, cy: 170, scale: 1.25, rot: 2, dx: 120, dy: -300, radius: 10,
  },
  { key: 'lead', file: 'lead-form.png', w: L.idk.fields.form.w, h: L.idk.fields.form.h, cx: 690, cy: 870, scale: 0.8, rot: 3, dx: -200, dy: 320, radius: 14 },
  { key: 'eval', file: 'eval-card.png', w: L.dashboard.evalCard.w, h: L.dashboard.evalCard.h, cx: 1580, cy: 820, scale: 0.62, rot: -2.5, dx: 460, dy: 280, radius: 18 },
  { key: 'modal', file: 'modal-filled.png', w: L.sources.dialog.w, h: L.sources.dialog.h, cx: 640, cy: 190, scale: 0.4, rot: -3, dx: -300, dy: -260, radius: 14 },
  ];
};

const MOTES = Array.from({ length: 18 }, (_, i) => ({
  x: (i * 439 + 137) % 1920,
  y0: (i * 613 + 271) % 1080,
  rise: 0.3 + (i % 5) * 0.11,
  swayAmp: 9 + (i % 4) * 5,
  swayFreq: 0.022 + (i % 3) * 0.008,
  phase: (i * 0.83) % (Math.PI * 2),
  size: 2.5 + (i % 3) * 0.75,
  opacity: 0.25 + ((i * 7) % 5) * 0.07,
}));

const WORD = 'Support Copilot'.split('');

export const Outro: React.FC = () => {
  const f = useCurrentFrame();
  const D = OUTRO_DURATION;
  const blur = interpolate(f, [0, 24], [0, 14], { ...clamp, easing: Easing.bezier(0.4, 0, 0.4, 1) });
  const recede = interpolate(f, [42, 50], [0, 1], clamp);
  const craneT = interpolate(f, [0, 40], [0, 1], { ...clamp, easing: CRANE });
  const pushT = interpolate(f, [40, D], [0, 1], clamp);
  const camScale = 1.06 - 0.06 * craneT + 0.015 * pushT; // gentler push: cards stay inside the frame
  const camTilt = 4 * (1 - craneT);
  const sweepX = interpolate(f, [2, 14], [-700, 2020], { ...clamp, easing: Easing.bezier(0.4, 0, 0.6, 1) });
  const sweepOp = interpolate(f, [2, 5, 11, 14], [0, 0.14, 0.14, 0], clamp);
  const stage = interpolate(f, [42, 50, 58], [0, 0.55, 0.3], clamp);
  const logo = interpolate(f, [38, 50], [0, 1], { ...clamp, easing: FLY });
  const rule = interpolate(f, [62, 74], [0, 1], { ...clamp, easing: CRANE });
  const ruleExt = interpolate(f, [62, 70], [0, 1], { ...clamp, easing: CRANE });
  const ruleExtFade = interpolate(f, [70, 76], [1, 0], clamp);
  const tag = interpolate(f, [72, 86], [0, 1], clamp);
  const spacing = interpolate(f, [66, 70], [-0.045, -0.03], { ...clamp, easing: CRANE });
  const fadeOut = interpolate(f, [D - 12, D], [1, 0], clamp);

  return (
    <AbsoluteFill style={{ opacity: fadeOut, background: T.bg }}>
      <AbsoluteFill style={{ transform: `perspective(1400px) rotateX(${camTilt}deg) scale(${camScale})`, transformOrigin: '50% 45%' }}>
        <PageCam src="textures/dashboard-full.png" pageH={(layout as any).dashboard.pageH} keys={[{ frame: 0, cx: 960, cy: 600, zoom: 0.8 }]} blur={blur} />
        <AbsoluteFill
          style={{ background: 'radial-gradient(1200px 800px at 50% 48%, rgba(248,250,252,0.86), rgba(248,250,252,0.6) 60%, rgba(248,250,252,0.4))' }}
        />
        {elements().map((el, i) => {
          const cue = 4 + i * 3;
          if (f < cue) return null;
          const t = interpolate(f, [cue, cue + 12], [0, 1], { ...clamp, easing: FLY });
          const lin = interpolate(f, [cue, cue + 12], [0, 1], clamp);
          const op = interpolate(f, [cue, cue + 3], [0, 1], clamp);
          const x = el.dx * (1 - t);
          const y = el.dy * (1 - t);
          const rot = el.rot * (2 - t);
          const scale = el.scale * (1.12 - 0.12 * t);
          const air = Math.max(0, 1 - t);
          const shadow = `0 ${12 + 26 * air}px ${30 + 46 * air}px rgba(15,23,42,${0.16 + 0.1 * air}), 0 2px 6px rgba(15,23,42,.08)`;
          const tex: React.CSSProperties = el.crop
            ? {
                backgroundImage: `url(${staticFile(`textures/${el.file}`)})`,
                backgroundSize: `${el.crop.stripW}px ${el.crop.stripH}px`,
                backgroundPosition: `${-el.crop.x}px ${-el.crop.y}px`,
                backgroundColor: '#fff',
              }
            : {};
          const box = (extra: React.CSSProperties) => (
            <div
              style={{
                position: 'absolute', left: el.cx - el.w / 2, top: el.cy - el.h / 2, width: el.w, height: el.h,
                transformOrigin: 'center center', borderRadius: el.radius, overflow: 'hidden', ...tex, ...extra,
              }}
            >
              {el.crop ? null : <Img src={staticFile(`textures/${el.file}`)} style={{ width: el.w, height: el.h, display: 'block' }} />}
            </div>
          );
          const glow = interpolate(f, [cue + 12, cue + 18], [0.35, 0], clamp);
          const glowR = el.w * el.scale * 0.5;
          return (
            <React.Fragment key={el.key}>
              {lin > 0.05 && lin < 0.95
                ? box({
                    transform: `translate(${x + el.dx * 0.08}px, ${y + el.dy * 0.08}px) rotate(${rot}deg) scale(${scale})`,
                    opacity: 0.2 * (1 - lin), filter: 'blur(8px)',
                  })
                : null}
              {box({
                transform: `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${scale})`,
                boxShadow: shadow, opacity: op * (1 - 0.12 * recede), filter: `saturate(${1 - 0.08 * recede})`,
                border: `1px solid ${T.border}`,
              })}
              {f >= cue + 12 && f < cue + 18 ? (
                <div
                  style={{
                    position: 'absolute', left: el.cx - glowR, top: el.cy - glowR, width: glowR * 2, height: glowR * 2, borderRadius: '50%',
                    background: 'radial-gradient(circle, rgba(99,102,241,.55), rgba(99,102,241,0) 70%)', opacity: glow, mixBlendMode: 'multiply',
                  }}
                />
              ) : null}
            </React.Fragment>
          );
        })}
      </AbsoluteFill>

      {/* motes drifting up in front of the group photo (deterministic, index-derived) */}
      <AbsoluteFill style={{ pointerEvents: 'none' }}>
        {MOTES.map((m, i) => {
          const y = (((m.y0 - f * m.rise) % 1080) + 1080) % 1080;
          const x = m.x + Math.sin(f * m.swayFreq + m.phase) * m.swayAmp;
          return (
            <div key={i} style={{ position: 'absolute', left: x, top: y, width: m.size, height: m.size, borderRadius: '50%', background: i % 3 ? '#A5B4FC' : '#ffffff', opacity: m.opacity }} />
          );
        })}
      </AbsoluteFill>

      {sweepOp > 0 ? (
        <AbsoluteFill style={{ mixBlendMode: 'overlay' }}>
          <div style={{ position: 'absolute', top: 0, bottom: 0, left: sweepX - 300, width: 600, background: 'linear-gradient(90deg, rgba(238,242,255,0), rgba(238,242,255,1) 50%, rgba(238,242,255,0))', opacity: sweepOp }} />
        </AbsoluteFill>
      ) : null}

      {stage > 0 ? (
        <AbsoluteFill
          style={{ background: 'radial-gradient(760px 380px at 960px 520px, rgba(255,255,255,0.98), rgba(238,242,255,0.55) 55%, rgba(238,242,255,0) 76%)', opacity: stage }}
        />
      ) : null}

      {/* wordmark sign-off */}
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ textAlign: 'center', transform: 'translateY(-10px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 30 }}>
            <div style={{ transform: `scale(${0.5 + 0.5 * logo})`, opacity: Math.min(1, logo * 1.5) }}>
              <Logo size={124} />
            </div>
            <div style={{ fontFamily: GEIST, fontSize: 132, fontWeight: 800, color: T.ink, letterSpacing: `${spacing}em`, display: 'flex' }}>
              {WORD.map((ch, i) => {
                const d = Math.round(42 + i * 1.8);
                const t = interpolate(f, [d, d + 8], [0, 1], { ...clamp, easing: Easing.bezier(0.2, 0.75, 0.3, 1) });
                return (
                  <span key={i} style={{ display: 'inline-block', whiteSpace: 'pre', opacity: t, transform: `translateY(${(1 - t) * 28}px) scale(${1.35 - 0.35 * t})`, filter: `blur(${(1 - t) * 8}px)` }}>
                    {ch}
                  </span>
                );
              })}
            </div>
          </div>
          <div style={{ position: 'relative', height: 6, width: 300, margin: '36px auto 0' }}>
            <div style={{ position: 'absolute', inset: 0, borderRadius: 3, background: T.primary, transform: `scaleX(${rule})` }} />
            {ruleExt > 0 && ruleExtFade > 0 ? (
              <>
                <div style={{ position: 'absolute', top: 2.5, height: 1, right: '100%', width: 200 * ruleExt, background: T.primary, opacity: ruleExtFade }} />
                <div style={{ position: 'absolute', top: 2.5, height: 1, left: '100%', width: 200 * ruleExt, background: T.primary, opacity: ruleExtFade }} />
              </>
            ) : null}
          </div>
          <div style={{ fontFamily: INTER, fontWeight: 500, fontSize: 36, color: T.muted, marginTop: 30, opacity: tag, letterSpacing: '0.01em' }}>
            FastAPI · Postgres + pgvector · Gemini · Next.js
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
