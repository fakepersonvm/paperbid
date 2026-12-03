// Strict CSP (apps/web/src/proxy.ts): every page gets a fresh nonce with 'strict-dynamic' and no script
// 'unsafe-inline'. Checks the header and markup, then loads every static route after onboarding and fails on
// any CSP violation (securitypolicyviolation events and Chrome's console reports), and checks that what the
// app relies on still works under the policy: IndexedDB, blob: URLs, blob workers, fonts and images.
// Headless only (playwright.config.ts).
import type { Page } from "@playwright/test";
import { readdirSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "./fixtures.ts";
import { onboard, readState } from "./helpers.ts";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "apps", "web", "src", "app");

/** Every static page route, read from the app directory (route groups dropped, dynamic segments skipped). */
function staticRoutes(dir = APP): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "api" || name.startsWith("[") || name.startsWith("_")) continue;
      out.push(...staticRoutes(p));
    } else if (name === "page.tsx") {
      const segs = relative(APP, dir).split(sep).filter((s) => s && !/^\(.*\)$/.test(s));
      out.push("/" + segs.join("/"));
    }
  }
  return [...new Set(out)].sort();
}

/** Record CSP violations from the first byte of every document (init scripts run before page scripts). Each
 * violation is reported straight to the test process, so a client-side redirect can't lose it or race the read. */
async function recordViolations(page: Page) {
  const reported: string[] = [];
  let read = 0;
  await page.exposeFunction("__reportCsp", (line: string) => void reported.push(line));
  await page.addInitScript(() => {
    const report = (window as unknown as { __reportCsp: (line: string) => Promise<void> }).__reportCsp;
    document.addEventListener("securitypolicyviolation", (e) => {
      void report(`${e.effectiveDirective} blocked ${e.blockedURI || "inline"} (${e.sourceFile}:${e.lineNumber}) ${e.sample}`);
    });
  });
  const consoleCsp: string[] = [];
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    const t = m.text();
    if (/Content Security Policy|Content-Security-Policy/i.test(t)) consoleCsp.push(t);
    else if (m.type() === "error" && !/Failed to load resource/.test(t)) consoleErrors.push(t);
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  return {
    consoleCsp,
    consoleErrors,
    /** Violations reported since the previous call. */
    events: async () => {
      const fresh = reported.slice(read);
      read = reported.length;
      return fresh;
    },
  };
}

const scriptSrc = (csp: string) => /(?:^|;\s*)script-src ([^;]*)/.exec(csp)?.[1] ?? "";

test("pages get a per-request nonce CSP with 'strict-dynamic' and no script 'unsafe-inline'", async ({ request }) => {
  const nonces = new Set<string>();
  for (const route of ["/", "/home", "/meta", "/google/aw/overview", "/settings"]) {
    const res = await request.get(route);
    expect(res.status(), route).toBe(200);
    const csp = res.headers()["content-security-policy"] ?? "";
    const src = scriptSrc(csp);
    expect(src, `${route} script-src`).toContain("'strict-dynamic'");
    expect(src, `${route} script-src`).not.toContain("'unsafe-inline'");
    expect(src, `${route} script-src`).not.toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    const nonce = /'nonce-([^']+)'/.exec(src)?.[1];
    expect(nonce, `${route} nonce`).toBeTruthy();
    nonces.add(nonce!);
    // Every script tag in the document carries this response's nonce (framework chunks, the inline RSC
    // payload and the theme script), so nothing depends on 'self' or inline allowances.
    const html = await res.text();
    const tags = html.match(/<script\b[^>]*>/g) ?? [];
    expect(tags.length, `${route} has scripts`).toBeGreaterThan(0);
    for (const tag of tags) expect(tag, `${route} ${tag}`).toContain(`nonce="${nonce}"`);
  }
  expect(nonces.size, "a fresh nonce per response").toBe(5);
  // Non-document responses get the fixed no-load policy; the OAuth consent route keeps its own.
  const api = await request.get("/api/market/dataforseo");
  expect(api.headers()["content-security-policy"]).toContain("default-src 'none'");
  const icon = await request.get("/icon.svg");
  expect(icon.headers()["content-security-policy"]).toContain("default-src 'none'");
});

