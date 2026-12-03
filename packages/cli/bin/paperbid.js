#!/usr/bin/env node
// paperbid CLI launcher.
// - Published package: runs the compiled JavaScript in ../dist (see scripts/build.ts).
// - Monorepo checkout: runs the TypeScript sources directly with Node's built-in type
//   stripping (Node >= 22.18 or >= 23.6, on by default; Node 26 recommended).
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [major, minor] = process.versions.node.split(".").map(Number);
const dist = fileURLToPath(new URL("../dist/cli/src/main.js", import.meta.url));

if (existsSync(dist)) {
  await import(dist);
} else {
  if (major < 22 || (major === 22 && minor < 18) || (major === 23 && minor < 6)) {
    process.stderr.write(`paperbid needs Node.js 22.18+ (you have ${process.versions.node}). Install a current Node from https://nodejs.org\n`);
    process.exit(1);
  }
  await import("../src/main.ts");
}
