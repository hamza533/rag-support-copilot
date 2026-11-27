/**
 * Incremental Server-Sent Events parser for fetch() + ReadableStream (EventSource can't POST).
 * Feed it decoded text in arbitrary chunks; it calls `onEvent` once per complete event.
 * Follows the WHATWG event-stream rules that matter here: LF / CRLF / CR line endings,
 * multi-line `data:`, comments (`:`), one optional space after the colon, default event
 * name "message", and events without data are ignored.
 */
export type SSEHandler = (event: string, data: string) => void;

export interface SSEParser {
  push(chunk: string): void;
  /** Flush a final event that wasn't followed by a blank line. */
  end(): void;
}

export function createSSEParser(onEvent: SSEHandler): SSEParser {
  let buf = "";
  let event = "";
  let data: string[] = [];

  const dispatch = () => {
    if (data.length) onEvent(event || "message", data.join("\n"));
    event = "";
    data = [];
  };

  const line = (l: string) => {
    if (!l) return dispatch();
    if (l[0] === ":") return;
    const i = l.indexOf(":");
    const field = i < 0 ? l : l.slice(0, i);
    let value = i < 0 ? "" : l.slice(i + 1);
    if (value[0] === " ") value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  };

  return {
    push(chunk) {
      buf += chunk;
      // A trailing "\r" might be the first half of "\r\n": keep it until the next chunk.
      const re = /\r\n|\r(?!$)|\n/g;
      let start = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(buf))) {
        line(buf.slice(start, m.index));
        start = m.index + m[0].length;
      }
      buf = buf.slice(start);
    },
    end() {
      if (buf.endsWith("\r")) buf = buf.slice(0, -1);
      if (buf) line(buf);
      buf = "";
      dispatch();
    },
  };
}
