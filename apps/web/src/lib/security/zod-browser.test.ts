// The browser zod stand-in (next.config.ts resolveAlias) turns on jitless mode, so zod never probes eval
// with Function("") under the page CSP, and parsing behaves the same.
import { test } from "node:test";
import assert from "node:assert/strict";

test("zod-browser enables jitless before any schema is built and parses like zod", async () => {
  const shim = await import("./zod-browser.ts");
  assert.equal(shim.config().jitless, true);
  const { z } = shim;
  const s = z.object({ id: z.string(), budget: z.number().min(1) });
  assert.deepEqual(s.parse({ id: "c1", budget: 5, extra: 1 }), { id: "c1", budget: 5 });
  assert.equal(s.safeParse({ id: "c1", budget: 0 }).success, false);
  assert.equal(shim.default, z);
});
