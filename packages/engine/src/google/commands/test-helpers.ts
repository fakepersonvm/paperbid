// OWNER: google-commands. Test helpers for the Google command tests (not a test file itself).
import assert from "node:assert/strict";
import { apply, createWorkspace, query } from "../../core/engine.ts";
import type { CommandResult, SimError, SimState } from "../../core/types.ts";

export interface World {
  s: SimState;
  cid: string;
  /** Run a command; throws with the platform error if it fails. */
  ok<T = Record<string, unknown>>(type: string, payload: unknown): T;
  /** Run a command that must fail; returns the error. */
  err(type: string, payload: unknown): SimError;
  raw(type: string, payload: unknown): CommandResult;
  q<T = unknown>(name: string, params?: unknown): T;
}

export function world(opts: { template?: string; seed?: number; start?: string } = {}): World {
  let s = createWorkspace({ seed: opts.seed ?? 11, ...(opts.start ? { start: opts.start } : {}) });
  const w: World = {
    get s() {
      return s;
    },
    set s(v) {
      s = v;
    },
    cid: "",
    raw(type, payload) {
      const r = apply(s, { type, payload });
      s = r.state;
      return r;
    },
    ok<T>(type: string, payload: unknown): T {
      const r = apply(s, { type, payload });
      s = r.state;
      if (!r.ok) assert.fail(`${type} failed: ${JSON.stringify(r.error)}`);
      return r.data as T;
    },
    err(type, payload) {
      const r = apply(s, { type, payload });
      s = r.state;
      if (r.ok) assert.fail(`${type} unexpectedly succeeded: ${JSON.stringify(r.data)}`);
      return r.error!;
    },
    q<T>(name: string, params: unknown = {}): T {
      return query<T>(s, name, params);
    },
  } as World;
  w.ok("settings.update", { chaosLevel: 0 });
  w.ok("brand.addFictional", { templateId: opts.template ?? "northloop" });
  w.cid = w.ok<{ id: string }>("account.create", { platform: "google", name: "Test Ads", brandId: opts.template ?? "northloop" }).id;
  return w;
}

export const RSA = {
  type: "RESPONSIVE_SEARCH_AD" as const,
  finalUrls: ["https://northloop.example/shoes"],
  headlines: ["Trail Running Shoes", "Free Shipping Over $50", "Shop Northloop Today", "Lightweight And Durable", "Rated 4.8 By Runners"],
  descriptions: ["Lightweight shoes built for every trail you run.", "Order today and get free returns for 30 days."],
  path1: "shoes",
};

export const img = (width: number, height: number) => ({ width, height, fileSizeBytes: 200_000, mimeType: "image/jpeg" as const, alt: "img", placeholder: { background: "#fff", foreground: "#000", glyph: "x" } });

/** Minimal valid PMax asset group payload. */
export const ASSET_GROUP = {
  name: "Asset group 1",
  finalUrls: ["https://northloop.example"],
  assets: {
    headlines: ["Trail Shoes", "Run Further Today", "Northloop Running"],
    longHeadlines: ["Lightweight trail running shoes built for every terrain"],
    descriptions: ["Free shipping on all orders.", "Shoes designed by runners for comfort over long distances and rough trails."],
    businessName: "Northloop",
    images: [
      { fieldType: "MARKETING_IMAGE" as const, image: img(1200, 628) },
      { fieldType: "SQUARE_MARKETING_IMAGE" as const, image: img(1200, 1200) },
    ],
    logos: [{ image: img(1200, 1200) }],
    videos: [],
  },
};

export function searchCampaign(w: World, extra: Record<string, unknown> = {}) {
  return w.ok<{ id: string; adGroupIds: string[]; adIds: string[]; keywordIds: string[]; budgetId: string }>("google.campaign.create", {
    customerId: w.cid,
    type: "SEARCH",
    objective: "SALES",
    name: "Search 1",
    budget: { amount: 50 },
    bidding: { type: "MAXIMIZE_CLICKS" },
    adGroups: [{ name: "Ad group 1", keywordText: "[trail running shoes]\n\"running shoes\"\nsneakers", ads: [RSA] }],
    ...extra,
  });
}

/** Link a Merchant Center account to the customer. Returns merchant id and a primary data source id. */
export function linkedMerchant(w: World): { merchantId: string; dataSourceId: string } {
  const { merchantId } = w.ok<{ merchantId: string }>("google.merchant.account.create", { name: "Northloop MC", businessName: "Northloop", website: "https://northloop.example" });
  w.ok("google.merchant.link.request", { merchantId, customerId: w.cid });
  w.ok("google.merchant.link.accept", { customerId: w.cid, merchantId });
  const { dataSourceId } = w.ok<{ dataSourceId: string }>("google.merchant.dataSource.create", { merchantId, name: "Primary feed" });
  return { merchantId, dataSourceId };
}
