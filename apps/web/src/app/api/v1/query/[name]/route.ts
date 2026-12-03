// GET  /api/v1/query/{name}?params=<json>&key=value   (plain keys coerced by the query schema)
// POST /api/v1/query/{name}  body = params object
// -> {ok:true, data, now, workspaceId}. Unknown query 404, invalid params 400 (error envelope).
import { describeCatalogEntry, getState, runQuery, searchParamsToPayload, suggestNames, OpError } from "@paperbid/store";
import { apiError, json, preflight, readJson, route, workspaceOf } from "../../_lib/local";

type Ctx = { params: Promise<{ name: string }> };

async function run(req: Request, name: string, params: unknown) {
  const entry = describeCatalogEntry(name);
  if (!entry || entry.kind !== "query") {
    const sug = suggestNames(name, "query");
    return apiError(404, { code: "unknown_query", message: `Unknown query: ${name}.${sug.length ? ` Did you mean ${sug.join(", ")}?` : ""}` });
  }
  const ws = workspaceOf(req);
  const data = runQuery(name, params, ws);
  const s = getState(ws);
  return json({ ok: true, data, now: s.now, workspaceId: s.id });
}

export const GET = route<Ctx>(async (req, ctx) => {
  const { name } = await ctx.params;
  let params: Record<string, unknown>;
  try {
    params = searchParamsToPayload(new URL(req.url).searchParams, describeCatalogEntry(name)?.inputSchema, ["workspace"]);
  } catch (e) {
    throw new OpError("invalid_parameter", (e as Error).message, 400, "params");
  }
  return run(req, name, params);
});

export const POST = route<Ctx>(async (req, ctx) => {
  const { name } = await ctx.params;
  const body = await readJson<unknown>(req, {});
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new OpError("invalid_json", "Body must be a JSON object of query params.", 400);
  // Accept both the bare params and {params: {...}}.
  const b = body as Record<string, unknown>;
  const params = Object.keys(b).length === 1 && b.params && typeof b.params === "object" ? b.params : b;
  return run(req, name, params);
});
export const OPTIONS = preflight;
