// Build the publishable `paperbid` npm package (so `npx paperbid` works without the monorepo).
//
//   node packages/cli/scripts/build.ts [--out <dir>] [--with-web] [--version <x.y.z>]
//
// Why a build: Node strips TypeScript types natively, but refuses to do so for files under
// node_modules (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING), which is where an installed
// package lives. So we transpile engine + store + mcp + cli to plain ESM JavaScript with the
// TypeScript compiler API (no extra dependencies):
//   - `rewriteRelativeImportExtensions` turns `./x.ts` into `./x.js`;
//   - workspace imports (`@paperbid/engine`, `@paperbid/mcp/main`, ...) are rewritten to relative
//     paths inside dist/, so only zod and commander remain as npm dependencies.
// Output:
//   <out>/package.json        name "paperbid", bin paperbid -> bin/paperbid.js
//   <out>/bin/paperbid.js      same launcher as the monorepo (it prefers dist/ when present)
//   <out>/dist/<pkg>/src/**   compiled JavaScript
//   <out>/web/**              (--with-web) Next.js standalone server for `paperbid serve`
//   <out>/LICENSE              the repo's license (GNU AGPL-3.0)
//   <out>/THIRD_PARTY_NOTICES.txt  name, version, license and full license text of every third-party package
//                              shipped in web/node_modules plus the npm dependencies (zod, commander), and the
//                              SIL OFL 1.1 for the bundled fonts (notices/OFL-1.1.txt)
// --with-web needs a local-mode standalone build in apps/web/.next-npm (NEXT_PUBLIC_* is inlined at build
// time, PAPERBID_STANDALONE turns on output: "standalone"): `npm run build:web:npm`.
// `npm run build:npm` at the repo root does both steps and writes packages/cli/publish.
// Then: cd packages/cli/publish && npm publish

import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const cliDir = resolve(here, "..");
const root = resolve(cliDir, "..", "..");
const PACKAGES = ["engine", "store", "mcp", "cli"] as const;
/** Where `npm run build:web:npm` puts the local-mode standalone build (apps/web/<dir>). */
export const NPM_DIST_DIR = ".next-npm";

export interface BuildOptions {
  out: string;
  withWeb?: boolean;
  version?: string;
}

interface PkgJson {
  name: string;
  version: string;
  exports?: Record<string, string> | string;
  dependencies?: Record<string, string>;
}

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8")) as T;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (p.endsWith(".ts") && !p.endsWith(".test.ts") && !p.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

/** "@paperbid/x[/sub]" -> absolute dist path of the compiled entry. */
function workspaceSpecifierMap(out: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const pkg of PACKAGES) {
    const pj = readJson<PkgJson>(join(root, "packages", pkg, "package.json"));
    const exp = typeof pj.exports === "string" ? { ".": pj.exports } : (pj.exports ?? { ".": "./src/index.ts" });
    for (const [sub, target] of Object.entries(exp)) {
      const spec = sub === "." ? pj.name : `${pj.name}/${sub.replace(/^\.\//, "")}`;
      map.set(spec, join(out, "dist", pkg, target.replace(/^\.\//, "").replace(/\.ts$/, ".js")));
    }
  }
  return map;
}

export function compile(source: string, fileName: string): string {
  const r = ts.transpileModule(source, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2023,
      verbatimModuleSyntax: true,
      rewriteRelativeImportExtensions: true,
      sourceMap: false,
      removeComments: false,
    },
  });
  const errors = (r.diagnostics ?? []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) throw new Error(`${fileName}: ${ts.flattenDiagnosticMessageText(errors[0].messageText, "\n")}`);
  return r.outputText;
}

/** Rewrite workspace specifiers in static and dynamic imports/exports. */
export function rewriteWorkspaceImports(js: string, fromFile: string, map: Map<string, string>): string {
  return js.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(@paperbid\/[^"']+)\2/g, (m, pre: string, q: string, spec: string) => {
    const target = map.get(spec);
    if (!target) throw new Error(`${fromFile}: unknown workspace import ${spec}`);
    let rel = relative(dirname(fromFile), target).split("\\").join(posix.sep);
    if (!rel.startsWith(".")) rel = `./${rel}`;
    return `${pre}${q}${rel}${q}`;
  });
}

// ---------- License notices ----------

