// GET /api/v1/catalog?search=&kind=command|query&system=&prefix=&schemas=false
import { searchCatalog } from "@paperbid/store";
import { flag, json, preflight, route } from "../_lib/local";

export const GET = route((req) => {
  const sp = new URL(req.url).searchParams;
  const kind = sp.get("kind");
  const entries = searchCatalog({
    search: sp.get("search") ?? undefined,
    kind: kind === "command" || kind === "query" ? kind : undefined,
    system: sp.get("system") ?? undefined,
    prefix: sp.get("prefix") ?? undefined,
  });
  const withSchemas = flag(req, "schemas", true);
  return json({ total: entries.length, entries: withSchemas ? entries : entries.map((e) => ({ kind: e.kind, name: e.name, description: e.description, system: e.system })) });
});
export const OPTIONS = preflight;
