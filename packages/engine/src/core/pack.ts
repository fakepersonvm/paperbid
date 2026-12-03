// Lossless at-rest encoding of SimState for persistence (IndexedDB, ~/.paperbid files, exports).
//
// In memory the engine keeps StatRows as plain objects ({date, platform, accountId, ..., metrics:{...}}) so every
// reader stays simple. On disk most of that is repeated strings: metric names ("content_views@28d_click"), ids,
// dates. packState() dictionary-encodes `stats` into compact number arrays (about 3-4x smaller JSON for a busy
// account); unpackState() restores an identical state. Everything else is stored as is.
//
//   const json = JSON.stringify(packState(state));        // save
//   const state = unpackState(JSON.parse(json));           // load (also accepts an unpacked SimState)
//
// Format @2 (written now): rows that share a "shape" (platform, key names, segment names, metric names, in order)
// store it once in `shapes`, and rows that share a "context" (date, account, campaign, group, ad, availableAt: e.g.
// every keyword row of one ad group and day) store it once in `contexts`, so each row only carries values:
//   shape:   [platform, nKeys (-1 = no keys), k1..kn, nSeg (-1 = no segment), s1..sn, nMetrics, m1..mn]
//   context: [date, accountId, campaignId, groupId, adId, availableAt]
//   row:     [shapeIndex, contextIndex, keyValues..., segValues..., metricValues...]
// Format @3 (written now) extends @2 to stay under the 3 MB target for a busy 90-day account:
//   - each row's key and segment values are interned as a "keyset" (e.g. one search term + match type + keyword +
//     rollup, repeated every day it serves): row = [shapeIndex, contextIndex, keysetIndex (-1 = none), metrics...];
//   - entity collections in `state.google`, `state.meta` (records or arrays of 8+ plain objects, nested objects
//     flattened one path per column), `state.log` and `state.notifications` store their key names once
//     ({"$tab": shapes, keys?, rows});
//   - a fictional brand's sections that still equal its template (the keyword universe, catalog, creatives...)
//     are stored as {"$tpl": templateId} and restored from FICTIONAL_BRANDS on load.
// Format @2 (still read): rows carry key and segment values inline after the context index.
// Format @1 (still read): [date, platform, accountId, campaignId, groupId, adId, availableAt, nKeys, k1, v1, ...,
// nSeg, s1, v1, ..., m1, x1, m2, x2, ...]. Every string is an index into `dict` (-1 = absent); metric values are numbers.

import type { SimState, StatRow } from "./types.ts";
import { findFictionalTemplate } from "../market/brands/index.ts";
import { migrateState } from "./migrate.ts";

export const PACK_FORMAT = "paperbid/packed-state@3";
const PACK_FORMAT_V2 = "paperbid/packed-state@2";
const PACK_FORMAT_V1 = "paperbid/packed-state@1";

export interface PackedState {
  format: typeof PACK_FORMAT | typeof PACK_FORMAT_V2 | typeof PACK_FORMAT_V1;
  /** The state without `stats`. */
  state: Omit<SimState, "stats">;
  dict: string[];
  /** Row shapes and contexts (format @2 and later). */
  shapes?: number[][];
  contexts?: number[][];
  /** Interned key + segment values (format @3). */
  keysets?: number[][];
  rows: number[][];
}

/** Formats written before the project was renamed from Paidsim (December 2026) still load. */
const legacyFormat = (f: unknown) => (typeof f === "string" && f.startsWith("paidsim/") ? `paperbid/${f.slice("paidsim/".length)}` : f);

export function isPackedState(x: unknown): x is PackedState {
  const f = legacyFormat(typeof x === "object" && x !== null ? (x as { format?: unknown }).format : undefined);
  return f === PACK_FORMAT || f === PACK_FORMAT_V2 || f === PACK_FORMAT_V1;
}