test("every static route loads with zero CSP violations; storage, blobs, workers, fonts and images work", async ({ page }) => {
  test.setTimeout(900_000);
  const v = await recordViolations(page);
  await onboard(page, "Northloop");

  // IndexedDB: onboarding saved a workspace the browser client can read back.
  const state = await readState<{ meta?: unknown; google?: unknown }>(page);
  expect(state.meta && state.google, "workspace in IndexedDB").toBeTruthy();

  const routes = staticRoutes();
  expect(routes.length).toBeGreaterThan(100);
  const failures: string[] = [];
  for (const route of routes) {
    await page.goto(route, { waitUntil: "networkidle" });
    await page.waitForTimeout(150);
    const events = await v.events();
    if (events.length) failures.push(`${route}: ${events.join(" | ")}`);
  }
  expect(failures, failures.join("\n")).toEqual([]);

  // Fonts (next/font, same-origin woff2) and images load; blob: images and a blob worker run. (fetch() of a
  // blob: URL stays blocked by connect-src; the app never does that: blobs are only downloads and previews.)
  await page.goto("/");
  const checks = await page.evaluate(async () => {
    await document.fonts.ready;
    const fonts = [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family);
    const imgs = [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src);
    const svg = URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>'], { type: "image/svg+xml" }));
    const blobImg = await new Promise<number>((resolve) => {
      const i = new Image();
      i.onload = () => resolve(i.naturalWidth);
      i.onerror = () => resolve(-1);
      i.src = svg;
    });
    const worker = await new Promise<string>((resolve) => {
      const w = new Worker(URL.createObjectURL(new Blob(["postMessage('worker ok')"], { type: "text/javascript" })));
      w.onmessage = (e) => resolve(String(e.data));
      w.onerror = () => resolve("worker blocked");
      setTimeout(() => resolve("worker timeout"), 5000);
    });
    return { fonts, imgs, blobImg, worker };
  });
  expect(checks.fonts.length, "web fonts loaded").toBeGreaterThan(0);
  expect(checks.imgs, "broken images").toEqual([]);
  expect(checks.blobImg).toBeGreaterThan(0);
  expect(checks.worker).toBe("worker ok");
  // CSV and JSON exports are blob: downloads (an <a download> click, as the app's export buttons do).
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.evaluate(() => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["a,b\n1,2\n"], { type: "text/csv" }));
      a.download = "export.csv";
      document.body.append(a);
      a.click();
      a.remove();
    }),
  ]);
  expect(download.suggestedFilename()).toBe("export.csv");
  // Images on a page that has them (brand logos on onboarding) render.
  await page.goto("/onboarding");
  const broken = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src));
  expect(broken, "broken images on /onboarding").toEqual([]);

  expect(await v.events(), "CSP violations after checks").toEqual([]);
  expect(v.consoleCsp, v.consoleCsp.join("\n")).toEqual([]);
  expect(v.consoleErrors, v.consoleErrors.join("\n")).toEqual([]);
});

test("an injected inline script or event handler is blocked", async ({ page }) => {
  const v = await recordViolations(page);
  await page.goto("/home");
  await page.evaluate(() => {
    // What an HTML injection bug would produce: markup parsed into the page without the nonce.
    document.body.insertAdjacentHTML("beforeend", '<img id="x-inj" src="data:," onerror="window.__pwned=1">');
    const host = document.createElement("div");
    host.innerHTML = '<iframe srcdoc="<script>parent.__pwned=2</script>"></iframe>';
    document.body.append(host);
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  const events = await v.events();
  expect(events.some((e) => e.startsWith("script-src")), events.join("\n")).toBe(true);
});

test("the nonced theme script still applies a saved theme before paint", async ({ page }) => {
  const v = await recordViolations(page);
  await page.goto("/home");
  await page.evaluate(() => localStorage.setItem("paperbid:theme", "dark"));
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  expect(await v.events()).toEqual([]);
  expect(v.consoleErrors, v.consoleErrors.join("\n")).toEqual([]);
});
