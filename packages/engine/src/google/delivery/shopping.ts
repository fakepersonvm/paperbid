// OWNER: google-delivery. Shopping inventory (Standard Shopping and Performance Max with a Merchant Center feed):
// eligible products (Merchant Center status, availability, expiry), listing group / product group resolution with
// per-unit bids, product-level demand from the brand's keyword universe, quality (title relevance, GTIN demotion,
// image, price competitiveness) and campaign priority (PMax wins over Standard Shopping; then priority, then bid).
// Sources: product status https://support.google.com/merchants/answer/160491; PMax vs Shopping priority (spec
// PMAX_CONTROLS.auctionPriority). Verified 2026-11.

import type { ISODate } from "../../core/time.ts";
import type { SimState } from "../../core/types.ts";
import { dailySearchVolume } from "../../market/conditions.ts";
import type { FullBrand } from "../../market/types.ts";
import type { GoogleCampaign, GoogleCustomer, GoogleListingGroup, MerchantProduct } from "../types.ts";
import type { CampaignPlan } from "./plan.ts";
import { normQuery, tokenCoverage } from "./matching.ts";
import { clamp } from "./util.ts";
import type { GoogleServingBlocker } from "../types.ts";

export interface ProductUnit {
  key: string;
  offerId: string;
  merchantId: string;
  groupId: string;
  title: string;
  price: number;
  daily: number;
  ctr: number;
  cvr: number;
  value: number;
  q: number;
  refBid: number;
  maxCpc: number | null;
  demoted: boolean;
  priority: number;
  queries: Array<{ q: string; vol: number }>;
}

export interface ShoppingPlan {
  merchantId: string | null;
  units: ProductUnit[];
  blocker: GoogleServingBlocker | null;
  approved: number;
  disapproved: number;
}

export function productAttribute(p: MerchantProduct, kind: string): string | null {
  const level = (s: string | null, k: number) => (s ? (s.split(">")[k - 1]?.trim() ?? null) : null);
  if (kind === "PRODUCT_BRAND") return p.brand;
  if (kind === "PRODUCT_ITEM_ID") return p.offerId;
  if (kind === "PRODUCT_CONDITION") return p.condition;
  if (kind === "PRODUCT_CHANNEL") return p.channel;
  const m = /^PRODUCT_(TYPE|CATEGORY)_L(\d)$/.exec(kind);
  if (m) return level(m[1] === "TYPE" ? (p.productTypes[0] ?? null) : p.googleProductCategory, Number(m[2]));
  const cl = /^PRODUCT_CUSTOM_ATTRIBUTE_(\d)$/.exec(kind);
  if (cl) return p.customLabels[Number(cl[1])] ?? null;
  return null;
}

/** Resolve a product through a listing group tree. Returns null when excluded; {bid} when included. */
export function resolveListing(nodes: GoogleListingGroup[], p: MerchantProduct): { bid: number | null } | null {
  if (!nodes.length) return { bid: null };
  const children = new Map<string | null, GoogleListingGroup[]>();
  for (const n of nodes) {
    const arr = children.get(n.parentId) ?? [];
    arr.push(n);
    children.set(n.parentId, arr);
  }
  let node: GoogleListingGroup | undefined = (children.get(null) ?? [])[0];
  let depth = 0;
  while (node && depth++ < 10) {
    if (node.type === "UNIT_INCLUDED") return { bid: node.cpcBid };
    if (node.type === "UNIT_EXCLUDED") return null;
    const kids = children.get(node.id) ?? [];
    if (!kids.length) return { bid: node.cpcBid };
    let next: GoogleListingGroup | undefined;
    let other: GoogleListingGroup | undefined;
    for (const k of kids) {
      if (!k.dimension || k.dimension.value === null) other = k;
      else if ((productAttribute(p, k.dimension.kind) ?? "").toLowerCase() === k.dimension.value.toLowerCase()) next = k;
    }
    node = next ?? other;
  }
  return null;
}

export function productServes(p: MerchantProduct, now: string): boolean {
  const st = p.status.shoppingAds;
  if (st !== "APPROVED" && st !== "LIMITED") return false;
  if (p.availability === "out_of_stock") return false;
  return p.expiresAt > now;
}

/**
 * Popularity-weighted share of a feed-based campaign's in-stock products that can serve (approved or limited).
 * 1 without a linked feed. PMax uses it to decide how much retail search demand its text ads pick up: with a healthy
 * feed most of it goes to product listings; when best sellers are disapproved, text ads stand in (at lower value).
 */
