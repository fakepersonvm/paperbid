// EXTENSION POINT for curated, platform-specific MCP tools (shared file: append, don't rewrite).
//
// The core tools (tools/core.ts) are generic: run_command / run_query over the engine catalog.
// Platform teams can add friendlier tools that wrap one or more engine commands/queries, e.g.
//   meta_create_campaign, meta_insights_report, google_add_keywords, google_search_terms.
//
// How to add a set:
//   1. Create packages/mcp/src/tools/<platform>.ts exporting `export const metaTools: ToolDef[]`.
//      Build each with defineTool({ name, description, schema: z.object(...), handler }) and use
//      the @paperbid/store ops (runCommand(cmd, {actor: "mcp"}), runQuery, advanceTime).
//   2. Import it below and spread it into CURATED_TOOLS.
//   3. Names must match /^[A-Za-z0-9_-]{1,64}$/, be prefixed with the platform (meta_, google_)
//      and not collide with core tools; registry.test.ts checks this.
// Every curated tool must still go through engine commands so the activity log, chaos and
// determinism rules apply exactly as in the UI.

import type { ToolDef } from "./types.ts";
// api-compat: Meta Ads / Google Ads API-style tools (meta_get_insights, google_search, ...).
import { platformTools } from "./platform/index.ts";

export const CURATED_TOOLS: ToolDef[] = [
  // ...metaTools,
  // ...googleTools,
  ...platformTools(),
];
