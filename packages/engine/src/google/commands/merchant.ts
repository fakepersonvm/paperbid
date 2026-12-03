// OWNER: google-commands. Merchant Center (simulated, Merchant Center Next): account creation, website verification
// and claiming, business info (shipping, returns, phone), Google Ads linking (request + accept), data sources,
// products (insert / update / delete), feed file upload (CSV/TSV text in Google's product data specification),
// quick-start import from the brand catalog, and account review requests. Item issues are pre-computed from the data
// at insert; delivery finishes processing and sets final statuses.
// Rules: spec/merchant.ts (PRODUCT_ATTRIBUTES, MERCHANT_ITEM_ISSUES, MERCHANT_ACCOUNT_ISSUES, MERCHANT_TIMING).
// Sources: SOURCES.merchantSpec, SOURCES.merchantStatus, SOURCES.merchantIssues, SOURCES.productDiagnostics. Verified 2026-11.

import { z } from "zod";
import { defineCommand, fail, type Ctx, type SimState } from "../../core/types.ts";
import { addDays, addHours, dateOf } from "../../core/time.ts";
import { googleFail, googleId, roundMoney } from "../model.ts";
import type { MerchantAccount, MerchantDataSource, MerchantIssue, MerchantProduct } from "../types.ts";
import { MERCHANT_ACCOUNT_ISSUES, MERCHANT_ITEM_ISSUES, MERCHANT_TIMING, PRODUCT_ATTRIBUTES } from "../spec/merchant.ts";
import { ACCOUNT_LIMITS } from "../spec/limits.ts";
import { validGtin } from "../../market/index.ts";
import { checkName, checkUrl, customerFor, logChange, partialNoDefaults, zId } from "./shared.ts";

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

export function getMerchant(draft: SimState, merchantId: string, field = "merchantId"): MerchantAccount {
  return draft.google.merchant.accounts[merchantId] ?? googleFail("MC_NOT_FOUND", { field, params: { id: merchantId } });
}

function getDataSource(draft: SimState, id: string, field = "dataSourceId"): MerchantDataSource {
  return draft.google.merchant.dataSources[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "data source" }, field });
}

const issue = (key: keyof typeof MERCHANT_ITEM_ISSUES, destinations: MerchantIssue["destinations"] = ["SHOPPING_ADS", "FREE_LISTINGS"]): MerchantIssue => ({ ...MERCHANT_ITEM_ISSUES[key], destinations, deadline: null });
const missing = (attr: string, title: string): MerchantIssue => ({ code: `missing_${attr}`, severity: "DISAPPROVED", attribute: attr, title: `Missing value [${title}]`, detail: `Add the ${title} attribute to your product data.`, destinations: ["SHOPPING_ADS", "FREE_LISTINGS"], resolution: "MERCHANT_ACTION", documentationUrl: "https://support.google.com/merchants/answer/7052112", deadline: null });
const accountIssue = (key: keyof typeof MERCHANT_ACCOUNT_ISSUES, deadline: string | null = null): MerchantIssue => ({ ...MERCHANT_ACCOUNT_ISSUES[key], destinations: ["SHOPPING_ADS", "FREE_LISTINGS"], deadline });

const HEALTH_TERMS = /\b(prescription|rx only|oxycodone|adderall|viagra|cialis|steroids?|sarms?)\b/i;
const COUNTERFEIT_TERMS = /\b(replica|knock-?off|fake designer|inspired by (gucci|rolex|chanel))\b/i;
const isApparel = (p: Pick<MerchantProduct, "googleProductCategory" | "productTypes">) => /apparel|clothing|shoes|footwear/i.test(`${p.googleProductCategory ?? ""} ${p.productTypes.join(" ")}`);

/** Item issues Google would raise from the submitted data (crawl-based issues are added by delivery). */
export function computeItemIssues(p: MerchantProduct, account: MerchantAccount): MerchantIssue[] {
  const out: MerchantIssue[] = [];
  const L = PRODUCT_ATTRIBUTES.limits;
  if (!p.title.trim()) out.push(missing("title", "title"));
  else if (p.title.length > L.title) out.push(issue("title_too_long"));
  if (!p.description.trim()) out.push(missing("description", "description"));
  if (!p.link.trim()) out.push(missing("link", "link"));
  if (!p.imageLink.trim()) out.push(issue("missing_image"));
  else if (p.image) {
    const min = isApparel(p) ? PRODUCT_ATTRIBUTES.minImage.apparel : PRODUCT_ATTRIBUTES.minImage.default;
    if (p.image.width < min[0] || p.image.height < min[1]) out.push(issue("image_too_small"));
    if (p.image.hasPromotionalOverlay) out.push(issue("promotional_overlay"));
  }
  if (!p.brand?.trim() && p.identifierExists) out.push(issue("missing_brand"));
  if (p.identifierExists) {
    if (!p.gtin) out.push(issue("missing_gtin"));
    else if (!validGtin(p.gtin)) out.push(issue("invalid_gtin"));
  }
  if (isApparel(p) && (!p.color || !p.size || !p.gender || !p.ageGroup)) out.push(issue("missing_apparel_attributes"));
  if (p.availability === "out_of_stock") out.push(issue("out_of_stock", ["SHOPPING_ADS"]));
  if (!account.shippingConfigured && p.shippingPrice === null) out.push(issue("missing_shipping"));
  if (p.landingPagePrice !== null && Math.abs(p.landingPagePrice - (p.salePrice ?? p.price)) > 0.005) out.push(issue("price_mismatch"));
  if (HEALTH_TERMS.test(`${p.title} ${p.description}`)) out.push(issue("policy_healthcare"));
  if (COUNTERFEIT_TERMS.test(`${p.title} ${p.description}`)) out.push(issue("policy_counterfeit"));
  out.push(issue("pending_initial_review"));
  return out;
}

