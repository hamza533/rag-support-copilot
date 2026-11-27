import assert from "node:assert/strict";
import { test } from "node:test";
import { createSSEParser } from "../src/sse";

function collect(chunks: string[], end = true) {
  const events: [string, string][] = [];
  const p = createSSEParser((e, d) => events.push([e, d]));
  for (const c of chunks) p.push(c);
  if (end) p.end();
  return events;
}

test("events split across chunks, mid-field and mid-line", () => {
  const events = collect([
    "event: me",
    'ta\ndata: {"conversation_id":"abc"}\n',
    "\nevent: token\ndata: {\"te",
    'xt":"Hel"}\n\n',
    "event: token\n",
    'data: {"text":"lo"}\n\neve',
    "nt: done\ndata: {}",
    "\n\n",
  ]);
  assert.deepEqual(events, [
    ["meta", '{"conversation_id":"abc"}'],
    ["token", '{"text":"Hel"}'],
    ["token", '{"text":"lo"}'],
    ["done", "{}"],
  ]);
});

test("several events in one chunk", () => {
  const events = collect([
    'event: token\ndata: {"text":"a"}\n\nevent: token\ndata: {"text":"b"}\n\nevent: done\ndata: {"text":"ab"}\n\n',
  ]);
  assert.deepEqual(events.map(([e]) => e), ["token", "token", "done"]);
  assert.equal(JSON.parse(events[2][1]).text, "ab");
});

test("one character at a time", () => {
  const src = 'event: token\ndata: {"text":"x"}\n\nevent: limit\ndata: {"message":"m","lead_form":true}\n\n';
  const events = collect(src.split(""));
  assert.deepEqual(events, [
    ["token", '{"text":"x"}'],
    ["limit", '{"message":"m","lead_form":true}'],
  ]);
});

test("CRLF and CR line endings, including a CRLF split between chunks", () => {
  const events = collect(["event: token\r\ndata: 1\r", "\n\r", "\nevent: done\rdata: 2\r\r"]);
  assert.deepEqual(events, [
    ["token", "1"],
    ["done", "2"],
  ]);
});

test("comments, multi-line data, default event name, no-space values", () => {
  const events = collect([": keep-alive\n\ndata: line1\ndata:line2\n\nevent:custom\ndata:x\n\nevent: empty\n\n"]);
  assert.deepEqual(events, [
    ["message", "line1\nline2"],
    ["custom", "x"],
  ]);
});

test("end() flushes a final event without a trailing blank line", () => {
  assert.deepEqual(collect(["event: done\ndata: {}"]), [["done", "{}"]]);
  assert.deepEqual(collect(["event: done\ndata: {}"], false), []);
});

test("multi-byte characters split across network chunks decode correctly", () => {
  const bytes = new TextEncoder().encode('event: token\ndata: {"text":"café ✓"}\n\n');
  const cut = bytes.indexOf(0xc3) + 1; // in the middle of "é"
  const decoder = new TextDecoder();
  const events: string[] = [];
  const p = createSSEParser((_e, d) => events.push(JSON.parse(d).text));
  p.push(decoder.decode(bytes.slice(0, cut), { stream: true }));
  p.push(decoder.decode(bytes.slice(cut), { stream: true }));
  p.push(decoder.decode());
  p.end();
  assert.deepEqual(events, ["café ✓"]);
});
