// Human durations for fast-forwarding the sim clock: "6", "6h", "1d", "1w", "2d12h", "1 week".
// The sim only moves in whole hours, so minutes are rejected.

const UNIT_HOURS: Record<string, number> = { h: 1, hr: 1, hrs: 1, hour: 1, hours: 1, d: 24, day: 24, days: 24, w: 168, wk: 168, week: 168, weeks: 168 };

/** Max the engine advances in one call (engine MAX_ADVANCE_HOURS = 120 days). */
export const MAX_ADVANCE_HOURS = 24 * 120;

/** Parse "36", "36h", "1d", "1w", "2d12h", "1 week" into whole hours. Throws on bad input. */
export function parseDuration(input: string | number): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input < 0 || !Number.isInteger(input)) throw new Error(`Invalid duration: ${input}. Use whole hours.`);
    return input;
  }
  const s = input.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) throw new Error("Invalid duration: empty");
  if (/^\d+$/.test(s)) return Number(s);
  const re = /(\d+(?:\.\d+)?)([a-z]+)/g;
  let total = 0;
  let consumed = 0;
  for (const m of s.matchAll(re)) {
    const unit = UNIT_HOURS[m[2]];
    if (!unit) throw new Error(`Invalid duration unit "${m[2]}" in "${input}". Use h, d or w (e.g. 6h, 1d, 1w).`);
    total += Number(m[1]) * unit;
    consumed += m[0].length;
  }
  if (consumed !== s.length) throw new Error(`Invalid duration: "${input}". Examples: 6h, 1d, 1w, 2d12h.`);
  if (!Number.isInteger(total)) throw new Error(`Invalid duration: "${input}" is not a whole number of hours.`);
  return total;
}

/** "2d 4h" style label for a number of hours. */
export function formatHours(hours: number): string {
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  if (d && h) return `${d}d ${h}h`;
  if (d) return `${d}d`;
  return `${h}h`;
}
