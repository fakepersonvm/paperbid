// The per-request socket stamp: real peer and bind address, unforgeable by request headers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { channel } from "node:diagnostics_channel";
import { createServer, type IncomingMessage } from "node:http";
import { checkAccess } from "@paperbid/store";
import { installPeerStamp, PEER_HEADER, readPeerStamp } from "./peer.ts";

const noToken = { token: null, origins: [] as string[], hosts: [] as string[] };
const bag = (h: Record<string, string | string[] | undefined>) => ({ get: (k: string) => {
  const v = h[k.toLowerCase()];
  return Array.isArray(v) ? v.join(", ") : (v ?? null);
} });

test("peer stamp: a real request carries its socket peer and bind address; a forged stamp is replaced", async () => {
  installPeerStamp();
  const seen: Array<ReturnType<typeof readPeerStamp>> = [];
  const server = createServer((req, res) => {
    seen.push(readPeerStamp(bag(req.headers)));
    res.end("ok");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const port = (server.address() as { port: number }).port;
    await (await fetch(`http://127.0.0.1:${port}/`, { headers: { [PEER_HEADER]: "forged;127.0.0.1;127.0.0.1", "x-forwarded-for": "127.0.0.1" } })).text();
    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.bindAddress, "127.0.0.1");
    assert.equal(seen[0]?.remoteAddress, "127.0.0.1");
  } finally {
    server.close();
  }
});

test("peer stamp: a header without the process nonce is ignored", () => {
  installPeerStamp();
  assert.equal(readPeerStamp(bag({ [PEER_HEADER]: "guess;127.0.0.1;127.0.0.1" })), null);
  assert.equal(readPeerStamp(bag({})), null);
});

test("spoofed headers can't get a LAN client in: the stamped socket decides", () => {
  installPeerStamp();
  // A LAN client reaching a server bound to all interfaces, forging every loopback hint it can.
  const req = { headers: { host: "localhost:3000", "x-forwarded-for": "127.0.0.1", "x-real-ip": "127.0.0.1", forwarded: "for=127.0.0.1", [PEER_HEADER]: "x;127.0.0.1;127.0.0.1" } } as unknown as IncomingMessage;
  channel("http.server.request.start").publish({ request: req, socket: { remoteAddress: "192.168.1.30" }, server: { address: () => ({ address: "0.0.0.0", port: 3000, family: "IPv4" }) } });
  const stamp = readPeerStamp(bag(req.headers));
  assert.deepEqual(stamp, { remoteAddress: "192.168.1.30", bindAddress: "0.0.0.0" });
  const r = checkAccess(bag(req.headers), noToken, { ...stamp! });
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.error.code, "unsafe_bind", "bound to 0.0.0.0 without a token: refuse to serve");
  const loopbackBind = checkAccess(bag(req.headers), noToken, { remoteAddress: "192.168.1.30", bindAddress: "127.0.0.1" });
  assert.equal(!loopbackBind.ok && loopbackBind.error.code, "forbidden_host", "non-loopback peer refused whatever the headers say");
});
