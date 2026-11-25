// Full timeline, driven by the voice-over. SHOTS is the single source of truth: narration,
// captions and SFX are pinned relative to shot starts (sound-design §4.5), and every shot is at
// least as long as its narration line plus a breath, so picture and voice never drift apart.
import React from 'react';
import { AbsoluteFill, Audio, Easing, interpolate, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { Dashboard, DASHBOARD_DURATION } from './scenes/Dashboard';
import { Metric, METRIC_DURATION, lockFrame, DIGITS } from './scenes/Metric';
import { Open, OPEN_DURATION } from './scenes/Open';
import { Outro, OUTRO_DURATION } from './scenes/Outro';
import { Problem, problemCues, type ProblemBeats } from './scenes/Problem';
import { Sources, SOURCES_DURATION } from './scenes/Sources';
import { Caption } from './scenes/Text';
import { typingFrames } from './scenes/Typing';
import { ANSWER_DURATION, ANSWER_TIMES as A, AnswerShot, IDK_DURATION, IDK_TIMES as K, IdkShot } from './scenes/Widget';
import { FontFaces, clamp } from './theme';
import layout from '../public/layout.json';
import vo from '../public/vo/timing.json';

// C-style focus hand-off between shots (shot-transitions card): the outgoing shot blurs 0→8px and
// fades over the overlap while the incoming one starts 2f later and pulls focus 8px→0.
export const OVERLAP = 14;
const FPS = 30;
const TAIL = 18; // breath after a narration line before the hand-off starts

type ShotId = 'problem' | 'open' | 'answer' | 'idk' | 'dashboard' | 'sources' | 'metric' | 'outro';
const ORDER: ShotId[] = ['problem', 'open', 'answer', 'idk', 'dashboard', 'sources', 'metric', 'outro'];

type VoLine = { dur: number; start: number; end: number }; // seconds: clip length, speech span
const VO = vo as Record<string, VoLine>;
// which narration line plays over which shot, and when it starts (frames into the shot)
const VO_FOR: Record<ShotId, { id: string; at: number }> = {
  problem: { id: 'problem', at: 12 },
  open: { id: 'brand', at: 14 },
  answer: { id: 'answer', at: 10 },
  idk: { id: 'idk', at: 8 },
  dashboard: { id: 'dashboard', at: 10 },
  sources: { id: 'sources', at: 10 },
  metric: { id: 'trust', at: 8 },
  outro: { id: 'outro', at: 44 }, // as the wordmark lands
};
const voEnd = (s: ShotId) => VO_FOR[s].at + Math.ceil((VO[VO_FOR[s].id]?.dur ?? 0) * FPS);

const MIN: Record<ShotId, number> = {
  problem: 300,
  open: OPEN_DURATION,
  answer: ANSWER_DURATION,
  idk: IDK_DURATION,
  dashboard: DASHBOARD_DURATION,
  sources: SOURCES_DURATION,
  metric: METRIC_DURATION,
  outro: OUTRO_DURATION,
};
const durationOf = (s: ShotId) => Math.max(MIN[s], voEnd(s) + TAIL + (s === 'outro' ? 30 : OVERLAP));

export const SHOTS = (() => {
  const out = {} as Record<ShotId, { from: number; duration: number }>;
  let from = 0;
  for (const id of ORDER) {
    out[id] = { from, duration: durationOf(id) };
    from += out[id].duration - OVERLAP;
  }
  return out;
})();
export const TOTAL = SHOTS.outro.from + SHOTS.outro.duration;

// Problem beats follow the narration: "…the same questions. Where's my order? How do refunds
// work?" (bubbles pile up) → "Your team answers them one by one," → "and many chatbots guess."
const PROBLEM_BEATS: ProblemBeats = (() => {
  const v = VO.problem ?? { dur: 10, start: 0, end: 10 };
  const at = (frac: number) => Math.round(VO_FOR.problem.at + (v.start + frac * (v.end - v.start)) * FPS);
  return { questionsEnd: at(0.5), manual: at(0.56), guess: at(0.8) };
})();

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
  problem: () => <Problem beats={PROBLEM_BEATS} duration={SHOTS.problem.duration} />,
  open: Open,
  answer: AnswerShot,
  idk: IdkShot,
  dashboard: Dashboard,
  sources: Sources,
  metric: Metric,
  outro: () => <Outro duration={SHOTS.outro.duration} />,
};

// Short on-screen lines for people watching muted; the narration says the full sentence.
// maxWidth: widget shots keep clear of the panel on the right; full-width shots can run wider.
export const CAPTIONS: { shot: ShotId; from: number; to: number; text: string; maxWidth?: number }[] = [
  // captions end before the camera moves in (citation close-up, Send click) so they never cover the panel
  { shot: 'answer', from: A.send + 4, to: A.cite, text: 'Clear answers, with the page they came from.' },
  { shot: 'idk', from: K.send + 4, to: K.click - 2, text: 'No made-up answers. It takes a message instead.' },
  // ends before the static so the documentation-gaps table is visible uncovered
  { shot: 'dashboard', from: 26, to: 116, text: 'See what customers ask, and what’s missing.', maxWidth: 1600 },
  { shot: 'sources', from: 14, to: SHOTS.sources.duration - 12, text: 'Add your help site or upload your guides.', maxWidth: 1600 },
];

