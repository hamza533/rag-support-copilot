// Text pieces: blur-slide word reveal (typography/blur-slide card), the narrative caption and
// the breathing title card. blur-slide parameters are the card's: words share one progress p
// for y / blur / opacity, outCubic, each word lands over 0.32 of its line window (≈20f when the
// window is the card's 64f), stagger 0.055 (title) / 0.04 (subtitle).
import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { Backdrop, GEIST, INTER, T, clamp } from '../theme';

const outCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const seg = (t: number, t0: number, t1: number) => outCubic(Math.min(1, Math.max(0, (t - t0) / (t1 - t0))));

/** One line of blur-slide words. `t` = 0..1 over the line's window. */
export const BlurLine: React.FC<{
  text: string;
  t: number;
  gap: number;
  dy: number;
  style: React.CSSProperties;
  accent?: string[]; // words drawn in the primary colour
}> = ({ text, t, gap, dy, style, accent = [] }) => {
  const words = text.split(' ');
  // card: >8 words → tighten the gap so the last word still lands inside the window
  const g = words.length > 8 ? Math.min(gap, 0.035) : gap;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', columnGap: '0.26em', ...style }}>
      {words.map((w, i) => {
        const p = seg(t, i * g, i * g + 0.32);
        return (
          <span
            key={i}
            style={{
              display: 'inline-block',
              opacity: p,
              transform: `translateY(${(1 - p) * dy}px)`,
              filter: `blur(${(1 - p) * 10}px)`,
              color: accent.includes(w) ? T.primary : undefined,
            }}
          >
            {w}
          </span>
        );
      })}
    </div>
  );
};

/** Narrative caption: a lower-third card, Geist 600 / 64px (≈58px ascender-to-descender at 1080p,
 *  Q11 ≥ 56px), bottom-left so it never covers the widget panel on the right. */
export const Caption: React.FC<{ text: string; duration: number; maxWidth?: number }> = ({ text, duration, maxWidth = 1180 }) => {
  const f = useCurrentFrame();
  const inT = interpolate(f, [0, 10], [0, 1], clamp);
  const outT = interpolate(f, [duration - 8, duration], [1, 0], clamp);
  return (
    <div
      style={{
        position: 'absolute',
        left: 72,
        bottom: 60,
        display: 'flex',
        justifyContent: 'flex-start',
        opacity: inT * outT,
        transform: `translateY(${(1 - inT) * 14}px)`,
        filter: `blur(${(1 - inT) * 6}px)`,
      }}
    >
      <div
        style={{
          fontFamily: GEIST,
          fontWeight: 600,
          fontSize: 64,
          lineHeight: 1.15,
          letterSpacing: '-0.015em',
          color: T.ink,
          padding: '18px 40px 20px',
          borderRadius: 26,
          background: 'rgba(255,255,255,.9)',
          border: `1px solid ${T.border}`,
          boxShadow: '0 18px 50px rgba(15,23,42,.16)',
          maxWidth,
          textAlign: 'left',
          textWrap: 'balance',
        }}
      >
        {text}
      </div>
    </div>
  );
};

/** Breathing title card on the product background (blur-slide, card timing scaled to `duration`). */
export const TitleCard: React.FC<{ title: string; sub?: string; accent?: string[]; duration: number }> = ({
  title,
  sub,
  accent,
  duration,
}) => {
  const f = useCurrentFrame();
  // card windows: title 64f (≈20f per word), subtitle 60f starting 22f later (overlap = one
  // sentence, not two beats); the hand-off starts at duration − 14 (subtitle needs duration ≥ 100).
  const tTitle = interpolate(f, [4, 68], [0, 1], clamp);
  const tSub = interpolate(f, [26, 86], [0, 1], clamp);
  const fadeOut = interpolate(f, [duration - 8, duration], [1, 0], clamp);
  return (
    <AbsoluteFill style={{ opacity: fadeOut }}>
      <Backdrop />
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', flexDirection: 'column', gap: 26 }}>
        <BlurLine
          text={title}
          t={tTitle}
          gap={0.055}
          dy={40}
          accent={accent}
          style={{ fontFamily: GEIST, fontWeight: 800, fontSize: 118, letterSpacing: '-0.035em', color: T.ink, lineHeight: 1.05 }}
        />
        {sub ? (
          <BlurLine
            text={sub}
            t={tSub}
            gap={0.04}
            dy={26}
            style={{ fontFamily: INTER, fontWeight: 400, fontSize: 46, color: T.muted, lineHeight: 1.3 }}
          />
        ) : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
