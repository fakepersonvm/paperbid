#!/usr/bin/env node
// Paperbid MCP server (stdio by default; --http for Streamable HTTP).
// Runs the TypeScript sources directly (Node >= 22.18 / 23.6 type stripping).
import { runMcp, parseMcpArgs } from "../src/main.ts";

try {
  await runMcp(parseMcpArgs(process.argv.slice(2)));
} catch (e) {
  process.stderr.write(`paperbid-mcp: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
}
