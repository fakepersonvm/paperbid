#!/usr/bin/env node
// Finds every "verified <date>" marker in Paperbid's platform constants and docs, and reports the
// ones older than N days (default 90) so a maintainer can re-check them against the live platform.
//
// Used by .github/workflows/verify-platform-specs.yml (monthly issue) and runnable locally:
//
//   node .github/scripts/spec-staleness.mjs                    # markdown report, 90 days
//   node .github/scripts/spec-staleness.mjs --days 30 --format json
//   node .github/scripts/spec-staleness.mjs --now 2027-03-01 --fail-on-stale
//
// What counts as a marker (see docs/keeping-current.md for the conventions contributors follow):
//   - a literal date after the word "verified":  `// Sources (verified 2026-11):`,
//     `cite: { source: "rsa", verified: "2026-11" }`, `Last researched and verified: **2026-11-29**`
//   - a constant holding a date:  `export const VERIFIED = "2026-11"`, `const V = "2026-11"`,
//     `export const BENCHMARKS_VERIFIED = "2026-11"`
//   - a reference to such a constant:  `cite: { source: "rsa", verified: VERIFIED }`
// Dates may be YYYY-MM (treated as the 1st of that month, the conservative reading) or YYYY-MM-DD.
//
// Dependency-free on purpose: it runs on a bare runner with only `actions/checkout`.

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const DAY_MS = 86_400_000;

/** Directories scanned for markers, relative to the repo root. */
export const DEFAULT_SCAN = ["packages", "apps/web/src", "docs"];
/** Files that hold platform constants and therefore MUST carry a verified date. */
export const SPEC_FILE_RE = /^packages\/engine\/src\/[^/]+\/spec\/(?!index\.ts$)[^/]+\.ts$/;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "dist", "publish", "out", "build", ".vercel"]);
const SCAN_EXT = /\.(ts|tsx|mts|mjs|js|md|mdx)$/;
const TEST_FILE = /\.test\.[mc]?[jt]sx?$/;

