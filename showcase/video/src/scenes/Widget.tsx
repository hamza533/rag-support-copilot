// Shots 2 and 4 — the real widget on the public test page.
// Backplate: the page with the panel open and its message list empty. The message list content
// is a tall real screenshot ("strip"); each message is cut from it at its real slot (layout.json)
// and animated in place, inside the panel's real message window, with the list scrolling as the
// real widget does. The camera never leaves the 1920px page texture.
//  - answer (interaction/ai-stream-response): wide establishing hold, push onto the panel, the
//    question types and lands, the answer arrives block by block (conclusion first, ≥12f hold
//    before the next block), the sources block converges (18px + 6px blur → 0,
//    bezier(0.2,0.75,0.25,1)), one panel-level completion pulse, then the camera pushes onto the
//    citation so "[4]" and the source card read at full size; rest ≥ 35f.
//  - idk (interaction/input-trigger-moves A): "I don't know" + the lead form converges, the
//    fields type, the cursor arcs in with a wrist overshoot, hovers (4f lift), clicks Send:
//    press + ripple + punch-in 1→1.4 about the click point, hold 20f, ease back; the form fades
//    into the success note; rest ≥ 35f.
import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import layout from '../../public/layout.json';
import { PageCam } from '../lib/PageCam';
import { EASE, LAND, clamp } from '../theme';
import { Cursor, Ripple, cursorAt } from './Cursor';
import { TypingMask, typingFrames } from './Typing';

type Box = { x: number; y: number; w: number; h: number };
type Field = Box & { textW: number; pad: number; text: string; prefix?: number[] };
type Strip = { strip: { w: number; h: number }; greeting: Box; user: Box; bot: Box; blocks: (Box & { tag: string; cls: string })[]; src: Box[] };

const L = layout as any;
const W = L.widget as { panel: Box; msgsWin: Box; composer: Box; composerText: Field; composerFilledH: number; strip: Strip };
const STREAM = Easing.bezier(0.2, 0.75, 0.25, 1);
const REST = 36; // true static before the hand-off (R1 / card rest)
const OUT = 14; // hand-off overlap (Main.tsx OVERLAP)

// A piece of a strip texture shown at its real slot (strip coordinates).
const Piece: React.FC<{ file: string; strip: Strip; box: Box; style?: React.CSSProperties }> = ({ file, strip, box, style }) => (
  <div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, overflow: 'hidden', ...style }}>
    <Img src={staticFile(`textures/${file}`)} style={{ position: 'absolute', left: -box.x, top: -box.y, width: strip.strip.w, height: strip.strip.h }} />
  </div>
);

const pop = (f: number, at: number) => ({
  t: interpolate(f, [at, at + 10], [0, 1], { ...clamp, easing: LAND }),
  o: interpolate(f, [at, at + 4], [0, 1], clamp),
});

// Composer typing overlay (page coordinates), removed on send. It grows upward when the question
// wraps; `h` is the CSS height of composer-*.png (layout.json composerFilledH).
const ComposerTyping: React.FC<{ f: number; start: number; send: number; file: string; text: Field; h: number }> = ({ f, start, send, file, text, h }) => {
  if (f < start || f >= send) return null;
  const c = W.composer;
  return (
    <div style={{ position: 'absolute', left: c.x, top: c.y + c.h - h, width: c.w, height: h, overflow: 'hidden', borderRadius: 14 }}>
      <Img src={staticFile(`textures/${file}`)} style={{ width: c.w, height: h, display: 'block' }} />
      <TypingMask
        f={f} start={start} text={text.text} field={text} padLeft={text.pad} textWidth={text.textW} prefix={text.prefix}
        inset={3} caretUntil={send} maxLines={h > 60 ? 2 : 1} bleedRight={8}
      />
    </div>
  );
};

// Keep the viewport inside the 1920×1080 page texture.
const inPage = (cx: number, cy: number, zoom: number) => ({
  cx: Math.min(Math.max(cx, 960 / zoom), 1920 - 960 / zoom),
  cy: Math.min(Math.max(cy, 540 / zoom), 1080 - 540 / zoom),
  zoom,
});
const PANEL_CAM = inPage(W.panel.x + W.panel.w / 2, W.panel.y + W.panel.h / 2, 1.5);
const lerpCam = (a: { cx: number; cy: number; zoom: number }, b: { cx: number; cy: number; zoom: number }, t: number) => ({
  cx: a.cx + (b.cx - a.cx) * t,
  cy: a.cy + (b.cy - a.cy) * t,
  zoom: a.zoom + (b.zoom - a.zoom) * t,
});
const CAM_EASE = Easing.bezier(0.33, 0, 0.15, 1);

