// OWNER: meta commands team. Commerce Manager catalogs, items, data sources (feeds), dataset
// connections and product sets.
//
// Sources (verified 2026-11):
// - Catalog item required fields id, title, description, availability, condition, price, link,
//   image_link, brand: https://www.facebook.com/business/help/120325381656392
// - Field limits: title up to 200 characters (65 recommended), description up to 9,999 characters
//   https://www.facebook.com/business/help/2302017289821154
// - Product sets by filters: https://www.facebook.com/business/help/1041045515972910
import { z } from "zod";
import { defineCommand, type CommandDef, type Ctx, type SimState } from "../../core/types.ts";
import { hash } from "../../core/rng.ts";
import { newMetaId } from "../model.ts";
import { CATALOG_VERTICALS, PRODUCT_AVAILABILITY, PRODUCT_CONDITION, PRODUCT_SET_FILTER_FIELDS, PRODUCT_SET_FILTER_OPERATORS, CATALOG_LIMITS } from "../spec/tools.ts";
import type { MetaCatalog, MetaProduct, MetaProductSetFilter } from "../types.ts";
import { zId, err, raise, failCustom, getBusiness, isValidUrl, brandOf } from "./shared.ts";

const zProductInput = z.object({
  retailerId: z.string().max(100).optional().describe("Content ID (feed 'id'), matches pixel content_ids."),
  itemGroupId: z.string().max(100).nullable().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  availability: z.enum(PRODUCT_AVAILABILITY).optional(),
  condition: z.enum(PRODUCT_CONDITION).optional(),
  price: z.number().optional(),
  salePrice: z.number().nullable().optional(),
  link: z.string().optional(),
  imageSrc: z.string().optional().describe("Feed 'image_link'."),
  additionalImages: z.array(z.string()).max(20).optional(),
  brand: z.string().max(100).optional(),
  productType: z.string().max(750).nullable().optional(),
  googleProductCategory: z.string().max(250).nullable().optional(),
  customLabels: z.array(z.string().max(100).nullable()).max(5).optional(),
  inventory: z.number().int().min(0).nullable().optional(),
});
type ProductInput = z.infer<typeof zProductInput>;

const FEED_NAME: Record<string, string> = { retailerId: "id", title: "title", description: "description", availability: "availability", condition: "condition", price: "price", link: "link", imageSrc: "image_link", brand: "brand" };

function getCatalog(state: SimState, ctx: Ctx, id: string): MetaCatalog {
  const c = state.meta.catalogs[id];
  if (!c) raise(err(ctx, "notFound", { id }, "catalogId"));
  return c;
}

function checkProduct(ctx: Ctx, p: Partial<MetaProduct>, idx: number, field = `products.${idx}`): void {
  const missing = Object.keys(FEED_NAME).filter((k) => {
    const v = (p as Record<string, unknown>)[k];
    return v === undefined || v === null || v === "";
  });
  if (missing.length) raise(err(ctx, "productInvalid", { id: p.retailerId ?? `#${idx + 1}`, fields: missing.map((k) => FEED_NAME[k]).join(", ") }, `${field}.${missing[0]}`));
  if (p.title!.length > 200) raise(err(ctx, "textTooLong", { field: "Title", max: 200 }, `${field}.title`));
  if (p.description!.length > 9999) raise(err(ctx, "textTooLong", { field: "Description", max: "9,999" }, `${field}.description`));
  if (!(p.price! > 0)) failCustom(ctx, { title: "Invalid price", message: `Item '${p.retailerId}' has an invalid price. Prices must be greater than 0.`, field: `${field}.price` });
  if (p.salePrice !== null && p.salePrice !== undefined && (p.salePrice <= 0 || p.salePrice >= p.price!))
    failCustom(ctx, { title: "Invalid sale price", message: `Item '${p.retailerId}': the sale price must be lower than the price.`, field: `${field}.salePrice` });
  if (!isValidUrl(p.link)) raise(err(ctx, "urlInvalid", {}, `${field}.link`));
  if (!p.imageSrc!.startsWith("/") && !isValidUrl(p.imageSrc)) raise(err(ctx, "urlInvalid", {}, `${field}.imageSrc`));
}