// Output lag: not measured for this pipeline. The skill's measurement for the same Remotion → AAC
// path is ~1.3f (aesthetic-rules S5), so every cue is pulled 1 frame earlier.
const LAT = 1;
const sources = (layout as any).sources;
const idk = (layout as any).idk;
const W = (layout as any).widget;
type Sfx = { at: number; src: string; volume: number; dur?: number; note: string };
const s = (shot: ShotId, offset: number) => SHOTS[shot].from + offset;
const cues = problemCues(PROBLEM_BEATS);
// Narration carries the film: effects sit ~30 % lower than in the music-only cut.
export const SFX: Sfx[] = [
  // question bubbles: a few soft pops, decreasing, then one swoosh once they come too fast to count (S2)
  ...cues.slice(0, 4).map((c, i) => ({ at: s('problem', c), src: 'pop-electric', volume: 0.12 - i * 0.02, note: `question ${i + 1} lands` })),
  { at: s('problem', cues[4]), src: 'whoosh-fast', volume: 0.12, note: 'questions pile up faster' },
  { at: s('problem', PROBLEM_BEATS.guess + 6), src: 'swoosh-quick', volume: 0.16, note: 'generic chatbot answer lands' },
  { at: s('problem', PROBLEM_BEATS.guess + 40), src: 'bass-hit-short', volume: 0.24, note: '"Made up" stamp' },
  { at: s('open', 8), src: 'transition-soft', volume: 0.24, note: 'logo chip lands' },
  { at: s('answer', 4), src: 'whoosh-fast', volume: 0.14, note: 'camera pushes onto the widget' },
  { at: s('answer', A.type), src: 'keyboard', volume: 0.22, dur: typingFrames(W.composerText?.text), note: 'question typed' },
  { at: s('answer', A.send), src: 'switch-click-quick', volume: 0.28, note: 'send' },
  { at: s('answer', A.blocks[0]), src: 'transition-soft', volume: 0.16, note: 'answer starts' },
  { at: s('answer', A.sources), src: 'whoosh-fast', volume: 0.12, note: 'source card converges' },
  { at: s('answer', A.pulse), src: 'click-camera', volume: 0.2, note: 'completion pulse' },
  { at: s('idk', K.type), src: 'keyboard', volume: 0.22, dur: typingFrames(idk.composerText?.text), note: 'question typed' },
  { at: s('idk', K.send), src: 'switch-click-quick', volume: 0.28, note: 'send' },
  { at: s('idk', K.idk), src: 'transition-soft', volume: 0.16, note: '"I don\'t know" lands' },
  { at: s('idk', K.form), src: 'whoosh-fast', volume: 0.12, note: 'contact form converges' },
  { at: s('idk', K.name), src: 'keyboard', volume: 0.2, dur: typingFrames(idk.fields.name?.text), note: 'name typed' },
  { at: s('idk', K.email), src: 'keyboard', volume: 0.2, dur: typingFrames(idk.fields.email?.text), note: 'email typed' },
  { at: s('idk', K.click), src: 'click-camera', volume: 0.38, note: 'Send clicked' },
  { at: s('dashboard', 20), src: 'whoosh-big', volume: 0.22, note: 'camera rises over the dashboard' },
  { at: s('sources', 16), src: 'switch-click-quick', volume: 0.26, note: 'Add source pressed' },
  { at: s('sources', 20), src: 'swoosh-quick', volume: 0.2, note: 'dialog grows out of the button' },
  { at: s('sources', 46), src: 'keyboard', volume: 0.2, dur: typingFrames(sources.input.text), note: 'address typed' },
  ...DIGITS.map((_, i) => ({
    at: s('metric', lockFrame(i)),
    src: i % 2 ? 'typewriter-hit-hard' : 'typewriter-hit-soft',
    volume: 0.34 - i * 0.04,
    note: `digit ${i + 1} locks`,
  })),
  { at: s('metric', lockFrame(DIGITS.length - 1) + 1), src: 'bass-hit-short', volume: 0.22, note: 'value confirmed' },
  { at: s('outro', -24), src: 'riser-cine', volume: 0.22, dur: 70, note: 'riser into the group photo' },
  { at: s('outro', 44), src: 'impact-deep-whoosh', volume: 0.36, dur: SHOTS.outro.duration - 44, note: 'wordmark stamp, tail decays to the end' },
  { at: s('outro', 62), src: 'sparkle', volume: 0.2, dur: 90, note: 'rule draws' },
];

// Music is a quiet bed under the voice.
const Bgm: React.FC = () => (
  <Audio src={staticFile('audio/bgm-tech-house.mp3')} volume={(f) => interpolate(f, [0, 30, TOTAL - 60, TOTAL - 4], [0, 0.1, 0.1, 0], clamp)} />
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
    {ORDER.map((id) =>
      VO[VO_FOR[id].id] ? (
        <Sequence key={`vo-${id}`} from={SHOTS[id].from + VO_FOR[id].at} durationInFrames={Math.ceil(VO[VO_FOR[id].id].dur * FPS) + 2} name={`vo-${id}`}>
          <Audio src={staticFile(`vo/${VO_FOR[id].id}.wav`)} volume={1} />
        </Sequence>
      ) : null,
    )}
    {bgm ? <Bgm /> : null}
    {SFX.filter((x) => x.dur === undefined || x.dur > 0).map((x, i) => (
      <Sequence key={i} from={Math.max(0, x.at - LAT)} durationInFrames={x.dur ?? 90} name={`sfx-${x.src}`}>
        <Audio src={staticFile(`audio/${x.src}.mp3`)} volume={x.volume} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