// ------------------------------------------------------------------------------------ answer
const answerBlocks = W.strip.blocks.filter((b) => b.cls !== 'sources' && b.cls !== 'actions');
// a block reveals over ~1 frame per 4px of height (a long paragraph streams in line by line)
const revealFrames = (h: number) => Math.max(10, Math.round(h / 4));
export const ANSWER_TIMES = (() => {
  const pushStart = 28; // establishing hold on the customer's help page first
  const type = pushStart + 30;
  const send = type + typingFrames(W.composerText?.text) + 4;
  const user = send + 2;
  const blocks = answerBlocks.map((_, i) => (i === 0 ? user + 16 : user + 16 + 22 + [0, 12, 23, 33, 42][Math.min(i - 1, 4)]));
  const lastBlock = answerBlocks.length - 1;
  const sources = (blocks[lastBlock] ?? user + 40) + revealFrames(answerBlocks[lastBlock]?.h ?? 40) + 8;
  const pulse = sources + 14;
  const cite = pulse + 10; // push onto the citation
  const end = cite + 26 + REST + OUT;
  return { pushStart, type, send, user, blocks, sources, pulse, cite, end };
})();
const A = ANSWER_TIMES;
export const ANSWER_DURATION = A.end;

export const AnswerShot: React.FC = () => {
  const f = useCurrentFrame();
  const S = W.strip;
  const bot = S.bot;
  const srcBlock = S.blocks.find((b) => b.cls === 'sources');
  const actions = S.blocks.find((b) => b.cls === 'actions');
  const tail = srcBlock && actions ? { x: srcBlock.x, y: srcBlock.y, w: srcBlock.w, h: actions.y + actions.h - srcBlock.y } : null;

  // revealed height of the answer bubble: continuous, eased per block
  let revealBottom = bot.y;
  answerBlocks.forEach((b, i) => {
    const p = interpolate(f, [A.blocks[i], A.blocks[i] + revealFrames(b.h)], [0, 1], clamp);
    const prev = i === 0 ? bot.y : answerBlocks[i - 1].y + answerBlocks[i - 1].h;
    if (p > 0) revealBottom = Math.max(revealBottom, prev + (b.y + b.h - prev) * p);
  });
  const srcT = interpolate(f, [A.sources, A.sources + 12], [0, 1], { ...clamp, easing: STREAM });
  const fullBottom = bot.y + bot.h;
  const shownBottom = f >= A.sources ? fullBottom : Math.min(fullBottom, revealBottom + 12);

  // the list follows the newest content, like the real widget
  const contentBottom = f < A.user ? S.greeting.y + S.greeting.h : f < A.blocks[0] ? S.user.y + S.user.h : shownBottom;
  const scroll = Math.max(0, contentBottom + 18 - W.msgsWin.h);

  // camera: wide hold → panel → citation close-up (source card + the "[4]" line above it)
  const src = S.src[0];
  const lastBlock = answerBlocks[answerBlocks.length - 1];
  const finalScroll = Math.max(0, fullBottom + 18 - W.msgsWin.h);
  const citeTop = W.msgsWin.y + (lastBlock?.y ?? src.y) - finalScroll;
  const citeBottom = W.msgsWin.y + src.y + src.h - finalScroll;
  const CITE_CAM = inPage(W.msgsWin.x + src.x + src.w / 2, (citeTop + citeBottom) / 2 + 10, 2.3);
  const WIDE = { cx: 960, cy: 540, zoom: 1 };
  const toPanel = interpolate(f, [A.pushStart, A.pushStart + 40], [0, 1], { ...clamp, easing: CAM_EASE });
  const toCite = interpolate(f, [A.cite, A.cite + 26], [0, 1], { ...clamp, easing: CAM_EASE });
  const cam = toCite > 0 ? lerpCam(PANEL_CAM, CITE_CAM, toCite) : lerpCam(WIDE, PANEL_CAM, toPanel);

  const u = pop(f, A.user);
  const pulse = interpolate(f, [A.pulse, A.pulse + 5, A.pulse + 10], [0, 1, 0], clamp);

  return (
    <AbsoluteFill>
      <PageCam src="textures/widget-backplate.png" pageH={1080} keys={[{ frame: 0, ...cam }]} ease={(t) => t}>
        <ComposerTyping f={f} start={A.type} send={A.send} file="composer-question.png" text={W.composerText} h={W.composerFilledH ?? 70} />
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
                <Piece file="strip-answer.png" strip={S} box={tail} style={{ opacity: srcT, transform: `translateY(${18 * (1 - srcT)}px)`, filter: `blur(${6 * (1 - srcT)}px)` }} />
              </>
            ) : null}
          </div>
        </div>
        {toCite > 0 ? (
          <div style={{ position: 'absolute', left: 0, top: 0, width: W.panel.x - 12, height: 1080, backdropFilter: `blur(${6 * toCite}px)`, WebkitBackdropFilter: `blur(${6 * toCite}px)` }} />
        ) : null}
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
  composerFilledH: number;
  empty: Strip;
  filled: Strip;
  success: Strip & { success: Box };
  fields: { form: Box; name: Field; email: Field; question: Box; submit: Box };
};
export const IDK_TIMES = (() => {
  const type = 8;
  const send = type + typingFrames(I.composerText?.text) + 4;
  const user = send + 2;
  const idk = user + 16;
  const form = idk + 20;
  const name = form + 22;
  const email = name + typingFrames(I.fields.name?.text) + 8;
  const cursor = email + typingFrames(I.fields.email?.text) - 6;
  const click = cursor + 36;
  const end = click + 50 + REST + OUT; // punch-in 12 + hold 20 + back 18
  return { type, send, user, idk, form, name, email, cursor, click, end };
})();
const K = IDK_TIMES;
export const IDK_DURATION = K.end;

