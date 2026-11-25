// Shot 0: the problem. Customer questions pile up in a feed, accelerating (R2: batch entry
// gets faster, then rests), the same few questions repeating; the right-hand line changes with
// the narration ("same questions" → "answered one by one" → "or worse, guessed"); a generic
// chatbot's made-up answer lands on top and gets stamped. Hand-built (non-replication scene);
// beat frames come from the narration so picture and voice stay together.
import React from 'react';
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from 'remotion';
import { BlurLine } from './Text';
import { Backdrop, GEIST, INTER, LAND, T, clamp } from '../theme';

const QUESTIONS: [string, string, string][] = [
  ['Where’s my order?', 'MR', '#f59e0b'],
  ['How do refunds work?', 'AK', '#10b981'],
  ['Do you ship to Canada?', 'JS', '#6366f1'],
  ['Where’s my order?', 'TL', '#ef4444'],
  ['How do I reset my password?', 'PN', '#0ea5e9'],
  ['How do refunds work?', 'DB', '#a855f7'],
  ['Where’s my order?', 'CW', '#14b8a6'],
  ['Can I pay with PayPal?', 'EO', '#f97316'],
  ['Where’s my order?', 'HV', '#84cc16'],
  ['How do refunds work?', 'SG', '#ec4899'],
];

const CARD_H = 92;
const GAP = 16;
const COL_X = 150;
const COL_W = 640;
const TOP = 150;

export type ProblemBeats = { questionsEnd: number; manual: number; guess: number };

const Bubble: React.FC<{ text: string; initials: string; color: string; style?: React.CSSProperties }> = ({ text, initials, color, style }) => (
  <div
    style={{
      position: 'absolute', left: 0, width: COL_W, height: CARD_H, borderRadius: 22, background: '#fff',
      border: `1px solid ${T.border}`, boxShadow: '0 14px 34px rgba(15,23,42,.08)',
      display: 'flex', alignItems: 'center', gap: 22, padding: '0 28px', ...style,
    }}
  >
    <div style={{ width: 52, height: 52, borderRadius: 26, background: color, color: '#fff', display: 'grid', placeItems: 'center', fontFamily: GEIST, fontWeight: 700, fontSize: 20, flex: '0 0 auto' }}>
      {initials}
    </div>
    <div style={{ fontFamily: INTER, fontWeight: 500, fontSize: 32, color: T.ink, whiteSpace: 'nowrap' }}>{text}</div>
  </div>
);

const Headline: React.FC<{ f: number; from: number; to: number; title: string; sub: string }> = ({ f, from, to, title, sub }) => {
  if (f < from - 2 || f > to + 12) return null;
  const tTitle = interpolate(f, [from, from + 40], [0, 1], clamp);
  const tSub = interpolate(f, [from + 14, from + 54], [0, 1], clamp);
  const out = interpolate(f, [to, to + 10], [1, 0], clamp);
  return (
    <div style={{ position: 'absolute', left: 880, top: 380, width: 980, opacity: out, filter: `blur(${(1 - out) * 8}px)` }}>
      <BlurLine text={title} t={tTitle} gap={0.08} dy={36} style={{ justifyContent: 'flex-start', fontFamily: GEIST, fontWeight: 800, fontSize: 82, letterSpacing: '-0.035em', color: T.ink, lineHeight: 1.05 }} />
      <div style={{ marginTop: 22 }}>
        <BlurLine text={sub} t={tSub} gap={0.05} dy={22} style={{ justifyContent: 'flex-start', fontFamily: INTER, fontSize: 40, color: T.muted }} />
      </div>
    </div>
  );
};

