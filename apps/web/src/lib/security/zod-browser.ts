// Browser-only stand-in for `zod` (aliased in next.config.ts, turbopack.resolveAlias with the browser
// condition). Zod 4 probes for eval with `Function("")` the first time a z.object schema is built, so it can
// JIT-compile object parsers. The page CSP (src/proxy.ts) has no 'unsafe-eval', so that probe is blocked:
// zod falls back to its normal parser, but the browser still reports a script-src CSP violation on every
// page load. Turning on zod's jitless mode before any schema is built skips the probe. Results are the same
// (jitless only changes how object parsing is executed, not what it accepts), so the engine stays
// deterministic. Server and Node code (route handlers, CLI, MCP) keep importing zod directly.
import { config } from "zod/v4";

config({ jitless: true });

export * from "zod/v4";
export { default } from "zod/v4";
