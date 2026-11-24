// Shots 2 and 4 — the real widget on the public test page.
// Backplate: the page with the panel open and its message list empty. The message list content
// is a tall real screenshot ("strip"); each message is cut from it at its real slot (layout.json)
// and animated in place, inside the panel's real message window, with the list scrolling as the
// real widget does.
//  - answer (interaction/ai-stream-response): question bubble lands, the answer arrives block by
//    block (conclusion first, ≥12f hold before the next block), the sources block converges
//    (18px + 6px blur → 0, bezier(0.2,0.75,0.25,1)), one panel-level completion pulse, ≥15f rest.
//  - idk (interaction/input-trigger-moves A): "I don't know" + the lead form converges, the
//    fields type at human speed, the cursor arcs in with a wrist overshoot and clicks Send:
//    press + ripple + punch-in 1→1.4 about the click point, hold 20f, ease back; success state.
import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import layout from '../../public/layout.json';
import { PageCam } from '../lib/PageCam';
import { EASE, LAND, clamp } from '../theme';
import { Cursor, Ripple, cursorAt } from './Cursor';
import { TypingMask, typingFrames } from './Typing';

type Box = { x: number; y: number; w: number; h: number };
type Field = Box & { textW: number; pad: number; text: string };
type Strip = { strip: { w: number; h: number }; greeting: Box; user: Box; bot: Box; blocks: (Box & { tag: string; cls: string })[]; src: Box[] };

const L = layout as any;
const W = L.widget as { panel: Box; msgsWin: Box; composer: Box; composerText: Field; strip: Strip };
const STREAM = Easing.bezier(0.2, 0.75, 0.25, 1);

export const ANSWER_DURATION = 240;
export const IDK_DURATION = 270;

// A piece of a strip texture shown at its real slot (strip coordinates).
const Piece: React.FC<{ file: string; strip: Strip; box: Box; style?: React.CSSProperties; pad?: number }> = ({ file, strip, box, style, pad = 0 }) => (
  <div
    style={{
      position: 'absolute', left: box.x - pad, top: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2, overflow: 'hidden', ...style,
    }}
  >
    <Img src={staticFile(`textures/${file}`)} style={{ position: 'absolute', left: -(box.x - pad), top: -(box.y - pad), width: strip.strip.w, height: strip.strip.h }} />
  </div>
);

const pop = (f: number, at: number) => ({
  t: interpolate(f, [at, at + 10], [0, 1], { ...clamp, easing: LAND }),
  o: interpolate(f, [at, at + 4], [0, 1], clamp),
});

// Composer typing overlay (page coordinates), removed on send.
// The composer grows upward when the question wraps; `h` is the CSS height of composer-*.png (layout.json composerFilledH).
const ComposerTyping: React.FC<{ f: number; start: number; send: number; file: string; text: Field; h: number }> = ({ f, start, send, file, text, h }) => {
  if (f < start || f >= send) return null;
  const c = W.composer;
  return (
    <div style={{ position: 'absolute', left: c.x, top: c.y + c.h - h, width: c.w, height: h, overflow: 'hidden', borderRadius: 14 }}>
      <Img src={staticFile(`textures/${file}`)} style={{ width: c.w, height: h, display: 'block' }} />
      <TypingMask f={f} start={start} text={text.text} field={text} padLeft={text.pad} textWidth={text.textW} prefix={(text as any).prefix} inset={3} caretUntil={send} />
    </div>
  );
};

const panelCam = (zoom: number) => ({ cx: W.panel.x + W.panel.w / 2 - 60, cy: W.panel.y + W.panel.h / 2, zoom });

// ------------------------------------------------------------------------------------ answer
const A = {
  type: 34,
  send: 0,
  user: 0,
  blocks: [] as number[],
  sources: 0,
  pulse: 0,
};
A.send = A.type + typingFrames((W.composerText?.text as string) ?? '') + 4;
A.user = A.send + 2;
const answerBlocks = W.strip.blocks.filter((b) => b.cls !== 'sources' && b.cls !== 'actions');
// conclusion first: block 0, then ≥ 12f hold, then the rest at a tightening cadence
A.blocks = answerBlocks.map((_, i) => (i === 0 ? A.user + 16 : A.user + 16 + 22 + [0, 12, 23, 33, 42][Math.min(i - 1, 4)]));
A.sources = (A.blocks[A.blocks.length - 1] ?? A.user + 40) + 18;
A.pulse = A.sources + 18;