function toProduct(state: SimState, ctx: Ctx, catalogId: string, input: ProductInput, existing?: MetaProduct): MetaProduct {
  const labels = input.customLabels ?? existing?.customLabels ?? [];
  const p: MetaProduct = {
    id: existing?.id ?? newMetaId(state, ctx, "product"),
    catalogId,
    retailerId: input.retailerId ?? existing?.retailerId ?? "",
    itemGroupId: input.itemGroupId ?? existing?.itemGroupId ?? null,
    title: input.title ?? existing?.title ?? "",
    description: input.description ?? existing?.description ?? "",
    availability: input.availability ?? existing?.availability ?? ("" as never),
    condition: input.condition ?? existing?.condition ?? ("" as never),
    price: input.price ?? existing?.price ?? 0,
    salePrice: input.salePrice === undefined ? (existing?.salePrice ?? null) : input.salePrice,
    currency: "USD",
    link: input.link ?? existing?.link ?? "",
    imageSrc: input.imageSrc ?? existing?.imageSrc ?? "",
    additionalImages: input.additionalImages ?? existing?.additionalImages ?? [],
    brand: input.brand ?? existing?.brand ?? "",
    productType: input.productType === undefined ? (existing?.productType ?? null) : input.productType,
    googleProductCategory: input.googleProductCategory === undefined ? (existing?.googleProductCategory ?? null) : input.googleProductCategory,
    customLabels: [labels[0] ?? null, labels[1] ?? null, labels[2] ?? null, labels[3] ?? null, labels[4] ?? null],
    inventory: input.inventory === undefined ? (existing?.inventory ?? null) : input.inventory,
    reviewStatus: "pending",
    rejectionReason: null,
    popularity: existing?.popularity ?? 0.5,
    createdAt: existing?.createdAt ?? ctx.now,
    updatedAt: ctx.now,
  };
  return p;
}

function productsOf(state: SimState, catalogId: string) {
  return Object.values(state.meta.products).filter((p) => p.catalogId === catalogId);
}

const zFilter = z.object({ field: z.enum(PRODUCT_SET_FILTER_FIELDS), operator: z.enum(PRODUCT_SET_FILTER_OPERATORS), value: z.union([z.string(), z.number(), z.array(z.string())]) });

function checkFilters(ctx: Ctx, filters: z.infer<typeof zFilter>[]): MetaProductSetFilter[] {
  return filters.map((f, i) => {
    const numeric = f.field === "price" || f.field === "sale_price";
    if ((f.operator === "is_greater_than" || f.operator === "is_less_than") && (!numeric || typeof f.value !== "number"))
      failCustom(ctx, { title: "Invalid filter", message: "'is greater than' and 'is less than' need a price field and a number.", field: `filters.${i}.value` });
    if (f.operator === "is_any_of" && !Array.isArray(f.value)) failCustom(ctx, { title: "Invalid filter", message: "'is any of' needs a list of values.", field: `filters.${i}.value` });
    if (f.operator !== "is_any_of" && Array.isArray(f.value)) failCustom(ctx, { title: "Invalid filter", message: "Use 'is any of' to match a list of values.", field: `filters.${i}.operator` });
    return { field: f.field, operator: f.operator, value: f.value };
  });
}

function activeAdSetsUsingSet(state: SimState, productSetId: string) {
  return Object.values(state.meta.adSets).filter((s) => s.publishedAt !== null && s.status === "ACTIVE" && s.productSetId === productSetId);
}

