// Paperbid simulation engine (starter).
// Deterministic: the same seed + inputs always produce the same results,
// so lessons, grading and bug reports are reproducible.

export type Platform = "meta" | "google";

export interface CampaignInput {
  platform: Platform;
  dailyBudget: number; // account currency
  days: number;
  baseCpm: number; // market CPM before auction noise
  ctr: number; // expected click-through rate (0-1)
  cvr: number; // expected conversion rate per click (0-1)
  seed: number;
}

export interface DayResult {
  day: number;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  learning: boolean;
}

/** Small seeded PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Simulate daily delivery. Models a learning phase (more volatile, pricier)
 * that exits after ~50 conversions, plus day-to-day auction noise.
 */
export function simulate(input: CampaignInput): DayResult[] {
  const r = rng(input.seed);
  const out: DayResult[] = [];
  let totalConv = 0;
  for (let day = 1; day <= input.days; day++) {
    const learning = totalConv < 50;
    const vol = learning ? 0.35 : 0.12;
    const noise = () => 1 + (r() * 2 - 1) * vol;
    const pacing = Math.min(1, 0.85 + r() * 0.2); // underdelivery happens
    const spend = round2(input.dailyBudget * pacing);
    const cpm = input.baseCpm * (learning ? 1.2 : 1) * noise();
    const impressions = Math.round((spend / cpm) * 1000);
    const clicks = Math.round(impressions * input.ctr * noise());
    const conversions = Math.round(clicks * input.cvr * noise());
    totalConv += conversions;
    out.push({ day, spend, impressions, clicks, conversions, learning });
  }
  return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