export const IdkShot: React.FC = () => {
  const f = useCurrentFrame();
  const E = I.empty;
  const fm = I.fields.form;
  const u = pop(f, K.user);
  const idkP = interpolate(f, [K.idk, K.idk + 10], [0, 1], { ...clamp, easing: EASE });
  const formT = interpolate(f, [K.form, K.form + 12], [0, 1], { ...clamp, easing: STREAM });
  const swap = interpolate(f, [K.click + 6, K.click + 14], [0, 1], clamp); // form → success note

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
  const sub = I.fields.submit;
  const clickPage = { x: W.msgsWin.x + sub.x + sub.w / 2, y: W.msgsWin.y + sub.y + sub.h / 2 - scrollAt(K.click) };
  const bubbleY = W.msgsWin.y + E.bot.y + E.bot.h / 2 - s2;
  const IDK_CAM = inPage(W.panel.x + W.panel.w / 2, bubbleY, 1.8);
  const inT = interpolate(f, [K.idk + 2, K.idk + 22], [0, 1], { ...clamp, easing: CAM_EASE });
  const outT = interpolate(f, [K.form + 8, K.name + 2], [0, 1], { ...clamp, easing: CAM_EASE });
  const camNow = outT > 0 ? lerpCam(IDK_CAM, PANEL_CAM, outT) : lerpCam(PANEL_CAM, IDK_CAM, inT);
  const cam = PANEL_CAM;
  const clickScreen = { x: 960 + (clickPage.x - cam.cx) * cam.zoom, y: 540 + (clickPage.y - cam.cy) * cam.zoom };
  // punch-in: 1→1.3 (12f out-cubic), hold 20f, 18f back (inOut-cubic). The card's 1.4 pushed the
  // form off the right edge here (panel sits at the frame edge), so 1.3 about the panel's right edge.
  const punch =
    f < K.click + 32
      ? interpolate(f, [K.click, K.click + 12], [1, 1.3], { ...clamp, easing: Easing.out(Easing.cubic) })
      : interpolate(f, [K.click + 32, K.click + 50], [1.3, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const hover = interpolate(f, [K.click - 6, K.click - 2], [0, 1], clamp);
  const press = interpolate(f, [K.click, K.click + 2, K.click + 6], [1, 0.94, 1], clamp);
  const dip = interpolate(f, [K.click, K.click + 2, K.click + 6], [0, 3, 0], clamp);
  const cursorFrom = { x: clickPage.x - 340, y: clickPage.y + 260 };
  const cur = f >= K.cursor ? cursorAt(f, cursorFrom, clickPage, K.cursor) : null;
  const cursorOp = interpolate(f, [K.cursor, K.cursor + 6, K.click + 18, K.click + 28], [0, 1, 1, 0], clamp);
  // punch pivot on the panel's right edge, so the zoom grows leftward and the form stays in frame
  const panelRight = 960 + (W.panel.x + W.panel.w - cam.cx) * cam.zoom;

  const typed = f >= K.name;
  const formFile = typed ? 'strip-idk-filled.png' : 'strip-idk-empty.png';
  const formStrip = typed ? I.filled : E;

  return (
    <AbsoluteFill style={{ transform: `scale(${punch})`, transformOrigin: `${Math.min(1920, panelRight)}px ${clickScreen.y}px` }}>
      <PageCam src="textures/widget-backplate.png" pageH={1080} keys={[{ frame: 0, ...camNow }]} ease={(t) => t}>
        <ComposerTyping f={f} start={K.type} send={K.send} file="composer-idk.png" text={I.composerText} h={I.composerFilledH ?? 51} />
        <div style={{ position: 'absolute', left: W.msgsWin.x, top: W.msgsWin.y, width: W.msgsWin.w, height: W.msgsWin.h, overflow: 'hidden' }}>
          <div style={{ position: 'absolute', left: 0, top: -scroll, width: E.strip.w, height: E.strip.h }}>
            <Piece file="strip-idk-empty.png" strip={E} box={E.greeting} />
            {f >= K.user ? (
              <Piece file="strip-idk-empty.png" strip={E} box={E.user} style={{ opacity: u.o, transform: `scale(${0.86 + 0.14 * u.t})`, transformOrigin: '100% 100%' }} />
            ) : null}
            {f >= K.idk ? <Piece file="strip-idk-empty.png" strip={E} box={E.bot} style={{ clipPath: `inset(0 0 ${E.bot.h * (1 - idkP)}px 0 round 14px)` }} /> : null}
            {f >= K.form && swap < 1 ? (
              <div style={{ position: 'absolute', left: 0, top: 0, opacity: formT * (1 - swap), transform: `translateY(${18 * (1 - formT)}px)`, filter: `blur(${6 * (1 - formT)}px)` }}>
                <Piece file={formFile} strip={formStrip} box={fm} />
                {typed ? (
                  <TypingMask f={f} start={K.name} text={I.fields.name.text} field={I.fields.name} padLeft={I.fields.name.pad} textWidth={I.fields.name.textW} prefix={I.fields.name.prefix} caretUntil={K.email} maxLines={1} />
                ) : null}
                {typed && f < K.email ? (
                  // email not typed yet: hide the whole filled value
                  <div style={{ position: 'absolute', left: I.fields.email.x + 2, top: I.fields.email.y + 2, width: I.fields.email.w - 4, height: I.fields.email.h - 4, background: '#fff' }} />
                ) : null}
                {f >= K.email ? (
                  <TypingMask f={f} start={K.email} text={I.fields.email.text} field={I.fields.email} padLeft={I.fields.email.pad} textWidth={I.fields.email.textW} prefix={I.fields.email.prefix} caretUntil={K.click} maxLines={1} />
                ) : null}
                {/* Send button: 4f hover lift, then the press */}
                {f >= K.click - 6 && f < K.click + 10 ? (
                  <div
                    style={{
                      position: 'absolute', left: sub.x, top: sub.y, width: sub.w, height: sub.h, borderRadius: 8, overflow: 'hidden',
                      transform: `scale(${(1 + 0.05 * hover) * press})`, filter: `brightness(${1 + 0.14 * hover})`,
                      boxShadow: `0 ${4 * hover}px ${12 * hover}px rgba(79,70,229,${0.35 * hover})`,
                    }}
                  >
                    <Img src={staticFile('textures/strip-idk-filled.png')} style={{ position: 'absolute', left: -sub.x, top: -sub.y, width: I.filled.strip.w, height: I.filled.strip.h }} />
                  </div>
                ) : null}
              </div>
            ) : null}
            {swap > 0 ? <Piece file="strip-idk-success.png" strip={I.success} box={I.success.success} style={{ opacity: swap }} /> : null}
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
