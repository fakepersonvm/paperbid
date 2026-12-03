import { test } from "node:test";
import assert from "node:assert/strict";
import { compatAuth, csvSafeRows, readParams } from "./compat.ts";

const withToken = async (token: string | undefined, fn: () => void | Promise<void>) => {
  const prev = process.env.PAPERBID_API_TOKEN;
  if (token === undefined) delete process.env.PAPERBID_API_TOKEN;
  else process.env.PAPERBID_API_TOKEN = token;
  try {
    await fn();
  } finally {
    if (prev === undefined) delete process.env.PAPERBID_API_TOKEN;
    else process.env.PAPERBID_API_TOKEN = prev;
  }
};

test("compatAuth: a forged Sec-Fetch-Site header is not a credential", async () => {
  await withToken("s3cret", () => {
    const forged = new Request("http://localhost:4100/api/compat/meta/me", { headers: { "sec-fetch-site": "same-origin" } });
    assert.equal(compatAuth(forged), "missing");
    assert.equal(compatAuth(new Request("http://localhost/x", { headers: { authorization: "Bearer s3cret" } })), null);
    assert.equal(compatAuth(new Request("http://localhost/x"), "s3cret"), null, "Graph access_token");
    assert.equal(compatAuth(new Request("http://localhost/x", { headers: { authorization: "Bearer nope" } })), "invalid");
  });
  await withToken(undefined, () => assert.equal(compatAuth(new Request("http://localhost/x")), null));
});

test("readParams never copies prototype keys", async () => {
  const q = await readParams(new Request("http://localhost/x?__proto__=a&constructor=b&name=ok"));
  assert.deepEqual(Object.keys(q), ["name"]);
  const body = await readParams(
    new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: '{"__proto__":{"polluted":1},"status":"PAUSED"}' }),
  );
  assert.equal(Object.getPrototypeOf(body), Object.prototype);
  assert.equal((body as Record<string, unknown>).polluted, undefined);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(body.status, "PAUSED");
});

test("readParams enforces the 8 MB limit on streamed bodies", async () => {
  const chunk = new Uint8Array(1024 * 1024).fill(97);
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < 9; i++) c.enqueue(chunk);
      c.close();
    },
  });
  const req = new Request("http://localhost/x", { method: "POST", body: stream, headers: { "content-type": "application/x-www-form-urlencoded" }, duplex: "half" } as RequestInit);
  await assert.rejects(readParams(req), (e: unknown) => (e as { status?: number }).status === 413);
});

test("csvSafeRows neutralizes spreadsheet formulas in text cells only", () => {
  const rows = csvSafeRows([
    { campaign_name: "=HYPERLINK(\"http://evil\",\"x\")", spend: 12.5, delta: "-12.5", note: "@SUM(A1)", ok: "Spring sale", tab: "\tcmd" },
  ]);
  assert.equal(rows[0].campaign_name, "'=HYPERLINK(\"http://evil\",\"x\")");
  assert.equal(rows[0].spend, 12.5);
  assert.equal(rows[0].delta, "-12.5", "numeric strings stay raw");
  assert.equal(rows[0].note, "'@SUM(A1)");
  assert.equal(rows[0].ok, "Spring sale");
  assert.equal(rows[0].tab, "'\tcmd");
});
