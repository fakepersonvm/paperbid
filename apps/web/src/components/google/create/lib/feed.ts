// Merchant Center (simulated) product feed parsing: CSV / TSV files with product data specification
// attribute names (id, title, description, link, image_link, availability, price, brand, gtin, ...).
// Source: https://support.google.com/merchants/answer/7052112 (verified 2026-11). OWNER: google ui-create.
import { PRODUCT_ATTRIBUTES } from "./engine.ts";

export interface FeedProductInput {
  offerId: string;
  title: string;
  description: string;
  link: string;
  imageLink: string;
  additionalImageLinks: string[];
  price: number;
  salePrice: number | null;
  availability: "in_stock" | "out_of_stock" | "preorder" | "backorder";
  condition: "new" | "refurbished" | "used";
  brand: string | null;
  gtin: string | null;
  mpn: string | null;
  identifierExists: boolean;
  googleProductCategory: string | null;
  productTypes: string[];
  itemGroupId: string | null;
  color: string | null;
  size: string | null;
  gender: "male" | "female" | "unisex" | null;
  ageGroup: "newborn" | "infant" | "toddler" | "kids" | "adult" | null;
  customLabels: [string | null, string | null, string | null, string | null, string | null];
  shippingPrice: number | null;
  costOfGoodsSold: number | null;
  channel: "ONLINE" | "LOCAL";
}

export interface FeedRowError {
  row: number;
  attribute: string;
  message: string;
}

export interface FeedParseResult {
  products: FeedProductInput[];
  errors: FeedRowError[];
  warnings: FeedRowError[];
  headers: string[];
  delimiter: "," | "\t";
}

/** Split one CSV/TSV line honoring double quotes. */
export function splitLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Split text into logical rows (quoted newlines are kept inside a field). */
function rows(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (const ch of text.replace(/\r\n?/g, "\n")) {
    if (ch === '"') q = !q;
    if (ch === "\n" && !q) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out.filter((r) => r.trim());
}

/** "29.99 USD" / "$29.99" / "29.99" -> 29.99 */
export function parsePrice(v: string): number | null {
  const m = v.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

const ALIASES: Record<string, string> = {
  "image link": "image_link",
  "additional image link": "additional_image_link",
  "sale price": "sale_price",
  "google product category": "google_product_category",
  "product type": "product_type",
  "item group id": "item_group_id",
  "age group": "age_group",
  "identifier exists": "identifier_exists",
  "cost of goods sold": "cost_of_goods_sold",
};

const norm = (h: string) => {
  const k = h.trim().toLowerCase().replace(/^﻿/, "");
  return ALIASES[k] ?? k.replace(/\s+/g, "_");
};

export function parseFeed(text: string): FeedParseResult {
  const all = rows(text);
  const first = all[0] ?? "";
  const delimiter: "," | "\t" = first.split("\t").length > first.split(",").length ? "\t" : ",";
  const headers = splitLine(first, delimiter).map(norm);
  const products: FeedProductInput[] = [];
  const errors: FeedRowError[] = [];
  const warnings: FeedRowError[] = [];
  const seen = new Set<string>();
  const L = PRODUCT_ATTRIBUTES.limits;
  for (let r = 1; r < all.length; r++) {
    const cells = splitLine(all[r]!, delimiter);
    const get = (k: string) => {
      const i = headers.indexOf(k);
      return i >= 0 ? (cells[i] ?? "").trim() : "";
    };
    const rowNo = r + 1;
    const err = (attribute: string, message: string) => errors.push({ row: rowNo, attribute, message });
    const warn = (attribute: string, message: string) => warnings.push({ row: rowNo, attribute, message });
    const id = get("id");
    let bad = false;
    for (const req of PRODUCT_ATTRIBUTES.required) {
      if (req === "brand") continue; // brand missing is reported by Merchant Center as an item issue after processing
      if (!get(req)) {
        err(req, `Missing value [${req.replace(/_/g, " ")}]`);
        bad = true;
      }
    }
    if (id && id.length > L.id) {
      err("id", `Text too long [id]. Use ${L.id} characters or fewer.`);
      bad = true;
    }
    if (id && seen.has(id)) {
      err("id", "Duplicate item ID [id]");
      bad = true;
    }
    seen.add(id);
    const price = parsePrice(get("price"));
    if (get("price") && (price === null || price <= 0)) {
      err("price", "Invalid value [price]");
      bad = true;
    }
    const availability = get("availability").toLowerCase().replace(/\s+/g, "_");
    if (availability && !(PRODUCT_ATTRIBUTES.availability as readonly string[]).includes(availability)) {
      err("availability", "Invalid value [availability]");
      bad = true;
    }
    const condition = (get("condition") || "new").toLowerCase();
    if (!(PRODUCT_ATTRIBUTES.condition as readonly string[]).includes(condition)) {
      err("condition", "Invalid value [condition]");
      bad = true;
    }
    for (const u of ["link", "image_link"]) {
      const v = get(u);
      if (v && !/^https?:\/\//i.test(v)) {
        err(u, `Invalid URL [${u.replace(/_/g, " ")}]`);
        bad = true;
      }
    }
    if (get("title").length > L.title) warn("title", "Text too long [title]");
    if (get("description").length > L.description) warn("description", "Text too long [description]");
    if (!get("gtin") && get("identifier_exists").toLowerCase() !== "no") warn("gtin", "Missing value [gtin]");
    if (bad) continue;
    const gender = get("gender").toLowerCase();
    const ageGroup = get("age_group").toLowerCase();
    const sp = get("sale_price");
    products.push({
      offerId: id,
      title: get("title"),
      description: get("description"),
      link: get("link"),
      imageLink: get("image_link"),
      additionalImageLinks: get("additional_image_link").split(/[,|]/).map((s) => s.trim()).filter(Boolean).slice(0, L.additionalImages),
      price: price ?? 0,
      salePrice: sp ? parsePrice(sp) : null,
      availability: availability as FeedProductInput["availability"],
      condition: condition as FeedProductInput["condition"],
      brand: get("brand") || null,
      gtin: get("gtin") || null,
      mpn: get("mpn") || null,
      identifierExists: get("identifier_exists").toLowerCase() !== "no",
      googleProductCategory: get("google_product_category") || null,
      productTypes: get("product_type") ? [get("product_type")] : [],
      itemGroupId: get("item_group_id") || null,
      color: get("color") || null,
      size: get("size") || null,
      gender: (["male", "female", "unisex"].includes(gender) ? gender : null) as FeedProductInput["gender"],
      ageGroup: (["newborn", "infant", "toddler", "kids", "adult"].includes(ageGroup) ? ageGroup : null) as FeedProductInput["ageGroup"],
      customLabels: [0, 1, 2, 3, 4].map((i) => get(`custom_label_${i}`) || null) as FeedProductInput["customLabels"],
      shippingPrice: get("shipping") ? parsePrice(get("shipping")) : null,
      costOfGoodsSold: get("cost_of_goods_sold") ? parsePrice(get("cost_of_goods_sold")) : null,
      channel: "ONLINE",
    });
  }
  return { products, errors, warnings, headers, delimiter };
}

/** Sample file offered by "Download template". */
export const FEED_TEMPLATE = [
  "id,title,description,link,image_link,availability,price,brand,gtin,condition,google_product_category,product_type",
  'SKU-001,"Example product","A short, accurate description of the product.",https://www.example.com/p/sku-001,https://www.example.com/img/sku-001.jpg,in_stock,29.99 USD,Example Brand,0123456789012,new,"Home & Garden > Kitchen & Dining",Kitchen',
].join("\n");
