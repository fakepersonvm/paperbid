// POST /api/v1/commands/{type} with the payload as the body: one OpenAPI operation per command
// (what Composio custom tools / OpenAPI clients import). Rejections use the error envelope with
// a platform-shaped message and status (400 invalid_parameter, 404 not_found, 422 rejected,
// 503 transient + Retry-After). ?includeState=true adds the full state.
import { describeCatalogEntry, runCommand, statusForError, suggestNames, withLockAsync } from "@paperbid/store";
import { apiError, flag, json, preflight, readJson, route, workspaceOf } from "../../_lib/local";

export const POST = route<{ params: Promise<{ type: string }> }>(async (req, ctx) => {
  const { type } = await ctx.params;
  const entry = describeCatalogEntry(type);
  if (!entry || entry.kind !== "command") {
    const sug = suggestNames(type, "command");
    return apiError(404, { code: "unknown_command", message: `Unknown command: ${type}.${sug.length ? ` Did you mean ${sug.join(", ")}?` : ""}` });
  }
  const payload = await readJson<unknown>(req, {});
  const r = await withLockAsync(() => runCommand({ type, payload }, { ...workspaceOf(req), actor: "api" }));
  const seq = r.state.log.at(-1)?.seq;
  if (!r.ok) return apiError(statusForError(r.error!), r.error!, { "x-paperbid-workspace": r.state.id });
  const body: Record<string, unknown> = { ok: true, data: r.data ?? null, now: r.state.now, workspaceId: r.state.id, seq };
  if (flag(req, "includeState", false)) body.state = r.state;
  return json(body, 200, { "x-paperbid-workspace": r.state.id });
});
export const OPTIONS = preflight;
