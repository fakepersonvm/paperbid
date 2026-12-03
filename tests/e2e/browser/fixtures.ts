// Deterministic e2e worlds. Every test gets a page whose Math.random is a seeded PRNG and whose clock
// starts at a fixed instant (time still flows), so a new workspace always gets the same seed and the
// same start date: the same world, the same ad review outcomes and the same delivery on every run.
// The engine itself is deterministic (seeded rng, sim clock); the only browser-side randomness is the
// seed picked for a new workspace and the real date used as its start, both pinned here.
import { test as base, expect } from "@playwright/test";

/** A fixed real-world start: Mon 2026-11-30 09:00 UTC (a normal, non-holiday week). */
export const E2E_START = Date.UTC(2026, 10, 30, 9, 0, 0);

/** FNV-1a: a stable 32-bit seed from the test title, so each test has its own fixed world. */
export function seedFor(title: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < title.length; i++) {
    h ^= title.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Init script body (runs in the page before any app code). */
function pinRandomAndClock(args: { seed: number; start: number }) {
  let a = args.seed >>> 0 || 1;
  // mulberry32
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const RealDate = Date;
  // Keep one offset per tab so the pinned clock keeps moving forward across navigations.
  let offset = args.start - RealDate.now();
  try {
    const kept = sessionStorage.getItem("e2e:clockOffset");
    if (kept) offset = Number(kept);
    else sessionStorage.setItem("e2e:clockOffset", String(offset));
  } catch {
    /* about:blank or storage blocked: use the fresh offset */
  }
  const realNow = RealDate.now.bind(RealDate);
  class PinnedDate extends RealDate {
    constructor(...xs: unknown[]) {
      if (xs.length === 0) super(realNow() + offset);
      else super(...(xs as [string]));
    }
    static now() {
      return realNow() + offset;
    }
  }
  (globalThis as { Date: DateConstructor }).Date = PinnedDate as unknown as DateConstructor;
}

export const test = base.extend<{ e2eSeed: number }>({
  e2eSeed: [
    async ({ page }, use, info) => {
      const seed = seedFor(info.titlePath.join(" > "));
      await page.addInitScript(pinRandomAndClock, { seed, start: E2E_START });
      await use(seed);
    },
    { auto: true },
  ],
});

export { expect };