export const catalogCommands: CommandDef[] = [
  defineCommand({
    type: "meta.catalog.create",
    description: "Create a catalog in Commerce Manager (online products, travel, real estate, automotive, media). Optionally give ad accounts permission to use it. Returns {id}.",
    schema: z.object({ businessId: zId, name: z.string().min(1).max(100), vertical: z.enum(CATALOG_VERTICALS).default("commerce"), accountIds: z.array(zId).optional() }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      for (const [i, a] of (p.accountIds ?? []).entries()) if (!b.adAccountIds.includes(a)) raise(err(ctx, "wrongAccount", { kind: "ad account" }, `accountIds.${i}`));
      const id = newMetaId(draft, ctx, "catalog");
      draft.meta.catalogs[id] = { id, businessId: b.id, name: p.name.trim(), vertical: p.vertical, datasetIds: [], accountIds: [...new Set(p.accountIds ?? b.adAccountIds)], feeds: [], createdAt: ctx.now, issues: [] };
      b.catalogIds.push(id);
      ctx.ref(id);
      return { id };
    },
  }),

  defineCommand({
    type: "meta.catalog.update",
    description: "Rename a catalog or change which ad accounts can use it.",
    schema: z.object({ catalogId: zId, name: z.string().min(1).max(100).optional(), accountIds: z.array(zId).optional() }),
    handler(draft, p, ctx) {
      const c = getCatalog(draft, ctx, p.catalogId);
      if (p.name) c.name = p.name.trim();
      if (p.accountIds) {
        const b = draft.meta.businesses[c.businessId]!;
        for (const [i, a] of p.accountIds.entries()) if (!b.adAccountIds.includes(a)) raise(err(ctx, "wrongAccount", { kind: "ad account" }, `accountIds.${i}`));
        c.accountIds = [...new Set(p.accountIds)];
      }
      return { id: c.id };
    },
  }),

  defineCommand({
    type: "meta.catalog.addProducts",
    description:
      "Add or update catalog items (items with an existing content ID are updated, like a feed upload). Each item needs id (retailerId), title, description, availability, condition, price, link, image_link (imageSrc) and brand. Or use generateFromBrand: {count} to import the brand's products. New and changed items are reviewed ('pending'). Simulated catalogs hold up to 500 items.",
    schema: z.object({ catalogId: zId, products: z.array(zProductInput).max(500).optional(), generateFromBrand: z.object({ count: z.number().int().min(1).max(500) }).optional() }),
    handler(draft, p, ctx) {
      const c = getCatalog(draft, ctx, p.catalogId);
      let inputs: ProductInput[] = p.products ?? [];
      if (p.generateFromBrand) {
        const accountId = c.accountIds[0] ?? draft.meta.businesses[c.businessId]!.adAccountIds[0];
        const brand = accountId ? brandOf(draft, accountId) : undefined;
        const items = brand?.catalog ?? [];
        if (!items.length) failCustom(ctx, { title: "No products to import", message: "Your business doesn't have products to import. Add items manually or with a data feed.", field: "generateFromBrand" });
        const site = brand!.website.replace(/\/$/, "");
        inputs = inputs.concat(
          items.slice(0, p.generateFromBrand.count).map((x) => ({
            retailerId: x.sku,
            title: x.title.slice(0, 200),
            description: x.description || x.title,
            availability: x.availability === "in_stock" ? "in stock" : x.availability === "out_of_stock" ? "out of stock" : x.availability === "preorder" ? "preorder" : "available for order",
            condition: x.condition,
            price: x.price,
            salePrice: x.salePrice ?? null,
            link: `${site}/products/${x.sku.toLowerCase()}`,
            imageSrc: x.image,
            brand: x.brand,
            productType: x.productType,
            googleProductCategory: x.googleProductCategory,
          })),
        );
      }
      if (!inputs.length) failCustom(ctx, { title: "Add items", message: "Add at least one item.", field: "products" });
      const existing = productsOf(draft, c.id);
      const byRetailer = new Map(existing.map((x) => [x.retailerId, x]));
      const seen = new Set<string>();
      let added = 0;
      let updated = 0;
      inputs.forEach((input, i) => {
        const prev = input.retailerId ? byRetailer.get(input.retailerId) : undefined;
        const prod = toProduct(draft, ctx, c.id, input, prev);
        checkProduct(ctx, prod, i);
        if (seen.has(prod.retailerId)) failCustom(ctx, { title: "Duplicate item", message: `Item '${prod.retailerId}' appears more than once.`, field: `products.${i}.retailerId` });
        seen.add(prod.retailerId);
        if (!prev) {
          if (existing.length + added >= CATALOG_LIMITS.productsPerCatalogSim)
            failCustom(ctx, { code: "limit_reached", title: "Catalog full", message: `Simulated catalogs can have up to ${CATALOG_LIMITS.productsPerCatalogSim} items.`, field: "products" });
          const brandItem = brandOf(draft, c.accountIds[0] ?? "")?.catalog?.find((x) => x.sku === prod.retailerId);
          prod.popularity = brandItem ? Math.min(1, brandItem.popularity) : 0.2 + (hash(draft.seed, prod.retailerId) % 600) / 1000;
          added++;
        } else updated++;
        draft.meta.products[prod.id] = prod;
        ctx.ref(prod.id);
      });
      const manual = c.feeds.find((f) => f.type === "manual") ?? (c.feeds.push({ id: newMetaId(draft, ctx, "misc"), name: "Manual items", type: "manual", url: null, schedule: null, lastUploadAt: null, itemCount: 0, errors: 0 }), c.feeds.at(-1)!);
      manual.lastUploadAt = ctx.now;
      manual.itemCount = productsOf(draft, c.id).length;
      return { added, updated, total: manual.itemCount };
    },
  }),

  defineCommand({
    type: "meta.catalog.updateProduct",
    description: "Edit one catalog item (any feed field). The item goes back to review.",
    schema: z.object({ productId: zId, changes: zProductInput }),
    handler(draft, p, ctx) {
      const prev = draft.meta.products[p.productId];
      if (!prev) raise(err(ctx, "notFound", { id: p.productId }, "productId"));
      if (p.changes.retailerId && p.changes.retailerId !== prev.retailerId && productsOf(draft, prev.catalogId).some((x) => x.retailerId === p.changes.retailerId))
        failCustom(ctx, { title: "Duplicate content ID", message: `Another item already uses the content ID '${p.changes.retailerId}'.`, field: "changes.retailerId" });
      const next = toProduct(draft, ctx, prev.catalogId, p.changes, prev);
      checkProduct(ctx, next, 0, "changes");
      draft.meta.products[prev.id] = next;
      ctx.ref(prev.id);
      return { id: prev.id, reviewStatus: next.reviewStatus };
    },
  }),

  defineCommand({
    type: "meta.catalog.deleteProducts",
    description: "Delete catalog items (also removes them from manually picked product sets).",
    schema: z.object({ productIds: z.array(zId).min(1).max(500) }),
    handler(draft, p, ctx) {
      for (const id of p.productIds) if (!draft.meta.products[id]) raise(err(ctx, "notFound", { id }, "productIds"));
      const ids = new Set(p.productIds);
      const catalogs = new Set(p.productIds.map((id) => draft.meta.products[id]!.catalogId));
      for (const id of ids) delete draft.meta.products[id];
      for (const s of Object.values(draft.meta.productSets)) if (s.productIds) s.productIds = s.productIds.filter((x) => !ids.has(x));
      for (const cid of catalogs) {
        const manual = draft.meta.catalogs[cid]?.feeds.find((f) => f.type === "manual");
        if (manual) manual.itemCount = productsOf(draft, cid).length;
      }
      return { deleted: p.productIds.length };
    },
  }),

  defineCommand({
    type: "meta.catalog.addFeed",
    description: "Add a data source to a catalog: a scheduled data feed (URL to a CSV/TSV/XML file, fetched hourly/daily/weekly), a partner platform, or manual uploads. Returns {id}.",
    schema: z.object({ catalogId: zId, name: z.string().min(1).max(100), type: z.enum(["manual", "scheduled_feed", "partner"]), url: z.string().optional(), schedule: z.enum(["hourly", "daily", "weekly"]).optional() }),
    handler(draft, p, ctx) {
      const c = getCatalog(draft, ctx, p.catalogId);
      if (c.feeds.length >= CATALOG_LIMITS.feedsPerCatalog) failCustom(ctx, { code: "limit_reached", title: "Limit reached", message: `Catalogs can have up to ${CATALOG_LIMITS.feedsPerCatalog} data sources.` });
      if (p.type === "scheduled_feed") {
        if (!p.url || !isValidUrl(p.url)) raise(err(ctx, "urlInvalid", {}, "url"));
        if (!/\.(csv|tsv|xml|txt)(\?|$)/i.test(p.url)) failCustom(ctx, { title: "Unsupported file", message: "Data feed files must be CSV, TSV, RSS XML or ATOM XML.", field: "url" });
        if (!p.schedule) failCustom(ctx, { title: "Choose a schedule", message: "Choose how often to fetch the data feed.", field: "schedule" });
      }
      const id = newMetaId(draft, ctx, "misc");
      c.feeds.push({ id, name: p.name.trim(), type: p.type, url: p.url ?? null, schedule: p.type === "scheduled_feed" ? p.schedule! : null, lastUploadAt: null, itemCount: 0, errors: 0 });
      return { id };
    },
  }),

  defineCommand({
    type: "meta.catalog.updateFeed",
    description: "Edit a catalog data source's name, URL or fetch schedule.",
    schema: z.object({ catalogId: zId, feedId: zId, name: z.string().min(1).max(100).optional(), url: z.string().optional(), schedule: z.enum(["hourly", "daily", "weekly"]).optional() }),
    handler(draft, p, ctx) {
      const c = getCatalog(draft, ctx, p.catalogId);
      const f = c.feeds.find((x) => x.id === p.feedId);
      if (!f) raise(err(ctx, "notFound", { id: p.feedId }, "feedId"));
      if (p.url !== undefined) {
        if (!isValidUrl(p.url)) raise(err(ctx, "urlInvalid", {}, "url"));
        f.url = p.url;
      }
      if (p.name) f.name = p.name.trim();
      if (p.schedule) {
        if (f.type !== "scheduled_feed") failCustom(ctx, { title: "Invalid parameter", message: "Only scheduled data feeds have a fetch schedule.", field: "schedule" });
        f.schedule = p.schedule;
      }
      return { id: f.id };
    },
  }),

  defineCommand({
    type: "meta.catalog.deleteFeed",
    description: "Delete a catalog data source (its items stay in the catalog).",
    schema: z.object({ catalogId: zId, feedId: zId }),
    handler(draft, p, ctx) {
      const c = getCatalog(draft, ctx, p.catalogId);
      if (!c.feeds.some((x) => x.id === p.feedId)) raise(err(ctx, "notFound", { id: p.feedId }, "feedId"));
      c.feeds = c.feeds.filter((x) => x.id !== p.feedId);
      return { deleted: p.feedId };
    },
  }),

  defineCommand({
    type: "meta.catalog.connectDataset",
    description: "Connect a dataset (pixel / Conversions API) to a catalog so content_ids in events match catalog items (needed for Advantage+ catalog ads retargeting).",
    schema: z.object({ catalogId: zId, datasetId: zId, connected: z.boolean().default(true) }),
    handler(draft, p, ctx) {
      const c = getCatalog(draft, ctx, p.catalogId);
      const d = draft.meta.datasets[p.datasetId];
      if (!d) raise(err(ctx, "notFound", { id: p.datasetId }, "datasetId"));
      if (d.businessId !== c.businessId) raise(err(ctx, "wrongAccount", { kind: "dataset" }, "datasetId"));
      c.datasetIds = p.connected ? [...new Set([...c.datasetIds, d.id])] : c.datasetIds.filter((x) => x !== d.id);
      return { catalogId: c.id, datasetIds: c.datasetIds };
    },
  }),

  defineCommand({
    type: "meta.productSet.create",
    description: "Create a product set: filters that all must match (brand, product_type, price, availability, custom_label_0-4, ...) or manually picked item ids. Used by Advantage+ catalog ads. Returns {id}.",
    schema: z.object({ catalogId: zId, name: z.string().min(1).max(100), filters: z.array(zFilter).max(20).optional(), productIds: z.array(zId).max(500).optional() }),
    handler(draft, p, ctx) {
      const c = getCatalog(draft, ctx, p.catalogId);
      if (Object.values(draft.meta.productSets).filter((s) => s.catalogId === c.id).length >= CATALOG_LIMITS.productSetsPerCatalog)
        failCustom(ctx, { code: "limit_reached", title: "Limit reached", message: `Catalogs can have up to ${CATALOG_LIMITS.productSetsPerCatalog} product sets.` });
      if (p.filters?.length && p.productIds?.length) failCustom(ctx, { title: "Choose one method", message: "Create a product set with filters or by choosing items, not both.", field: "productIds" });
      for (const [i, id] of (p.productIds ?? []).entries()) if (draft.meta.products[id]?.catalogId !== c.id) raise(err(ctx, "notFound", { id }, `productIds.${i}`));
      const id = newMetaId(draft, ctx, "productSet");
      draft.meta.productSets[id] = { id, catalogId: c.id, name: p.name.trim(), filters: checkFilters(ctx, p.filters ?? []), productIds: p.productIds?.length ? [...new Set(p.productIds)] : null, createdAt: ctx.now, updatedAt: ctx.now };
      ctx.ref(id);
      return { id };
    },
  }),

  defineCommand({
    type: "meta.productSet.update",
    description: "Edit a product set's name, filters or picked items.",
    schema: z.object({ productSetId: zId, name: z.string().min(1).max(100).optional(), filters: z.array(zFilter).max(20).optional(), productIds: z.array(zId).max(500).nullable().optional() }),
    handler(draft, p, ctx) {
      const s = draft.meta.productSets[p.productSetId];
      if (!s) raise(err(ctx, "notFound", { id: p.productSetId }, "productSetId"));
      if (p.name) s.name = p.name.trim();
      if (p.filters) {
        s.filters = checkFilters(ctx, p.filters);
        if (p.filters.length) s.productIds = null;
      }
      if (p.productIds !== undefined) {
        for (const [i, id] of (p.productIds ?? []).entries()) if (draft.meta.products[id]?.catalogId !== s.catalogId) raise(err(ctx, "notFound", { id }, `productIds.${i}`));
        s.productIds = p.productIds?.length ? [...new Set(p.productIds)] : null;
        if (s.productIds) s.filters = [];
      }
      s.updatedAt = ctx.now;
      return { id: s.id };
    },
  }),

  defineCommand({
    type: "meta.productSet.delete",
    description: "Delete a product set. Not allowed while active ad sets promote it.",
    schema: z.object({ productSetId: zId }),
    handler(draft, p, ctx) {
      if (!draft.meta.productSets[p.productSetId]) raise(err(ctx, "notFound", { id: p.productSetId }, "productSetId"));
      if (activeAdSetsUsingSet(draft, p.productSetId).length)
        failCustom(ctx, { code: "in_use", title: "Product set in use", message: "This product set is used by active ad sets. Change those ad sets before deleting it.", field: "productSetId" });
      delete draft.meta.productSets[p.productSetId];
      return { deleted: p.productSetId };
    },
  }),
];

