// POST /api/v1/workspaces/{id}/activate -> {state}
import { switchWorkspace } from "@paperbid/store";
import { json, preflight, route } from "../../../_lib/local";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, ctx) => {
  const { id } = await ctx.params;
  return json({ state: switchWorkspace(id) });
});
export const OPTIONS = preflight;
