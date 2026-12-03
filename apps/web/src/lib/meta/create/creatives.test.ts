// OWNER: meta ui-create. The Create ad creative dialog's payload against the real engine.
// Run: node --test apps/web/src/lib/meta/create/creatives.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace, query, type SimState } from "@paperbid/engine";
import { creativeDraftErrors, creativePayload, creativeSummary, emptyCreativeDraft } from "./creatives.ts";

function setup() {
  let s: SimState = createWorkspace({ seed: 3 });
  const run = (type: string, payload: unknown) => {
    const r = apply<Record<string, unknown>>(s, { type, payload, actor: "user" });
    if (r.ok) s = r.state;
    return r;
  };
  const b = run("brand.addFictional", { templateId: "northloop" });
  const a = run("account.create", { platform: "meta", name: "Northloop US", brandId: b.data!.id });
  s = advance(s, 1);
  const accountId = a.data!.id as string;
  const up = run("meta.media.uploadImage", { accountId, name: "Jacket", src: "/brands/northloop/1.jpg", width: 1080, height: 1080, bytes: 120_000 });
  assert.ok(up.ok, up.error?.message);
  return { get s() { return s; }, run, accountId, hash: (up.data as { hash: string }).hash };
}

test("Create ad creative dialog: inline errors until Page, media and a valid URL are set", () => {
  const d = emptyCreativeDraft(null, null);
  assert.deepEqual(Object.keys(creativeDraftErrors(d)).sort(), ["media", "pageId", "url"]);
  assert.match(creativeDraftErrors({ ...d, url: "northloop" }).url!, /valid URL/);
  assert.deepEqual(creativeDraftErrors({ ...d, pageId: "p", media: { kind: "image", id: "h" }, url: "https://northloop.example" }), {});
});

test("Create ad creative dialog payload creates a reusable creative that a new ad can use (creativeId)", () => {
  const w = setup();
  const settings = w.s.meta.accounts[w.accountId]!;
  const draft = { ...emptyCreativeDraft(settings.defaultPageId, settings.defaultInstagramAccountId), name: "Winter jackets", media: { kind: "image" as const, id: w.hash }, primaryText: "Warm jackets for cold mornings.", headline: "Shop outerwear", callToAction: "SHOP_NOW" as const, url: "https://northloop.example/outerwear" };
  const r = w.run("meta.creative.create", creativePayload(w.accountId, draft));
  assert.ok(r.ok, r.error?.message);
  const id = (r.data as { id: string }).id;
  const list = query<{ total: number; creatives: { id: string; name: string; inUse: boolean; spec: { format: string; headlines: string[]; primaryTexts: string[] } }[] }>(w.s, "meta.creatives.list", { accountId: w.accountId });
  const c = list.creatives.find((x) => x.id === id)!;
  assert.equal(c.name, "Winter jackets");
  assert.equal(c.inUse, false);
  assert.equal(creativeSummary(c.spec, () => "Single image or video"), "Single image or video · Shop outerwear");

  // Use it from an ad (the ad form's "Use saved ad creative" sends meta.ad.update {changes: {creativeId}}).
  const tree = w.run("meta.campaign.createWithChildren", {
    accountId: w.accountId,
    asDraft: true,
    campaign: { name: "Traffic", objective: "OUTCOME_TRAFFIC", buyingType: "AUCTION", specialAdCategories: [], status: "ACTIVE" },
    adSet: { name: "Ad set", budget: { type: "DAILY", amount: 20 } },
    ad: { name: "Ad" },
  });
  assert.ok(tree.ok, tree.error?.message);
  const adId = (tree.data as { adId: string }).adId;
  const u = w.run("meta.ad.update", { adId, changes: { creativeId: id }, asDraft: true });
  assert.ok(u.ok, u.error?.message);
  const ad = w.s.meta.ads[adId]!;
  const creative = { ...ad.creative, ...(ad.draft?.changes.creative ?? {}) };
  assert.equal(creative.headlines[0], "Shop outerwear");
  assert.equal(creative.media[0]!.id, w.hash);
});

test("Create ad creative: the engine's Graph-style error for media outside the library maps to the media field", () => {
  const w = setup();
  const settings = w.s.meta.accounts[w.accountId]!;
  const r = w.run("meta.creative.create", creativePayload(w.accountId, { ...emptyCreativeDraft(settings.defaultPageId, null), media: { kind: "image", id: "f".repeat(32) }, url: "https://northloop.example" }));
  assert.equal(r.ok, false);
  assert.equal(r.error?.field, "creative.media.0");
  assert.match(r.error!.message, /image_hash/);
});
