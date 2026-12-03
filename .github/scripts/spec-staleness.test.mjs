// node --test ".github/scripts/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { classify, collectMarkers, parseVerified, renderMarkdown, scanRepo, main } from "./spec-staleness.mjs";

const NOW = new Date(Date.UTC(2027, 2, 15)); // 2027-03-15

test("parseVerified accepts YYYY-MM and YYYY-MM-DD, rejects junk", () => {
  assert.equal(parseVerified("2026-11")?.toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(parseVerified("2026-11-29")?.toISOString(), "2026-11-29T00:00:00.000Z");
  assert.equal(parseVerified("2026-13"), null);
  assert.equal(parseVerified("2026-02-31"), null);
  assert.equal(parseVerified("Nov 2026"), null);
});

test("finds literal, constant and reference markers", () => {
  const files = {
    "packages/engine/src/google/spec/sources.ts": [
      "// Registry",
      'export const VERIFIED = "2026-11" as const;',
      "export const SOURCES = {",
      '  rsa: { title: "About responsive search ads", url: "https://support.google.com/google-ads/answer/7684791" },',
      "};",
    ].join("\n"),
    "packages/engine/src/google/spec/ads.ts": [
      "// Sources: SOURCES.rsa. Verified 2026-11.",
      'import { VERIFIED } from "./sources.ts";',
      "export const RSA_LIMITS = {",
      "  headlines: 15,",
      '  cite: { source: "rsa", verified: VERIFIED },',
      "};",
      'export const OTHER = { cite: { source: "rsa", verified: "2026-12-02" } };',
    ].join("\n"),
    "packages/engine/src/meta/spec/objectives.ts": "// Sources (verified 2026-08):\nexport const X = 1;\n",
    "packages/engine/src/meta/spec/targeting.ts": "// Verified category structure 2026-11 against Ads Manager\nexport const T = 1;\n",
    "packages/engine/src/meta/spec/empty.ts": "export const NOTHING = 1;\n",
    "packages/engine/src/meta/spec/index.ts": 'export * from "./objectives.ts";\n',
    "docs/market.md": "# Market\n\n## Geo\n\nCodes verified against `geotargets-2026-10-06.csv` (verified 2026-07-01).\n",
    "packages/engine/src/x/types.ts": "export interface A { verified: string; isVerified: boolean }\nconst y = { verified: true };\n",
  };
  const { markers, missing, sources } = collectMarkers(files);
  assert.equal(sources.rsa.url, "https://support.google.com/google-ads/answer/7684791");
  assert.deepEqual(missing, ["packages/engine/src/meta/spec/empty.ts"], "index.ts is exempt; empty.ts has no marker");

  const ads = markers.filter((m) => m.file.endsWith("ads.ts"));
  assert.equal(ads.length, 3);
  assert.equal(ads[0].label, "file header");
  assert.equal(ads[1].kind, "reference");
  assert.equal(ads[1].ident, "VERIFIED");
  assert.equal(ads[1].date, "2026-11");
  assert.equal(ads[1].url, "https://support.google.com/google-ads/answer/7684791", "resolves source key via sources.ts");
  assert.match(ads[1].label, /RSA_LIMITS/);
  assert.equal(ads[2].date, "2026-12-02");

  const constant = markers.find((m) => m.kind === "constant");
  assert.equal(constant?.ident, "VERIFIED");

  assert.equal(markers.find((m) => m.file.endsWith("targeting.ts"))?.date, "2026-11", "a few words between verified and date");

  const doc = markers.filter((m) => m.file === "docs/market.md");
  assert.equal(doc.length, 1, "the CSV filename date is not a verified date");
  assert.equal(doc[0].date, "2026-07-01");
  assert.equal(doc[0].label, "Geo");

  assert.equal(markers.filter((m) => m.file.endsWith("types.ts")).length, 0, "type fields and booleans are ignored");
});

test("classify uses the age threshold and flags future dates", () => {
  const mk = (date) => ({ file: "f.ts", line: 1, date, label: "x", kind: "literal" });
  const r = classify([mk("2026-11"), mk("2027-01-01"), mk("2027-03-14"), mk("2027-06-01")], NOW, 90);
  assert.equal(r.stale.length, 1);
  assert.equal(r.stale[0].date, "2026-11");
  assert.equal(r.stale[0].ageDays, 134);
  assert.equal(r.fresh, 2);
  assert.equal(r.future.length, 1);
  assert.equal(r.oldest?.date, "2026-11");
});

test("renderMarkdown groups by area, links files and stays under the issue size limit", () => {
  const files = { "packages/engine/src/google/spec/a.ts": "" };
  const lines = [];
  for (let i = 0; i < 3000; i++) lines.push(`export const C${i} = { verified: "2026-01-01" };`);
  files["packages/engine/src/google/spec/a.ts"] = lines.join("\n");
  files["packages/engine/src/meta/spec/b.ts"] = '// Sources (verified 2026-02):\nexport const B = 1;\n';
  const result = collectMarkers(files);
  const md = renderMarkdown(result, { now: NOW, days: 90, repoUrl: "https://github.com/example/paperbid", ref: "main", maxPerFile: 5 });
  assert.match(md, /#### Meta \(1\)/);
  assert.match(md, /#### Google \(3000\)/);
  assert.match(md, /\.\.\.and 2995 more in this file/);
  assert.match(md, /\[`packages\/engine\/src\/meta\/spec\/b\.ts:1`\]\(https:\/\/github\.com\/example\/paperbid\/blob\/main\/packages\/engine\/src\/meta\/spec\/b\.ts#L1\)/);
  assert.ok(md.length < 65_536);

  const tiny = renderMarkdown(result, { now: NOW, days: 90, maxChars: 2_000 });
  assert.match(tiny, /did not fit in this issue/);
});

test("renderMarkdown says so when nothing is stale", () => {
  const md = renderMarkdown(collectMarkers({ "docs/a.md": "# A\nverified 2027-03-01\n" }), { now: NOW, days: 90 });
  assert.match(md, /Nothing is older than 90 days/);
});

test("the real repo scans cleanly", () => {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
  const { markers } = collectMarkers(scanRepo(root));
  assert.ok(markers.length > 0, "the repo has verified markers");
  for (const m of markers) assert.ok(parseVerified(m.date), `${m.file}:${m.line} has a valid date`);
});

test("main returns 1 with --fail-on-stale when stale, 0 otherwise", () => {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
  const write = process.stdout.write;
  process.stdout.write = () => true;
  try {
    assert.equal(main(["--root", root, "--now", "2099-01-01", "--fail-on-stale", "--format", "json"]), 1);
    assert.equal(main(["--root", root, "--now", "2099-01-01", "--format", "json"]), 0);
  } finally {
    process.stdout.write = write;
  }
  assert.throws(() => main(["--bogus"]), /Unknown option/);
});

test("markdown examples in code blocks and inline code are not markers", () => {
  const md = [
    "# Guide",
    "Last researched and verified: **2026-11-29**.",
    "Use `verified: \"2027-02-14\"` for one item.",
    "```ts",
    "// Sources (verified 2026-01-01):",
    "```",
    "~~~",
    "verified 2026-01-02",
    "~~~",
    "Sources (verified 2026-10).",
  ].join("\n");
  const { markers } = collectMarkers({ "docs/guide.md": md });
  assert.deepEqual(markers.map((m) => [m.line, m.date]), [[2, "2026-11-29"], [10, "2026-10"]]);
});
