// Deterministic randomness. Never use Math.random() anywhere in the engine:
// the same seed + the same command history must always reproduce the same world.

export interface Rng {
  /** Uniform [0, 1). */
  next(): number;
  /** Uniform [min, max). */
  range(min: number, max: number): number;
  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** True with probability p. */
  chance(p: number): boolean;
  /** Normal(mean, sd) via Box-Muller. */
  normal(mean?: number, sd?: number): number;
  /** Lognormal multiplier with median 1 and the given sigma (good for auction noise). */
  lognormal(sigma: number): number;
  /** Poisson(lambda); uses normal approximation for large lambda. */
  poisson(lambda: number): number;
  /** Binomial(n, p); uses approximations for large n. */
  binomial(n: number, p: number): number;
  pick<T>(items: readonly T[]): T;
  /** Weighted pick: weights need not sum to 1. */
  weighted<T>(items: readonly T[], weights: readonly number[]): T;
  /** Derive an independent child stream (stable for the same key). */
  fork(key: string | number): Rng;
}

/** FNV-1a 32-bit hash. */
export function hash(...parts: Array<string | number>): number {
  let h = 0x811c9dc5;
  for (const part of parts) {
    const s = String(part) + "\u0000";
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  }
  return h >>> 0;
}

export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = (mean = 0, sd = 1) => {
    let u = 0;
    while (u === 0) u = next();
    const v = next();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const rng: Rng = {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    chance: (p) => next() < p,
    normal,
    lognormal: (sigma) => Math.exp(normal(0, sigma)),
    poisson(lambda) {
      if (lambda <= 0) return 0;
      if (lambda > 50) return Math.max(0, Math.round(normal(lambda, Math.sqrt(lambda))));
      const l = Math.exp(-lambda);
      let k = 0;
      let p = 1;
      do {
        k++;
        p *= next();
      } while (p > l);
      return k - 1;
    },
    binomial(n, p) {
      n = Math.max(0, Math.floor(n));
      if (n === 0 || p <= 0) return 0;
      if (p >= 1) return n;
      if (n < 60) {
        let k = 0;
        for (let i = 0; i < n; i++) if (next() < p) k++;
        return k;
      }
      const mean = n * p;
      if (mean < 30) return Math.min(n, rng.poisson(mean));
      const sd = Math.sqrt(mean * (1 - p));
      return Math.min(n, Math.max(0, Math.round(normal(mean, sd))));
    },
    pick: (items) => items[Math.floor(next() * items.length)]!,
    weighted(items, weights) {
      const total = weights.reduce((s, w) => s + Math.max(0, w), 0);
      let r = next() * total;
      for (let i = 0; i < items.length; i++) {
        r -= Math.max(0, weights[i] ?? 0);
        if (r < 0) return items[i]!;
      }
      return items[items.length - 1]!;
    },
    fork: (key) => createRng(hash(seed, key)),
  };
  return rng;
}