/** LICENSE, LICENCE, COPYING, with or without an extension or suffix (LICENSE.md, LICENSE-MIT, ...). */
const LICENSE_FILE = /^(licen[cs]e|copying)([.-][\w.-]*)?$/i;

export interface NoticeEntry {
  name: string;
  version: string;
  /** SPDX id (or expression) from package.json, "UNKNOWN" when missing. */
  license: string;
  /** Where the package sits, relative to the scanned root. */
  path: string;
  /** Full license file text, when the package ships one. */
  text?: string;
}

/** License files directly inside a package directory, sorted. */
export function licenseFilesIn(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((n) => LICENSE_FILE.test(n) && statSync(join(dir, n)).isFile())
      .sort();
  } catch {
    return [];
  }
}

function licenseId(pj: Record<string, unknown>): string {
  const l = pj.license ?? pj.licenses;
  if (typeof l === "string") return l;
  if (Array.isArray(l)) return l.map((x) => (typeof x === "string" ? x : (x as { type?: string })?.type ?? "UNKNOWN")).join(" OR ") || "UNKNOWN";
  if (l && typeof l === "object" && typeof (l as { type?: unknown }).type === "string") return (l as { type: string }).type;
  return "UNKNOWN";
}

/** Every package directory (a package.json with a name) at or below `dir`, including nested node_modules and
 * vendored copies such as next/dist/compiled/*. Symlinks are not followed. */
export function findPackageDirs(dir: string): string[] {
  const out: string[] = [];
  const visit = (d: string) => {
    let names: string[];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    if (names.includes("package.json")) {
      try {
        const pj = JSON.parse(readFileSync(join(d, "package.json"), "utf8")) as { name?: unknown };
        if (typeof pj.name === "string" && pj.name) out.push(d);
      } catch {
        // not a package manifest we can read
      }
    }
    for (const n of names) {
      const p = join(d, n);
      try {
        const st = lstatSync(p);
        if (st.isDirectory() && !st.isSymbolicLink()) visit(p);
      } catch {
        // dangling entry
      }
    }
  };
  visit(dir);
  return out.sort();
}

/** Package directories under `root` that sit inside a node_modules folder (skips the app's own package.json). */
const thirdPartyDirs = (root: string) => findPackageDirs(root).filter((d) => relative(root, d).split(/[\\/]/).includes("node_modules"));

/** Read one package directory into a notice entry (name, version, license id, license file text). */
export function noticeEntry(pkgDir: string, base: string = pkgDir): NoticeEntry {
  const pj = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as Record<string, unknown>;
  const files = licenseFilesIn(pkgDir);
  const text = files.length ? files.map((f) => readFileSync(join(pkgDir, f), "utf8").replace(/\r\n/g, "\n").trimEnd()).join("\n\n") : undefined;
  return {
    name: String(pj.name),
    version: typeof pj.version === "string" ? pj.version : "",
    license: licenseId(pj),
    path: relative(base, pkgDir).split("\\").join(posix.sep) || ".",
    ...(text ? { text } : {}),
  };
}

/**
 * Next's standalone output traces only the files the server needs, so packages in web/node_modules arrive without
 * their LICENSE files. Copy each missing license file from the same package in the source tree (`sourceRoot` is
 * the repo root the standalone build was traced from). Returns how many files were copied.
 */
export function restoreLicenseFiles(webDir: string, sourceRoot: string): number {
  let copied = 0;
  for (const dir of thirdPartyDirs(webDir)) {
    if (licenseFilesIn(dir).length) continue;
    const src = join(sourceRoot, relative(webDir, dir));
    for (const f of licenseFilesIn(src)) {
      copyFileSync(join(src, f), join(dir, f));
      copied++;
    }
  }
  return copied;
}

/** Notice entries for every package under `roots` (web/node_modules trees) plus single `packageDirs`, deduped by
 * name@version and sorted by name. The scanned trees must not include Paperbid's own packages. */
export function collectNotices(roots: string[], packageDirs: string[] = []): NoticeEntry[] {
  const seen = new Map<string, NoticeEntry>();
  const add = (e: NoticeEntry) => {
    const k = `${e.name}@${e.version}`;
    const prev = seen.get(k);
    if (!prev || (!prev.text && e.text)) seen.set(k, e);
  };
  for (const r of roots) if (existsSync(r)) for (const d of thirdPartyDirs(r)) add(noticeEntry(d, r));
  for (const d of packageDirs) if (existsSync(join(d, "package.json"))) add(noticeEntry(d, dirname(d)));
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version) || a.path.localeCompare(b.path));
}

