import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build, collectNotices, compile, licenseFilesIn, renderNotices, restoreLicenseFiles, rewriteWorkspaceImports, scrubBuildPaths } from "./build.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const allJs = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? allJs(join(d, n)) : n.endsWith(".js") ? [join(d, n)] : []));

test("compile strips types and rewrites .ts extensions", () => {
  const js = compile('import type { A } from "./a.ts";\nimport { b } from "./b.ts";\nexport const x: number = b as number;', "x.ts");
  assert.match(js, /from "\.\/b\.js"/);
  assert.doesNotMatch(js, /a\.ts|: number/);
});

test("rewriteWorkspaceImports maps @paperbid specifiers to relative dist paths", () => {
  const map = new Map([["@paperbid/engine", "/out/dist/engine/src/index.js"], ["@paperbid/mcp/main", "/out/dist/mcp/src/main.js"]]);
  const js = rewriteWorkspaceImports('import { a } from "@paperbid/engine";\nconst m = await import("@paperbid/mcp/main");', "/out/dist/cli/src/program.js", map);
  assert.match(js, /from "\.\.\/\.\.\/engine\/src\/index\.js"/);
  assert.match(js, /import\("\.\.\/\.\.\/mcp\/src\/main\.js"\)/);
  assert.throws(() => rewriteWorkspaceImports('import "@paperbid/nope";', "/out/x.js", map));
});

