import { expect, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync } from "node:fs";

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), "..", "screenshots");
mkdirSync(SHOTS, { recursive: true });

/** Full-page screenshot into tests/e2e/screenshots (gitignored) for visual review. */
export async function shot(page: Page, name: string, fullPage = true) {
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
}

/** Collect uncaught page errors and console errors; assert none at the end of a test. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    // Next prefetches of routes that 404 by design are not app errors.
    if (/Failed to load resource/.test(t)) return;
    errors.push(`console: ${t}`);
  });
  return {
    errors,
    assertNone() {
      expect(errors, errors.join("\n")).toEqual([]);
    },
  };
}

/** Sim bar: current "Day N" from the clock. */
export async function simDay(page: Page): Promise<number> {
  const t = await page.locator("header").first().innerText();
  const m = /Day\s+(\d+)/.exec(t);
  return m ? Number(m[1]) : NaN;
}

/** Fast-forward with the sim bar buttons and wait until the clock has moved. */
export async function fastForward(page: Page, unit: "hour" | "day" | "week") {
  const before = await simDay(page);
  await page.getByRole("button", { name: `Advance 1 ${unit}` }).click();
  const days = unit === "week" ? 7 : unit === "day" ? 1 : 0;
  if (days) await expect.poll(() => simDay(page), { timeout: 120_000 }).toBe(before + days);
  await page.waitForTimeout(500);
}

/** Landing -> onboarding with a fictional brand and $10,000 per account. Chaos defaults to
 * "Realistic" (random transient errors and UI glitches); tests turn it Off unless asked. */
export async function onboard(page: Page, brand = "Northloop", opts: { chaos?: "Off" | "Realistic" } = {}) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }).click();
  await page.getByRole("radio", { name: /\$10,000/ }).click();
  await page.getByRole("button", { name: "Create ad accounts" }).click();
  await expect(page.getByRole("button", { name: "Go to Home" })).toBeVisible({ timeout: 30_000 });
  if ((opts.chaos ?? "Off") === "Off") await setChaos(page, "Off");
}

/** Settings > Simulation > chaos level. */
export async function setChaos(page: Page, level: "Off" | "Realistic" | "Rough day" | "Chaos") {
  await page.goto("/settings#simulation");
  const radio = page.getByRole("radio", { name: new RegExp(`^${level}`) });
  await radio.click();
  await expect(radio).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("button", { name: new RegExp(`Chaos level ${level}`) })).toBeVisible();
}

/** Read the current browser-mode workspace straight from IndexedDB (idb-keyval default store).
 * Returns the state tree without stats rows (enough for ids, entities and settings). */
export async function readState<T = Record<string, unknown>>(page: Page): Promise<T> {
  await settle(page);
  return page.evaluate(
    () =>
      new Promise<T>((resolve, reject) => {
        const open = indexedDB.open("keyval-store");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const store = db.transaction("keyval", "readonly").objectStore("keyval");
          const cur = store.get("paperbid:current");
          cur.onsuccess = () => {
            const ws = store.get(`paperbid:ws:${cur.result}`);
            // Stored as JSON.stringify(packState(state)); the packed object keeps the entity tree
            // (ids, accounts, brands, campaigns) under .state and only compresses stats rows.
            ws.onsuccess = () => {
              const raw = typeof ws.result === "string" ? JSON.parse(ws.result) : ws.result;
              resolve((raw && typeof raw === "object" && "format" in raw && "state" in raw ? raw.state : raw) as T);
            };
            ws.onerror = () => reject(ws.error);
          };
        };
      }),
  );
}

/** Events Manager > Connect data > Web: a dataset with the Meta Pixel and Conversions API. */
export async function connectDataset(page: Page, name: string, url: string) {
  await page.goto("/meta/events_manager/connect");
  await page.getByRole("button", { name: /^Web/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("Dataset name").fill(name);
  await page.getByLabel("Website URL").fill(url);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByText("Conversions API and Meta Pixel").click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.getByText("Your dataset is set up")).toBeVisible();
}


/** Wait until the browser client has written every change to IndexedDB (before reloads or direct reads). */
export async function settle(page: Page) {
  await page.waitForFunction(() => Boolean((window as unknown as { __paperbid?: unknown }).__paperbid));
  await page.evaluate(() => (window as unknown as { __paperbid: { flush: () => Promise<void> } }).__paperbid.flush());
}