/** THIRD_PARTY_NOTICES.txt: a summary table, then each package's license text, then `appendices` (e.g. the OFL). */
export function renderNotices(entries: NoticeEntry[], appendices: { title: string; text: string }[] = []): string {
  const rule = "=".repeat(78);
  const lines: string[] = [
    "THIRD-PARTY SOFTWARE NOTICES",
    "",
    "Paperbid is copyright Brayden Cruz and licensed under the GNU AGPL-3.0 (see LICENSE). This package also contains or installs the third-party software listed",
    "below. Each item keeps its own license; the full license text follows the summary when the package ships one.",
    "",
    "Packages:",
    ...entries.map((e) => `  ${e.name}${e.version ? `@${e.version}` : ""}  ${e.license}`),
    ...(appendices.length ? ["", "Other:", ...appendices.map((a) => `  ${a.title}`)] : []),
    "",
  ];
  for (const e of entries) {
    lines.push(rule, `${e.name}${e.version ? `@${e.version}` : ""}`, `License: ${e.license}`, `Location: ${e.path}`, rule, "");
    lines.push(e.text ?? `No license file is shipped with this package. Its package.json declares the license "${e.license}".`, "");
  }
  for (const a of appendices) lines.push(rule, a.title, rule, "", a.text.trimEnd(), "");
  return lines.join("\n");
}

/** Next writes the build machine's absolute repo path into server.js and required-server-files.json
 * (outputFileTracingRoot, turbopack root). It isn't used at runtime, and shipping it would publish the
 * builder's home directory and user name, so swap it for a neutral placeholder. */
export function scrubBuildPaths(webDir: string, repoRoot: string = root): number {
  const targets = [/^server\.js$/, /^required-server-files\.json$/];
  let changed = 0;
  const visit = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (name === "node_modules") continue;
      if (statSync(p).isDirectory()) visit(p);
      else if (targets.some((t) => t.test(name))) {
        const text = readFileSync(p, "utf8");
        const next = text.split(repoRoot).join("/paperbid");
        if (next !== text) {
          writeFileSync(p, next);
          changed++;
        }
      }
    }
  };
  visit(webDir);
  return changed;
}

