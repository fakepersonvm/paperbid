// POST /api/v1/commands/batch {commands:[{type,payload}], atomic?, includeState?}
// Runs in order under one lock. atomic=true: all-or-nothing. Always 200 with per-command results.
import type { Command } from "@paperbid/engine";
import { OpError, runBatch, withLockAsync } from "@paperbid/store";
import { json, preflight, readJsonObject, route, workspaceOf } from "../../_lib/local";

export const POST = route(async (req) => {
  const body = await readJsonObject(req);
  if (!Array.isArray(body.commands)) throw new OpError("invalid_parameter", "Body must be {commands: [{type, payload}], atomic?: boolean}.", 400, "commands");
  const r = await withLockAsync(() => runBatch(body.commands as Command[], { ...workspaceOf(req), atomic: body.atomic === true, actor: "api" }));
  const { state, ...rest } = r;
  return json(body.includeState === true ? r : { ...rest, now: state.now, workspaceId: state.id });
});
export const OPTIONS = preflight;
