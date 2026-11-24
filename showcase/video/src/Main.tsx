// Full timeline. SHOTS is the single source of truth: captions and SFX are pinned relative to
// shot starts (sound-design §4.5), so moving a shot moves its sound.
import React from 'react';
import { AbsoluteFill, Audio, Easing, interpolate, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { Dashboard, DASHBOARD_DURATION } from './scenes/Dashboard';
import { Metric, METRIC_DURATION, lockFrame, DIGITS } from './scenes/Metric';
import { Open, OPEN_DURATION } from './scenes/Open';
import { Outro, OUTRO_DURATION } from './scenes/Outro';
import { Sources, SOURCES_DURATION } from './scenes/Sources';
import { Caption, TitleCard } from './scenes/Text';
import { typingFrames } from './scenes/Typing';
import { ANSWER_DURATION, ANSWER_TIMES as A, AnswerShot, IDK_DURATION, IDK_TIMES as K, IdkShot } from './scenes/Widget';
import { FontFaces, clamp } from './theme';
import layout from '../public/layout.json';

// C-style focus hand-off between shots (shot-transitions card): the outgoing shot blurs 0→8px and
// fades over the overlap while the incoming one starts 2f later and pulls focus 8px→0.
export const OVERLAP = 14;

const TITLE_DURATION = 90; // 64f blur-slide window + ~8f rest; the hand-off starts at 76
const durations = {
  open: OPEN_DURATION,
  answer: ANSWER_DURATION,
  title1: TITLE_DURATION,
  idk: IDK_DURATION,
  dashboard: DASHBOARD_DURATION,
  sources: SOURCES_DURATION,
  title2: TITLE_DURATION,
  metric: METRIC_DURATION,
  outro: OUTRO_DURATION,
};
type ShotId = keyof typeof durations;
const ORDER: ShotId[] = ['open', 'answer', 'title1', 'idk', 'dashboard', 'sources', 'title2', 'metric', 'outro'];

export const SHOTS = (() => {
  const out = {} as Record<ShotId, { from: number; duration: number }>;
  let from = 0;
  for (const id of ORDER) {
    out[id] = { from, duration: durations[id] };
    from += durations[id] - OVERLAP;
  }
  return out;
})();
export const TOTAL = SHOTS.outro.from + SHOTS.outro.duration;

const Fx: React.FC<{ duration: number; first?: boolean; last?: boolean; children: React.ReactNode }> = ({ duration, first, last, children }) => {
  const f = useCurrentFrame();
  const inT = first ? interpolate(f, [0, 8], [0, 1], clamp) : interpolate(f, [2, 2 + OVERLAP - 2], [0, 1], { ...clamp, easing: Easing.bezier(0.3, 0, 0.2, 1) });
  const outT = last ? 0 : interpolate(f, [duration - OVERLAP, duration], [0, 1], { ...clamp, easing: Easing.bezier(0.45, 0, 0.3, 1) });
  const blur = (first ? 0 : (1 - inT) * 8) + outT * 8;
  return (
    <AbsoluteFill style={{ opacity: inT * (1 - outT), filter: blur > 0.01 ? `blur(${blur}px)` : undefined, transform: `translateX(${(first ? 0 : (1 - inT) * -40) + outT * -50}px)` }}>
      {children}
    </AbsoluteFill>
  );
};

const SCENES: Record<ShotId, React.FC> = {
  open: Open,
  answer: AnswerShot,
  title1: () => <TitleCard title="No made-up answers." duration={TITLE_DURATION} />,
  idk: IdkShot,
  dashboard: Dashboard,
  sources: Sources,
  title2: () => <TitleCard title="Accuracy you can measure." accent={['measure.']} duration={TITLE_DURATION} />,
  metric: Metric,
  outro: Outro,
};

// maxWidth: widget shots keep clear of the panel on the right; full-width shots can run wider
export const CAPTIONS: { shot: ShotId; from: number; to: number; text: string; maxWidth?: number }[] = [
  { shot: 'answer', from: A.send + 4, to: ANSWER_DURATION - 12, text: 'Every answer cites its source.' },
  { shot: 'idk', from: K.send + 4, to: IDK_DURATION - 12, text: 'It says “I don’t know” and takes a message.' },
  // ends before the static so the documentation-gaps table is visible uncovered
  { shot: 'dashboard', from: 14, to: 116, text: 'See answer quality and documentation gaps.', maxWidth: 1600 },
  { shot: 'sources', from: 14, to: SOURCES_DURATION - 12, text: 'Add a docs site or upload PDFs.' },
];

// Output lag: not measured for this pipeline. The skill's measurement for the same Remotion → AAC
// path is ~1.3f (aesthetic-rules S5), so every cue is pulled 1 frame earlier.
const LAT = 1;
const sources = (layout as any).sources;
const idk = (layout as any).idk;
const W = (layout as any).widget;
type Sfx = { at: number; src: string; volume: number; dur?: number; note: string };
const s = (shot: ShotId, offset: number) => SHOTS[shot].from + offset;
export const SFX: Sfx[] = [
  { at: s('open', 8), src: 'transition-soft', volume: 0.35, note: 'logo chip lands' },
  { at: s('answer', 4), src: 'whoosh-fast', volume: 0.22, note: 'camera pushes onto the widget' },
  { at: s('answer', A.type), src: 'keyboard', volume: 0.32, dur: typingFrames(W.composerText?.text), note: 'question typed' },
  { at: s('answer', A.send), src: 'switch-click-quick', volume: 0.4, note: 'send' },
  { at: s('answer', A.user), src: 'pop-electric', volume: 0.16, note: 'question bubble lands' },
  { at: s('answer', A.blocks[0]), src: 'transition-soft', volume: 0.24, note: 'answer summary lands' },
  { at: s('answer', A.sources), src: 'whoosh-fast', volume: 0.18, note: 'sources converge' },
  { at: s('answer', A.pulse), src: 'click-camera', volume: 0.3, note: 'completion pulse' },
  { at: s('title1', 2), src: 'swoosh-quick', volume: 0.28, note: 'title card' },
  { at: s('idk', K.type), src: 'keyboard', volume: 0.32, dur: typingFrames(idk.composerText?.text), note: 'question typed' },
  { at: s('idk', K.send), src: 'switch-click-quick', volume: 0.4, note: 'send' },
  { at: s('idk', K.user), src: 'pop-electric', volume: 0.16, note: 'question bubble lands' },
  { at: s('idk', K.idk), src: 'transition-soft', volume: 0.24, note: '"I don\'t know" lands' },
  { at: s('idk', K.form), src: 'whoosh-fast', volume: 0.18, note: 'lead form converges' },
  { at: s('idk', K.name), src: 'keyboard', volume: 0.3, dur: typingFrames(idk.fields.name?.text), note: 'name typed' },
  { at: s('idk', K.email), src: 'keyboard', volume: 0.3, dur: typingFrames(idk.fields.email?.text), note: 'email typed' },
  { at: s('idk', K.cursor + 2), src: 'swoosh-quick', volume: 0.16, note: 'cursor glides in' },
  { at: s('idk', K.click), src: 'click-camera', volume: 0.55, note: 'Send clicked (loudest UI hit)' },
  { at: s('idk', K.click + 1), src: 'swoosh-quick', volume: 0.22, note: 'punch-in' },
  { at: s('dashboard', 20), src: 'whoosh-big', volume: 0.34, note: 'crane rise' },
  { at: s('sources', 16), src: 'switch-click-quick', volume: 0.38, note: 'Add source URL pressed' },
  { at: s('sources', 20), src: 'swoosh-quick', volume: 0.28, note: 'dialog grows out of the button' },
  { at: s('sources', 46), src: 'keyboard', volume: 0.3, dur: typingFrames(sources.input.text), note: 'URL typed' },
  { at: s('title2', 2), src: 'swoosh-quick', volume: 0.28, note: 'title card' },
  ...DIGITS.map((_, i) => ({
    at: s('metric', lockFrame(i)),
    src: i % 2 ? 'typewriter-hit-hard' : 'typewriter-hit-soft',
    volume: 0.5 - i * 0.06,
    note: `digit ${i + 1} locks`,
  })),
  { at: s('metric', lockFrame(DIGITS.length - 1) + 1), src: 'bass-hit-short', volume: 0.34, note: 'value confirmed' },
  { at: s('outro', -24), src: 'riser-cine', volume: 0.34, dur: 70, note: 'riser into the group photo' },
  { at: s('outro', 44), src: 'impact-deep-whoosh', volume: 0.55, dur: OUTRO_DURATION - 44, note: 'wordmark stamp (SFX peak), tail decays to the end' },
  { at: s('outro', 62), src: 'sparkle', volume: 0.32, dur: 90, note: 'rule draws' },
];

const Bgm: React.FC = () => (
  <Audio
    src={staticFile('audio/bgm-tech-house.mp3')}
    volume={(f) => interpolate(f, [0, 24, TOTAL - 40, TOTAL - 4], [0, 0.3, 0.3, 0], clamp)}
  />
);

export const Main: React.FC<{ bgm?: boolean }> = ({ bgm = true }) => (
  <AbsoluteFill style={{ background: '#F8FAFC' }}>
    <FontFaces />
    {ORDER.map((id, i) => (
      <Sequence key={id} from={SHOTS[id].from} durationInFrames={SHOTS[id].duration} name={id}>
        <Fx duration={SHOTS[id].duration} first={i === 0} last={i === ORDER.length - 1}>
          {React.createElement(SCENES[id])}
        </Fx>
      </Sequence>
    ))}
    {CAPTIONS.map((c) => (
      <Sequence key={c.shot} from={SHOTS[c.shot].from + c.from} durationInFrames={c.to - c.from} name={`caption-${c.shot}`}>
        <Caption text={c.text} duration={c.to - c.from} maxWidth={c.maxWidth} />
      </Sequence>
    ))}
    {bgm ? <Bgm /> : null}
    {SFX.filter((x) => x.dur === undefined || x.dur > 0).map((x, i) => (
      <Sequence key={i} from={Math.max(0, x.at - LAT)} durationInFrames={x.dur ?? 90} name={`sfx-${x.src}`}>
        <Audio src={staticFile(`audio/${x.src}.mp3`)} volume={x.volume} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
