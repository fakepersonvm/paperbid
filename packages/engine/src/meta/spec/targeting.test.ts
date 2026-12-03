import { test } from "node:test";
import assert from "node:assert/strict";
import { FICTIONAL_BRANDS, asFullBrand } from "../../market/index.ts";
import { DETAILED_TARGETING_OPTIONS, findDetailedTargetingOption } from "./targeting.ts";

test("every bundled brand's Meta interests and behaviors are valid detailed targeting", () => {
  for (const b of FICTIONAL_BRANDS) {
    const f = asFullBrand(b);
    for (const i of [...f.meta.interests, ...(f.meta.behaviors ?? [])]) {
      const o = findDetailedTargetingOption(i.id);
      assert.ok(o, `${b.id}: ${i.name} (${i.id})`);
      assert.equal(o.name.toLowerCase(), i.name.toLowerCase());
    }
  }
  assert.equal(new Set(DETAILED_TARGETING_OPTIONS.map((o) => o.id)).size, DETAILED_TARGETING_OPTIONS.length, "ids are unique");
});
