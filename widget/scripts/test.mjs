// Bundles test/*.test.ts with esbuild (TypeScript -> ESM) and runs them with `node --test`.
// happy-dom stays external and provides the DOM inside each test file.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outdir = join(root, ".test-build");
const tests = readdirSync(join(root, "test")).filter((f) => f.endsWith(".test.ts"));

rmSync(outdir, { recursive: true, force: true });
await build({
  entryPoints: tests.map((f) => join(root, "test", f)),
  outdir,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node20",
  packages: "external",
  sourcemap: "inline",
  logLevel: "warning",
});

const files = tests.map((f) => join(outdir, f.replace(/\.ts$/, ".mjs")));
const r = spawnSync(process.execPath, ["--test", "--enable-source-maps", ...files], { stdio: "inherit" });
process.exit(r.status ?? 1);
