// OWNER: scenarios team.
// Reusable setup steps for scenario authors. Each returns a SetupStep (or a list) that runs real engine
// commands, so scenario worlds are built exactly like a learner (or the API) would build them.

import { asFullBrand } from "../market/index.ts";
import { approvedPolicy } from "../google/model.ts";
import { searchDetailedTargeting } from "../meta/model.ts";
import type { MetaReviewReason } from "../meta/types.ts";
import type { GooglePolicySummary } from "../google/types.ts";
import type { SetupStep, SetupWorld } from "./types.ts";

const brandOf = (w: SetupWorld) => asFullBrand(w.state.brands[w.ref("brand")]!);

export interface MetaAccountOptions {
  ref?: string;
  name: string;
  funds: number;
  /** Standard events the dataset receives (browser + server, deduplicated). */
  events?: string[];
  /** Upload the brand's bundled images (refs img_hero, img_lifestyle, img_story, img_banner, img_promo). */
  images?: boolean;
  /** Skip the dataset (for "conversion tracking broken" setups). */
  noDataset?: boolean;
}

/** A Meta ad account with Business portfolio, Page, IG, a website dataset (pixel + CAPI) and the brand's images. */
export function metaAccount(o: MetaAccountOptions): SetupStep {
  return {
    note: `Meta ad account "${o.name}"`,
    run(w) {
      const ref = o.ref ?? "meta";
      const id = w.cmd<{ id: string }>("account.create", { platform: "meta", name: o.name, brandId: w.ref("brand"), startingFunds: o.funds }).id;
      w.refs[ref] = id;
      w.cmd("meta.adAccount.updateSettings", { accountId: id });
      const settings = w.state.meta.accounts[id]!;
      w.refs[`${ref}Business`] = settings.businessId;
      if (settings.defaultPageId) w.refs[`${ref}Page`] = settings.defaultPageId;
      const brand = brandOf(w);
      if (!o.noDataset) {
        const ds = w.cmd<{ id: string }>("meta.dataset.create", { businessId: settings.businessId, name: `${brand.name} dataset`, websiteUrl: brand.website, accountIds: [id] }).id;
        w.refs[`${ref}Dataset`] = ds;
        w.cmd("meta.dataset.setupConnection", { datasetId: ds, method: "pixel" });
        w.cmd("meta.dataset.setupConnection", { datasetId: ds, method: "conversions_api" });
        const events = o.events ?? ["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase"];
        w.cmd("meta.dataset.setTrackedEvents", {
          datasetId: ds,
          events: events.map((e) => ({ eventName: e, browser: true, server: true, deduplication: true, sendsValue: ["Purchase", "AddToCart", "InitiateCheckout", "Subscribe"].includes(e), matchKeys: ["em", "ph", "fbp", "fbc", "external_id"] })),
        });
      }
      if (o.images !== false) {
        for (const img of brand.creatives.images) {
          const key = img.path.split("/").pop()!.replace(/\.[a-z]+$/, "");
          const hash = w.cmd<{ hash: string }>("meta.media.uploadImage", { accountId: id, name: `${brand.name} - ${key}`, src: img.path, width: img.width, height: img.height, bytes: 60_000 }).hash;
          w.refs[`img_${key}`] = hash;
        }
      }
    },
  };
}

export interface GoogleAccountOptions {
  ref?: string;
  name: string;
  funds: number;
  /** Conversion actions to create (refs conv_<key>). */
  conversions?: Array<{ key: string; name: string; category: string; value?: number }>;
  /** Install the Google tag (default true). */
  tag?: boolean;
  /** Advertiser verification already completed (default true: scenario accounts are established, so a long
   * fast-forward doesn't stop on "advertiser verification overdue" unless the scenario teaches verification). */
  verified?: boolean;
}

/** A Google Ads account with the Google tag and conversion actions. */
export function googleAccount(o: GoogleAccountOptions): SetupStep {
  return {
    note: `Google Ads account "${o.name}"`,
    run(w) {
      const ref = o.ref ?? "google";
      const id = w.cmd<{ id: string }>("account.create", { platform: "google", name: o.name, brandId: w.ref("brand"), startingFunds: o.funds }).id;
      w.refs[ref] = id;
      if (o.tag !== false) w.tryCmd("google.tag.install", { customerId: id, method: "MANUAL" });
      const cust = w.state.google.customers[id];
      if (o.verified !== false && cust) cust.advertiserVerification = { status: "VERIFIED", dueAt: null, verifiedName: o.name };
      for (const c of o.conversions ?? []) {
        const r = w.cmd<{ id: string }>("google.conversionAction.create", { customerId: id, name: c.name, category: c.category, source: "WEBPAGE", ...(c.value !== undefined ? { value: { mode: "SAME_VALUE", defaultValue: c.value, alwaysUseDefault: false } } : {}) });
        w.refs[`conv_${c.key}`] = r.id;
      }
    },
  };
}