export function packState(state: SimState): PackedState {
  const dict: string[] = [];
  const index = new Map<string, number>();
  const id = (s: string): number => {
    let i = index.get(s);
    if (i === undefined) {
      i = dict.length;
      dict.push(s);
      index.set(s, i);
    }
    return i;
  };
  const opt = (s: string | undefined) => (s === undefined ? -1 : id(s));
  const shapes: number[][] = [];
  const shapeIndex = new Map<string, number>();
  const contexts: number[][] = [];
  const contextIndex = new Map<string, number>();
  const keysets: number[][] = [];
  const keysetIndex = new Map<string, number>();
  const rows: number[][] = new Array(state.stats.length);
  let prevKs = 0;
  for (let r = 0; r < state.stats.length; r++) {
    const row = state.stats[r]!;
    const keys = row.keys ? Object.keys(row.keys) : null;
    const seg = row.segment ? Object.keys(row.segment) : null;
    const metrics = Object.keys(row.metrics);
    const shape: number[] = [id(row.platform), keys ? keys.length : -1];
    if (keys) for (const k of keys) shape.push(id(k));
    shape.push(seg ? seg.length : -1);
    if (seg) for (const k of seg) shape.push(id(k));
    shape.push(metrics.length);
    for (const m of metrics) shape.push(id(m));
    const sk = shape.join(",");
    let si = shapeIndex.get(sk);
    if (si === undefined) {
      si = shapes.length;
      shapes.push(shape);
      shapeIndex.set(sk, si);
    }
    const ctx = [id(row.date), id(row.accountId), id(row.campaignId), opt(row.groupId), opt(row.adId), opt(row.availableAt)];
    const ck = ctx.join(",");
    let ci = contextIndex.get(ck);
    if (ci === undefined) {
      ci = contexts.length;
      contexts.push(ctx);
      contextIndex.set(ck, ci);
    }
    let ki = -1;
    if (keys || seg) {
      const ks: number[] = [];
      if (keys) for (const k of keys) ks.push(id(row.keys![k]!));
      if (seg) for (const k of seg) ks.push(id(row.segment![k]!));
      const kk = ks.join(",");
      const hit = keysetIndex.get(kk);
      if (hit === undefined) {
        ki = keysets.length;
        keysets.push(ks);
        keysetIndex.set(kk, ki);
      } else ki = hit;
    }
    // Keyset indexes are stored as the difference from the previous keyed row's (a day's keyword rows were first seen
    // in the same order, so mostly +1); rows without keys or segments (their shape says so) have no keyset slot.
    const out: number[] = ki >= 0 ? [si, ci, ki - prevKs] : [si, ci];
    if (ki >= 0) prevKs = ki;
    for (const m of metrics) out.push(row.metrics[m]!);
    rows[r] = out;
  }
  const { stats: _stats, ...rest } = state;
  void _stats;
  // Context indexes are stored as the difference from the previous row's (rows are written in order, so mostly 0 or 1).
  let prevCtx = 0;
  for (const row of rows) {
    const c = row[1]!;
    row[1] = c - prevCtx;
    prevCtx = c;
  }
  const packedRest = packRest(rest, { enc: id, dec: (i) => dict[i]! });
  return { format: PACK_FORMAT, state: packedRest, dict, shapes, contexts: sameAsPrev(contexts), keysets: sameAsPrev(keysets), rows };
}

/** Restore a state saved with packState. A plain (unpacked) SimState is returned as is (same object).
 * Either way the result is migrated to the current schema (core/migrate.ts) in place. */
export function unpackState(x: PackedState | SimState): SimState {
  return migrateState(decodePacked(x));
}