const DATE = String.raw`(\d{4}-\d{2}(?:-\d{2})?)`;
// `verified` then punctuation/emphasis/quotes and at most a few words ("verified category
// structure 2026-11", "verified on 2026-11-29"), then a date that is not part of a longer token
// (so "verified against geotargets-2026-10-06.csv" does not count).
const LITERAL_RE = new RegExp(String.raw`(?<![\w-])verified(?![\w])[\s:=*"'\x60(,]*(?:[A-Za-z]+[\s:=*"'\x60(,]+){0,4}?(?<![\w-])${DATE}(?![\d-])`, "gi");
// `const VERIFIED = "2026-11"` / `BENCHMARKS_VERIFIED = '2026-11'` / `const V = "2026-11"`
const CONST_RE = new RegExp(String.raw`\b(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=\s*["'\x60]${DATE}["'\x60]`, "g");
// `verified: SOME_IDENT`
const REF_RE = /(?<![\w-])verified\s*:\s*([A-Za-z_$][\w$]*)\b/gi;
const SOURCE_KEY_RE = /\bsource\s*:\s*["']([\w$-]+)["']/;
const URL_RE = /https?:\/\/[^\s"'`)<>\]]+/;
const SOURCES_ENTRY_RE = /^\s*([\w$]+)\s*:\s*\{\s*title\s*:\s*"([^"]*)"\s*,\s*url\s*:\s*"([^"]+)"/;

/** Parse "2026-11" or "2026-11-29" to a UTC Date (month-only -> 1st of month). Invalid -> null. */
export function parseVerified(text) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(text);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = m[3] ? Number(m[3]) : 1;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1) return null; // e.g. 2026-02-31
  return date;
}

function isCodeFile(file) {
  return !/\.mdx?$/.test(file);
}

/** Markdown lines with fenced code blocks blanked and inline code spans removed (same line count). */
export function markdownProse(lines) {
  let fence = null;
  return lines.map((line) => {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
      return "";
    }
    if (f) {
      fence = f[1];
      return "";
    }
    return line.replace(/(`+)[\s\S]*?\1/g, "");
  });
}

/** Best-effort human label for the marker on `lines[index]`. */
function labelFor(lines, index, file) {
  const line = lines[index];
  const src = SOURCE_KEY_RE.exec(line);
  if (isCodeFile(file)) {
    // Object entry on the same line: `  SITELINK: { type: ..., cite: {...} }`
    const entry = /^\s*["']?([\w$.-]+)["']?\s*:\s*\{/.exec(line);
    let decl = null;
    for (let i = index; i >= Math.max(0, index - 80); i--) {
      const m = /^\s*(?:export\s+)?(?:declare\s+)?(?:const|let|var|function|interface|type|class)\s+([A-Za-z_$][\w$]*)/.exec(lines[i]);
      if (m) {
        decl = m[1];
        break;
      }
    }
    const isHeader = !decl && /^\s*(\/\/|\/?\*)/.test(line);
    if (isHeader) return "file header";
    const parts = [];
    if (decl) parts.push(decl);
    if (entry && entry[1] !== "cite" && entry[1] !== decl) parts.push(entry[1]);
    if (src) parts.push(`source: ${src[1]}`);
    return parts.join(" > ") || `line ${index + 1}`;
  }
  // Markdown: nearest heading above.
  for (let i = index; i >= 0; i--) {
    const h = /^(#{1,6})\s+(.*)$/.exec(lines[i]);
    if (h) return h[2].replace(/[*_`]/g, "").trim();
  }
  return "document";
}

function walk(root, dir, out) {
  let entries;
  try {
    entries = readdirSync(join(root, dir), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(root, rel, out);
    } else if (e.isFile() && SCAN_EXT.test(e.name) && !TEST_FILE.test(e.name)) {
      out.push(rel);
    }
  }
}

/**
 * Collect markers from in-memory files.
 * @param {Record<string,string>} files  repo-relative path (forward slashes) -> contents
 * @returns {{markers: Marker[], missing: string[], sources: Record<string,{title:string,url:string}>}}
 *
 * @typedef {{file:string, line:number, date:string, label:string, kind:"literal"|"constant"|"reference", ident?:string, url?:string}} Marker
 */
export function collectMarkers(files) {
  const paths = Object.keys(files).sort();
  // Pass 1: date constants (global, so imported VERIFIED resolves) and source registries.
  const globalConsts = new Map();
  const localConsts = new Map();
  /** @type {Record<string,{title:string,url:string}>} */
  const sources = {};
  for (const p of paths) {
    if (!isCodeFile(p)) continue;
    const local = new Map();
    for (const m of files[p].matchAll(CONST_RE)) {
      if (!parseVerified(m[2])) continue;
      local.set(m[1], m[2]);
      if (!globalConsts.has(m[1])) globalConsts.set(m[1], m[2]);
    }
    localConsts.set(p, local);
    if (/(^|\/)sources\.ts$/.test(p)) {
      for (const line of files[p].split("\n")) {
        const s = SOURCES_ENTRY_RE.exec(line);
        if (s) sources[s[1]] = { title: s[2], url: s[3] };
      }
    }
  }

  /** @type {Marker[]} */
  const markers = [];
  const filesWithMarker = new Set();
  for (const p of paths) {
    const code = isCodeFile(p);
    const lines = files[p].split("\n");
    // Markdown: examples in fenced code blocks and `inline code` are documentation, not markers.
    const scanLines = code ? lines : markdownProse(lines);
    const local = localConsts.get(p) ?? new Map();
    for (let i = 0; i < lines.length; i++) {
      const line = scanLines[i];
      if (!/verified|=\s*["'`]\d{4}-\d{2}/i.test(line)) continue;
      const seen = new Set();
      const push = (date, kind, ident) => {
        const key = `${kind}:${date}:${ident ?? ""}`;
        if (seen.has(key)) return;
        seen.add(key);
        const src = SOURCE_KEY_RE.exec(line);
        const url = URL_RE.exec(line)?.[0] ?? (src && sources[src[1]]?.url) ?? undefined;
        markers.push({ file: p, line: i + 1, date, label: labelFor(lines, i, p), kind, ...(ident ? { ident } : {}), ...(url ? { url } : {}) });
        filesWithMarker.add(p);
      };
      let constOnLine = false;
      if (code) {
        for (const m of line.matchAll(CONST_RE)) {
          if (!parseVerified(m[2])) continue;
          // Only constants that look like verification dates.
          if (!/verified|^V$/i.test(m[1])) continue;
          constOnLine = true;
          push(m[2], "constant", m[1]);
        }
      }
      if (!constOnLine) {
        for (const m of line.matchAll(LITERAL_RE)) if (parseVerified(m[1])) push(m[1], "literal");
      }
      if (code) {
        for (const m of line.matchAll(REF_RE)) {
          const ident = m[1];
          const date = local.get(ident) ?? globalConsts.get(ident);
          if (date) push(date, "reference", ident);
        }
      }
    }
  }
  const missing = paths.filter((p) => SPEC_FILE_RE.test(p) && !filesWithMarker.has(p));
  return { markers, missing, sources };
}

/**
 * Classify markers against `now`.
 * @returns {{stale: (Marker & {ageDays:number})[], future: Marker[], fresh: number, oldest: (Marker & {ageDays:number}) | null}}
 */
export function classify(markers, now, days) {
  const stale = [];
  const future = [];
  let fresh = 0;
  let oldest = null;
  for (const m of markers) {
    const d = parseVerified(m.date);
    if (!d) continue;
    const ageDays = Math.floor((now.getTime() - d.getTime()) / DAY_MS);
    if (ageDays < -1) {
      future.push(m);
      continue;
    }
    const withAge = { ...m, ageDays: Math.max(0, ageDays) };
    if (!oldest || withAge.ageDays > oldest.ageDays) oldest = withAge;
    if (ageDays > days) stale.push(withAge);
    else fresh++;
  }
  stale.sort((a, b) => b.ageDays - a.ageDays || a.file.localeCompare(b.file) || a.line - b.line);
  return { stale, future, fresh, oldest };
}

function area(file) {
  if (file.startsWith("packages/engine/src/meta/")) return "Meta";
  if (file.startsWith("packages/engine/src/google/")) return "Google";
  if (file.startsWith("packages/engine/src/policy/") || file.startsWith("packages/engine/src/chaos/")) return "Policy and chaos";
  if (file.startsWith("packages/engine/src/market/")) return "Market and benchmarks";
  if (file.startsWith("docs/")) return "Docs";
  if (file.startsWith("packages/mcp/") || file.startsWith("packages/cli/") || file.startsWith("apps/web/src/app/api/")) return "API, CLI, MCP";
  if (file.startsWith("apps/web/")) return "Web app";
  return "Other";
}

/**
 * Render the issue body.
 * @param {{now:Date, days:number, repoUrl?:string, ref?:string, maxPerFile?:number, maxChars?:number}} opts
 */
export function renderMarkdown(result, opts) {
  const { markers, missing } = result;
  const { stale, future, fresh, oldest } = classify(markers, opts.now, opts.days);
  const maxPerFile = opts.maxPerFile ?? 30;
  const maxChars = opts.maxChars ?? 60_000; // GitHub issue bodies max out at 65,536 characters
  const link = (file, line) =>
    opts.repoUrl ? `[\`${file}:${line}\`](${opts.repoUrl}/blob/${opts.ref ?? "main"}/${file}#L${line})` : `\`${file}:${line}\``;
  const today = opts.now.toISOString().slice(0, 10);
  const out = [];
  out.push(`Monthly check of Paperbid's platform constants (generated ${today}).`);
  out.push("");
  out.push(
    `Every spec constant carries a source URL and the date someone last checked it against the live platform. ` +
      `These are the markers **older than ${opts.days} days**. For each one: open the source, compare it with the simulator, ` +
      `fix the value if the platform changed, then bump the verified date. See [docs/keeping-current.md](${opts.repoUrl ? `${opts.repoUrl}/blob/${opts.ref ?? "main"}/` : ""}docs/keeping-current.md).`,
  );
  out.push("");
  out.push("| | Count |");
  out.push("|---|---|");
  out.push(`| Verified markers found | ${markers.length} |`);
  out.push(`| Older than ${opts.days} days | **${stale.length}** |`);
  out.push(`| Within ${opts.days} days | ${fresh} |`);
  out.push(`| Spec files with no verified date | ${missing.length} |`);
  if (future.length) out.push(`| Dates in the future (typo?) | ${future.length} |`);
  if (oldest) out.push(`| Oldest | ${oldest.date} (${oldest.ageDays} days), ${oldest.file} |`);
  out.push("");

  if (missing.length) {
    out.push("### Spec files with no verified date");
    out.push("");
    out.push("These hold platform constants but carry no `verified` marker at all. Add a source and a verified date.");
    out.push("");
    for (const f of missing) out.push(`- [ ] ${link(f, 1)}`);
    out.push("");
  }
  if (future.length) {
    out.push("### Verified dates in the future");
    out.push("");
    for (const m of future) out.push(`- [ ] ${link(m.file, m.line)} ${m.label}: \`${m.date}\``);
    out.push("");
  }

  if (!stale.length) {
    out.push(`Nothing is older than ${opts.days} days. Nice.`);
    return out.join("\n");
  }

  out.push(`### Older than ${opts.days} days`);
  out.push("");
  const byArea = new Map();
  for (const m of stale) {
    const a = area(m.file);
    if (!byArea.has(a)) byArea.set(a, new Map());
    const files = byArea.get(a);
    if (!files.has(m.file)) files.set(m.file, []);
    files.get(m.file).push(m);
  }
  const areaOrder = ["Meta", "Google", "Policy and chaos", "Market and benchmarks", "API, CLI, MCP", "Web app", "Docs", "Other"];
  let truncated = 0;
  let size = out.join("\n").length;
  for (const a of areaOrder) {
    const files = byArea.get(a);
    if (!files) continue;
    const count = [...files.values()].reduce((n, l) => n + l.length, 0);
    const block = [`#### ${a} (${count})`, ""];
    for (const [file, list] of [...files.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
      const oldestInFile = list.reduce((o, m) => (m.ageDays > o.ageDays ? m : o), list[0]);
      block.push(`<details><summary><code>${file}</code>: ${list.length} item${list.length === 1 ? "" : "s"}, oldest ${oldestInFile.date}</summary>`);
      block.push("");
      const sorted = [...list].sort((x, y) => x.line - y.line);
      for (const m of sorted.slice(0, maxPerFile)) {
        const via = m.kind === "reference" ? ` via \`${m.ident}\`` : m.kind === "constant" ? ` (constant \`${m.ident}\`, used across the file)` : "";
        const src = m.url ? ` - [source](${m.url})` : "";
        block.push(`- [ ] ${link(m.file, m.line)} ${m.label}: verified ${m.date}${via}, ${m.ageDays} days ago${src}`);
      }
      if (sorted.length > maxPerFile) block.push(`- ...and ${sorted.length - maxPerFile} more in this file`);
      block.push("");
      block.push("</details>");
      block.push("");
    }
    const text = block.join("\n");
    if (size + text.length > maxChars) {
      truncated += count;
      continue;
    }
    out.push(text);
    size += text.length + 1;
  }
  if (truncated) {
    out.push(`> ${truncated} more items did not fit in this issue. Run \`node .github/scripts/spec-staleness.mjs --days ${opts.days}\` locally for the full list.`);
    out.push("");
  }
  out.push("---");
  out.push("When you re-check an item, update the value if needed, bump `verified` to today (YYYY-MM-DD preferred), and tick it here. Close this issue when the list is done; next month's run opens a fresh one.");
  return out.join("\n");
}

export function scanRepo(root, dirs = DEFAULT_SCAN) {
  const list = [];
  for (const d of dirs) {
    const abs = join(root, d);
    try {
      if (statSync(abs).isFile()) {
        list.push(d.split(sep).join("/"));
        continue;
      }
    } catch {
      continue;
    }
    walk(root, d.split(sep).join("/"), list);
  }
  /** @type {Record<string,string>} */
  const files = {};
  for (const f of list) files[f] = readFileSync(join(root, f), "utf8");
  return files;
}

function parseArgs(argv) {
  const opts = { days: 90, format: "markdown", now: null, root: null, out: null, summary: null, failOnStale: false, repoUrl: null, ref: null, dirs: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--days") opts.days = Number(next());
    else if (a === "--format") opts.format = next();
    else if (a === "--now") opts.now = next();
    else if (a === "--root") opts.root = next();
    else if (a === "--out") opts.out = next();
    else if (a === "--summary-json") opts.summary = next();
    else if (a === "--repo-url") opts.repoUrl = next();
    else if (a === "--ref") opts.ref = next();
    else if (a === "--scan") opts.dirs = next().split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--fail-on-stale") opts.failOnStale = true;
    else if (a === "-h" || a === "--help") opts.help = true;
    else throw new Error(`Unknown option ${a}`);
  }
  if (!Number.isFinite(opts.days) || opts.days < 0) throw new Error("--days must be a non-negative number");
  if (!["markdown", "json"].includes(opts.format)) throw new Error("--format must be markdown or json");
  return opts;
}

const HELP = `Usage: node .github/scripts/spec-staleness.mjs [options]

  --days N            Flag markers older than N days (default 90)
  --now YYYY-MM-DD    Pretend today is this date (default: real today, UTC)
  --format F          markdown (default) or json
  --out FILE          Write the report to FILE instead of stdout
  --summary-json FILE Also write {total, stale, fresh, missing, future, oldest} to FILE
  --repo-url URL      Link items to https://github.com/<owner>/<repo>/blob/<ref>/...
  --ref REF           Git ref for links (default main)
  --scan a,b,c        Directories to scan (default ${DEFAULT_SCAN.join(",")})
  --root DIR          Repo root (default: two levels above this script)
  --fail-on-stale     Exit 1 when anything is stale or a spec file has no date
`;

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  const root = opts.root ?? join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
  const now = opts.now ? parseVerified(opts.now) : new Date();
  if (!now) throw new Error("--now must be YYYY-MM-DD");
  const result = collectMarkers(scanRepo(root, opts.dirs ?? DEFAULT_SCAN));
  const cls = classify(result.markers, now, opts.days);
  const summary = {
    generatedAt: now.toISOString(),
    days: opts.days,
    total: result.markers.length,
    stale: cls.stale.length,
    fresh: cls.fresh,
    future: cls.future.length,
    missing: result.missing.length,
    oldest: cls.oldest ? { file: cls.oldest.file, line: cls.oldest.line, date: cls.oldest.date, ageDays: cls.oldest.ageDays } : null,
  };
  const report =
    opts.format === "json"
      ? JSON.stringify({ ...summary, staleItems: cls.stale, futureItems: cls.future, missingFiles: result.missing }, null, 2) + "\n"
      : renderMarkdown(result, { now, days: opts.days, repoUrl: opts.repoUrl ?? undefined, ref: opts.ref ?? undefined }) + "\n";
  if (opts.out) writeFileSync(opts.out, report);
  else process.stdout.write(report);
  if (opts.summary) writeFileSync(opts.summary, JSON.stringify(summary, null, 2) + "\n");
  if (opts.failOnStale && (summary.stale > 0 || summary.missing > 0)) return 1;
  return 0;
}

const isEntry = process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === "";
if (isEntry) {
  try {
    process.exitCode = main();
  } catch (err) {
    process.stderr.write(`spec-staleness: ${err instanceof Error ? err.message : String(err)}\n\n${HELP}`);
    process.exitCode = 2;
  }
}
