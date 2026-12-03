import { test } from "node:test";
import assert from "node:assert/strict";
import { linkedMerchant, world } from "./test-helpers.ts";
import { parseDelimited, parsePrice } from "./merchant.ts";

const product = (offerId: string, extra: Record<string, unknown> = {}) => ({
  offerId,
  title: `Trail Runner ${offerId}`,
  description: "Lightweight trail running shoe.",
  link: `https://northloop.example/p/${offerId}`,
  imageLink: `https://northloop.example/i/${offerId}.jpg`,
  price: 120,
  brand: "Northloop",
  gtin: "00012345600012",
  googleProductCategory: "Sporting Goods > Athletics",
  ...extra,
});

test("merchant account: issues until website verified and business info set; link request + accept", () => {
  const w = world();
  const r = w.ok<{ merchantId: string; accountIssues: string[] }>("google.merchant.account.create", { name: "Northloop", businessName: "Northloop", website: "https://northloop.example" });
  assert.ok(r.accountIssues.includes("Verify and claim your website"));
  assert.ok(/^\d{10}$/.test(r.merchantId));
  w.ok("google.merchant.website.verifyAndClaim", { merchantId: r.merchantId });
  const after = w.ok<{ accountIssues: string[] }>("google.merchant.businessInfo.update", { merchantId: r.merchantId, shippingConfigured: true, returnPolicyConfigured: true, phoneVerified: true });
  assert.deepEqual(after.accountIssues, []);
  assert.match(w.err("google.merchant.link.accept", { customerId: w.cid, merchantId: r.merchantId }).message, /no pending link request/);
  w.ok("google.merchant.link.request", { merchantId: r.merchantId, customerId: w.cid });
  assert.match(w.err("google.merchant.link.request", { merchantId: r.merchantId, customerId: w.cid }).message, /already pending/);
  w.ok("google.merchant.link.accept", { customerId: w.cid, merchantId: r.merchantId });
  assert.deepEqual(w.s.google.customers[w.cid]!.links.merchantCenterIds, [r.merchantId]);
  assert.equal(w.q<Array<{ linkStatus: string }>>("google.merchant.accounts.list", { customerId: w.cid })[0]!.linkStatus, "LINKED");
  w.ok("google.merchant.link.remove", { customerId: w.cid, merchantId: r.merchantId });
  assert.deepEqual(w.s.google.customers[w.cid]!.links.merchantCenterIds, []);
  assert.equal(w.err("google.merchant.account.create", { name: "x", businessName: "x", website: "nope" }).platformCode, "URL_FIELD_ERROR.MISSING_PROTOCOL");
});

test("product insert: validation, duplicates, pre-computed issues, processing status", () => {
  const w = world();
  const { merchantId, dataSourceId } = linkedMerchant(w);
  assert.equal(w.err("google.merchant.product.insert", { merchantId, dataSourceId, products: [product("A1", { price: 0 })] }).message, "Invalid value [price]");
  assert.equal(w.err("google.merchant.product.insert", { merchantId, dataSourceId, products: [product("")] }).message, "Missing value [id]");
  assert.equal(w.err("google.merchant.product.insert", { merchantId, dataSourceId, products: [product("A1", { link: "northloop.example" })] }).field, "products.0.link");
  const r = w.ok<{ keys: string[]; issues: Array<{ issues: string[] }> }>("google.merchant.product.insert", {
    merchantId,
    dataSourceId,
    products: [product("A1"), product("A2", { gtin: null }), product("A3", { gtin: "12345678901" }), product("A4", { image: { width: 80, height: 80 } }), product("A5", { title: "Replica designer trail shoe" })],
  });
  assert.equal(r.keys[0], `${merchantId}:US:A1`);
  const p1 = w.s.google.merchant.products[r.keys[0]!]!;
  assert.deepEqual(p1.status, { shoppingAds: "PROCESSING", freeListings: "PROCESSING" });
  assert.ok(p1.issues.some((i) => i.code === "missing_shipping"), "account has no shipping settings yet");
  assert.ok(r.issues[1]!.issues.includes("Missing value [gtin]"));
  assert.ok(r.issues[2]!.issues.includes("Incorrect value [gtin]"));
  assert.ok(r.issues[3]!.issues.includes("Image too small [image link]"));
  assert.ok(r.issues[4]!.issues.includes("Counterfeit goods"));
  assert.equal(w.err("google.merchant.product.insert", { merchantId, dataSourceId, products: [product("A1")] }).platformCode, "MERCHANT_CENTER.DUPLICATE_OFFER_ID");
  w.ok("google.merchant.businessInfo.update", { merchantId, shippingConfigured: true });
  assert.ok(!w.s.google.merchant.products[r.keys[0]!]!.issues.some((i) => i.code === "missing_shipping"));
  const upd = w.ok<{ issues: string[] }>("google.merchant.product.update", { key: r.keys[1], changes: { gtin: "00012345600029" } });
  assert.ok(!upd.issues.includes("Missing value [gtin]"));
  assert.equal(w.s.google.merchant.products[r.keys[1]!]!.title, "Trail Runner A2", "partial update keeps other attributes");
  w.ok("google.merchant.product.delete", { keys: [r.keys[4]] });
  const list = w.q<{ total: number; issueGroups: Array<{ code: string; count: number }> }>("google.merchant.products.list", { merchantId, needsAttention: true });
  assert.ok(list.total >= 2);
  assert.ok(list.issueGroups.some((g) => g.code === "invalid_gtin"));
});

