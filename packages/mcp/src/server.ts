// The Paperbid MCP server: core + curated tools over the shared local store.

import { createMcpServer, type McpServer } from "./protocol.ts";
import { getTools, modeFromEnv, type ToolMode } from "./tools/registry.ts";
import type { ToolContext } from "./tools/types.ts";

export const SERVER_NAME = "paperbid";
export const SERVER_VERSION = "0.1.0";

export const INSTRUCTIONS = `Paperbid is a free paper-trading simulator for paid media: simulated Meta Ads and Google Ads accounts funded with paper money (no real spend, not affiliated with Meta or Google). It shares one workspace with the Paperbid web app, REST API and CLI on this machine.

Typical loop:
1. workspace_summary: clock, ad accounts, balances, unread notifications.
2. catalog {search}: find the command or query you need; catalog {name} for its exact input schema.
3. run_command / run_batch: build and edit campaigns. Errors read like the real platform's (Meta "(#100) ..." / Google Ads "BUDGET_ERROR ..."), with the field at fault; fix the payload and retry. Unknown payload fields are rejected. An error with transient:true is a simulated platform hiccup: retry the same command unchanged after error.retryAfterSeconds.
4. advance_time {duration:"1d"}: nothing delivers until the clock moves. Learning phases, pacing, billing and reporting delay all run hour by hour.
5. run_query: reporting and diagnostics. Today's numbers are incomplete, like on the real platforms.
Treat it as a real ad account: explain changes to the learner and prefer gradual budget changes.`;

export interface PaperbidMcpOptions {
  transport: ToolContext["transport"];
  mode?: ToolMode;
}

export function createPaperbidMcpServer(opts: PaperbidMcpOptions): McpServer {
  return createMcpServer({
    info: { name: SERVER_NAME, title: "Paperbid (simulated Meta Ads + Google Ads)", version: SERVER_VERSION },
    instructions: INSTRUCTIONS,
    tools: getTools(opts.mode ?? modeFromEnv()),
    context: { transport: opts.transport, allowFileAccess: opts.transport === "stdio" },
  });
}