export const zProductInput = z.object({
  offerId: z.string().describe("[id] attribute, up to 50 characters"),
  title: z.string().default(""),
  description: z.string().default(""),
  link: z.string().default(""),
  imageLink: z.string().default(""),
  additionalImageLinks: z.array(z.string()).max(PRODUCT_ATTRIBUTES.limits.additionalImages).default([]),
  image: z.object({ width: z.number().int().positive(), height: z.number().int().positive(), hasPromotionalOverlay: z.boolean().default(false) }).nullable().optional().describe("Simulated image dimensions (for 'Image too small' checks)"),
  price: z.number(),
  salePrice: z.number().nullable().optional(),
  landingPagePrice: z.number().nullable().optional().describe("Price shown on the landing page (sim crawl); a mismatch disapproves the item"),
  availability: z.enum(PRODUCT_ATTRIBUTES.availability).default("in_stock"),
  condition: z.enum(PRODUCT_ATTRIBUTES.condition).default("new"),
  brand: z.string().nullable().optional(),
  gtin: z.string().nullable().optional(),
  mpn: z.string().nullable().optional(),
  identifierExists: z.boolean().default(true),
  googleProductCategory: z.string().nullable().optional(),
  productTypes: z.array(z.string()).default([]),
  itemGroupId: z.string().nullable().optional(),
  color: z.string().nullable().optional(),
  size: z.string().nullable().optional(),
  gender: z.enum(["male", "female", "unisex"]).nullable().optional(),
  ageGroup: z.enum(["newborn", "infant", "toddler", "kids", "adult"]).nullable().optional(),
  customLabels: z.array(z.string().nullable()).max(5).default([]),
  shippingPrice: z.number().nullable().optional(),
  costOfGoodsSold: z.number().nullable().optional(),
  channel: z.enum(["ONLINE", "LOCAL"]).default("ONLINE"),
});
export type ProductInput = z.infer<typeof zProductInput>;

const productKey = (merchantId: string, feedLabel: string, offerId: string) => `${merchantId}:${feedLabel}:${offerId}`;

