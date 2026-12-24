import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const dist = resolve(root, "dist");

rmSync(dist, { recursive: true, force: true });
mkdirSync(resolve(dist, "background"), { recursive: true });
mkdirSync(resolve(dist, "content"), { recursive: true });
mkdirSync(resolve(dist, "popup"), { recursive: true });
mkdirSync(resolve(dist, "icons"), { recursive: true });

await Promise.all([
  build({
    entryPoints: [resolve(root, "src/background/service-worker.ts")],
    bundle: true,
    format: "esm",
    target: "chrome120",
    outfile: resolve(dist, "background/service-worker.js"),
    minify: true,
  }),
  build({
    entryPoints: [resolve(root, "src/content/boss.ts")],
    bundle: true,
    format: "iife",
    target: "chrome120",
    outfile: resolve(dist, "content/boss.js"),
    minify: true,
  }),
  build({
    entryPoints: [resolve(root, "src/content/workbench-bridge.ts")],
    bundle: true,
    format: "iife",
    target: "chrome120",
    outfile: resolve(dist, "content/workbench-bridge.js"),
    minify: true,
  }),
  build({
    entryPoints: [resolve(root, "src/popup/popup.ts")],
    bundle: true,
    format: "iife",
    target: "chrome120",
    outfile: resolve(dist, "popup/popup.js"),
    minify: true,
  }),
]);

cpSync(resolve(root, "manifest.json"), resolve(dist, "manifest.json"));
cpSync(resolve(root, "icons"), resolve(dist, "icons"), { recursive: true });
cpSync(resolve(root, "src/popup/popup.html"), resolve(dist, "popup/popup.html"));
cpSync(resolve(root, "src/popup/popup.css"), resolve(dist, "popup/popup.css"));

console.log("RepoCV Boss MV3 extension built to dist/");
