// Keep activity-log payloads small. The engine records the full command payload in every log
// entry (rejected ones store the raw, unvalidated payload), so one image upload (a data: URL or
// Graph multipart `bytes` base64, up to 8 MB) or a few failed retries could push a workspace far
// past the ~3 MB budget in docs/ARCHITECTURE.md, slowing every load/save and every structuredClone.
// The engine sanitizes every new log entry in apply() (core/engine.ts pushLog), so browser mode,
// the local store and every client keep the same small log; imports sanitize the whole log.
// Blobs become a short description, long strings are cut, deep or wide structures are capped. Ids, names, enums and numbers (what
// activity history and scenario grading read) are untouched.

import type { LogEntry, SimState } from "./types.ts";

/** "1.2 MB" / "40 KB" / "12 bytes". */
export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${Math.round((n / (1024 * 1024)) * 10) / 10} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} bytes`;
}

export const LOG_LIMITS = {
  /** Longer strings are cut to this many characters. */
  maxString: 1024,
  /** Strings at least this long that look like base64 are replaced by a description. */
  blobMin: 256,
  maxArray: 100,
  maxKeys: 100,
  maxDepth: 8,
} as const;

const DATA_URL = /^data:([\w.+-]+\/[\w.+-]+)?((?:;[\w-]+=[^;,]*)*)(;base64)?,/i;
const BASE64ISH = /^[A-Za-z0-9+/_=\r\n-]+$/;

/** Approximate decoded size of a base64 string. */
const base64Bytes = (len: number) => Math.floor((len * 3) / 4);

function cleanString(s: string): string {
  const m = DATA_URL.exec(s.slice(0, 200));
  if (m && s.length > LOG_LIMITS.blobMin) {
    const body = s.length - m[0].length;
    return `<data:${m[1] ?? "application/octet-stream"}${m[3] ?? ""}, ${formatBytes(m[3] ? base64Bytes(body) : body)}>`;
  }
  if (s.length >= LOG_LIMITS.blobMin && BASE64ISH.test(s.slice(0, 4096)) && !/\s/.test(s.slice(0, 64)) && /[A-Za-z]/.test(s) && /\d/.test(s))
    return `<base64, ${formatBytes(base64Bytes(s.length))}>`;
  if (s.length > LOG_LIMITS.maxString) return `${s.slice(0, LOG_LIMITS.maxString)}... (${s.length} chars)`;
  return s;
}

/** Sanitized copy of a value (returns the same reference when nothing needed changing). */
export function sanitizeLogValue(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return cleanString(v);
  if (!v || typeof v !== "object") return v;
  if (depth >= LOG_LIMITS.maxDepth) return Array.isArray(v) ? `<array of ${v.length}>` : "<object>";
  if (Array.isArray(v)) {
    let changed = v.length > LOG_LIMITS.maxArray;
    const items = v.slice(0, LOG_LIMITS.maxArray).map((x) => {
      const c = sanitizeLogValue(x, depth + 1);
      if (c !== x) changed = true;
      return c;
    });
    if (!changed) return v;
    if (v.length > LOG_LIMITS.maxArray) items.push(`<${v.length - LOG_LIMITS.maxArray} more items>`);
    return items;
  }
  const entries = Object.entries(v as Record<string, unknown>);
  let changed = entries.length > LOG_LIMITS.maxKeys;
  const out: Record<string, unknown> = {};
  for (const [k, x] of entries.slice(0, LOG_LIMITS.maxKeys)) {
    if (k === "__proto__") {
      changed = true;
      continue;
    }
    const c = sanitizeLogValue(x, depth + 1);
    if (c !== x) changed = true;
    out[k] = c;
  }
  if (!changed) return v;
  if (entries.length > LOG_LIMITS.maxKeys) out["..."] = `${entries.length - LOG_LIMITS.maxKeys} more keys`;
  return out;
}

export function sanitizeLogEntry(e: LogEntry): void {
  const p = sanitizeLogValue(e.payload);
  if (p !== e.payload) e.payload = p;
  if (e.error && typeof e.error.message === "string" && e.error.message.length > LOG_LIMITS.maxString) e.error = { ...e.error, message: cleanString(e.error.message) };
}

/** Sanitize log entries newer than `afterSeq` in place (all entries when omitted). */
export function sanitizeLogTail(state: SimState, afterSeq = -Infinity): void {
  const log = state.log;
  if (!Array.isArray(log)) return;
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (!e || typeof e.seq !== "number" || e.seq <= afterSeq) break;
    sanitizeLogEntry(e);
  }
}

/** Sanitize every log entry (imports). */
export function sanitizeLog(state: SimState): void {
  if (!Array.isArray(state.log)) return;
  for (const e of state.log) if (e && typeof e === "object") sanitizeLogEntry(e);
}
