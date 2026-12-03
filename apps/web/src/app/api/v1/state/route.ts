// GET /api/v1/state -> SimState of the current workspace (created if missing). Web UI contract.
import { getState } from "@paperbid/store";
import { json, preflight, route, workspaceOf } from "../_lib/local";

export const GET = route((req) => json(getState(workspaceOf(req))));
export const OPTIONS = preflight;
