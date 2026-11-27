import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { container } from "./setup";
import { renderMarkdown, renderSources } from "../src/markdown";
import type { Citation } from "../src/types";

const cite = (number: number, url: string | null, extra: Partial<Citation> = {}): Citation => ({
  number,
  chunk_id: `c${number}`,
  source_id: `s${number}`,
  title: `Doc ${number}`,
  url,
  url_or_page: url ?? `page ${number}`,
  heading_path: `Guide > Section ${number}`,
  ...extra,
});

function assertNoActiveContent(root: HTMLElement) {
  assert.equal(root.querySelectorAll("img, script, iframe, object, embed, svg, style, form, input").length, 0);
  for (const el of Array.from(root.querySelectorAll("*"))) {
    for (const attr of Array.from(el.attributes)) {
      assert.ok(!/^on/i.test(attr.name), `event handler attribute ${attr.name} on <${el.tagName}>`);
    }
  }
  for (const a of Array.from(root.querySelectorAll("a"))) {
    assert.match(a.getAttribute("href") ?? "", /^https?:\/\//, "only http(s) links");
  }
}

describe("XSS", () => {
  test("raw HTML, scripts and javascript: links render as literal text", () => {
    const text =
      'Hi <img src=x onerror=alert(1)> and <script>alert(1)</script> and [x](javascript:alert(1)) ' +
      '<a href="javascript:alert(1)">y</a> <svg onload=alert(1)>';
    const root = container(renderMarkdown(text, []));
    assertNoActiveContent(root);
    assert.equal(root.querySelectorAll("a").length, 0);
    assert.equal(root.textContent, text, "text is preserved literally");
  });

  test("HTML inside Markdown constructs stays text", () => {
    const text = "**<img src=x onerror=alert(1)>** `<script>x</script>`\n\n- <iframe src=javascript:alert(1)>\n\n```\n<script>alert(1)</script>\n```";
    const root = container(renderMarkdown(text, []));
    assertNoActiveContent(root);
    assert.equal(root.querySelector("strong")?.textContent, "<img src=x onerror=alert(1)>");
    assert.equal(root.querySelector("p > code")?.textContent, "<script>x</script>");
    assert.equal(root.querySelector("li")?.textContent, "<iframe src=javascript:alert(1)>");
    assert.equal(root.querySelector("pre code")?.textContent, "<script>alert(1)</script>");
  });

  test("a citation marker followed by a javascript: link target keeps the stored URL", () => {
    const root = container(renderMarkdown("[1](javascript:alert(1))", [cite(1, "https://docs.example.com/a")]));
    assertNoActiveContent(root);
    const links = root.querySelectorAll("a");
    assert.equal(links.length, 1);
    assert.equal(links[0].getAttribute("href"), "https://docs.example.com/a");
    assert.ok(root.textContent?.includes("(javascript:alert(1))"));
  });

  test("sources never link javascript:, data:, relative or null URLs", () => {
    const list = renderSources([
      cite(1, "javascript:alert(1)"),
      cite(2, "data:text/html,<script>alert(1)</script>"),
      cite(3, null),
      cite(4, "/relative/path"),
      cite(5, " JaVaScRiPt:alert(1)"),
      cite(6, "<img src=x onerror=alert(1)>", { title: "<script>alert(1)</script>" }),
    ]);
    assert.ok(list);
    const root = container(list);
    assertNoActiveContent(root);
    assert.equal(root.querySelectorAll("a").length, 0);
    assert.equal(root.querySelectorAll('[data-testid="rsc-citation"]').length, 6);
    assert.ok(root.textContent?.includes("<script>alert(1)</script>"));
  });
});

describe("citations", () => {
  const cites = [
    cite(1, "https://docs.example.com/install"),
    cite(2, "javascript:alert(1)"),
    cite(3, null),
    cite(4, "http://docs.example.com/faq?x=1#y"),
  ];

  test("markers map to the matching citation URL", () => {
    const root = container(renderMarkdown("Install it [1]. Configure it [4]. Also [2] and [3].", cites));
    const sups = Array.from(root.querySelectorAll("sup"));
    assert.deepEqual(sups.map((s) => s.textContent), ["[1]", "[4]", "[2]", "[3]"]);
    const links = Array.from(root.querySelectorAll("sup a")) as HTMLAnchorElement[];
    assert.equal(links.length, 2);
    assert.equal(links[0].getAttribute("href"), "https://docs.example.com/install");
    assert.equal(links[1].getAttribute("href"), "http://docs.example.com/faq?x=1#y");
    for (const a of links) {
      assert.equal(a.getAttribute("target"), "_blank");
      assert.equal(a.getAttribute("rel"), "noopener noreferrer nofollow");
    }
    // [2] (javascript:) and [3] (null) are superscripts without links.
    assert.equal(sups[2].querySelector("a"), null);
    assert.equal(sups[3].querySelector("a"), null);
  });

  test("grouped markers, adjacent markers and unknown numbers", () => {
    const root = container(renderMarkdown("A [1, 4] B [1][3] C [9]", cites));
    const sups = Array.from(root.querySelectorAll("sup")).map((s) => s.textContent);
    assert.deepEqual(sups, ["[1]", "[4]", "[1]", "[3]"]);
    assert.ok(root.textContent?.endsWith("C [9]"), "unknown numbers stay as plain text");
  });

  test("markers inside bold and list items are linked too", () => {
    const root = container(renderMarkdown("**See [1]**\n\n- step [4]", cites));
    assert.equal(root.querySelector("strong sup a")?.getAttribute("href"), "https://docs.example.com/install");
    assert.equal(root.querySelector("li sup a")?.getAttribute("href"), "http://docs.example.com/faq?x=1#y");
  });

  test("sources list: title + heading path, linked only for http(s)", () => {
    const root = container(renderSources(cites)!);
    const items = Array.from(root.querySelectorAll("li"));
    assert.equal(items.length, 4);
    assert.deepEqual(items.map((li) => li.getAttribute("value")), ["1", "2", "3", "4"]);
    const testids = Array.from(root.querySelectorAll('[data-testid="rsc-citation"]'));
    assert.equal(testids.length, 4);
    assert.equal(testids[0].tagName, "A");
    assert.equal(testids[0].getAttribute("href"), "https://docs.example.com/install");
    assert.equal(testids[1].tagName, "SPAN");
    assert.equal(testids[2].tagName, "SPAN");
    assert.equal(testids[3].tagName, "A");
    assert.ok(items[0].textContent?.includes("Doc 1"));
    assert.ok(items[0].textContent?.includes("Guide > Section 1"));
    assert.ok(items[2].textContent?.includes("page 3"), "unlinked sources still show their page");
    assert.equal(renderSources([]), null);
  });
});

describe("markdown subset", () => {
  test("bold, italic, inline code", () => {
    const root = container(renderMarkdown("Use **bold**, *italic* and `npm run build`.", []));
    assert.equal(root.querySelector("strong")?.textContent, "bold");
    assert.equal(root.querySelector("em")?.textContent, "italic");
    assert.equal(root.querySelector("code")?.textContent, "npm run build");
    assert.equal(root.textContent, "Use bold, italic and npm run build.");
  });

  test("paragraphs and line breaks", () => {
    const root = container(renderMarkdown("one\ntwo\n\nthree", []));
    const ps = root.querySelectorAll("p");
    assert.equal(ps.length, 2);
    assert.equal(ps[0].querySelectorAll("br").length, 1);
    assert.equal(ps[1].textContent, "three");
  });

  test("unordered and ordered lists", () => {
    const root = container(renderMarkdown("Steps:\n- first\n- second **now**\n\n1. one\n2. two\n3. three\n\n5. five", []));
    assert.equal(root.querySelector("p")?.textContent, "Steps:");
    const ul = root.querySelector("ul")!;
    assert.equal(ul.querySelectorAll("li").length, 2);
    assert.equal(ul.querySelector("li strong")?.textContent, "now");
    const ols = root.querySelectorAll("ol");
    assert.equal(ols.length, 2);
    assert.equal(ols[0].querySelectorAll("li").length, 3);
    assert.equal(ols[1].getAttribute("start"), "5");
  });

  test("fenced code blocks keep content verbatim", () => {
    const code = "def f(x):\n    return x * 2  # **not bold** [1]";
    const root = container(renderMarkdown("Example:\n```python\n" + code + "\n```\nAfter.", [cite(1, "https://x.example/")]));
    const pre = root.querySelector("pre code");
    assert.equal(pre?.textContent, code);
    assert.equal(root.querySelector("pre strong, pre sup"), null);
    assert.equal(root.querySelectorAll("p").length, 2);
  });

  test("unterminated fence and stray asterisks don't break rendering", () => {
    const root = container(renderMarkdown("2 * 3 * 4 = 24 and a_b_c\n```\ncode", []));
    assert.equal(root.querySelector("p")?.textContent, "2 * 3 * 4 = 24 and a_b_c");
    assert.equal(root.querySelector("em"), null);
    assert.equal(root.querySelector("pre")?.textContent, "code");
  });

  test("headings render as bold paragraphs", () => {
    const root = container(renderMarkdown("## Setup\nText", []));
    assert.equal(root.querySelector("p strong")?.textContent, "Setup");
    assert.equal(root.querySelectorAll("p").length, 2);
  });
});