export const Problem: React.FC<{ beats: ProblemBeats; duration: number }> = ({ beats, duration }) => {
  const f = useCurrentFrame();
  const N = QUESTIONS.length;
  // accelerating arrivals: gaps shrink from ~20f to ~4f, then a rest before the next beat
  const cues = problemCues(beats);


  // the feed: newest on top, older ones pushed down; positions ease to their slot
  const feedY = (i: number) => {
    // number of bubbles that arrived after i (each pushes i down one slot)
    let pushed = 0;
    for (let j = i + 1; j < N; j++) pushed += interpolate(f, [cues[j], cues[j] + 10], [0, 1], { ...clamp, easing: Easing.bezier(0.2, 0.75, 0.25, 1) });
    return TOP + pushed * (CARD_H + GAP);
  };

  const botAt = beats.guess + 6;
  const bot = interpolate(f, [botAt, botAt + 14], [0, 1], { ...clamp, easing: LAND });
  const stampAt = botAt + 34;
  const stamp = interpolate(f, [stampAt, stampAt + 10], [0, 1], { ...clamp, easing: LAND });
  const strike = interpolate(f, [stampAt - 6, stampAt + 4], [0, 1], { ...clamp, easing: Easing.bezier(0.3, 0, 0.2, 1) });
  const shiftForBot = interpolate(f, [botAt, botAt + 12], [0, CARD_H + 40], { ...clamp, easing: Easing.bezier(0.2, 0.75, 0.25, 1) });
  const dim = interpolate(f, [beats.manual, beats.manual + 20], [0, 1], clamp);

  return (
    <AbsoluteFill>
      <Backdrop />
      {/* fade the feed into the bottom edge */}
      <div style={{ position: 'absolute', left: COL_X, top: 0, width: COL_W + 60, height: 1080, overflow: 'hidden', maskImage: 'linear-gradient(to bottom, #000 72%, transparent 96%)', WebkitMaskImage: 'linear-gradient(to bottom, #000 72%, transparent 96%)' }}>
        {QUESTIONS.map(([text, ini, color], i) => {
          if (f < cues[i]) return null;
          const t = interpolate(f, [cues[i], cues[i] + 12], [0, 1], { ...clamp, easing: LAND });
          const o = interpolate(f, [cues[i], cues[i] + 4], [0, 1], clamp);
          return (
            <Bubble
              key={i}
              text={text}
              initials={ini}
              color={color}
              style={{
                top: feedY(i) + shiftForBot,
                opacity: o * (1 - 0.35 * dim),
                transform: `translateY(${(1 - t) * -40}px) scale(${0.92 + 0.08 * t})`,
                transformOrigin: '20% 0%',
              }}
            />
          );
        })}
        {/* a generic chatbot's confident, made-up answer lands on top */}
        {f >= botAt ? (
          <div
            style={{
              position: 'absolute', left: 0, top: TOP, width: COL_W, height: CARD_H + 24, borderRadius: 22, background: '#fff',
              border: `2px solid ${stamp > 0 ? '#fca5a5' : T.border}`, boxShadow: '0 18px 40px rgba(15,23,42,.12)',
              padding: '18px 28px', opacity: Math.min(1, bot * 1.5), transform: `translateY(${(1 - bot) * -50}px) scale(${0.94 + 0.06 * bot})`,
            }}
          >
            <div style={{ fontFamily: INTER, fontSize: 22, color: T.muted, fontWeight: 600 }}>Generic chatbot</div>
            <div style={{ position: 'relative', display: 'inline-block', marginTop: 6, fontFamily: INTER, fontWeight: 500, fontSize: 32, color: T.ink }}>
              Refunds arrive within 24 hours!
              <div style={{ position: 'absolute', left: -4, right: -4, top: '54%', height: 4, borderRadius: 2, background: '#ef4444', transform: `scaleX(${strike})`, transformOrigin: 'left center' }} />
            </div>
          </div>
        ) : null}
      </div>
      {stamp > 0 ? (
        <div
          style={{
            position: 'absolute', left: COL_X + COL_W - 190, top: TOP - 22, padding: '10px 22px', borderRadius: 14,
            background: '#ef4444', color: '#fff', fontFamily: GEIST, fontWeight: 800, fontSize: 30, letterSpacing: '0.02em',
            transform: `rotate(-6deg) scale(${1.5 - 0.5 * stamp})`, opacity: Math.min(1, stamp * 2), boxShadow: '0 10px 24px rgba(239,68,68,.35)',
          }}
        >
          Made up
        </div>
      ) : null}

      <Headline f={f} from={6} to={beats.manual - 4} title="The same questions." sub="Every single day." />
      <Headline f={f} from={beats.manual + 4} to={beats.guess - 4} title="Answered one by one." sub="While more keep arriving." />
      <Headline f={f} from={beats.guess + 4} to={duration + 20} title="Or worse, guessed." sub="Most chatbots make answers up." />
    </AbsoluteFill>
  );
};

/** Arrival frames of the question bubbles (exported for the SFX cue list). */
export const problemCues = (beats: ProblemBeats): number[] =>
  QUESTIONS.map((_, i) => Math.round(8 + (beats.questionsEnd - 8) * Math.pow(i / (QUESTIONS.length - 1), 0.62)));
