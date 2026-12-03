// OWNER: meta commands team. Test helpers (imported only by *.test.ts files).
import assert from "node:assert/strict";
import { createWorkspace, apply, query } from "../../core/engine.ts";
import { createRng } from "../../core/rng.ts";
import type { Actor, CommandResult, Ctx, SimState } from "../../core/types.ts";

export interface World {
  s: SimState;
  accountId: string;
  businessId: string;
  pageId: string;
  run<T = Record<string, unknown>>(type: string, payload?: unknown, actor?: Actor): CommandResult<T>;
  ok<T = Record<string, unknown>>(type: string, payload?: unknown, actor?: Actor): T;
  bad(type: string, payload?: unknown, actor?: Actor): NonNullable<CommandResult["error"]>;
  q<T = unknown>(name: string, params?: unknown): T;
  image(name?: string, w?: number, h?: number): string;
}

export function world(templateId = "northloop", seed = 11): World {
  const w = { s: createWorkspace({ seed }) } as World;
  w.s.settings.chaosLevel = 0;
  w.run = <T,>(type: string, payload?: unknown, actor: Actor = "user") => {
    const r = apply<T>(w.s, { type, payload, actor });
    w.s = r.state;
    return r;
  };
  w.ok = <T,>(type: string, payload?: unknown, actor: Actor = "user") => {
    const r = w.run<T>(type, payload, actor);
    assert.ok(r.ok, `${type} failed: ${JSON.stringify(r.error)}`);
    return r.data as T;
  };
  w.bad = (type, payload, actor = "user") => {
    const r = w.run(type, payload, actor);
    assert.ok(!r.ok, `${type} should have failed`);
    return r.error!;
  };
  w.q = <T,>(name: string, params?: unknown) => query<T>(w.s, name, params);
  w.ok("brand.addFictional", { templateId });
  const brandId = Object.keys(w.s.brands)[0]!;
  w.accountId = w.ok<{ id: string }>("account.create", { platform: "meta", name: "Test account", brandId }).id;
  w.ok("meta.adAccount.updateSettings", { accountId: w.accountId });
  const settings = w.s.meta.accounts[w.accountId]!;
  w.businessId = settings.businessId;
  w.pageId = settings.defaultPageId!;
  let n = 0;
  w.image = (name = `img${++n}`, width = 1080, height = 1080) => w.ok<{ hash: string }>("meta.media.uploadImage", { accountId: w.accountId, name, src: "/brands/test/hero.svg", width, height, bytes: 40_000 }).hash;
  return w;
}

/** Create a website dataset with pixel + CAPI connected to the account (default dataset). */
export function withDataset(w: World): string {
  const { id } = w.ok<{ id: string }>("meta.dataset.create", { businessId: w.businessId, name: "Main dataset", websiteUrl: "https://shop.example.com", accountIds: [w.accountId] });
  w.ok("meta.dataset.setupConnection", { datasetId: id, method: "pixel" });
  w.ok("meta.dataset.setupConnection", { datasetId: id, method: "conversions_api" });
  w.ok("meta.dataset.setTrackedEvents", { datasetId: id, events: [{ eventName: "Purchase", browser: true, server: true, deduplication: true, matchKeys: ["em", "fbp"] }] });
  return id;
}

/** A complete published Traffic campaign (campaign, ad set, ad) created by an API actor. */
export function liveTraffic(w: World, opts: { budget?: number; text?: string } = {}) {
  const img = w.image();
  return w.ok<{ campaignId: string; adSetId: string; adId: string }>(
    "meta.campaign.createWithChildren",
    {
      accountId: w.accountId,
      campaign: { objective: "OUTCOME_TRAFFIC", name: "Traffic test" },
      adSet: { name: "US broad", budget: { type: "DAILY", amount: opts.budget ?? 50 } },
      ad: { name: "Ad 1", creative: { media: [{ kind: "image", id: img }], primaryTexts: [opts.text ?? "Warm, packable jackets for every trail."], headlines: ["Shop the collection"], destination: { url: "https://northloop.example.com/jackets" } } },
    },
    "api",
  );
}

export function testCtx(state: SimState): Ctx {
  return {
    now: state.now,
    rng: createRng(1),
    actor: "system",
    nextId(key) {
      const n = (state.counters[key] ?? 0) + 1;
      state.counters[key] = n;
      return n;
    },
    notify() {},
    ref() {},
  };
}
