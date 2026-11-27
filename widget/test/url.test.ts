import assert from "node:assert/strict";
import { test } from "node:test";
import "./setup";
import { errorText } from "../src/api";
import { makeLink, safeHttpUrl } from "../src/url";

test("safeHttpUrl accepts only absolute http(s) URLs", () => {
  assert.equal(safeHttpUrl("https://docs.example.com/a?b=1#c"), "https://docs.example.com/a?b=1#c");
  assert.equal(safeHttpUrl("http://localhost:8000/x"), "http://localhost:8000/x");
  assert.equal(safeHttpUrl("HTTPS://Docs.Example.com"), "https://docs.example.com/");
  for (const bad of [
    "javascript:alert(1)",
    " javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "java\nscript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.com/",
    "/relative",
    "//evil.example/x",
    "docs.example.com",
    "",
    null,
    undefined,
    42,
    {},
  ]) {
    assert.equal(safeHttpUrl(bad), null, `rejects ${JSON.stringify(bad)}`);
  }
});

test("makeLink sets safe attributes and returns null for unsafe URLs", () => {
  const a = makeLink("https://docs.example.com/", "<b>Docs</b>");
  assert.ok(a);
  assert.equal(a.getAttribute("href"), "https://docs.example.com/");
  assert.equal(a.getAttribute("target"), "_blank");
  assert.equal(a.getAttribute("rel"), "noopener noreferrer nofollow");
  assert.equal(a.textContent, "<b>Docs</b>");
  assert.equal(a.children.length, 0);
  assert.equal(makeLink("javascript:alert(1)", "x"), null);
});

test("errorText turns API errors into readable messages", async () => {
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  assert.equal(await errorText(res(429, { detail: "Too many requests. Please wait a minute and try again." })),
    "Too many requests. Please wait a minute and try again.");
  assert.equal(await errorText(res(403, { detail: "origin not allowed" })), "This chat isn't enabled for this website.");
  assert.equal(
    await errorText(res(422, { detail: [{ loc: ["body", "email"], msg: "value is not a valid email address" }] })),
    "Email: value is not a valid email address",
  );
  assert.equal(
    await errorText(res(422, { detail: [{ loc: ["body"], msg: "Value error, message is empty" }] })),
    "message is empty",
  );
  assert.equal(await errorText(new Response("<html>bad gateway</html>", { status: 502 })),
    "Something went wrong (error 502). Please try again.");
});
