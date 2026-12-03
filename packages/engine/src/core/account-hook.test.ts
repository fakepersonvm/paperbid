import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, createWorkspace } from "./engine.ts";
import type { SimState } from "./types.ts";

test("account.create bootstraps the Meta ad account in the same command", () => {
  let s: SimState = createWorkspace({ seed: 7 });
  const b = apply<{ id: string }>(s, { type: "brand.addFictional", payload: { templateId: "northloop" } });
  assert.ok(b.ok, JSON.stringify(b.error));
  s = b.state;
  const a = apply<{ id: string }>(s, { type: "account.create", payload: { platform: "meta", name: "Northloop", brandId: b.data!.id } });
  assert.ok(a.ok, JSON.stringify(a.error));
  const settings = a.state.meta.accounts[a.data!.id];
  assert.ok(settings, "meta account settings exist without waiting for a tick");
  assert.ok(Object.keys(a.state.meta.businesses).length > 0, "business portfolio created");
  // A Meta command that needs the business works right away (dataset creation from Events Manager).
  const biz = Object.keys(a.state.meta.businesses)[0];
  const d = apply(a.state, { type: "meta.dataset.create", payload: { businessId: biz, name: "Site", accountIds: [a.data!.id] } });
  assert.ok(d.ok, JSON.stringify(d.error));
});
