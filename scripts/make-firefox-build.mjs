// Makes the Firefox build from the Chrome build in extension/build. The two
// builds have the same files, except for the manifest.
//
// Usage: yarn build:extension (or a variant), then yarn build:firefox.
// Firefox loads extension/build-firefox/manifest.json.
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const { toFirefoxManifest } = require("../extension/webpack/thruput-manifest");

const extension = resolve(import.meta.dirname, "../extension");
const source = join(extension, "build");
const target = join(extension, "build-firefox");

let manifest;
try {
  manifest = JSON.parse(readFileSync(join(source, "manifest.json"), "utf8"));
} catch {
  console.error("No build in extension/build. Run yarn build:extension first.");
  process.exit(1);
}

rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
writeFileSync(
  join(target, "manifest.json"),
  `${JSON.stringify(toFirefoxManifest(manifest), null, 2)}\n`,
);
console.log(`Firefox build: ${target}`);
