// Socket facts for route handlers. OWNER: api team.
//
// Next route handlers get a Fetch Request with no socket, and `next start` only fills in
// X-Forwarded-For from the socket when the client didn't send one, so a header alone can't tell
// a LAN client from this machine. Node publishes every incoming request on the
// `http.server.request.start` diagnostics channel, with its socket and server, synchronously before
// the server's "request" handler (Next) sees it. installPeerStamp() subscribes once per process and
// writes the real peer and bind address into a request header, signed with a random per-process
// nonce. Any copy of that header the client sent is deleted first, and a value without the nonce is
// ignored, so the stamp can't be forged. instrumentation.ts installs it at server start; route()
// also installs it lazily, in which case only the very first request goes unstamped and falls back
// to the header-only checks.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { subscribe } from "node:diagnostics_channel";
import type { IncomingMessage, Server } from "node:http";
import type { Socket } from "node:net";

export const PEER_HEADER = "x-paperbid-peer";

interface StampState {
  nonce: string;
}

const KEY = Symbol.for("paperbid.peerStamp");
const g = globalThis as unknown as { [KEY]?: StampState };

/** Subscribe to the HTTP server diagnostics channel (idempotent per process). */
export function installPeerStamp(): void {
  if (g[KEY]) return;
  const state: StampState = { nonce: randomBytes(18).toString("base64url") };
  g[KEY] = state;
  subscribe("http.server.request.start", (message) => {
    const { request, socket, server } = message as { request: IncomingMessage; socket?: Socket; server?: Server };
    if (!request?.headers) return;
    delete request.headers[PEER_HEADER];
    const addr = server?.address();
    const bind = addr && typeof addr === "object" ? addr.address : "";
    request.headers[PEER_HEADER] = `${state.nonce};${encodeURIComponent(socket?.remoteAddress ?? "")};${encodeURIComponent(bind)}`;
  });
}

export interface PeerInfo {
  /** Socket peer address ("127.0.0.1", "::1", "192.168.1.30"). */
  remoteAddress: string | null;
  /** Address the server socket listens on ("127.0.0.1", "0.0.0.0", "::"). */
  bindAddress: string | null;
}

/** The stamped socket facts for this request, or null when the stamp is missing or forged. */
export function readPeerStamp(headers: { get(name: string): string | null }): PeerInfo | null {
  const state = g[KEY];
  const raw = headers.get(PEER_HEADER);
  if (!state || !raw) return null;
  const [nonce, remote, bind] = raw.split(";");
  if (nonce === undefined || remote === undefined || bind === undefined) return null;
  const a = Buffer.from(nonce);
  const b = Buffer.from(state.nonce);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return { remoteAddress: decodeURIComponent(remote) || null, bindAddress: decodeURIComponent(bind) || null };
  } catch {
    return null;
  }
}
