// Bundles src/widget.ts into a single minified IIFE.
//   npm run build                              -> ../app/static/widget.js
//   npm run build -- --outfile=/out/widget.js  -> custom path (used by the Dockerfile)
import { build } from "esbuild";
import { statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const arg = process.argv.slice(2).find((a) => a.startsWith("--outfile="));
const outfile = resolve(arg ? arg.slice("--outfile=".length) : resolve(here, "../app/static/widget.js"));

await build({
  entryPoints: [resolve(here, "src/widget.ts")],
  outfile,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2019",
  platform: "browser",
  legalComments: "none",
  charset: "utf8",
  logLevel: "warning",
});

console.log(`built ${outfile} (${statSync(outfile).size} bytes)`);