function decodePacked(x: PackedState | SimState): SimState {
  if (!isPackedState(x)) return x;
  if (x.format !== legacyFormat(x.format)) x = { ...x, format: legacyFormat(x.format) as PackedState["format"] };
  if (x.format === PACK_FORMAT) {
    const keyed = (x.shapes ?? []).map((sh) => sh[1]! >= 0 || sh[2 + Math.max(0, sh[1]!)]! >= 0);
    let ctx = 0;
    let ks = 0;
    const rows = x.rows.map((r) => {
      ctx += r[1]!;
      if (!keyed[r[0]!]) return [r[0]!, ctx, -1, ...r.slice(2)];
      ks += r[2]!;
      const out = r.slice();
      out[1] = ctx;
      out[2] = ks;
      return out;
    });
    return unpackV2({ ...x, rows, contexts: restorePrev(x.contexts ?? []), state: unpackRest(x.state, { enc: () => -1, dec: (i) => x.dict[i]! }) }, restorePrev(x.keysets ?? []));
  }
  if (x.format === PACK_FORMAT_V2) return unpackV2(x, null);
  const { dict } = x;
  const stats: StatRow[] = new Array(x.rows.length);
  for (let r = 0; r < x.rows.length; r++) {
    const a = x.rows[r]!;
    const row: StatRow = { date: dict[a[0]!]!, platform: dict[a[1]!] as StatRow["platform"], accountId: dict[a[2]!]!, campaignId: dict[a[3]!]!, metrics: {} };
    if (a[4]! >= 0) row.groupId = dict[a[4]!]!;
    if (a[5]! >= 0) row.adId = dict[a[5]!]!;
    let i = 7;
    const readPairs = (): Record<string, string> | undefined => {
      const n = a[i++]!;
      if (n < 0) return undefined;
      const o: Record<string, string> = {};
      for (let j = 0; j < n; j++, i += 2) o[dict[a[i]!]!] = dict[a[i + 1]!]!;
      return o;
    };
    const keys = readPairs();
    const segment = readPairs();
    if (keys) row.keys = keys;
    if (segment) row.segment = segment;
    for (; i < a.length; i += 2) row.metrics[dict[a[i]!]!] = a[i + 1]!;
    if (a[6]! >= 0) row.availableAt = dict[a[6]!]!;
    stats[r] = row;
  }
  return { ...(x.state as Omit<SimState, "stats">), stats } as SimState;
}

/** In @3 contexts and keysets, SAME (-2) means "the same value as the previous entry at this position". */
const SAME = -2;
function sameAsPrev(list: number[][]): number[][] {
  return list.map((a, i) => (i === 0 ? a : a.map((v, j) => (v >= 0 && v === list[i - 1]![j] ? SAME : v))));
}
function restorePrev(list: number[][]): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < list.length; i++) out.push(list[i]!.map((v, j) => (v === SAME ? out[i - 1]![j]! : v)));
  return out;
}

/** @2 rows carry key / segment values inline (`keysets` null); @3 rows carry a keyset index. */
function unpackV2(x: PackedState, keysets: number[][] | null): SimState {
  const { dict } = x;
  const shapes = x.shapes ?? [];
  const contexts = x.contexts ?? [];
  const stats: StatRow[] = new Array(x.rows.length);
  for (let r = 0; r < x.rows.length; r++) {
    const a = x.rows[r]!;
    const sh = shapes[a[0]!]!;
    const c = contexts[a[1]!]!;
    const row: StatRow = { date: dict[c[0]!]!, platform: dict[sh[0]!] as StatRow["platform"], accountId: dict[c[1]!]!, campaignId: dict[c[2]!]!, metrics: {} };
    if (c[3]! >= 0) row.groupId = dict[c[3]!]!;
    if (c[4]! >= 0) row.adId = dict[c[4]!]!;
    let si = 1;
    let vi = 2;
    const ks = keysets ? (a[2]! >= 0 ? keysets[a[2]!]! : []) : a;
    let ki = keysets ? 0 : 2;
    const nKeys = sh[si++]!;
    if (nKeys >= 0) {
      const keys: Record<string, string> = {};
      for (let j = 0; j < nKeys; j++) keys[dict[sh[si++]!]!] = dict[ks[ki++]!]!;
      row.keys = keys;
    }
    const nSeg = sh[si++]!;
    if (nSeg >= 0) {
      const segment: Record<string, string> = {};
      for (let j = 0; j < nSeg; j++) segment[dict[sh[si++]!]!] = dict[ks[ki++]!]!;
      row.segment = segment;
    }
    vi = keysets ? 3 : ki;
    const nm = sh[si++]!;
    for (let j = 0; j < nm; j++) row.metrics[dict[sh[si++]!]!] = a[vi++]!;
    if (c[5]! >= 0) row.availableAt = dict[c[5]!]!;
    stats[r] = row;
  }
  return { ...(x.state as Omit<SimState, "stats">), stats } as SimState;
}

