// POST /api/v1/commands {type, payload, actor?} -> CommandResult (includes state).
// Web UI contract (see src/lib/sim/server-client.ts): always HTTP 200, check `ok`.
// ?includeState=false drops the (large) state from the response for API clients.
import type { Command } from "@paperbid/engine";
import { runCommand, toExternalActor, withLockAsync } from "@paperbid/store";
import { flag, json, preflight, readJsonObject, route, workspaceOf } from "../_lib/local";

export const POST = route(async (req) => {
  const cmd = (await readJsonObject(req)) as unknown as Command;
  const r = await withLockAsync(() => runCommand({ type: cmd.type, payload: cmd.payload }, { ...workspaceOf(req), actor: toExternalActor(cmd.actor, "user") }));
  if (flag(req, "includeState", true)) return json(r);
  return json({ ok: r.ok, data: r.data, error: r.error, now: r.state.now, workspaceId: r.state.id, seq: r.state.log.at(-1)?.seq });
});
export const OPTIONS = preflight;
