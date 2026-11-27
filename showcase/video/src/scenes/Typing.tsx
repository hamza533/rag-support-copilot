// Typing reveal over a real screenshot: the "filled" texture is shown, and the not-yet-typed text
// is covered with the field's own background colour, line by line; a caret rides the edge.
// Speed follows R3: a quick but human typist, ~18 characters per second. `prefix` (measured in the browser
// with the field's font) gives the width after each character, so no glyph is cut in half.
import React from 'react';
import { interpolate } from 'remotion';
import { T, clamp } from '../theme';

export const CHARS_PER_FRAME = 18 / 30;
export const typingFrames = (text?: string) => Math.ceil((text?.length ?? 0) / CHARS_PER_FRAME);

type Line = { start: number; end: number }; // character range [start, end)

// Greedy word wrap with the measured widths, like the browser does for a textarea.
const wrap = (text: string, prefix: number[], width: number): Line[] => {
  const lines: Line[] = [];
  let start = 0;
  while (start < text.length) {
    let end = text.length;
    if (prefix[text.length] - prefix[start] > width) {
      end = start;
      for (let i = start + 1; i <= text.length; i++) {
        if (prefix[i] - prefix[start] > width) break;
        if (text[i - 1] === ' ' || i === text.length) end = i;
      }
      if (end === start) end = start + 1;
    }
    lines.push({ start, end });
    start = end;
  }
  return lines.length ? lines : [{ start: 0, end: 0 }];
};

/** Covers the untyped text inside `field` (px, same space as the parent). */
export const TypingMask: React.FC<{
  f: number;
  start: number;
  text: string;
  field: { x: number; y: number; w: number; h: number };
  padLeft: number; // where the text starts inside the field
  textWidth: number; // rendered width of the full text
  prefix?: number[]; // measured width after each character (preferred)
  bg?: string;
  caret?: string;
  inset?: number; // keep the field border visible
  caretUntil?: number; // hide the caret once focus moves on
  maxLines?: number; // how many lines the real field shows (the screenshot is the truth)
  bleedRight?: number; // borderless fields (the composer textarea): cover text that overflows the box
}> = ({ f, start, text, field, padLeft, textWidth, prefix, bg = '#ffffff', caret = T.primary, inset = 2, caretUntil = Infinity, maxLines = 4, bleedRight = -inset }) => {
  const dur = typingFrames(text);
  // per-character steps, not a smooth wipe: typing is discrete
  const chars = Math.floor(interpolate(f, [start, start + dur], [0, text.length], clamp));
  const widths = prefix ?? Array.from({ length: text.length + 1 }, (_, i) => (textWidth * i) / Math.max(1, text.length));
  const avail = field.w - padLeft - inset;
  const wrapped = wrap(text, widths, avail);
  // never more lines than the field really has: fold the rest into the last line
  const lines = wrapped.length > maxLines ? [...wrapped.slice(0, maxLines - 1), { start: wrapped[maxLines - 1].start, end: text.length }] : wrapped;
  const lineH = (field.h - inset * 2) / lines.length;
  const blinkOn = f < caretUntil && (f < start + dur + 2 || Math.floor((f - start - dur) / 8) % 2 === 0);
  return (
    <>
      {lines.map((ln, i) => {
        const typedHere = Math.min(Math.max(chars - ln.start, 0), ln.end - ln.start);
        const edge = padLeft + widths[ln.start + typedHere] - widths[ln.start];
        const top = field.y + inset + i * lineH;
        const isCaretLine = chars >= ln.start && (chars < ln.end || i === lines.length - 1);
        return (
          <React.Fragment key={i}>
            <div style={{ position: 'absolute', left: field.x + edge, top, width: Math.max(0, field.w - edge + bleedRight), height: lineH, background: bg }} />
            {blinkOn && isCaretLine ? (
              <div style={{ position: 'absolute', left: field.x + edge + 1, top: top + lineH * 0.18, width: 2, height: lineH * 0.64, background: caret }} />
            ) : null}
          </React.Fragment>
        );
      })}
    </>
  );
};
