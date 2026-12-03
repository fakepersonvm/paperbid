// stdio transport: newline-delimited JSON-RPC on stdin/stdout. Nothing but protocol messages
// may go to stdout, so console.log/info/debug are redirected to stderr while serving.
// Requests are processed one at a time in arrival order (store ops are synchronous anyway).

import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { batchRefusal, ERR, rpcError, type McpServer } from "./protocol.ts";

export interface StdioOptions {
  input?: Readable;
  output?: Writable;
  /** Redirect console.log & co to stderr (default true). */
  guardStdout?: boolean;
}

export function serveStdio(server: McpServer, opts: StdioOptions = {}): Promise<void> {
  const input = opts.input ?? process.stdin;
  const output = opts.output ?? process.stdout;
  if (opts.guardStdout ?? true) {
    const toErr = (...a: unknown[]) => process.stderr.write(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ") + "\n");
    console.log = toErr;
    console.info = toErr;
    console.debug = toErr;
  }
  const rl = createInterface({ input, crlfDelay: Infinity });
  const write = (msg: unknown) => output.write(JSON.stringify(msg) + "\n");
  // One stdio connection is one session: remember the version `initialize` negotiated, so
  // batches can be refused for versions that removed batching (2025-06-18 and later).
  let negotiated: string | null = null;
  const handle = async (m: unknown) => {
    const r = await server.handle(m);
    const v = (r.response?.result as { protocolVersion?: unknown } | undefined)?.protocolVersion;
    if ((m as { method?: unknown })?.method === "initialize" && typeof v === "string") negotiated = v;
    return r;
  };
  let chain = Promise.resolve();
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    chain = chain.then(async () => {
      let msg: unknown;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        write(rpcError(null, ERR.PARSE, "Parse error"));
        return;
      }
      // Legacy (2025-03-26) JSON-RPC batches.
      if (Array.isArray(msg)) {
        const refusal = batchRefusal(msg, negotiated);
        if (refusal) {
          write(rpcError(null, ERR.INVALID_REQUEST, refusal));
          return;
        }
        const out = [];
        for (const m of msg) {
          const r = await handle(m);
          if (r.response) out.push(r.response);
        }
        if (out.length) write(out);
        return;
      }
      const r = await handle(msg);
      if (r.response) write(r.response);
    });
  });
  return new Promise((resolve) => rl.on("close", () => void chain.then(() => resolve())));
}
