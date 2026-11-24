// Shot 6 — "Point it at a docs site". Real sources page; the "Add source URL" button is pressed,
// the real dialog grows out of it (scale + travel from the button, landing with y1 > 1), the URL
// types in at human speed, then the primary action gets one highlight ring. Custom shot (no
// library card for a dialog morph) — SPEC §4; verified with stills.
import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
// (the dialog overlay is the admin's own bg-black/50, drawn here; no screenshot of it)
import layout from '../../public/layout.json';
import { PageCam } from '../lib/PageCam';
import { LAND, T, clamp } from '../theme';
import { TypingMask, typingFrames } from './Typing';

export const SOURCES_DURATION = 170;

const S = (layout as any).sources as {
  button: { x: number; y: number; w: number; h: number };
  dialog: { x: number; y: number; w: number; h: number };
  input: { x: number; y: number; w: number; h: number; textW: number; pad: number; text: string };
  submit: { x: number; y: number; w: number; h: number };
};

const PRESS = 16; // button press
const OPEN = 20; // dialog starts growing
const TYPE = 46; // URL typing starts
const TYPE_END = TYPE + typingFrames(S.input.text);
const RING = TYPE_END + 12;

export const Sources: React.FC = () => {
  const f = useCurrentFrame();
  const press = interpolate(f, [PRESS, PRESS + 2, PRESS + 6], [1, 0.95, 1], clamp);
  const grow = interpolate(f, [OPEN, OPEN + 18], [0, 1], { ...clamp, easing: LAND });
  const growOp = interpolate(f, [OPEN, OPEN + 6], [0, 1], clamp);
  const dim = interpolate(f, [OPEN, OPEN + 10], [0, 1], clamp);
  const b = S.button;
  const d = S.dialog;
  const bx = b.x + b.w / 2;
  const by = b.y + b.h / 2;
  const dx = d.x + d.w / 2;
  const dy = d.y + d.h / 2;
  // camera: settle on the page, then ease toward the dialog while the URL types
  const cam = [
    { frame: 0, cx: 960, cy: 540, zoom: 1.0 },
    { frame: OPEN, cx: 1010, cy: 520, zoom: 1.04 },
    { frame: TYPE_END, cx: dx, cy: dy - 10, zoom: 1.22 },
  ];
  const local = { x: S.input.x - d.x, y: S.input.y - d.y, w: S.input.w, h: S.input.h };
  const ring = interpolate(f, [RING, RING + 14], [0, 1], clamp);
  return (
    <AbsoluteFill>
      <PageCam src="textures/sources-backplate.png" pageH={1080} keys={cam}>
        {/* the dialog overlay, as the real app draws it (shadcn Dialog: bg-black/50) */}
        <div style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, background: 'rgba(0,0,0,0.5)', opacity: dim }} />
        {/* pressed button */}
        {f < OPEN + 8 ? (
          <div style={{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, borderRadius: 8, overflow: 'hidden', transform: `scale(${press})` }}>
            <Img src={staticFile('textures/sources-backplate.png')} style={{ position: 'absolute', left: -b.x, top: -b.y, width: 1920, height: 1080 }} />
          </div>
        ) : null}
        {/* dialog grows out of the button */}
        {f >= OPEN ? (
          <div
            style={{
              position: 'absolute', left: d.x, top: d.y, width: d.w, height: d.h,
              transform: `translate(${(bx - dx) * (1 - grow)}px, ${(by - dy) * (1 - grow)}px) scale(${0.12 + 0.88 * grow})`,
              transformOrigin: 'center center', opacity: growOp,
              borderRadius: 14, overflow: 'hidden', boxShadow: '0 30px 80px rgba(15,23,42,.28)',
            }}
          >
            <Img src={staticFile(f < TYPE ? 'textures/modal-empty.png' : 'textures/modal-filled.png')} style={{ width: d.w, height: d.h, display: 'block' }} />
            {f >= TYPE ? (
              <TypingMask f={f} start={TYPE} text={S.input.text} field={local} padLeft={S.input.pad} textWidth={S.input.textW} prefix={(S.input as any).prefix} />
            ) : null}
          </div>
        ) : null}
        {/* one highlight ring on the primary action */}
        {ring > 0 && ring < 1 ? (
          <div
            style={{
              position: 'absolute', left: S.submit.x - 6 * ring, top: S.submit.y - 6 * ring,
              width: S.submit.w + 12 * ring, height: S.submit.h + 12 * ring, borderRadius: 10,
              border: `3px solid ${T.primary}`, opacity: 0.8 * (1 - ring),
            }}
          />
        ) : null}
      </PageCam>
    </AbsoluteFill>
  );
};