export const AnswerShot: React.FC = () => {
  const f = useCurrentFrame();
  const S = W.strip;
  const bot = S.bot;
  const srcBlock = S.blocks.find((b) => b.cls === 'sources');
  const actions = S.blocks.find((b) => b.cls === 'actions');
  const tail = srcBlock && actions ? { x: srcBlock.x, y: srcBlock.y, w: srcBlock.w, h: actions.y + actions.h - srcBlock.y } : null;

  // revealed height of the answer bubble: continuous, eased per block
  let revealBottom = bot.y; // strip y
  answerBlocks.forEach((b, i) => {
    const p = interpolate(f, [A.blocks[i], A.blocks[i] + 10], [0, 1], { ...clamp, easing: EASE });
    const prev = i === 0 ? bot.y : answerBlocks[i - 1].y + answerBlocks[i - 1].h;
    const end = b.y + b.h + (i === 0 ? 0 : 0);
    if (p > 0) revealBottom = Math.max(revealBottom, prev + (end - prev) * p);
  });
  if (f >= A.blocks[0]) revealBottom = Math.max(revealBottom, answerBlocks[0].y + 2); // top padding
  const srcT = interpolate(f, [A.sources, A.sources + 12], [0, 1], { ...clamp, easing: STREAM });
  const fullBottom = bot.y + bot.h;
  const shownBottom = f >= A.sources ? fullBottom : Math.min(fullBottom, revealBottom + 12);

  // the list follows the newest content, like the real widget
  const contentBottom = f < A.user ? S.greeting.y + S.greeting.h : f < A.blocks[0] ? S.user.y + S.user.h : shownBottom;
  const target = Math.max(0, contentBottom + 18 - W.msgsWin.h);
  const scroll = target; // contentBottom is already continuous

  const u = pop(f, A.user);
  const pulse = interpolate(f, [A.pulse, A.pulse + 5, A.pulse + 10], [0, 1, 0], clamp);
  const push = interpolate(f, [0, 40], [0, 1], { ...clamp, easing: Easing.bezier(0.33, 0, 0.15, 1) });
  const wide = { cx: 960, cy: 540, zoom: 1 };
  const close = panelCam(1.5);
  const cam = { cx: wide.cx + (close.cx - wide.cx) * push, cy: wide.cy + (close.cy - wide.cy) * push, zoom: 1 + 0.5 * push };

  return (
    <AbsoluteFill>
      <PageCam src="textures/widget-backplate.png" pageH={1080} keys={[{ frame: 0, ...cam }]} ease={(t) => t}>
        <ComposerTyping f={f} start={A.type} send={A.send} file="composer-question.png" text={W.composerText} h={(L.widget.composerFilledH as number) ?? 70} />
        <div style={{ position: 'absolute', left: W.msgsWin.x, top: W.msgsWin.y, width: W.msgsWin.w, height: W.msgsWin.h, overflow: 'hidden' }}>
          <div style={{ position: 'absolute', left: 0, top: -scroll, width: S.strip.w, height: S.strip.h }}>
            <Piece file="strip-answer.png" strip={S} box={S.greeting} />
            {f >= A.user ? (
              <Piece file="strip-answer.png" strip={S} box={S.user} style={{ opacity: u.o, transform: `scale(${0.86 + 0.14 * u.t})`, transformOrigin: '100% 100%' }} />
            ) : null}
            {f >= A.blocks[0] ? (
              <Piece file="strip-answer.png" strip={S} box={bot} style={{ clipPath: `inset(0 0 ${Math.max(0, bot.y + bot.h - shownBottom)}px 0 round 14px)` }} />
            ) : null}
            {tail && f >= A.sources ? (
              <>
                {/* cover the (already revealed) tail until the converging copy has landed */}
                {srcT < 1 ? <div style={{ position: 'absolute', left: tail.x - 2, top: tail.y - 2, width: tail.w + 4, height: tail.h + 4, background: '#F8FAFC' }} /> : null}
                <Piece
                  file="strip-answer.png"
                  strip={S}
                  box={tail}
                  style={{ opacity: srcT, transform: `translateY(${18 * (1 - srcT)}px)`, filter: `blur(${6 * (1 - srcT)}px)` }}
                />
              </>
            ) : null}
          </div>
        </div>
        {/* one panel-level completion pulse (no per-row glints, Q4) */}
        {pulse > 0 ? (
          <div
            style={{
              position: 'absolute', left: W.panel.x - 2, top: W.panel.y - 2, width: W.panel.w + 4, height: W.panel.h + 4, borderRadius: 18,
              boxShadow: `0 0 0 ${2 + 2 * pulse}px rgba(79,70,229,${0.25 + 0.3 * pulse})`,
            }}
          />
        ) : null}
      </PageCam>
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------ I don't know
const I = L.idk as {
  composerText: Field;
  empty: Strip;
  filled: Strip;
  success: Strip & { success: Box };
  fields: { form: Box; name: Field; email: Field; question: Box; submit: Box };
};
const K = { type: 8, send: 0, user: 0, idk: 0, form: 0, name: 0, email: 0, cursor: 0, click: 0 };
K.send = K.type + typingFrames(I.composerText?.text) + 4;
K.user = K.send + 2;
K.idk = K.user + 16;
K.form = K.idk + 20;
K.name = K.form + 22;
K.email = K.name + typingFrames(I.fields.name?.text) + 8;
K.cursor = K.email + typingFrames(I.fields.email?.text) - 6;
K.click = K.cursor + 36;

export const IdkShot: React.FC = () => {
  const f = useCurrentFrame();
  const E = I.empty;
  const fm = I.fields.form;
  const u = pop(f, K.user);
  const idkP = interpolate(f, [K.idk, K.idk + 10], [0, 1], { ...clamp, easing: EASE });
  const formT = interpolate(f, [K.form, K.form + 12], [0, 1], { ...clamp, easing: STREAM });
  const done = f >= K.click + 6;
  const successT = interpolate(f, [K.click + 6, K.click + 14], [0, 1], clamp);

  // scroll so the newest thing (bubble, then the whole form) is in view
  const want = (bottom: number) => Math.max(0, bottom + 18 - W.msgsWin.h);
  const s1 = want(E.user.y + E.user.h);
  const s2 = want(E.bot.y + E.bot.h);
  const s3 = Math.min(want(fm.y + fm.h), fm.y - 12);
  // after Send the form is replaced by a short success note, so the list clamps back up
  const s4 = want(I.success.success.y + I.success.success.h);
  const scrollAt = (t: number) =>
    t < K.idk ? interpolate(t, [K.user, K.user + 10], [0, s1], { ...clamp, easing: EASE })
      : t < K.form ? interpolate(t, [K.idk, K.idk + 12], [s1, s2], { ...clamp, easing: EASE })
        : t < K.click + 6 ? interpolate(t, [K.form, K.form + 18], [s2, s3], { ...clamp, easing: EASE })
          : interpolate(t, [K.click + 6, K.click + 16], [s3, s4], { ...clamp, easing: EASE });
  const scroll = scrollAt(f);

  // Send button in page coordinates; the punch-in pivot is frozen at the click
  const sendAt = (sc: number) => ({ x: W.msgsWin.x + I.fields.submit.x + I.fields.submit.w / 2, y: W.msgsWin.y + I.fields.submit.y + I.fields.submit.h / 2 - sc });
  const sendPage = sendAt(Math.min(scroll, scrollAt(K.click)));
  const clickPage = sendAt(scrollAt(K.click));
  const cam = panelCam(1.5);
  const toScreen = (p: { x: number; y: number }) => ({ x: 960 + (p.x - cam.cx) * cam.zoom, y: 540 + (p.y - cam.cy) * cam.zoom });
  const clickScreen = toScreen(clickPage);
  // punch-in about the click point: 1→1.4 (12f out-cubic), hold 20f, 18f back (inOut-cubic)
  const punch =
    f < K.click + 32
      ? interpolate(f, [K.click, K.click + 12], [1, 1.4], { ...clamp, easing: Easing.out(Easing.cubic) })
      : interpolate(f, [K.click + 32, K.click + 50], [1.4, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const press = interpolate(f, [K.click, K.click + 2, K.click + 6], [1, 0.94, 1], clamp);
  const dip = interpolate(f, [K.click, K.click + 2, K.click + 6], [0, 3, 0], clamp);
  const cursorFrom = { x: clickPage.x - 340, y: clickPage.y + 260 };
  const cur = f >= K.cursor ? cursorAt(f, cursorFrom, clickPage, K.cursor) : null;
  const cursorOp = interpolate(f, [K.cursor, K.cursor + 6], [0, 1], clamp);
  const hover = interpolate(f, [K.cursor + 30, K.cursor + 34], [0, 1], clamp);

  const formFile = f >= K.name ? 'strip-idk-filled.png' : 'strip-idk-empty.png';
  const formStrip = f >= K.name ? I.filled : E;

  return (
    <AbsoluteFill style={{ transform: `scale(${punch})`, transformOrigin: `${clickScreen.x}px ${clickScreen.y}px` }}>
      <PageCam src="textures/widget-backplate.png" pageH={1080} keys={[{ frame: 0, ...cam }]}>
        <ComposerTyping f={f} start={K.type} send={K.send} file="composer-idk.png" text={I.composerText} h={(L.idk.composerFilledH as number) ?? 51} />
        <div style={{ position: 'absolute', left: W.msgsWin.x, top: W.msgsWin.y, width: W.msgsWin.w, height: W.msgsWin.h, overflow: 'hidden' }}>
          <div style={{ position: 'absolute', left: 0, top: -scroll, width: E.strip.w, height: E.strip.h }}>
            <Piece file="strip-idk-empty.png" strip={E} box={E.greeting} />
            {f >= K.user ? (
              <Piece file="strip-idk-empty.png" strip={E} box={E.user} style={{ opacity: u.o, transform: `scale(${0.86 + 0.14 * u.t})`, transformOrigin: '100% 100%' }} />
            ) : null}
            {f >= K.idk ? (
              <Piece file="strip-idk-empty.png" strip={E} box={E.bot} style={{ clipPath: `inset(0 0 ${E.bot.h * (1 - idkP)}px 0 round 14px)` }} />
            ) : null}
            {f >= K.form && !done ? (
              <div style={{ position: 'absolute', left: 0, top: 0, opacity: formT, transform: `translateY(${18 * (1 - formT)}px)`, filter: `blur(${6 * (1 - formT)}px)` }}>
                <Piece file={formFile} strip={formStrip} box={fm} />
                {f >= K.name ? (
                  <TypingMask f={f} start={K.name} text={I.fields.name.text} field={I.fields.name} padLeft={I.fields.name.pad} textWidth={I.fields.name.textW} prefix={(I.fields.name as any).prefix} caretUntil={K.email} />
                ) : null}
                {f >= K.name && f < K.email ? (
                  // email not typed yet: hide the whole filled value
                  <div style={{ position: 'absolute', left: I.fields.email.x + 2, top: I.fields.email.y + 2, width: I.fields.email.w - 4, height: I.fields.email.h - 4, background: '#fff' }} />
                ) : null}
                {f >= K.email ? (
                  <TypingMask f={f} start={K.email} text={I.fields.email.text} field={I.fields.email} padLeft={I.fields.email.pad} textWidth={I.fields.email.textW} prefix={(I.fields.email as any).prefix} />
                ) : null}
                {/* pressed Send button */}
                {f >= K.click && f < K.click + 8 ? (
                  <div style={{ position: 'absolute', left: I.fields.submit.x, top: I.fields.submit.y, width: I.fields.submit.w, height: I.fields.submit.h, borderRadius: 8, overflow: 'hidden', transform: `scale(${press})`, filter: `brightness(${1 - 0.12 * hover})` }}>
                    <Img src={staticFile('textures/strip-idk-filled.png')} style={{ position: 'absolute', left: -I.fields.submit.x, top: -I.fields.submit.y, width: I.filled.strip.w, height: I.filled.strip.h }} />
                  </div>
                ) : null}
              </div>
            ) : null}
            {done ? <Piece file="strip-idk-success.png" strip={I.success} box={I.success.success} style={{ opacity: successT }} /> : null}
          </div>
        </div>
        <Ripple f={f} at={K.click} x={clickPage.x} y={clickPage.y} size={0.45} />
        {cur ? (
          <div style={{ position: 'absolute', left: 0, top: 0, opacity: cursorOp }}>
            <Cursor x={cur.x} y={cur.y} dip={dip} scale={0.75} />
          </div>
        ) : null}
      </PageCam>
    </AbsoluteFill>
  );
};

export const IDK_TIMES = K;
export const ANSWER_TIMES = A;