export function build(opts: BuildOptions): { out: string; files: number } {
  const out = resolve(opts.out);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const map = workspaceSpecifierMap(out);
  let files = 0;
  for (const pkg of PACKAGES) {
    const src = join(root, "packages", pkg, "src");
    for (const file of walk(src)) {
      const rel = relative(join(root, "packages", pkg), file);
      const dest = join(out, "dist", pkg, rel.replace(/\.ts$/, ".js"));
      const js = rewriteWorkspaceImports(compile(readFileSync(file, "utf8"), file), dest, map);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, js);
      files++;
    }
  }
  mkdirSync(join(out, "bin"), { recursive: true });
  cpSync(join(cliDir, "bin", "paperbid.js"), join(out, "bin", "paperbid.js"));

  // Third-party dependencies of the bundled packages (workspace deps are inlined).
  const deps: Record<string, string> = {};
  for (const pkg of PACKAGES) {
    const pj = readJson<PkgJson>(join(root, "packages", pkg, "package.json"));
    for (const [k, v] of Object.entries(pj.dependencies ?? {})) if (!k.startsWith("@paperbid/")) deps[k] = v;
  }
  const cliPkg = readJson<PkgJson>(join(cliDir, "package.json"));
  const manifest = {
    name: "paperbid",
    version: opts.version ?? cliPkg.version,
    description: "Paper-trading simulator for paid media: practice Meta Ads and Google Ads (simulated) with paper money. CLI, local REST API and MCP server.",
    type: "module",
    bin: { paperbid: "bin/paperbid.js" },
    files: ["bin", "dist", ...(opts.withWeb ? ["web"] : []), "README.md", "LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.txt"],
    engines: { node: ">=22.18.0" },
    keywords: ["paid media", "meta ads", "google ads", "simulator", "mcp", "paper trading", "ppc", "learning"],
    license: "AGPL-3.0-only",
    author: "Brayden Cruz (https://linkedin.com/in/brayden-cruz)",
    homepage: "https://paperbid.dev",
    // npm provenance and trusted publishing check that this matches the GitHub repo the release runs in.
    repository: { type: "git", url: "git+https://github.com/fakepersonvm/paperbid.git" },
    bugs: { url: "https://github.com/fakepersonvm/paperbid/issues" },
    dependencies: Object.fromEntries(Object.entries(deps).sort()),
  };
  writeFileSync(join(out, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  writeFileSync(
    join(out, "README.md"),
    `# paperbid

Paper-trading simulator for paid media. Practice Meta Ads and Google Ads (simulated) with paper money.
Not affiliated with Meta or Google.

\`\`\`sh
npx paperbid status          # sim clock, accounts, balances
npx paperbid catalog         # everything the simulator can do
npx paperbid advance 1d      # fast-forward a simulated day
npx paperbid mcp             # MCP server for Claude Code / Claude Desktop
${opts.withWeb ? "npx paperbid serve           # web app + REST API on http://localhost:4100\n" : ""}\`\`\`

Docs: [docs/api.md](https://github.com/fakepersonvm/paperbid/blob/main/docs/api.md) and [docs/integrations.md](https://github.com/fakepersonvm/paperbid/blob/main/docs/integrations.md). Website: https://paperbid.dev

A free side project maintained by one person, best effort. Bugs and realism reports: https://github.com/fakepersonvm/paperbid/issues.
Created by [Brayden Cruz](https://linkedin.com/in/brayden-cruz). Copyright © 2026 Brayden Cruz, licensed under the GNU AGPL-3.0. "Paperbid" is a trademark of Brayden Cruz.
`,
  );

  if (opts.withWeb) {
    const distDir = join(root, "apps", "web", NPM_DIST_DIR);
    const standalone = join(distDir, "standalone");
    if (!existsSync(standalone)) throw new Error("No standalone web build found. Run `npm run build:web:npm` first (or `npm run build:npm`, which does both).");
    // Leave out the image optimizer: sharp ships per-platform native binaries (@img/*), so a copy built on
    // one OS would break on another, and the app never uses next/image (images are unoptimized in this build).
    const skip = new Set(["sharp", "@img", "detect-libc"].map((m) => join(standalone, "node_modules", m)));
    cpSync(standalone, join(out, "web"), { recursive: true, verbatimSymlinks: false, dereference: true, filter: (src) => !skip.has(src) });
    const appDir = existsSync(join(out, "web", "apps", "web", "server.js")) ? join(out, "web", "apps", "web") : join(out, "web");
    const staticDir = join(distDir, "static");
    if (existsSync(staticDir)) cpSync(staticDir, join(appDir, NPM_DIST_DIR, "static"), { recursive: true });
    const pub = join(root, "apps", "web", "public");
    if (existsSync(pub)) cpSync(pub, join(appDir, "public"), { recursive: true });
    scrubBuildPaths(join(out, "web"));
    restoreLicenseFiles(join(out, "web"), root);
  }

  // License notices: our AGPL-3.0 license, and every third-party package the published folder ships or installs.
  copyFileSync(join(root, "LICENSE"), join(out, "LICENSE"));
  copyFileSync(join(root, "NOTICE"), join(out, "NOTICE"));
  const depDirs = Object.keys(deps).map((d) => join(root, "node_modules", d));
  const entries = collectNotices(opts.withWeb ? [join(out, "web")] : [], depDirs);
  const appendices = opts.withWeb
    ? [{ title: "Fonts: Bricolage Grotesque, Fragment Mono, Archivo and Kalam (SIL Open Font License 1.1)", text: readFileSync(join(cliDir, "notices", "OFL-1.1.txt"), "utf8") }]
    : [];
  writeFileSync(join(out, "THIRD_PARTY_NOTICES.txt"), renderNotices(entries, appendices));
  return { out, files };
}

// CLI entry
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const get = (flag: string) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  try {
    const r = build({ out: get("--out") ?? join(cliDir, "publish"), withWeb: args.includes("--with-web"), version: get("--version") });
    process.stdout.write(`Built paperbid (${r.files} files) in ${r.out}\nTry: node ${join(r.out, "bin", "paperbid.js")} --help\nPublish: cd ${r.out} && npm publish\n`);
  } catch (e) {
    process.stderr.write(`build failed: ${(e as Error).message}\n`);
    process.exit(1);
  }
}
