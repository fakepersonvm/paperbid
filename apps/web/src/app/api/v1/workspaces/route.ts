// GET  /api/v1/workspaces                          -> WorkspaceInfo[] (+ seed, accounts, current)
// POST /api/v1/workspaces {name?,seed?,start?,id?,activate?} -> {state}   (creates + activates)
//      Options are validated: 400 invalid_parameter naming the field.
// PUT  /api/v1/workspaces {state} | export envelope [?overwrite=true] -> {state, renamedFrom?}
//      Imports and activates. When a workspace with the same id exists, the import gets a fresh
//      id (like the web app) unless ?overwrite=true / {"overwrite": true}.
import { createNewWorkspace, importWorkspace, listWorkspaces, MAX_IMPORT_BODY, unwrapExport, withLockAsync } from "@paperbid/store";
import { flag, json, preflight, readJsonObject, route } from "../_lib/local";

export const GET = route(() => json(listWorkspaces()));

export const POST = route(async (req) => {
  const body = await readJsonObject(req);
  const state = createNewWorkspace({ name: body.name, seed: body.seed, start: body.start, id: body.id, activate: body.activate } as Parameters<typeof createNewWorkspace>[0]);
  return json({ state });
});

export const PUT = route(async (req) => {
  const body = await readJsonObject(req, MAX_IMPORT_BODY);
  const input = body.paperbid === "workspace" ? body : (body.state ?? body);
  const originalId = (unwrapExport(input) as { id?: unknown } | null)?.id;
  const overwrite = body.overwrite === true || flag(req, "overwrite", false);
  const state = await withLockAsync(() => importWorkspace(input, { onConflict: overwrite ? "overwrite" : "rename" }));
  return json(typeof originalId === "string" && originalId !== state.id ? { state, renamedFrom: originalId } : { state });
});
export const OPTIONS = preflight;
