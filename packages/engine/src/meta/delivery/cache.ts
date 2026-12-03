// OWNER: meta delivery team. Pure, memoized lookups over SimState for delivery and reporting.
//
// Caches are keyed by object identity (WeakMap), so they never leak across states and never change
// results: everything cached here can be recomputed from the state at any time. Delivery keeps the
// stats index in sync when it pushes new rows (see indexRow).

import type { SimState, StatRow } from "../../core/types.ts";
import type { Brand, FullBrand } from "../../market/types.ts";
import { completeBrand } from "../../market/complete.ts";

export interface MetaStatsIndex {
  /** Ad-level total rows (no segment, no keys) keyed `${adId}|${date}`. */
  byAdDate: Map<string, StatRow>;
  /** Ad-level total rows per ad, in push order (dates ascending for delivery-written rows). */
  byAd: Map<string, StatRow[]>;
  /** Ad-level total rows per ad account. */
  byAccount: Map<string, StatRow[]>;
  /** How many state.stats entries have been scanned (lets the index catch up on rows pushed by others). */
  scanned: number;
}

const statsIndexes = new WeakMap<StatRow[], MetaStatsIndex>();

const isMetaAdTotal = (r: StatRow) => r.platform === "meta" && !!r.adId && !r.segment && !r.keys;

function add(idx: MetaStatsIndex, r: StatRow) {
  idx.byAdDate.set(`${r.adId}|${r.date}`, r);
  let a = idx.byAd.get(r.adId!);
  if (!a) idx.byAd.set(r.adId!, (a = []));
  a.push(r);
  let b = idx.byAccount.get(r.accountId);
  if (!b) idx.byAccount.set(r.accountId, (b = []));
  b.push(r);
}

/** Index of Meta ad-level daily total rows. */
export function statsIndex(state: SimState): MetaStatsIndex {
  let idx = statsIndexes.get(state.stats);
  if (!idx) {
    idx = { byAdDate: new Map(), byAd: new Map(), byAccount: new Map(), scanned: 0 };
    statsIndexes.set(state.stats, idx);
  }
  if (idx.scanned < state.stats.length) {
    for (let i = idx.scanned; i < state.stats.length; i++) {
      const r = state.stats[i]!;
      if (isMetaAdTotal(r) && !idx.byAdDate.has(`${r.adId}|${r.date}`)) add(idx, r);
    }
    idx.scanned = state.stats.length;
  }
  return idx;
}

/** Push a new ad-level total row and index it. */
export function pushAdRow(state: SimState, row: StatRow): StatRow {
  const idx = statsIndex(state);
  state.stats.push(row);
  add(idx, row);
  idx.scanned = state.stats.length;
  return row;
}

const fullBrands = new WeakMap<Brand, FullBrand>();

/** The brand with every profile filled in (fictional/BYO brands already are; partial brands are
 * completed from vertical benchmarks). */
export function fullBrand(brand: Brand): FullBrand {
  if (brand.meta && brand.funnel && brand.economics && brand.conversionLag && brand.seasonality && brand.landingPage && brand.creatives) return brand as FullBrand;
  let fb = fullBrands.get(brand);
  if (!fb) {
    fb = completeBrand({ ...brand });
    fullBrands.set(brand, fb);
  }
  return fb;
}

/** Brand for an ad account (null when the account or brand is missing). */
export function brandForAccount(state: SimState, accountId: string): FullBrand | null {
  const acct = state.accounts[accountId];
  const b = acct ? state.brands[acct.brandId] : undefined;
  return b ? fullBrand(b) : null;
}

/** Generic per-state memo (cleared automatically with the state object). */
const memos = new WeakMap<object, Map<string, unknown>>();
export function memo<T>(owner: object, key: string, compute: () => T): T {
  let m = memos.get(owner);
  if (!m) memos.set(owner, (m = new Map()));
  if (m.has(key)) return m.get(key) as T;
  const v = compute();
  m.set(key, v);
  return v;
}
