// GET    /api/v1/workspaces/{id} -> export envelope {paperbid:"workspace", exportedAt, state}
// DELETE /api/v1/workspaces/{id} -> {ok, deleted, current}
import { exportWorkspace, removeWorkspace } from "@paperbid/store";
import { json, preflight, route } from "../../_lib/local";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, ctx) => {
  const { id } = await ctx.params;
  const env = exportWorkspace({ workspaceId: id });
  return json(env, 200, { "content-disposition": `attachment; filename="${id}.paperbid.json"` });
});

export const DELETE = route<Ctx>(async (_req, ctx) => {
  const { id } = await ctx.params;
  return json({ ok: true, ...removeWorkspace(id) });
});
export const OPTIONS = preflight;
