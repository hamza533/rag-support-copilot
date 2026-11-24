// Shot 1 — brand open. One subject: the logo chip lands (y1 > 1), the wordmark and tagline
// blur-slide in (typography/blur-slide), then a full hold (R1 ≥ 30f before the cut).
import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { BlurLine } from './Text';
import { Backdrop, GEIST, INTER, LAND, Logo, T, clamp } from '../theme';

export const OPEN_DURATION = 125;

export const Open: React.FC = () => {
  const f = useCurrentFrame();
  const chip = interpolate(f, [6, 24], [0, 1], { ...clamp, easing: LAND });
  const chipOpacity = interpolate(f, [6, 12], [0, 1], clamp);
  // card windows: 64f each (≈20f per word); the wordmark settles by f76 and holds ≥ 30f (R1)
  const tWord = interpolate(f, [12, 76], [0, 1], clamp);
  const tTag = interpolate(f, [34, 98], [0, 1], clamp);
  // the whole lockup drifts up 10px over the shot: keeps the frame alive without a camera move
  const drift = interpolate(f, [0, OPEN_DURATION], [8, -6], clamp);
  return (
    <AbsoluteFill>
      <Backdrop />
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', transform: `translateY(${drift}px)` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 34 }}>
          <div style={{ transform: `scale(${0.55 + 0.45 * chip})`, opacity: chipOpacity }}>
            <Logo size={132} />
          </div>
          <BlurLine
            text="Support Copilot"
            t={tWord}
            gap={0.055}
            dy={40}
            style={{ fontFamily: GEIST, fontWeight: 800, fontSize: 138, letterSpacing: '-0.04em', color: T.ink }}
          />
        </div>
        <div style={{ marginTop: 44 }}>
          <BlurLine
            text="The support bot that shows its sources."
            t={tTag}
            gap={0.04}
            dy={26}
            style={{ fontFamily: INTER, fontWeight: 400, fontSize: 52, color: T.muted }}
          />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