test("CSV / TSV feed upload with quoted fields, prices with currency, row errors and supplemental feeds", () => {
  assert.equal(parsePrice("29.99 USD"), 29.99);
  assert.equal(parsePrice("$10"), 10);
  assert.equal(parsePrice("ten dollars"), null);
  assert.deepEqual(parseDelimited('a,b\n"x, y","say ""hi"""\n'), [["a", "b"], ["x, y", 'say "hi"']]);
  const w = world();
  const { merchantId, dataSourceId } = linkedMerchant(w);
  const csv = [
    "id,title,description,link,image link,price,sale_price,availability,brand,gtin,condition,google_product_category,image_width,image_height,shipping,custom_label_0,color",
    'NL-1,"Trail Runner, Men\'s",Grippy outsole,https://northloop.example/p/1,https://northloop.example/i/1.jpg,129.00 USD,99.00 USD,in stock,Northloop,00012345600012,new,Apparel & Accessories > Shoes,1000,1000,US:::5.99 USD,bestseller,',
    "NL-2,Road Runner,Smooth ride,https://northloop.example/p/2,https://northloop.example/i/2.jpg,free,,in_stock,Northloop,,new,Sporting Goods,,,,",
    ",No id,desc,https://northloop.example/p/3,https://northloop.example/i/3.jpg,10 USD,,in_stock,Northloop,,new,,,,,",
    "NL-4,Sock Pack,Wool socks,https://northloop.example/p/4,https://northloop.example/i/4.jpg,19.5,,out of stock,Northloop,00012345600029,new,Apparel & Accessories > Clothing,90,90,,,",
    "NL-1,Dup,desc,https://x.example,https://x.example/i.jpg,1 USD,,in_stock,N,,new,,,,,",
  ].join("\n");
  const r = w.ok<{ rows: number; inserted: number; errors: Array<{ row: number; message: string }>; warnings: string[]; itemsTotal: number }>("google.merchant.dataSource.uploadFile", { dataSourceId, fileName: "feed.csv", content: csv });
  assert.equal(r.rows, 5);
  assert.equal(r.inserted, 2);
  assert.deepEqual(r.errors.map((e) => e.row), [3, 4, 6]);
  assert.match(r.errors[0]!.message, /Invalid value \[price\]/);
  assert.equal(r.errors[1]!.message, "Missing value [id]");
  const p1 = w.s.google.merchant.products[`${merchantId}:US:NL-1`]!;
  assert.equal(p1.title, "Trail Runner, Men's");
  assert.equal(p1.price, 129);
  assert.equal(p1.salePrice, 99);
  assert.equal(p1.shippingPrice, 5.99);
  assert.equal(p1.customLabels[0], "bestseller");
  assert.ok(p1.issues.some((i) => i.code === "missing_apparel_attributes"));
  const p4 = w.s.google.merchant.products[`${merchantId}:US:NL-4`]!;
  assert.equal(p4.availability, "out_of_stock");
  assert.ok(p4.issues.some((i) => i.code === "image_too_small"), "apparel needs 250x250");
  // TSV, re-upload updates.
  const tsv = "id\ttitle\tprice\tdescription\tlink\timage_link\tbrand\tcondition\tavailability\nNL-1\tTrail Runner v2\t139 USD\tNew\thttps://northloop.example/p/1\thttps://northloop.example/i/1.jpg\tNorthloop\tnew\tin_stock";
  const r2 = w.ok<{ updated: number }>("google.merchant.dataSource.uploadFile", { dataSourceId, content: tsv });
  assert.equal(r2.updated, 1);
  assert.equal(w.s.google.merchant.products[`${merchantId}:US:NL-1`]!.title, "Trail Runner v2");
  assert.match(w.err("google.merchant.dataSource.uploadFile", { dataSourceId, content: "title,price\nA,1" }).message, /'id' column/);
  const supp = w.ok<{ dataSourceId: string }>("google.merchant.dataSource.create", { merchantId, name: "Labels", type: "SUPPLEMENTAL" });
  const s = w.ok<{ updated: number; errors: unknown[] }>("google.merchant.dataSource.uploadFile", { dataSourceId: supp.dataSourceId, content: "id,custom_label_1\nNL-1,winter\nNOPE,x" });
  assert.equal(s.updated, 1);
  assert.equal(s.errors.length, 1);
  assert.equal(w.s.google.merchant.products[`${merchantId}:US:NL-1`]!.customLabels[1], "winter");
  const api = w.ok<{ dataSourceId: string }>("google.merchant.dataSource.create", { merchantId, name: "API", input: "API" });
  assert.match(w.err("google.merchant.dataSource.uploadFile", { dataSourceId: api.dataSourceId, content: "id\nx" }).message, /doesn't use files/);
});

test("import from brand catalog, fetch now, diagnostics, delete data source", () => {
  const w = world();
  const { merchantId, dataSourceId } = linkedMerchant(w);
  const r = w.ok<{ imported: number }>("google.merchant.product.importFromBrand", { merchantId, dataSourceId });
  assert.ok(r.imported > 0);
  const f = w.ok<{ itemsProcessed: number }>("google.merchant.dataSource.fetchNow", { dataSourceId });
  assert.equal(f.itemsProcessed, r.imported);
  const d = w.q<{ shoppingAds: Record<string, number>; itemIssues: Array<{ code: string }>; accountIssues: unknown[] }>("google.merchant.diagnostics", { merchantId });
  assert.equal(d.shoppingAds.PROCESSING, r.imported);
  assert.ok(d.accountIssues.length > 0);
  const del = w.ok<{ productsRemoved: number }>("google.merchant.dataSource.remove", { dataSourceId });
  assert.equal(del.productsRemoved, r.imported);
  const b = world({ template: "remitrove" });
  const m2 = linkedMerchant(b);
  b.s.brands.remitrove!.catalog = [];
  assert.match(b.err("google.merchant.product.importFromBrand", m2).message, /nothing to import/);
});

test("account review requests: only when suspended, cooldown after rejection", () => {
  const w = world();
  const { merchantId } = linkedMerchant(w);
  assert.match(w.err("google.merchant.requestReview", { merchantId }).message, /doesn't have issues/);
  const acct = w.s.google.merchant.accounts[merchantId]!;
  acct.status = "SUSPENDED";
  const r = w.ok<{ status: string; resolvesAt: string }>("google.merchant.requestReview", { merchantId });
  assert.equal(r.status, "IN_PROGRESS");
  assert.equal(w.s.google.merchant.accounts[merchantId]!.reviewRequest!.outcome, "REJECTED", "issues not fixed");
  assert.match(w.err("google.merchant.requestReview", { merchantId }).message, /already in progress/);
  const a2 = w.s.google.merchant.accounts[merchantId]!;
  a2.status = "SUSPENDED";
  a2.reviewRequest = { ...a2.reviewRequest!, status: "REJECTED", resolvesAt: w.s.now };
  assert.equal(w.err("google.merchant.requestReview", { merchantId }).platformCode, "MERCHANT_CENTER.REVIEW_COOLDOWN");
});
