// Size budget: fails (exit 1) if the built widget is over 30 KB gzipped.
//   npm run size                      -> checks ../app/static/widget.js
//   npm run size -- /out/widget.js    -> checks the given file
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const LIMIT = 30 * 1024;
const here = dirname(fileURLToPath(import.meta.url));
const file = resolve(process.argv[2] || resolve(here, "../../app/static/widget.js"));

let buf;
try {
  buf = readFileSync(file);
} catch {
  console.error(`size: ${file} not found. Run \`npm run build\` first.`);
  process.exit(1);
}
const gz = gzipSync(buf, { level: 9 }).length;
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(`${file}: ${buf.length} bytes raw, ${gz} bytes gzipped (${kb(gz)} of ${kb(LIMIT)} budget)`);
if (gz > LIMIT) {
  console.error(`size: widget.js is ${gz - LIMIT} bytes over the ${LIMIT}-byte gzip budget`);
  process.exit(1);
}