// ---------------------------------------------------------------------------------------------
// Format @3: entity tables and fictional brand templates
// ---------------------------------------------------------------------------------------------

type Json = unknown;
type Obj = Record<string, Json>;
/** Path separator for flattened nested objects (never appears in real keys). */
const SEP = "\u0001";
const TABLE_MIN = 8;

/** Assign without ever invoking the __proto__ setter (keys come from saved data). */
function put(o: Obj, k: string, v: Json): void {
  if (k === "__proto__") Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  else o[k] = v;
}

const isObj = (v: Json): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Shared string dictionary (the same `dict` the stat rows use). */
interface Strs {
  enc(s: string): number;
  dec(i: number): string;
}
/** Column-name suffix: the value is a `dict` index for a string (strings of DICT_MIN+ characters). */
const STR = "\u0002";
/** Column-name suffix: the value is a nested table (an array of TABLE_MIN+ plain objects, e.g. billing transactions). */
const TAB = "\u0003";
const DICT_MIN = 6;

/** Flatten nested non-empty plain objects into one column per leaf path. `undefined` values drop out, as in JSON.
 * Longer strings are stored as dictionary indexes (ids, timestamps and enum values repeat across rows). */
function flatten(o: Obj, prefix: string, cols: string[], vals: Json[], sd: Strs): void {
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v === undefined) continue;
    if (isObj(v) && Object.keys(v).some((x) => v[x] !== undefined)) flatten(v, prefix + k + SEP, cols, vals, sd);
    else if (typeof v === "string" && v.length >= DICT_MIN) {
      cols.push(prefix + k + STR);
      vals.push(sd.enc(v));
    } else if (Array.isArray(v) && v.length >= TABLE_MIN && v.every(isObj)) {
      cols.push(prefix + k + TAB);
      vals.push(toTable(v as Obj[], sd));
    } else {
      cols.push(prefix + k);
      vals.push(v);
    }
  }
}

function unflatten(cols: string[], vals: Json[], from: number, sd: Strs): Obj {
  const out: Obj = {};
  for (let i = 0; i < cols.length; i++) {
    let col = cols[i]!;
    let v = vals[from + i];
    if (col.endsWith(STR)) {
      col = col.slice(0, -1);
      v = sd.dec(v as number);
    } else if (col.endsWith(TAB)) {
      col = col.slice(0, -1);
      v = fromTable(v as Table, sd);
    }
    const path = col.split(SEP);
    let o = out;
    for (let j = 0; j < path.length - 1; j++) {
      const k = path[j]!;
      if (!Object.hasOwn(o, k)) put(o, k, {});
      o = o[k] as Obj;
    }
    put(o, path.at(-1)!, v);
  }
  return out;
}

interface Table {
  $tab: string[][];
  /** Record keys as dict indexes (absent for arrays). */
  keys?: number[];
  rows: Json[][];
}

function toTable(items: Obj[], sd: Strs, keys?: string[]): Table {
  const shapes: string[][] = [];
  const index = new Map<string, number>();
  const rows = items.map((o) => {
    const cols: string[] = [];
    const vals: Json[] = [];
    flatten(o, "", cols, vals, sd);
    const sk = cols.join("\u0000");
    let si = index.get(sk);
    if (si === undefined) {
      si = shapes.length;
      shapes.push(cols);
      index.set(sk, si);
    }
    return [si, ...vals];
  });
  return keys ? { $tab: shapes, keys: keys.map((k) => sd.enc(k)), rows } : { $tab: shapes, rows };
}