function validateProduct(p: ProductInput, field: string): void {
  const f = (k: string) => `${field}.${k}`;
  const invalid = (attr: string, k: string) => googleFail("MC_PRODUCT_INVALID", { field: f(k), params: { attribute: attr } });
  const id = p.offerId.trim();
  if (!id) googleFail("MC_PRODUCT_INVALID", { field: f("offerId"), params: { attribute: "id" }, message: "Missing value [id]" });
  if (id.length > PRODUCT_ATTRIBUTES.limits.id) invalid("id", "offerId");
  if (!Number.isFinite(p.price) || p.price <= 0) invalid("price", "price");
  if (p.salePrice !== null && p.salePrice !== undefined && (!(p.salePrice > 0) || p.salePrice > p.price)) invalid("sale_price", "salePrice");
  if (p.description.length > PRODUCT_ATTRIBUTES.limits.description) invalid("description", "description");
  for (const [k, attr] of [["link", "link"], ["imageLink", "image_link"]] as const) {
    const v = p[k].trim();
    if (!v) continue;
    if (!/^https?:\/\//i.test(v)) invalid(attr, k);
    if (v.length > PRODUCT_ATTRIBUTES.limits.link) invalid(attr, k);
  }
  p.additionalImageLinks.forEach((u, i) => {
    if (!/^https?:\/\//i.test(u)) invalid("additional_image_link", `additionalImageLinks.${i}`);
  });
  if (p.gtin && !/^\d{8,14}$/.test(p.gtin.replace(/\s/g, ""))) invalid("gtin", "gtin");
  p.productTypes.forEach((t, i) => {
    if (t.length > PRODUCT_ATTRIBUTES.limits.productType) invalid("product_type", `productTypes.${i}`);
  });
  p.customLabels.forEach((t, i) => {
    if (t && t.length > PRODUCT_ATTRIBUTES.limits.customLabel) invalid(`custom_label_${i}`, `customLabels.${i}`);
  });
  if (p.shippingPrice !== null && p.shippingPrice !== undefined && p.shippingPrice < 0) invalid("shipping", "shippingPrice");
}

function buildProduct(ds: MerchantDataSource, p: ProductInput, now: string, existing?: MerchantProduct): MerchantProduct {
  const labels = [...p.customLabels, null, null, null, null, null].slice(0, 5) as MerchantProduct["customLabels"];
  return {
    key: productKey(ds.merchantId, ds.feedLabel, p.offerId.trim()),
    merchantId: ds.merchantId,
    dataSourceId: ds.id,
    offerId: p.offerId.trim(),
    feedLabel: ds.feedLabel,
    contentLanguage: ds.contentLanguage,
    channel: p.channel,
    title: p.title.trim(),
    description: p.description.trim(),
    link: p.link.trim(),
    imageLink: p.imageLink.trim(),
    additionalImageLinks: p.additionalImageLinks,
    image: p.image === undefined ? (p.imageLink.trim() ? { width: 1200, height: 1200, hasPromotionalOverlay: false } : null) : p.image ? { width: p.image.width, height: p.image.height, hasPromotionalOverlay: p.image.hasPromotionalOverlay } : null,
    price: roundMoney(p.price),
    salePrice: p.salePrice === null || p.salePrice === undefined ? null : roundMoney(p.salePrice),
    landingPagePrice: p.landingPagePrice ?? null,
    availability: p.availability,
    condition: p.condition,
    brand: p.brand?.trim() || null,
    gtin: p.gtin ? p.gtin.replace(/\s/g, "") : null,
    mpn: p.mpn ?? null,
    identifierExists: p.identifierExists,
    googleProductCategory: p.googleProductCategory ?? null,
    productTypes: p.productTypes,
    itemGroupId: p.itemGroupId ?? null,
    color: p.color ?? null,
    size: p.size ?? null,
    gender: p.gender ?? null,
    ageGroup: p.ageGroup ?? null,
    customLabels: labels,
    shippingPrice: p.shippingPrice ?? null,
    costOfGoodsSold: p.costOfGoodsSold ?? null,
    status: { shoppingAds: "PROCESSING", freeListings: "PROCESSING" },
    issues: [],
    insights: existing?.insights ?? null,
    expiresAt: addHours(now, PRODUCT_ATTRIBUTES.expiryDays * 24),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

function upsertProduct(draft: SimState, ds: MerchantDataSource, input: ProductInput, now: string): { product: MerchantProduct; created: boolean } {
  const account = draft.google.merchant.accounts[ds.merchantId]!;
  const key = productKey(ds.merchantId, ds.feedLabel, input.offerId.trim());
  const existing = draft.google.merchant.products[key];
  const product = buildProduct(ds, input, now, existing);
  product.issues = computeItemIssues(product, account);
  draft.google.merchant.products[key] = product;
  return { product, created: !existing };
}

function refreshSourceSummary(draft: SimState, ds: MerchantDataSource, now: string) {
  const items = Object.values(draft.google.merchant.products).filter((p) => p.dataSourceId === ds.id);
  ds.itemsTotal = items.length;
  ds.itemsWithIssues = items.filter((p) => p.issues.some((i) => i.severity !== "NOT_IMPACTED")).length;
  ds.lastProcessedAt = now;
  ds.lastProcessStatus = "PROCESSING";
}

function syncAccountIssues(a: MerchantAccount, now: string) {
  const want: MerchantIssue[] = [];
  if (!a.websiteVerified || !a.websiteClaimed) want.push(accountIssue("website_not_verified"));
  if (!a.shippingConfigured) want.push(accountIssue("missing_shipping_settings"));
  if (!a.returnPolicyConfigured) want.push(accountIssue("missing_return_policy"));
  if (!a.phoneVerified) want.push(accountIssue("phone_not_verified"));
  const keep = a.accountIssues.filter((i) => !Object.keys(MERCHANT_ACCOUNT_ISSUES).includes(i.code) || i.code === "misrepresentation");
  const prev = new Map(a.accountIssues.map((i) => [i.code, i]));
  a.accountIssues = [...keep, ...want.map((w) => prev.get(w.code) ?? { ...w, deadline: w.severity === "DISAPPROVED" && w.code !== "website_not_verified" ? addDays(dateOf(now), MERCHANT_TIMING.warningDays) + "T00:00:00.000Z" : null })];
}

// ---------------------------------------------------------------------------------------------
// Feed files (CSV / TSV)
// ---------------------------------------------------------------------------------------------

/** Parse delimited text with quotes (RFC 4180). Tab-delimited when the header has tabs. */
export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delim = firstLine.includes("\t") ? "\t" : firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

/** "29.99 USD" / "$29.99" / "29.99" -> 29.99; null when unparseable. */
export function parsePrice(v: string): number | null {
  const m = /^\s*\$?\s*([0-9]+(?:[.,][0-9]{1,2})?)\s*(USD)?\s*$/i.exec(v);
  return m ? Number(m[1]!.replace(",", ".")) : null;
}

const HEADER_ALIASES: Record<string, string> = { "image link": "image_link", "additional image link": "additional_image_link", "sale price": "sale_price", "product type": "product_type", "google product category": "google_product_category", "item group id": "item_group_id", "age group": "age_group", "identifier exists": "identifier_exists", "cost of goods sold": "cost_of_goods_sold" };

function rowToProduct(header: string[], cells: string[]): { input?: ProductInput; error?: string } {
  const get = (k: string) => {
    const i = header.indexOf(k);
    return i >= 0 ? (cells[i] ?? "").trim() : "";
  };
  const id = get("id");
  if (!id) return { error: "Missing value [id]" };
  const priceRaw = get("price");
  const price = parsePrice(priceRaw);
  if (price === null || price <= 0) return { error: `Invalid value [price]: "${priceRaw}"` };
  const salePriceRaw = get("sale_price");
  const salePrice = salePriceRaw ? parsePrice(salePriceRaw) : null;
  if (salePriceRaw && salePrice === null) return { error: `Invalid value [sale_price]: "${salePriceRaw}"` };
  const availability = (get("availability") || "in_stock").toLowerCase().replace(/\s+/g, "_") as ProductInput["availability"];
  if (!(PRODUCT_ATTRIBUTES.availability as readonly string[]).includes(availability)) return { error: `Invalid value [availability]: "${get("availability")}"` };
  const condition = (get("condition") || "new").toLowerCase() as ProductInput["condition"];
  if (!(PRODUCT_ATTRIBUTES.condition as readonly string[]).includes(condition)) return { error: `Invalid value [condition]: "${get("condition")}"` };
  const shipping = get("shipping");
  const shipPrice = shipping ? parsePrice(shipping.split(":").pop() ?? "") : null;
  const w = Number(get("image_width"));
  const h = Number(get("image_height"));
  const gender = get("gender").toLowerCase();
  const age = get("age_group").toLowerCase();
  return {
    input: {
      offerId: id,
      title: get("title"),
      description: get("description"),
      link: get("link"),
      imageLink: get("image_link"),
      additionalImageLinks: get("additional_image_link") ? get("additional_image_link").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 10) : [],
      image: get("image_link") ? { width: w > 0 ? w : 1200, height: h > 0 ? h : 1200, hasPromotionalOverlay: /^(yes|true|1)$/i.test(get("image_promotional_overlay")) } : null,
      price,
      salePrice,
      landingPagePrice: null,
      availability,
      condition,
      brand: get("brand") || null,
      gtin: get("gtin") || null,
      mpn: get("mpn") || null,
      identifierExists: !/^(no|false|0)$/i.test(get("identifier_exists")),
      googleProductCategory: get("google_product_category") || null,
      productTypes: get("product_type") ? [get("product_type")] : [],
      itemGroupId: get("item_group_id") || null,
      color: get("color") || null,
      size: get("size") || null,
      gender: (["male", "female", "unisex"].includes(gender) ? gender : null) as ProductInput["gender"],
      ageGroup: (["newborn", "infant", "toddler", "kids", "adult"].includes(age) ? age : null) as ProductInput["ageGroup"],
      customLabels: [0, 1, 2, 3, 4].map((i) => get(`custom_label_${i}`) || null),
      shippingPrice: shipPrice,
      costOfGoodsSold: get("cost_of_goods_sold") ? parsePrice(get("cost_of_goods_sold")) : null,
      channel: "ONLINE",
    },
  };
}

/** Supplemental feed row: only the columns present (besides id) override the primary data. */
function rowToPatch(header: string[], cells: string[]): { offerId?: string; patch?: Partial<ProductInput>; error?: string } {
  const get = (k: string) => {
    const i = header.indexOf(k);
    return i >= 0 ? (cells[i] ?? "").trim() : "";
  };
  const id = get("id");
  if (!id) return { error: "Missing value [id]" };
  const patch: Partial<ProductInput> = {};
  const map: Array<[string, keyof ProductInput]> = [["title", "title"], ["description", "description"], ["link", "link"], ["image_link", "imageLink"], ["brand", "brand"], ["gtin", "gtin"], ["mpn", "mpn"], ["google_product_category", "googleProductCategory"], ["item_group_id", "itemGroupId"], ["color", "color"], ["size", "size"]];
  for (const [col, key] of map) if (get(col)) (patch as Record<string, unknown>)[key] = get(col);
  if (get("product_type")) patch.productTypes = [get("product_type")];
  for (const col of ["price", "sale_price"]) {
    if (!get(col)) continue;
    const v = parsePrice(get(col));
    if (v === null) return { error: `Invalid value [${col}]: "${get(col)}"` };
    if (col === "price") patch.price = v;
    else patch.salePrice = v;
  }
  if (get("availability")) {
    const a = get("availability").toLowerCase().replace(/\s+/g, "_");
    if (!(PRODUCT_ATTRIBUTES.availability as readonly string[]).includes(a)) return { error: `Invalid value [availability]: "${get("availability")}"` };
    patch.availability = a as ProductInput["availability"];
  }
  const labels = [0, 1, 2, 3, 4].map((i) => get(`custom_label_${i}`) || null);
  if (labels.some(Boolean)) patch.customLabels = labels;
  return { offerId: id, patch };
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

const zDataSourceType = z.enum(["PRIMARY", "SUPPLEMENTAL", "WEBSITE_CRAWL", "PROMOTIONS", "LOCAL_INVENTORY"]);
const zDataSourceInput = z.enum(["FILE_UPLOAD", "SCHEDULED_FETCH", "GOOGLE_SHEETS", "API", "WEBSITE", "MANUAL"]);

export const merchantCommands = [
  defineCommand({
    type: "google.merchant.account.create",
    description: "Create a Merchant Center (simulated) account: business name, website, countries. New accounts must verify and claim their website and set up shipping and returns. Returns {merchantId}. Link it to Google Ads with google.merchant.link.request.",
    schema: z.object({ name: z.string(), businessName: z.string(), website: z.string(), countries: z.array(z.string().length(2)).default(["US"]), requestLinkToCustomerId: z.string().optional() }),
    handler(draft, p, ctx) {
      const name = checkName(p.name, 100);
      const businessName = checkName(p.businessName, 100, "businessName");
      const website = checkUrl(p.website, "website");
      const id = googleId(ctx, "merchant");
      const a: MerchantAccount = {
        id,
        name,
        businessName,
        website,
        websiteVerified: false,
        websiteClaimed: false,
        shippingConfigured: false,
        returnPolicyConfigured: false,
        taxConfigured: true,
        phoneVerified: false,
        programs: { freeListings: true, shoppingAds: true, localInventoryAds: false },
        linkedCustomerIds: [],
        pendingLinkCustomerIds: [],
        status: "ACTIVE",
        accountIssues: [],
        reviewRequest: null,
        createdAt: ctx.now,
      };
      syncAccountIssues(a, ctx.now);
      draft.google.merchant.accounts[id] = a;
      ctx.ref(id);
      if (p.requestLinkToCustomerId) requestLink(draft, ctx, a, p.requestLinkToCustomerId);
      return { merchantId: id, accountIssues: a.accountIssues.map((i) => i.title) };
    },
  }),
  defineCommand({
    type: "google.merchant.website.verifyAndClaim",
    description: "Business info > Website: verify and claim your website (sim: succeeds when the site is the brand website or any valid https site).",
    schema: z.object({ merchantId: zId, method: z.enum(["HTML_TAG", "HTML_FILE", "GOOGLE_ANALYTICS", "GOOGLE_TAG_MANAGER", "WEBSITE_PLATFORM"]).default("HTML_TAG") }),
    handler(draft, p, ctx) {
      const a = getMerchant(draft, p.merchantId);
      if (!/^https:\/\//i.test(a.website)) googleFail("INVALID_URL", { field: "merchantId", message: "Your website must use https to be verified" });
      a.websiteVerified = true;
      a.websiteClaimed = true;
      syncAccountIssues(a, ctx.now);
      return { websiteVerified: true, websiteClaimed: true };
    },
  }),
  defineCommand({
    type: "google.merchant.businessInfo.update",
    description: "Business info / Shipping and returns: business name, website, shipping settings, return policy, phone verification, tax and programs (free listings, Shopping ads, local inventory ads). Resolves matching account issues.",
    schema: z.object({
      merchantId: zId,
      businessName: z.string().optional(),
      website: z.string().optional(),
      shippingConfigured: z.boolean().optional(),
      returnPolicyConfigured: z.boolean().optional(),
      phoneVerified: z.boolean().optional(),
      taxConfigured: z.boolean().optional(),
      programs: z.object({ freeListings: z.boolean(), shoppingAds: z.boolean(), localInventoryAds: z.boolean() }).partial().optional(),
    }),
    handler(draft, p, ctx) {
      const a = getMerchant(draft, p.merchantId);
      if (p.businessName !== undefined) a.businessName = checkName(p.businessName, 100, "businessName");
      if (p.website !== undefined) {
        const w = checkUrl(p.website, "website");
        if (w !== a.website) {
          a.website = w;
          a.websiteVerified = false;
          a.websiteClaimed = false;
        }
      }
      if (p.shippingConfigured !== undefined) a.shippingConfigured = p.shippingConfigured;
      if (p.returnPolicyConfigured !== undefined) a.returnPolicyConfigured = p.returnPolicyConfigured;
      if (p.phoneVerified !== undefined) a.phoneVerified = p.phoneVerified;
      if (p.taxConfigured !== undefined) a.taxConfigured = p.taxConfigured;
      if (p.programs) a.programs = { ...a.programs, ...p.programs };
      syncAccountIssues(a, ctx.now);
      if (p.shippingConfigured) for (const prod of Object.values(draft.google.merchant.products)) if (prod.merchantId === a.id) prod.issues = prod.issues.filter((i) => i.code !== "missing_shipping");
      return { accountIssues: a.accountIssues.map((i) => i.title) };
    },
  }),
  defineCommand({
    type: "google.merchant.link.request",
    description: "Merchant Center > Settings > Apps and services: send a link request to a Google Ads account. The request appears in Google Ads (alert + Linked accounts) until it's accepted.",
    schema: z.object({ merchantId: zId, customerId: zId }),
    handler(draft, p, ctx) {
      const a = getMerchant(draft, p.merchantId);
      requestLink(draft, ctx, a, p.customerId);
      return { status: "PENDING" };
    },
  }),
  defineCommand({
    type: "google.merchant.link.accept",
    description: "Google Ads > Admin > Linked accounts: accept a pending Merchant Center link request. Shopping and Performance Max campaigns can then use the account's products.",
    schema: z.object({ customerId: zId, merchantId: zId }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const a = getMerchant(draft, p.merchantId);
      if (!a.pendingLinkCustomerIds.includes(c.id)) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "merchantId", params: { entity: "link" }, message: a.linkedCustomerIds.includes(c.id) ? "These accounts are already linked" : "There's no pending link request from this Merchant Center account" });
      a.pendingLinkCustomerIds = a.pendingLinkCustomerIds.filter((x) => x !== c.id);
      a.linkedCustomerIds.push(c.id);
      if (!c.links.merchantCenterIds.includes(a.id)) c.links.merchantCenterIds.push(a.id);
      for (const al of c.alerts) if (al.kind === "MERCHANT_CENTER_LINK_REQUEST" && al.ref?.id === a.id) al.dismissed = true;
      logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: a.id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["links.merchantCenterIds"], oldValue: null, newValue: { merchantId: a.id }, summary: `Merchant Center account "${a.name}" (${a.id}) linked` });
      return { linked: true };
    },
  }),
  defineCommand({
    type: "google.merchant.link.remove",
    description: "Unlink (or decline a pending request from) a Merchant Center account. Shopping campaigns using it stop serving.",
    schema: z.object({ customerId: zId, merchantId: zId }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const a = getMerchant(draft, p.merchantId);
      const was = a.linkedCustomerIds.includes(c.id);
      if (!was && !a.pendingLinkCustomerIds.includes(c.id)) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "link" }, field: "merchantId" });
      a.linkedCustomerIds = a.linkedCustomerIds.filter((x) => x !== c.id);
      a.pendingLinkCustomerIds = a.pendingLinkCustomerIds.filter((x) => x !== c.id);
      c.links.merchantCenterIds = c.links.merchantCenterIds.filter((x) => x !== a.id);
      if (was) logChange(draft, ctx, { customerId: c.id, resourceType: "CUSTOMER", resourceId: a.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["links.merchantCenterIds"], oldValue: { merchantId: a.id }, newValue: null, summary: `Merchant Center account "${a.name}" (${a.id}) unlinked` });
      return { linked: false };
    },
  }),
  defineCommand({
    type: "google.merchant.dataSource.create",
    description: "Settings > Data sources > Add product source: primary (file upload, scheduled fetch, Google Sheets, API, website crawl, one-by-one), supplemental, promotions or local inventory. feedLabel (e.g. 'US') + content language + countries.",
    schema: z.object({ merchantId: zId, name: z.string(), type: zDataSourceType.default("PRIMARY"), input: zDataSourceInput.default("FILE_UPLOAD"), feedLabel: z.string().regex(/^[A-Z0-9_-]{1,20}$/i).default("US"), contentLanguage: z.string().min(2).max(5).default("en"), countries: z.array(z.string().length(2)).default(["US"]), fetchSchedule: z.object({ frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]), hour: z.number().int().min(0).max(23) }).nullable().optional(), fileName: z.string().nullable().optional() }),
    handler(draft, p, ctx) {
      const a = getMerchant(draft, p.merchantId);
      const name = checkName(p.name, 100);
      const sources = Object.values(draft.google.merchant.dataSources).filter((d) => d.merchantId === a.id);
      if (sources.some((d) => d.name.toLowerCase() === name.toLowerCase())) googleFail("DUPLICATE_ELEMENT", { field: "name", params: { thing: "names" }, message: "A data source with this name already exists" });
      if (p.input === "SCHEDULED_FETCH" && !p.fetchSchedule) googleFail("REQUIRED", { field: "fetchSchedule", message: "Set a fetch schedule" });
      if (p.type === "WEBSITE_CRAWL" || p.input === "WEBSITE") {
        if (!a.websiteVerified) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "input", params: { entity: "data source" }, message: "Verify and claim your website to add products from it" });
      }
      const id = googleId(ctx, "dataSource");
      const ds: MerchantDataSource = { id, merchantId: a.id, name, type: p.type, input: p.type === "WEBSITE_CRAWL" ? "WEBSITE" : p.input, feedLabel: p.feedLabel.toUpperCase(), contentLanguage: p.contentLanguage, countries: p.countries, fetchSchedule: p.fetchSchedule ?? null, fileName: p.fileName ?? null, lastProcessedAt: null, lastProcessStatus: null, itemsTotal: 0, itemsWithIssues: 0, createdAt: ctx.now };
      draft.google.merchant.dataSources[id] = ds;
      ctx.ref(id);
      return { dataSourceId: id };
    },
  }),
  defineCommand({
    type: "google.merchant.dataSource.update",
    description: "Edit a data source's name, countries, fetch schedule or file name. Feed label and content language can't change.",
    schema: z.object({ dataSourceId: zId, name: z.string().optional(), countries: z.array(z.string().length(2)).optional(), fetchSchedule: z.object({ frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]), hour: z.number().int().min(0).max(23) }).nullable().optional(), fileName: z.string().nullable().optional(), feedLabel: z.string().optional(), contentLanguage: z.string().optional() }),
    handler(draft, p) {
      const ds = getDataSource(draft, p.dataSourceId);
      if (p.feedLabel !== undefined && p.feedLabel.toUpperCase() !== ds.feedLabel) googleFail("IMMUTABLE_FIELD", { field: "feedLabel", params: { entity: "data source" } });
      if (p.contentLanguage !== undefined && p.contentLanguage !== ds.contentLanguage) googleFail("IMMUTABLE_FIELD", { field: "contentLanguage", params: { entity: "data source" } });
      if (p.name !== undefined) ds.name = checkName(p.name, 100);
      if (p.countries) ds.countries = p.countries;
      if (p.fetchSchedule !== undefined) ds.fetchSchedule = p.fetchSchedule;
      if (p.fileName !== undefined) ds.fileName = p.fileName;
      return { dataSourceId: ds.id };
    },
  }),
  defineCommand({
    type: "google.merchant.dataSource.remove",
    description: "Delete a data source. Deleting a primary source deletes its products.",
    schema: z.object({ dataSourceId: zId }),
    handler(draft, p) {
      const ds = getDataSource(draft, p.dataSourceId);
      let removed = 0;
      for (const [k, prod] of Object.entries(draft.google.merchant.products)) if (prod.dataSourceId === ds.id) {
        delete draft.google.merchant.products[k];
        removed++;
      }
      delete draft.google.merchant.dataSources[ds.id];
      return { dataSourceId: ds.id, productsRemoved: removed };
    },
  }),
  defineCommand({
    type: "google.merchant.dataSource.fetchNow",
    description: "Fetch a scheduled-fetch / Sheets / website data source now (or reprocess a file). Products are refreshed (expiry reset) and reprocessed.",
    schema: z.object({ dataSourceId: zId }),
    handler(draft, p, ctx) {
      const ds = getDataSource(draft, p.dataSourceId);
      if (ds.input === "API" || ds.input === "MANUAL") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "dataSourceId", params: { entity: "data source" }, message: "Only file, Google Sheets and website data sources can be fetched" });
      const a = draft.google.merchant.accounts[ds.merchantId]!;
      let n = 0;
      for (const prod of Object.values(draft.google.merchant.products)) if (prod.dataSourceId === ds.id) {
        prod.updatedAt = ctx.now;
        prod.expiresAt = addHours(ctx.now, PRODUCT_ATTRIBUTES.expiryDays * 24);
        prod.status = { shoppingAds: "PROCESSING", freeListings: "PROCESSING" };
        prod.issues = computeItemIssues(prod, a).filter((i) => i.code !== "pending_initial_review");
        n++;
      }
      refreshSourceSummary(draft, ds, ctx.now);
      return { dataSourceId: ds.id, itemsProcessed: n, status: ds.lastProcessStatus };
    },
  }),
  defineCommand({
    type: "google.merchant.dataSource.uploadFile",
    description:
      "Upload a product feed file to a file-based primary data source: CSV or TSV text with a header row using product data specification attribute names (id, title, description, link, image_link, availability, price e.g. '29.99 USD', sale_price, brand, gtin, mpn, identifier_exists, condition, google_product_category, product_type, item_group_id, color, size, gender, age_group, custom_label_0..4, shipping 'US:::4.99 USD'; sim-only image_width, image_height). Rows without an id or with an invalid price are skipped and reported; other problems become item issues. Returns processing summary.",
    schema: z.object({ dataSourceId: zId, fileName: z.string().default("products.csv"), content: z.string().min(1).max(5_000_000) }),
    handler(draft, p, ctx) {
      const ds = getDataSource(draft, p.dataSourceId);
      if (ds.type !== "PRIMARY" && ds.type !== "SUPPLEMENTAL") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "dataSourceId", params: { entity: "data source" }, message: "Upload product files to a primary or supplemental product source" });
      if (!["FILE_UPLOAD", "SCHEDULED_FETCH", "GOOGLE_SHEETS"].includes(ds.input)) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "dataSourceId", params: { entity: "data source" }, message: "This data source doesn't use files" });
      const rows = parseDelimited(p.content);
      if (rows.length < 1) googleFail("INVALID_VALUE", { field: "content", message: "The file is empty" });
      const header = rows[0]!.map((h) => {
        const k = h.trim().toLowerCase();
        return HEADER_ALIASES[k] ?? k.replace(/\s+/g, "_");
      });
      if (!header.includes("id")) googleFail("INVALID_VALUE", { field: "content", message: "The file's header row needs an 'id' column. Use attribute names from the product data specification." });
      const unknown = header.filter((h) => h && !KNOWN_COLUMNS.has(h));
      if (rows.length - 1 > 100_000) googleFail("TOO_MANY", { field: "content", params: { max: "100,000", thing: "rows per upload" } });
      const errors: Array<{ row: number; message: string }> = [];
      let inserted = 0;
      let updated = 0;
      const a = draft.google.merchant.accounts[ds.merchantId]!;
      const seen = new Set<string>();
      rows.slice(1).forEach((cells, i) => {
        if (ds.type === "SUPPLEMENTAL") {
          const sp = rowToPatch(header, cells);
          if (sp.error || !sp.offerId) return errors.push({ row: i + 2, message: sp.error ?? "Invalid row" });
          if (seen.has(sp.offerId)) return errors.push({ row: i + 2, message: `Duplicate item [id]: "${sp.offerId}" appears more than once in this file` });
          seen.add(sp.offerId);
          const prod = Object.values(draft.google.merchant.products).find((x) => x.merchantId === ds.merchantId && x.offerId === sp.offerId);
          if (!prod) return errors.push({ row: i + 2, message: `Item not found in a primary source [id]: "${sp.offerId}"` });
          const patch = sp.patch!;
          if (patch.customLabels) {
            patch.customLabels = patch.customLabels.map((v, j) => v ?? prod.customLabels[j] ?? null);
          }
          Object.assign(prod, patch);
          prod.issues = computeItemIssues(prod, a);
          prod.updatedAt = ctx.now;
          prod.status = { shoppingAds: "PROCESSING", freeListings: "PROCESSING" };
          updated++;
          return;
        }
        const r = rowToProduct(header, cells);
        if (r.error || !r.input) return errors.push({ row: i + 2, message: r.error ?? "Invalid row" });
        if (seen.has(r.input.offerId)) return errors.push({ row: i + 2, message: `Duplicate item [id]: "${r.input.offerId}" appears more than once in this file` });
        seen.add(r.input.offerId);
        const res = upsertProduct(draft, ds, r.input, ctx.now);
        if (res.created) inserted++;
        else updated++;
      });
      ds.fileName = p.fileName;
      refreshSourceSummary(draft, ds, ctx.now);
      ds.lastProcessStatus = errors.length && !inserted && !updated ? "FAILED" : errors.length ? "WARNINGS" : "PROCESSING";
      return { dataSourceId: ds.id, rows: rows.length - 1, inserted, updated, errors: errors.slice(0, 200), errorCount: errors.length, warnings: unknown.length ? [`Unrecognized columns ignored: ${unknown.join(", ")}`] : [], itemsTotal: ds.itemsTotal, itemsWithIssues: ds.itemsWithIssues };
    },
  }),
  defineCommand({
    type: "google.merchant.product.insert",
    description: "Add products to a data source (Products > Add products one by one / API). Each product is validated (MC_PRODUCT_INVALID for malformed values; DUPLICATE_OFFER_ID if the id exists in this source - use update). Products start as Processing with item issues pre-computed (Missing value [gtin], Image too small, ...). Returns {keys}.",
    schema: z.object({ merchantId: zId, dataSourceId: zId, products: z.array(zProductInput).min(1).max(1000) }),
    handler(draft, p, ctx) {
      getMerchant(draft, p.merchantId);
      const ds = getDataSource(draft, p.dataSourceId);
      if (ds.merchantId !== p.merchantId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "data source" }, field: "dataSourceId" });
      if (ds.type !== "PRIMARY") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "dataSourceId", params: { entity: "data source" }, message: "Add products to a primary product source" });
      const keys: string[] = [];
      const seen = new Set<string>();
      p.products.forEach((prod, i) => {
        validateProduct(prod, `products.${i}`);
        const key = productKey(ds.merchantId, ds.feedLabel, prod.offerId.trim());
        if (draft.google.merchant.products[key] || seen.has(key)) googleFail("MC_OFFER_ID_DUPLICATE", { field: `products.${i}.offerId` });
        seen.add(key);
      });
      for (const prod of p.products) keys.push(upsertProduct(draft, ds, prod, ctx.now).product.key);
      refreshSourceSummary(draft, ds, ctx.now);
      for (const k of keys) ctx.ref(k);
      return { keys, issues: keys.map((k) => ({ key: k, issues: draft.google.merchant.products[k]!.issues.filter((i) => i.severity !== "NOT_IMPACTED").map((i) => i.title) })) };
    },
  }),
  defineCommand({
    type: "google.merchant.product.update",
    description: "Edit a product (by key 'merchantId:feedLabel:offerId'). The product is reprocessed and its 30-day expiry is refreshed.",
    schema: z.object({ key: z.string().min(1), changes: partialNoDefaults(zProductInput.omit({ offerId: true })) }),
    handler(draft, p, ctx) {
      const prod = draft.google.merchant.products[p.key] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "product" }, field: "key" });
      const ds = getDataSource(draft, prod.dataSourceId);
      const merged: ProductInput = {
        offerId: prod.offerId,
        title: prod.title,
        description: prod.description,
        link: prod.link,
        imageLink: prod.imageLink,
        additionalImageLinks: prod.additionalImageLinks,
        image: prod.image,
        price: prod.price,
        salePrice: prod.salePrice,
        landingPagePrice: prod.landingPagePrice,
        availability: prod.availability,
        condition: prod.condition,
        brand: prod.brand,
        gtin: prod.gtin,
        mpn: prod.mpn,
        identifierExists: prod.identifierExists,
        googleProductCategory: prod.googleProductCategory,
        productTypes: prod.productTypes,
        itemGroupId: prod.itemGroupId,
        color: prod.color,
        size: prod.size,
        gender: prod.gender,
        ageGroup: prod.ageGroup,
        customLabels: [...prod.customLabels],
        shippingPrice: prod.shippingPrice,
        costOfGoodsSold: prod.costOfGoodsSold,
        channel: prod.channel,
        ...(Object.fromEntries(Object.entries(p.changes).filter(([, v]) => v !== undefined)) as Partial<ProductInput>),
      };
      validateProduct(merged, "changes");
      const res = upsertProduct(draft, ds, merged, ctx.now);
      res.product.issues = res.product.issues.filter((i) => i.code !== "pending_initial_review");
      refreshSourceSummary(draft, ds, ctx.now);
      ctx.ref(p.key);
      return { key: p.key, issues: res.product.issues.map((i) => i.title) };
    },
  }),
  defineCommand({
    type: "google.merchant.product.delete",
    description: "Delete products by key.",
    schema: z.object({ keys: z.array(z.string().min(1)).min(1).max(10_000) }),
    handler(draft, p) {
      const touched = new Set<string>();
      p.keys.forEach((k, i) => {
        const prod = draft.google.merchant.products[k] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "product" }, field: `keys.${i}` });
        touched.add(prod.dataSourceId);
        delete draft.google.merchant.products[k];
      });
      for (const id of touched) {
        const ds = draft.google.merchant.dataSources[id];
        if (ds) {
          const items = Object.values(draft.google.merchant.products).filter((x) => x.dataSourceId === id);
          ds.itemsTotal = items.length;
          ds.itemsWithIssues = items.filter((x) => x.issues.some((i) => i.severity !== "NOT_IMPACTED")).length;
        }
      }
      return { deleted: p.keys.length };
    },
  }),
  defineCommand({
    type: "google.merchant.product.importFromBrand",
    description: "Quick start: add the brand's product catalog (market data) to a primary data source, as a realistic feed (some items have the issues real feeds have, e.g. missing GTINs). brandId defaults to the brand of the first linked Google Ads account.",
    schema: z.object({ merchantId: zId, dataSourceId: zId, brandId: z.string().optional() }),
    handler(draft, p, ctx) {
      const a = getMerchant(draft, p.merchantId);
      const ds = getDataSource(draft, p.dataSourceId);
      if (ds.merchantId !== a.id) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "data source" }, field: "dataSourceId" });
      if (ds.type !== "PRIMARY") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "dataSourceId", params: { entity: "data source" }, message: "Add products to a primary product source" });
      const brandId = p.brandId ?? [...a.linkedCustomerIds, ...a.pendingLinkCustomerIds].map((cid) => draft.accounts[cid]?.brandId).find(Boolean);
      const brand = brandId ? draft.brands[brandId] : undefined;
      if (!brand) fail({ code: "not_found", field: "brandId", message: "Choose a brand to import products from" });
      const catalog = brand.catalog ?? [];
      if (!catalog.length) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "brandId", params: { entity: "brand" }, message: `${brand.name} doesn't sell physical products, so there's nothing to import` });
      const site = (brand.website.startsWith("http") ? brand.website : `https://${brand.website}`).replace(/\/$/, "");
      const keys: string[] = [];
      for (const prod of catalog) {
        const slug = prod.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
        const input: ProductInput = {
          offerId: prod.sku,
          title: prod.title,
          description: prod.description,
          link: `${site}/products/${slug}`,
          imageLink: `${site}/images/${slug}.jpg`,
          additionalImageLinks: [],
          image: { width: 1200, height: 1200, hasPromotionalOverlay: false },
          price: prod.price,
          salePrice: prod.salePrice ?? null,
          landingPagePrice: null,
          availability: prod.availability,
          condition: prod.condition,
          brand: prod.brand,
          gtin: prod.gtin ?? null,
          mpn: prod.gtin ? null : prod.sku,
          identifierExists: true,
          googleProductCategory: prod.googleProductCategory,
          productTypes: prod.productType ? [prod.productType] : [],
          itemGroupId: null,
          color: prod.attributes?.color ?? null,
          size: prod.attributes?.size ?? null,
          gender: (prod.attributes?.gender as ProductInput["gender"]) ?? null,
          ageGroup: isApparel({ googleProductCategory: prod.googleProductCategory, productTypes: [prod.productType] }) ? "adult" : null,
          customLabels: [],
          shippingPrice: null,
          costOfGoodsSold: prod.margin ? roundMoney(prod.price * (1 - prod.margin)) : null,
          channel: "ONLINE",
        };
        keys.push(upsertProduct(draft, ds, input, ctx.now).product.key);
      }
      ds.fileName = ds.fileName ?? `${brand.id}-products.csv`;
      refreshSourceSummary(draft, ds, ctx.now);
      return { imported: keys.length, keys, itemsWithIssues: ds.itemsWithIssues };
    },
  }),
  defineCommand({
    type: "google.merchant.requestReview",
    description: "Request a review of a suspended or warned Merchant Center account after fixing the issues. Reviews take about 3-7 days; after a rejected review you must wait 7 days before requesting another.",
    schema: z.object({ merchantId: zId }),
    handler(draft, p, ctx) {
      const a = getMerchant(draft, p.merchantId);
      const rr = a.reviewRequest;
      if (rr?.status === "IN_PROGRESS") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "merchantId", params: { entity: "account" }, message: "A review is already in progress" });
      if (a.status !== "SUSPENDED" && a.status !== "WARNING") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "merchantId", params: { entity: "account" }, message: "Your account doesn't have issues that need a review" });
      if (rr?.status === "REJECTED") {
        const until = addHours(rr.resolvesAt, MERCHANT_TIMING.reviewCooldownDays * 24);
        if (until > ctx.now) googleFail("MC_REVIEW_COOLDOWN", { field: "merchantId", params: { date: dateOf(until) } });
      }
      const fixed = a.websiteVerified && a.websiteClaimed && a.shippingConfigured && a.returnPolicyConfigured;
      const days = ctx.rng.int(MERCHANT_TIMING.accountReviewDays[0], MERCHANT_TIMING.accountReviewDays[1]);
      a.reviewRequest = { requestedAt: ctx.now, resolvesAt: addHours(ctx.now, days * 24), outcome: fixed ? "APPROVED" : "REJECTED", status: "IN_PROGRESS" };
      a.status = "UNDER_REVIEW";
      return { status: "IN_PROGRESS", resolvesAt: a.reviewRequest.resolvesAt };
    },
  }),
];

