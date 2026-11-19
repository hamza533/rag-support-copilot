/**
 * A deliberately tiny Markdown subset for answers, built only with createElement and text
 * nodes. Supported: paragraphs, line breaks, **bold**, *italic*, `inline code`, fenced code
 * blocks, "-" / "*" / "1." lists, and "#" headings (shown as bold paragraphs). Raw HTML in
 * the text stays literal text. The model never supplies links: Markdown link syntax is left
 * as text, and the only links are citation markers like [2], which point at the stored
 * citation URL when it is a safe http(s) URL.
 */
import { h } from "./dom";
import type { Citation } from "./types";
import { makeLink } from "./url";

type Cites = Map<number, Citation>;

const INLINE =
  /`([^`\n]+)`|\*\*(\S(?:[^\n]*?\S)?)\*\*|\*([^\s*](?:[^*\n]*?[^\s*])?)\*|\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g;

function citeMarker(n: number, c: Citation): HTMLElement {
  const label = `[${n}]`;
  const a = makeLink(c.url, label);
  const sup = h("sup", { class: "cite", "data-testid": "rsc-citation-ref" }, a || label);
  if (a) {
    a.title = c.title || c.url_or_page;
    a.setAttribute("aria-label", `Source ${n}: ${c.title || c.url_or_page}`);
  }
  return sup;
}

function inline(text: string, parent: Node, cites: Cites): void {
  const re = new RegExp(INLINE.source, "g");
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
    last = re.lastIndex;
    if (m[1] != null) parent.appendChild(h("code", null, m[1]));
    else if (m[2] != null) inline(m[2], parent.appendChild(h("strong")), cites);
    else if (m[3] != null) inline(m[3], parent.appendChild(h("em")), cites);
    else {
      m[4].split(/\s*,\s*/).forEach((s) => {
        const n = +s;
        const c = cites.get(n);
        parent.appendChild(c ? citeMarker(n, c) : document.createTextNode(`[${s}]`));
      });
    }
  }
  if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
}

export function renderMarkdown(src: string, citations: Citation[] = []): DocumentFragment {
  const cites: Cites = new Map(citations.map((c) => [c.number, c]));
  const frag = document.createDocumentFragment();
  const lines = String(src).replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  let list: HTMLElement | null = null;
  let item: HTMLElement | null = null;

  const flush = () => {
    if (para.length) {
      const p = frag.appendChild(h("p"));
      para.forEach((l, i) => {
        if (i) p.appendChild(h("br"));
        inline(l, p, cites);
      });
    }
    para = [];
  };
  const block = (el: HTMLElement) => {
    flush();
    list = item = null;
    return frag.appendChild(el);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const code: string[] = [];
      while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i]);
      block(h("pre", null, h("code", null, code.join("\n"))));
      continue;
    }
    if (!line.trim()) {
      flush();
      list = item = null;
      continue;
    }
    const li = /^\s*(?:([-*+])|(\d{1,9})[.)])\s+(.*)$/.exec(line);
    if (li) {
      flush();
      const tag = li[1] ? "ul" : "ol";
      if (!list || list.tagName.toLowerCase() !== tag) {
        list = frag.appendChild(h(tag));
        if (li[2] && +li[2] !== 1) list.setAttribute("start", String(+li[2]));
      }
      item = list.appendChild(h("li"));
      inline(li[3], item, cites);
      continue;
    }
    if (item && /^\s{2,}\S/.test(line)) {
      // Indented continuation of the previous list item.
      item.appendChild(h("br"));
      inline(line.trim(), item, cites);
      continue;
    }
    const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      inline(heading[1], block(h("p")).appendChild(h("strong")), cites);
      continue;
    }
    list = item = null;
    para.push(line);
  }
  flush();
  return frag;
}

/** "Verified documentation sources" cards under an answer. Items link only to safe
 * http(s) URLs; the quote is the stored chunk text, never model output. */
export function renderSources(citations: Citation[]): HTMLElement | null {
  if (!citations || !citations.length) return null;
  const ol = h("ol");
  citations
    .slice()
    .sort((a, b) => a.number - b.number)
    .forEach((c) => {
      const label = c.title || c.url_or_page || `Source ${c.number}`;
      const a = makeLink(c.url, label);
      const main = a || h("span", null, label);
      main.setAttribute("data-testid", "rsc-citation");
      main.classList.add("src-t");
      const li = ol.appendChild(
        h("li", { value: String(c.number), class: "src" }, h("span", { class: "src-n" }, String(c.number)), h("div", { class: "src-b" }, main)),
      );
      const b = li.lastChild as HTMLElement;
      if (c.heading_path && c.heading_path !== label) b.append(h("span", { class: "meta" }, c.heading_path));
      // No link: still say where it came from (e.g. a page number in a PDF), as text only.
      if (!a && c.url_or_page && c.url_or_page !== label) b.append(h("span", { class: "meta" }, c.url_or_page));
      if (c.snippet) b.append(h("q", { class: "quote" }, c.snippet));
    });
  return h(
    "div",
    { class: "sources" },
    h("div", { class: "sources-h" }, `Verified documentation sources (${citations.length})`),
    ol,
  );
}
