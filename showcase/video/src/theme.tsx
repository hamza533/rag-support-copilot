import React from 'react';
import { AbsoluteFill, Easing, staticFile } from 'remotion';

// Design tokens from docs/ui/stitch-design.md (the admin's own palette).
export const T = {
  bg: '#F8FAFC',
  ink: '#0F172A',
  muted: '#64748B',
  primary: '#4F46E5',
  primarySoft: '#EEF2FF',
  ok: '#059669',
  border: '#E2E8F0',
};

export const GEIST = 'Geist, Inter, system-ui, sans-serif';
export const INTER = 'Inter, system-ui, sans-serif';

// Motion personality: professional / trustworthy (SPEC §1).
export const EASE = Easing.bezier(0, 0, 0.2, 1); // fades, pans
export const LAND = Easing.bezier(0.34, 1.4, 0.44, 1); // things that land (y1 > 1)
export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

// The admin's self-hosted Geist / Inter (copied by scripts/showcase/video-capture.mjs).
export const FontFaces: React.FC = () => (
  <style>{`
    @font-face{font-family:Geist;src:url(${staticFile('fonts/geist-latin.woff2')}) format('woff2');font-weight:100 900;font-display:block}
    @font-face{font-family:Inter;src:url(${staticFile('fonts/inter-latin.woff2')}) format('woff2');font-weight:100 900;font-display:block}
  `}</style>
);

/** Product background: slate-50 with the soft indigo / emerald light used in the portfolio slides. */
export const Backdrop: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill
    style={{
      background: `radial-gradient(1300px 820px at 88% -12%, #E0E7FF 0%, rgba(224,231,255,0) 62%),
        radial-gradient(1000px 700px at -8% 112%, #ECFDF5 0%, rgba(236,253,245,0) 58%), ${T.bg}`,
    }}
  >
    {children}
  </AbsoluteFill>
);

export const PLANE_PATH = ['M22 2 11 13', 'M22 2 15 22l-4-9-9-4 20-7z'];

export const Logo: React.FC<{ size: number; shadow?: boolean }> = ({ size, shadow = true }) => (
  <div
    style={{
      width: size,
      height: size,
      borderRadius: size * 0.27,
      background: T.primary,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxShadow: shadow ? `0 ${size * 0.18}px ${size * 0.5}px rgba(79,70,229,.35)` : undefined,
    }}
  >
    <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {PLANE_PATH.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  </div>
);