const KNOWN_COLUMNS = new Set(["id", "title", "description", "link", "image_link", "additional_image_link", "availability", "price", "sale_price", "brand", "gtin", "mpn", "identifier_exists", "condition", "google_product_category", "product_type", "item_group_id", "color", "size", "gender", "age_group", "custom_label_0", "custom_label_1", "custom_label_2", "custom_label_3", "custom_label_4", "shipping", "cost_of_goods_sold", "image_width", "image_height", "image_promotional_overlay", "mobile_link", "material", "pattern"]);

function requestLink(draft: SimState, ctx: Ctx, a: MerchantAccount, customerId: string) {
  const c = customerFor(draft, ctx, customerId);
  if (a.linkedCustomerIds.includes(c.id)) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "customerId", params: { entity: "link" }, message: "These accounts are already linked" });
  if (a.pendingLinkCustomerIds.includes(c.id)) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "customerId", params: { entity: "link" }, message: "A link request is already pending" });
  if (a.linkedCustomerIds.length >= ACCOUNT_LIMITS.googleAdsAccountsPerMerchantCenter) googleFail("ACCOUNT_LIMIT", { params: { max: ACCOUNT_LIMITS.googleAdsAccountsPerMerchantCenter, thing: "linked Google Ads accounts" } });
  a.pendingLinkCustomerIds.push(c.id);
  c.alerts.unshift({ id: googleId(ctx, "alert"), at: ctx.now, severity: "INFO", kind: "MERCHANT_CENTER_LINK_REQUEST", title: "Merchant Center link request", body: `Merchant Center account "${a.name}" (${a.id}) wants to link to this Google Ads account. Review the request in Admin > Linked accounts.`, ref: { kind: "merchant", id: a.id }, dismissed: false });
  if (c.alerts.length > 200) c.alerts.length = 200;
  ctx.notify({ platform: "google", accountId: c.id, severity: "info", title: "Merchant Center link request", body: `"${a.name}" (${a.id}) wants to link to your Google Ads account.`, ref: { kind: "merchant", id: a.id } });
}