/** A single-image Meta ad body. `img` is a ref name (e.g. "img_hero"); text indexes pick the brand's safe copy. */
export function metaAdBody(w: SetupWorld, o: { name: string; img: string; text?: number | string; headline?: number | string; path?: string }): Record<string, unknown> {
  const c = brandCopy(w);
  const text = typeof o.text === "string" ? o.text : (c.primaryTexts[o.text ?? 0] ?? c.primaryTexts[0]!);
  const headline = typeof o.headline === "string" ? o.headline : (c.headlines[o.headline ?? 0] ?? c.headlines[0]!);
  return { name: o.name, creative: { media: [{ kind: "image", id: w.ref(o.img) }], primaryTexts: [text], headlines: [headline], destination: { url: `${c.website}${o.path ?? ""}` } } };
}

/** Detailed targeting items from Meta's targeting catalog, by name (e.g. ["Dogs", "Pets"]). */
export function metaInterests(names: string[]): Array<{ id: string; name: string; type: "interests" }> {
  return names.map((n) => {
    const hit = searchDetailedTargeting(n, { limit: 500 }).find((o) => o.name.toLowerCase() === n.toLowerCase() && o.type === "interests");
    if (!hit) throw new Error(`No Meta interest named "${n}"`);
    return { id: hit.id, name: hit.name, type: "interests" as const };
  });
}

/** Brand copy helpers. */
export function brandCopy(w: SetupWorld) {
  const b = brandOf(w);
  const safe = <T extends { text: string; policyRisk?: boolean }>(xs: T[]) => xs.filter((x) => !x.policyRisk).map((x) => x.text);
  return {
    brand: b,
    primaryTexts: safe(b.creatives.primaryTexts),
    headlines: safe(b.creatives.headlines),
    descriptions: safe(b.creatives.descriptions),
    website: b.website,
  };
}

/**
 * Make setup ads approved (the previous manager's live ads), so a scenario's starting point doesn't depend on
 * reviewer randomness. Ads listed in `except` (refs) are left alone.
 */
export function approveSetupAds(except: string[] = []): SetupStep {
  return {
    note: "Previous ads approved",
    run(w) {
      const skip = new Set(except.map((r) => w.ref(r)));
      for (const ad of Object.values(w.state.meta.ads)) {
        if (skip.has(ad.id) || !ad.review.decision) continue;
        ad.review.decision = { status: "APPROVED", reasons: [] };
        if (ad.review.status === "REJECTED" || ad.review.status === "APPROVED_LIMITED") {
          ad.review.status = "APPROVED";
          ad.review.reasons = [];
          ad.issues = ad.issues.filter((i) => i.source !== "review");
        }
      }
      for (const ad of Object.values(w.state.google.ads)) {
        if (skip.has(ad.id)) continue;
        if (ad.policy.approvalStatus === "DISAPPROVED" || ad.policy.approvalStatus === "APPROVED_LIMITED" || ad.policy.reviewStatus === "REVIEW_IN_PROGRESS") ad.policy = { ...approvedPolicy(), review: null };
      }
      for (const a of Object.values(w.state.google.assets)) {
        const holder = a as unknown as { policy?: GooglePolicySummary };
        const p = holder.policy;
        if (p && (p.approvalStatus === "DISAPPROVED" || p.reviewStatus === "REVIEW_IN_PROGRESS")) holder.policy = { ...approvedPolicy(), review: null };
      }
    },
  };
}

/**
 * Force a Meta ad's review outcome (revealed by delivery at the next tick if still pending, immediately otherwise).
 * Used for teaching setups: a genuine violation, or a reviewer mistake (falsePositive) the learner should appeal.
 */
export function forceMetaReview(adRef: string, status: "APPROVED" | "REJECTED", reasons: MetaReviewReason[] = []): SetupStep {
  return {
    note: `Review outcome for ${adRef}`,
    run(w) {
      const ad = w.state.meta.ads[w.ref(adRef)];
      if (!ad) throw new Error(`No Meta ad ${adRef}`);
      ad.review.decision = { status, reasons };
      if (ad.review.status !== "PENDING_REVIEW") {
        ad.review.status = status;
        ad.review.reasons = reasons;
        ad.review.reviewedAt = w.state.now;
      }
    },
  };
}