export function feedServedShare(state: SimState, c: GoogleCampaign, brand: FullBrand): number {
  const merchantId = c.shopping?.merchantId || c.performanceMax?.merchant?.merchantId || null;
  if (!merchantId) return 1;
  const feedLabel = c.shopping?.feedLabel ?? c.performanceMax?.merchant?.feedLabel ?? null;
  let all = 0;
  let served = 0;
  for (const p of Object.values(state.google.merchant.products)) {
    if (p.merchantId !== merchantId || (feedLabel && p.feedLabel !== feedLabel)) continue;
    if (p.availability === "out_of_stock" || p.expiresAt <= state.now) continue;
    const w = popularity(brand, p);
    all += w;
    if (productServes(p, state.now)) served += w;
  }
  return all > 0 ? served / all : 0;
}

function productText(p: MerchantProduct): string {
  return `${p.title} ${p.productTypes.join(" ")} ${p.googleProductCategory ?? ""} ${p.brand ?? ""}`;
}

export function buildShoppingPlan(state: SimState, customer: GoogleCustomer, c: GoogleCampaign, cp: CampaignPlan, brand: FullBrand, date: ISODate, costIndex: number): ShoppingPlan {
  const merchantId = c.shopping?.merchantId || c.performanceMax?.merchant?.merchantId || null;
  const feedLabel = c.shopping?.feedLabel ?? c.performanceMax?.merchant?.feedLabel ?? null;
  const out: ShoppingPlan = { merchantId, units: [], blocker: null, approved: 0, disapproved: 0 };
  if (!merchantId) {
    if (c.type === "SHOPPING") out.blocker = "MERCHANT_CENTER_NOT_LINKED";
    return out;
  }
  const mc = state.google.merchant.accounts[merchantId];
  if (!mc || !customer.links.merchantCenterIds.includes(merchantId)) {
    out.blocker = "MERCHANT_CENTER_NOT_LINKED";
    return out;
  }
  if (mc.status === "SUSPENDED") {
    out.blocker = "MERCHANT_CENTER_SUSPENDED";
    return out;
  }
  const products = Object.values(state.google.merchant.products)
    .filter((p) => p.merchantId === merchantId && (!feedLabel || p.feedLabel === feedLabel))
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  const eligible: MerchantProduct[] = [];
  // Products shoppers would find if they could serve: in stock and not expired, approved or not. A disapproved
  // product keeps its share of the demand for its queries, which is lost (not handed to the leftovers): someone
  // searching for that exact product doesn't buy a different one just because it's the only ad left.
  const demandPool = products.filter((p) => p.availability !== "out_of_stock" && p.expiresAt > state.now);
  for (const p of products) {
    if (productServes(p, state.now)) eligible.push(p);
    else if (p.status.shoppingAds === "NOT_APPROVED") out.disapproved++;
  }
  out.approved = eligible.length;
  if (!eligible.length) {
    out.blocker = "NO_APPROVED_PRODUCTS";
    return out;
  }
  // Owners: Shopping ad groups (product groups) or PMax asset groups (listing group filters).
  const owners: Array<{ id: string; kind: "AD_GROUP" | "ASSET_GROUP"; defaultBid: number | null }> = [];
  if (c.type === "SHOPPING") {
    for (const g of Object.values(state.google.adGroups)) if (g.campaignId === c.id && g.status === "ENABLED") owners.push({ id: g.id, kind: "AD_GROUP", defaultBid: g.cpcBid });
  } else {
    for (const id of Object.keys(cp.ads)) owners.push({ id, kind: "ASSET_GROUP", defaultBid: null });
  }
  owners.sort((a, b) => (a.id < b.id ? -1 : 1));
  const inventoryFilter = c.shopping?.inventoryFilter ?? [];
  const sh = brand.google.shopping ?? { ctr: 0.008, cpc: 0.75, cvr: 0.02 };
  const nodesByOwner = new Map<string, GoogleListingGroup[]>();
  for (const n of Object.values(state.google.listingGroups)) {
    if (n.campaignId !== c.id) continue;
    const arr = nodesByOwner.get(n.ownerId) ?? [];
    arr.push(n);
    nodesByOwner.set(n.ownerId, arr);
  }
  // Product demand from transactional/commercial keywords whose words appear in the product data.
  const kwMatches = new Map<string, Array<{ q: string; vol: number }>>();
  const pool = demandPool.length ? demandPool : eligible;
  const totalPop = pool.reduce((s, p) => s + popularity(brand, p), 0) || 1;
  for (const kd of brand.google.keywords) {
    if (kd.intent === "informational" || kd.intent === "navigational" && !kd.branded) continue;
    const share = kd.intent === "transactional" ? 0.7 : kd.intent === "commercial" ? 0.5 : kd.branded ? 0.4 : 0.15;
    const q = normQuery(kd.text);
    const hits = pool.filter((p) => tokenCoverage(kd.text, productText(p)) >= 0.5);
    const served = hits.filter((p) => productServes(p, state.now));
    if (!served.length) continue;
    const v = dailySearchVolume(state, brand, kd, date) * share * Math.min(1, cp.targeting.geo) * cp.targeting.lang * cp.expShare;
    const popSum = hits.reduce((s, p) => s + popularity(brand, p), 0) || 1;
    for (const p of served) {
      const arr = kwMatches.get(p.key) ?? [];
      arr.push({ q, vol: (v * popularity(brand, p)) / popSum });
      kwMatches.set(p.key, arr);
    }
  }
  for (const p of eligible) {
    if (inventoryFilter.length && !inventoryFilter.every((f) => (productAttribute(p, f.dimension) ?? "").toLowerCase() === f.value.toLowerCase())) continue;
    let owner: { id: string; bid: number | null } | null = null;
    for (const o of owners) {
      const res = resolveListing(nodesByOwner.get(o.id) ?? [], p);
      if (res) {
        owner = { id: o.id, bid: res.bid ?? o.defaultBid };
        break;
      }
    }
    if (!owner) continue;
    const queries = (kwMatches.get(p.key) ?? []).sort((a, b) => b.vol - a.vol).slice(0, 20);
    const generic = 4 * (popularity(brand, p) / totalPop) * pool.length;
    const daily = queries.reduce((s, x) => s + x.vol, 0) + generic;
    const demoted = p.issues.some((i) => i.severity === "DEMOTED") || p.status.shoppingAds === "LIMITED";
    const price = p.salePrice ?? p.price;
    const bench = p.insights?.benchmarkPrice ?? p.price;
    const priceF = clamp(Math.pow(bench / Math.max(0.01, price), 0.8), 0.6, 1.5);
    const img = p.image ? (p.image.width >= 800 ? 1.05 : p.image.width >= 250 ? 0.95 : 0.8) : 0.85;
    const titleRel = queries.length ? 1.05 : 0.85;
    const q = clamp(priceF * img * titleRel * (demoted ? 0.72 : 1), 0.3, 1.8);
    out.units.push({
      key: `${p.offerId}|${owner.id}`,
      offerId: p.offerId,
      merchantId,
      groupId: owner.id,
      title: p.title,
      price,
      daily,
      ctr: sh.ctr * 2.2 * priceF * img,
      cvr: sh.cvr * clamp(priceF, 0.7, 1.3) * (p.salePrice ? 1.12 : 1),
      value: price,
      q,
      refBid: sh.cpc * costIndex,
      maxCpc: c.type === "SHOPPING" ? (owner.bid ?? 0.5) : null,
      demoted,
      priority: c.type === "PERFORMANCE_MAX" ? 3 : (c.shopping?.campaignPriority ?? 0),
      queries,
    });
  }
  if (!out.units.length) out.blocker = "NO_APPROVED_PRODUCTS";
  return out;
}

function popularity(brand: FullBrand, p: MerchantProduct): number {
  const prod = brand.catalog.find((x) => x.sku === p.offerId);
  return prod?.popularity ?? 1;
}

/** One advertiser product per auction: PMax beats Standard Shopping; higher priority, then higher bid. */
export function resolveShoppingConflicts(plans: CampaignPlan[]): void {
  const best = new Map<string, { cp: CampaignPlan; prio: number; bid: number }>();
  for (const cp of plans) {
    for (const u of cp.shopping?.units ?? []) {
      const k = `${u.merchantId}|${u.offerId}`;
      const bid = u.maxCpc ?? u.refBid * 1.2;
      const cur = best.get(k);
      if (!cur || u.priority > cur.prio || (u.priority === cur.prio && bid > cur.bid)) best.set(k, { cp, prio: u.priority, bid });
    }
  }
  for (const cp of plans) {
    if (!cp.shopping) continue;
    cp.shopping.units = cp.shopping.units.filter((u) => best.get(`${u.merchantId}|${u.offerId}`)?.cp === cp);
  }
}
