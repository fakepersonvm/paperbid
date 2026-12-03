// POST /api/v1/advance {hours} | {duration:"1d"} -> {state, hours, from, to, notifications}
// Whole hours only, like every other surface: {"hours": 2.7} is 400 invalid_duration (never floored).
// Web UI contract: response includes `state` (set includeState:false to omit it).
import { advanceTime, OpError, withLockAsync } from "@paperbid/store";
import { json, preflight, readJsonObject, route, workspaceOf } from "../_lib/local";

export const POST = route(async (req) => {
  const body = await readJsonObject(req);
  const duration = body.duration ?? body.hours ?? "1d";
  if (typeof duration !== "number" && typeof duration !== "string")
    throw new OpError("invalid_duration", "hours must be a whole number of hours, or duration a string like \"6h\", \"1d\" or \"1w\".", 400, "hours");
  const r = await withLockAsync(() => advanceTime(duration, workspaceOf(req)));
  const { state, ...rest } = r;
  return json(body.includeState === false ? { ...rest, workspaceId: state.id } : r);
});
export const OPTIONS = preflight;