/** Evaluate a product set (filters AND, or picked ids). Pure; used by queries and delivery. */
export function productSetItems(state: SimState, productSetId: string): MetaProduct[] {
  const s = state.meta.productSets[productSetId];
  if (!s) return [];
  const items = productsOf(state, s.catalogId);
  if (s.productIds) return items.filter((p) => s.productIds!.includes(p.id));
  const val = (p: MetaProduct, field: string): string | number | null => {
    if (field.startsWith("custom_label_")) return p.customLabels[Number(field.slice(-1))] ?? null;
    switch (field) {
      case "brand":
        return p.brand;
      case "product_type":
        return p.productType;
      case "google_product_category":
        return p.googleProductCategory;
      case "price":
        return p.price;
      case "sale_price":
        return p.salePrice;
      case "availability":
        return p.availability;
      case "condition":
        return p.condition;
      case "retailer_id":
        return p.retailerId;
      case "title":
        return p.title;
      default:
        return null;
    }
  };
  return items.filter((p) =>
    s.filters.every((f) => {
      const v = val(p, f.field);
      const sv = String(v ?? "").toLowerCase();
      switch (f.operator) {
        case "is":
          return sv === String(f.value).toLowerCase();
        case "is_not":
          return sv !== String(f.value).toLowerCase();
        case "contains":
          return sv.includes(String(f.value).toLowerCase());
        case "does_not_contain":
          return !sv.includes(String(f.value).toLowerCase());
        case "is_any_of":
          return (f.value as string[]).some((x) => x.toLowerCase() === sv);
        case "is_greater_than":
          return typeof v === "number" && v > Number(f.value);
        case "is_less_than":
          return typeof v === "number" && v < Number(f.value);
      }
      return false;
    }),
  );
}