const isTable = (v: Json): v is Table => isObj(v) && Array.isArray(v.$tab) && Array.isArray(v.rows);

function fromTable(t: Table, sd: Strs): Json {
  const items = t.rows.map((r) => unflatten(t.$tab[r[0] as number]!, r, 1, sd));
  if (!t.keys) return items;
  const out: Obj = {};
  t.keys.forEach((k, i) => put(out, sd.dec(k), items[i]));
  return out;
}

/** Tabulate records / arrays of plain objects, recursing into other objects up to `depth` levels. */
function tabulate(v: Json, depth: number, sd: Strs): Json {
  if (Array.isArray(v)) return v.length >= TABLE_MIN && v.every(isObj) ? toTable(v as Obj[], sd) : v;
  if (!isObj(v)) return v;
  const keys = Object.keys(v).filter((k) => v[k] !== undefined);
  if (keys.length >= TABLE_MIN && keys.every((k) => isObj(v[k]))) return toTable(keys.map((k) => v[k] as Obj), sd, keys);
  if (depth <= 0) return v;
  const out: Obj = {};
  for (const k of keys) put(out, k, tabulate(v[k], depth - 1, sd));
  return out;
}

function untabulate(v: Json, depth: number, sd: Strs): Json {
  if (isTable(v)) return fromTable(v, sd);
  if (!isObj(v) || depth <= 0) return v;
  const out: Obj = {};
  for (const k of Object.keys(v)) put(out, k, untabulate(v[k], depth - 1, sd));
  return out;
}

const json = (v: Json) => JSON.stringify(v);

/** Brand sections that equal the template become {"$tpl": templateId}. */
function packBrand(b: Obj): Obj {
  const tpl = typeof b.templateId === "string" && b.source === "fictional" ? (findFictionalTemplate(b.templateId) as unknown as Obj | undefined) : undefined;
  if (!tpl) return b;
  const out: Obj = {};
  for (const k of Object.keys(b)) {
    const v = b[k];
    out[k] = isObj(v) || Array.isArray(v) ? (json(v) === json(tpl[k]) ? { $tpl: b.templateId } : v) : v;
  }
  return out;
}

function unpackBrand(b: Obj): Obj {
  const out: Obj = {};
  for (const k of Object.keys(b)) {
    const v = b[k];
    if (isObj(v) && typeof v.$tpl === "string" && Object.keys(v).length === 1) {
      // Retired template ids resolve to their replacement; migrateState then rewrites the brand's ids and paths to match.
      const tpl = findFictionalTemplate(v.$tpl) as unknown as Obj | undefined;
      if (!tpl) throw new Error(`Saved workspace references the brand template "${v.$tpl}", which this version doesn't have.`);
      // JSON copy: a save never holds undefined-valued keys, so the restored brand matches the saved one exactly.
      out[k] = JSON.parse(JSON.stringify(tpl[k])) as Json;
    } else out[k] = v;
  }
  return out;
}

type Rest = Omit<SimState, "stats">;

function packRest(rest: Rest, sd: Strs): Rest {
  const r = rest as unknown as Obj;
  const brands: Obj = {};
  for (const [id, b] of Object.entries(rest.brands)) brands[id] = packBrand(b as unknown as Obj);
  return {
    ...r,
    brands,
    meta: tabulate(r.meta, 4, sd),
    google: tabulate(r.google, 4, sd),
    log: tabulate(r.log, 0, sd),
    notifications: tabulate(r.notifications, 0, sd),
  } as unknown as Rest;
}

function unpackRest(rest: Rest, sd: Strs): Rest {
  const r = rest as unknown as Obj;
  const brands: Obj = {};
  for (const [id, b] of Object.entries(rest.brands)) brands[id] = unpackBrand(b as unknown as Obj);
  return {
    ...r,
    brands,
    meta: untabulate(r.meta, 4, sd),
    google: untabulate(r.google, 4, sd),
    log: untabulate(r.log, 0, sd),
    notifications: untabulate(r.notifications, 0, sd),
  } as unknown as Rest;
}
