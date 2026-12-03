// `paperbid serve`: run the web app in local mode so the UI, REST API (/api/v1), OpenAPI spec and
// HTTP MCP endpoint (/api/mcp) share ~/.paperbid with the CLI and stdio MCP server.
//
// Two layouts are supported:
//   1. Monorepo (git clone): <root>/apps/web exists. Runs the production server by default:
//      `next start` on the local-mode build in apps/web/.next-local (built once with
//      `next build` when missing, or again with --prod). `--dev` runs `next dev` instead, which
//      exposes the dev overlay, HMR websocket and source maps on the port, so it is opt-in.
//   2. Published npm package: a Next "standalone" build copied next to the CLI as web/server.js
//      (see scripts/build.ts --with-web). Runs `node web/server.js`.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface ServeOptions {
  port: number;
  host: string;
  /** Run `next dev` instead of the production build. */
  dev?: boolean;
  /** Force a fresh production build (`--prod`). */
  rebuild?: boolean;
  /** @deprecated alias of rebuild. */
  prod?: boolean;
  /** For tests: just return the plan. */
  dryRun?: boolean;
}

export interface ServePlan {
  layout: "monorepo" | "standalone";
  mode: "production" | "dev";
  cwd: string;
  steps: Array<{ cmd: string; args: string[] }>;
  env: Record<string, string>;
}

const here = dirname(fileURLToPath(import.meta.url));

/** Where `paperbid serve` / `npm run build:local` keep the local-mode production build (apps/web). */
export const LOCAL_DIST_DIR = ".next-local";

/** A finished local-mode build exists in <web>/.next-local. */
export const hasLocalBuild = (web: string): boolean => existsSync(join(web, LOCAL_DIST_DIR, "BUILD_ID"));

/** Walk up from this file to find the monorepo root (has apps/web/package.json). */
export function findMonorepoRoot(start = here): string | null {
  let dir = start;
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, "apps", "web", "package.json"))) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

export function findStandaloneServer(start = here): string | null {
  // Published layout: <pkg>/dist/cli/src/serve.js and <pkg>/web/[apps/web/]server.js
  const pkgRoot = join(start, "..", "..", "..");
  for (const c of [join(pkgRoot, "web", "apps", "web", "server.js"), join(pkgRoot, "web", "server.js")]) if (existsSync(c)) return resolve(c);
  return null;
}

export function planServe(opts: ServeOptions, env: NodeJS.ProcessEnv = process.env): ServePlan {
  const baseEnv: Record<string, string> = {
    NEXT_PUBLIC_PAPERBID_MODE: "local",
    PAPERBID_MODE: "local",
    PORT: String(opts.port),
    HOSTNAME: opts.host,
    NEXT_TELEMETRY_DISABLED: env.NEXT_TELEMETRY_DISABLED ?? "1",
  };
  const standalone = findStandaloneServer();
  if (standalone) return { layout: "standalone", mode: "production", cwd: dirname(standalone), steps: [{ cmd: process.execPath, args: [standalone] }], env: baseEnv };
  const root = findMonorepoRoot();
  if (root) {
    const web = join(root, "apps", "web");
    const req = createRequire(join(web, "package.json"));
    let nextBin: string;
    try {
      nextBin = req.resolve("next/dist/bin/next");
    } catch {
      throw new Error("Next.js is not installed. Run `npm install` at the repo root first.");
    }
    const hostArgs = ["--port", String(opts.port), "--hostname", opts.host];
    if (opts.dev) return { layout: "monorepo", mode: "dev", cwd: web, steps: [{ cmd: process.execPath, args: [nextBin, "dev", ...hostArgs] }], env: baseEnv };
    const build = opts.rebuild || opts.prod || !hasLocalBuild(web);
    const steps = [...(build ? [{ cmd: process.execPath, args: [nextBin, "build"] }] : []), { cmd: process.execPath, args: [nextBin, "start", ...hostArgs] }];
    // The local-mode build lives in its own dist dir (next.config.ts reads PAPERBID_DIST_DIR) so it
    // never clobbers the hosted build in .next.
    return { layout: "monorepo", mode: "production", cwd: web, steps, env: { ...baseEnv, PAPERBID_DIST_DIR: LOCAL_DIST_DIR } };
  }
  throw new Error(
    "Can't find the Paperbid web app. Run `paperbid serve` from a clone of the repo (npm install first), or install a build that bundles the web app.",
  );
}

/** Run the plan; resolves with the final exit code. Forwards SIGINT/SIGTERM. */
export function runServe(plan: ServePlan, log: (s: string) => void): Promise<number> {
  return new Promise((resolveExit) => {
    let child: ChildProcess | null = null;
    const forward = (sig: NodeJS.Signals) => child?.kill(sig);
    process.on("SIGINT", forward);
    process.on("SIGTERM", forward);
    const runStep = (i: number) => {
      const step = plan.steps[i];
      child = spawn(step.cmd, step.args, { cwd: plan.cwd, env: { ...process.env, ...plan.env }, stdio: "inherit" });
      child.on("exit", (code, signal) => {
        if (code === 0 && i + 1 < plan.steps.length) return runStep(i + 1);
        process.off("SIGINT", forward);
        process.off("SIGTERM", forward);
        if (signal) log(`web app stopped (${signal})`);
        resolveExit(code ?? 0);
      });
    };
    runStep(0);
  });
}