test("npm build produces a runnable package without workspace imports", () => {
  const out = mkdtempSync(join(tmpdir(), "paperbid-publish-"));
  try {
    build({ out });
    const pkg = JSON.parse(readFileSync(join(out, "package.json"), "utf8")) as { name: string; bin: Record<string, string>; dependencies: Record<string, string> };
    assert.equal(pkg.name, "paperbid");
    assert.equal(pkg.bin.paperbid, "bin/paperbid.js");
    assert.ok(pkg.dependencies.zod && pkg.dependencies.commander);
    assert.ok(!Object.keys(pkg.dependencies).some((d) => d.startsWith("@paperbid/")));
    const files = (pkg as unknown as { files: string[] }).files;
    assert.ok(files.includes("LICENSE") && files.includes("THIRD_PARTY_NOTICES.txt"), "license notices are published");
    assert.match(readFileSync(join(out, "LICENSE"), "utf8"), /GNU AFFERO GENERAL PUBLIC LICENSE/);
    const notices = readFileSync(join(out, "THIRD_PARTY_NOTICES.txt"), "utf8");
    for (const dep of Object.keys(pkg.dependencies)) assert.match(notices, new RegExp(`^${dep}@\\d`, "m"), dep);
    for (const f of allJs(join(out, "dist"))) {
      const src = readFileSync(f, "utf8");
      assert.doesNotMatch(src, /["']@paperbid\//, f);
      assert.doesNotMatch(src, /^\s*(?:import|export)\b[^\n]*\bfrom\s+["']\.[^"']*\.ts["']/m, f);
      assert.doesNotMatch(src, /\bimport\(\s*["']\.[^"']*\.ts["']\s*\)/, f);
    }
    // Simulate an install: dependencies resolvable from the package dir.
    symlinkSync(join(root, "node_modules"), join(out, "node_modules"));
    const v = execFileSync(process.execPath, [join(out, "bin", "paperbid.js"), "--version"], { env: { ...process.env, PAPERBID_DATA_DIR: join(out, "data") } }).toString();
    assert.match(v, /\d+\.\d+\.\d+/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("scrubBuildPaths removes the build machine's repo path from server files, not from node_modules", () => {
  const dir = mkdtempSync(join(tmpdir(), "paperbid-scrub-"));
  try {
    const repo = "/home/builder/src/paperbid";
    mkdirSync(join(dir, "apps", "web", ".next-npm"), { recursive: true });
    mkdirSync(join(dir, "node_modules", "next"), { recursive: true });
    writeFileSync(join(dir, "apps", "web", "server.js"), `const c = {"outputFileTracingRoot":"${repo}","turbopack":{"root":"${repo}"}};`);
    writeFileSync(join(dir, "apps", "web", ".next-npm", "required-server-files.json"), JSON.stringify({ appDir: `${repo}/apps/web` }));
    writeFileSync(join(dir, "node_modules", "next", "server.js"), `// ${repo}`);
    assert.equal(scrubBuildPaths(dir, repo), 2);
    assert.doesNotMatch(readFileSync(join(dir, "apps", "web", "server.js"), "utf8"), /builder/);
    assert.equal(JSON.parse(readFileSync(join(dir, "apps", "web", ".next-npm", "required-server-files.json"), "utf8")).appDir, "/paperbid/apps/web");
    assert.match(readFileSync(join(dir, "node_modules", "next", "server.js"), "utf8"), /builder/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("license notices: restore stripped license files, then list every package with its license text", () => {
  const dir = mkdtempSync(join(tmpdir(), "paperbid-notices-"));
  try {
    const pkg = (d: string, pj: Record<string, unknown>, files: Record<string, string> = {}) => {
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, "package.json"), JSON.stringify(pj));
      for (const [n, t] of Object.entries(files)) writeFileSync(join(d, n), t);
    };
    // Source tree (what npm installed) and a traced copy of it (what Next's standalone output ships).
    const src = join(dir, "src");
    pkg(join(src, "node_modules", "next"), { name: "next", version: "16.0.0", license: "MIT" }, { "license.md": "The MIT License (MIT)\r\nCopyright Vercel" });
    pkg(join(src, "node_modules", "@swc", "helpers"), { name: "@swc/helpers", version: "0.5.0", license: "Apache-2.0" }, { LICENSE: "Apache License 2.0 text" });
    const web = join(dir, "web");
    pkg(join(web, "node_modules", "next"), { name: "next", version: "16.0.0", license: "MIT" });
    pkg(join(web, "node_modules", "next", "dist", "compiled", "ws"), { name: "ws", license: "MIT" }, { LICENSE: "ws MIT text" });
    pkg(join(web, "node_modules", "next", "dist", "esm"), { type: "module" }); // not a package: no name
    pkg(join(web, "node_modules", "@swc", "helpers"), { name: "@swc/helpers", version: "0.5.0", license: { type: "Apache-2.0" } });
    pkg(join(web, "node_modules", "react"), { name: "react", version: "19.0.0", license: "MIT" }); // no license anywhere
    pkg(join(web, "node_modules", "dup", "node_modules", "react"), { name: "react", version: "19.0.0", license: "MIT" }, { LICENCE: "React MIT text" });
    const zod = join(dir, "deps", "zod");
    pkg(zod, { name: "zod", version: "4.0.0", license: "MIT" }, { LICENSE: "zod MIT text" });

    assert.deepEqual(licenseFilesIn(join(web, "node_modules", "next")), []);
    assert.equal(restoreLicenseFiles(web, src), 2);
    assert.deepEqual(licenseFilesIn(join(web, "node_modules", "next")), ["license.md"]);
    assert.equal(restoreLicenseFiles(web, src), 0, "idempotent");

    const entries = collectNotices([web], [zod]);
    assert.deepEqual(entries.map((e) => [e.name, e.version, e.license]), [
      ["@swc/helpers", "0.5.0", "Apache-2.0"],
      ["next", "16.0.0", "MIT"],
      ["react", "19.0.0", "MIT"],
      ["ws", "", "MIT"],
      ["zod", "4.0.0", "MIT"],
    ]);
    assert.equal(entries.find((e) => e.name === "react")!.text, "React MIT text", "deduped copies keep the one with a license file");
    assert.equal(entries.find((e) => e.name === "next")!.text, "The MIT License (MIT)\nCopyright Vercel");
    assert.equal(entries.find((e) => e.name === "ws")!.path, "node_modules/next/dist/compiled/ws");

    const txt = renderNotices(entries, [{ title: "Fonts (OFL-1.1)", text: "SIL OPEN FONT LICENSE Version 1.1\n" }]);
    assert.match(txt, /^THIRD-PARTY SOFTWARE NOTICES/);
    assert.match(txt, /^ {2}@swc\/helpers@0\.5\.0 {2}Apache-2\.0$/m);
    assert.match(txt, /^next@16\.0\.0\nLicense: MIT\nLocation: node_modules\/next\n/m);
    assert.match(txt, /Apache License 2\.0 text/);
    assert.match(txt, /zod MIT text/);
    assert.match(txt, /SIL OPEN FONT LICENSE Version 1\.1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the checked-in OFL notice names both bundled font families", () => {
  const ofl = readFileSync(join(root, "packages", "cli", "notices", "OFL-1.1.txt"), "utf8");
  assert.match(ofl, /Copyright 2022 The Bricolage Grotesque Project Authors/);
  assert.match(ofl, /Copyright 2022 The Fragment-Mono Project Authors/);
  assert.match(ofl, /SIL OPEN FONT LICENSE Version 1\.1 - 26 February 2007/);
});
