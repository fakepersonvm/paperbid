// Curated platform tools (api-compat team), spread into CURATED_TOOLS in ../curated.ts.
import type { ToolDef } from "../types.ts";
import { googleTools } from "./google.ts";
import { metaTools } from "./meta.ts";

export function platformTools(): ToolDef[] {
  return [...metaTools(), ...googleTools()];
}
