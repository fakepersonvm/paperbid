// Human output helpers: tables, money, colors (only on a TTY, honoring NO_COLOR / FORCE_COLOR).

export interface Out {
  write(s: string): void;
  isTTY: boolean;
}

export function colorsEnabled(isTTY: boolean, env: Record<string, string | undefined> = process.env): boolean {
  if (env.NO_COLOR) return false;
  if (env.FORCE_COLOR && env.FORCE_COLOR !== "0") return true;
  return isTTY && env.TERM !== "dumb";
}

export interface Palette {
  bold(s: string): string;
  dim(s: string): string;
  red(s: string): string;
  green(s: string): string;
  yellow(s: string): string;
  cyan(s: string): string;
}

const wrap = (on: boolean, a: number, b: number) => (s: string) => (on ? `\u001b[${a}m${s}\u001b[${b}m` : s);
export function palette(on: boolean): Palette {
  return { bold: wrap(on, 1, 22), dim: wrap(on, 2, 22), red: wrap(on, 31, 39), green: wrap(on, 32, 39), yellow: wrap(on, 33, 39), cyan: wrap(on, 36, 39) };
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;

// C0 controls except \n (tab becomes a space), DEL, C1 controls (U+0080-U+009F, e.g. CSI U+009B),
// and bidi / directional marks that can reorder or hide text (Trojan Source style).
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const UNSAFE_IN_JSON = /[\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

/** Make workspace text safe to print on a terminal: strips escape sequences and other control
 * characters (a shared or imported workspace could otherwise retitle the terminal, clear the
 * screen or hide text). Newlines are kept only with `multiline`. */
export function clean(v: unknown, opts: { multiline?: boolean } = {}): string {
  let t = typeof v === "string" ? v : v === null || v === undefined ? "" : String(v);
  t = t.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(UNSAFE, "");
  return opts.multiline ? t : t.replace(/\n/g, " ");
}

/** JSON text with C1 / bidi controls escaped (JSON.stringify already escapes C0). Still valid JSON. */
export const safeJson = (text: string): string => text.replace(UNSAFE_IN_JSON, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
export const visibleLength = (s: string): number => [...s.replace(ANSI, "")].length;

export function money(n: number | null | undefined, currency = "USD"): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "-";
  return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

export function num(n: unknown): string {
  if (typeof n !== "number") return cell(n);
  if (Number.isInteger(n)) return n.toLocaleString("en-US");
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** "2026-11-30T09:00:00.000Z" -> "Mon, Nov 30, 2026, 9:00 AM UTC". The workspace clock is one UTC instant; each ad
 * account reads it in its own time zone (engine core/clock.ts). */
export function simTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} UTC`;
}

export function cell(v: unknown): string {
  if (v === null || v === undefined) return "-";
  if (typeof v === "number") return num(v);
  if (typeof v === "string") return clean(v);
  if (typeof v === "boolean") return v ? "yes" : "no";
  const s = clean(JSON.stringify(v));
  return s.length > 60 ? s.slice(0, 57) + "..." : s;
}

export interface Column<T> {
  header: string;
  get(row: T): string;
  align?: "left" | "right";
}

export function table<T>(rows: T[], cols: Column<T>[], p: Palette): string {
  const cells = rows.map((r) => cols.map((c) => c.get(r)));
  const widths = cols.map((c, i) => Math.max(visibleLength(c.header), ...cells.map((r) => visibleLength(r[i]))));
  const pad = (s: string, w: number, align: "left" | "right" = "left") => {
    const gap = " ".repeat(Math.max(0, w - visibleLength(s)));
    return align === "right" ? gap + s : s + gap;
  };
  const head = cols.map((c, i) => p.bold(pad(c.header, widths[i], c.align))).join("  ");
  const rule = p.dim(widths.map((w) => "-".repeat(w)).join("  "));
  const body = cells.map((r) => r.map((s, i) => pad(s, widths[i], cols[i].align)).join("  "));
  return [head, rule, ...body].join("\n").replace(/[ \t]+$/gm, "") + "\n";
}

/** Generic table for an array of flat-ish objects (query results). */
export function autoTable(rows: Array<Record<string, unknown>>, p: Palette, maxCols = 10): string {
  const keys: string[] = [];
  for (const r of rows.slice(0, 50)) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k);
  const cols = keys.slice(0, maxCols).map((k): Column<Record<string, unknown>> => ({
    header: k,
    get: (r) => cell(r[k]),
    align: rows.every((r) => typeof r[k] === "number" || r[k] === undefined) ? "right" : "left",
  }));
  return table(rows, cols, p);
}

/** key: value lines. */
export function kv(pairs: Array<[string, string]>, p: Palette): string {
  const keys = pairs.map(([k]) => clean(k));
  const w = Math.max(...keys.map((k) => k.length));
  return pairs.map(([, v], i) => `${p.dim(keys[i].padEnd(w))}  ${v}`).join("\n") + "\n";
}

export const statusColor = (raw: string, p: Palette): string => {
  const status = clean(raw);
  return status === "active" ? p.green(status) : status === "unsettled" || status === "disabled" || status === "closed" ? p.red(status) : p.yellow(status);
};

export const severityColor = (raw: string, p: Palette): string => {
  const sev = clean(raw);
  return sev === "error" ? p.red(sev) : sev === "warning" ? p.yellow(sev) : sev === "success" ? p.green(sev) : p.cyan(sev);
};

/** Pretty JSON-ish output for unknown values (control characters escaped). */
export function pretty(v: unknown): string {
  return safeJson(JSON.stringify(v, null, 2) ?? "null") + "\n";
}
