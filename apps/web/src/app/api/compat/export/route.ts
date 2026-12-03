// Daily performance export for data platforms (Windsor-style file sources, Google Sheets, BI tools).
//   GET /api/compat/export?platform=meta|google&level=campaign&since=2026-11-01&until=2026-11-30&format=csv|json
//       &account_id=act_123 (optional; default every account of the platform)
// meta levels: account, campaign, adset, ad. google levels: account, campaign, ad_group, ad, keyword.
// CSV is RFC 4180 with a header row; JSON is {platform, level, since, until, generatedAt, columns, rows}.
// CSV text cells that a spreadsheet would evaluate as a formula (starting with = + - @ tab or CR,
// e.g. a campaign named "=HYPERLINK(...)" in an imported workspace) are prefixed with a single
// quote (OWASP CSV injection guidance). Numeric cells are written raw.
// Numbers are what the simulated UIs show right now (reporting delay and attribution lag included).
// Local mode only. See docs/compat.md. OWNER: api-compat.
import { getState } from "@paperbid/store";
import { apiError, json, preflight, route } from "../../v1/_lib/local";
import { compatAuth, csvSafeRows, exportDaily, ExportError, toCsv, workspaceFrom } from "../_lib/compat";

export const GET = route(async (req) => {
  const url = new URL(req.url);
  const q = url.searchParams;
  const auth = compatAuth(req, q.get("access_token") ?? q.get("token"));
  if (auth) return apiError(401, { code: "unauthorized", message: auth === "missing" ? "Missing API token. Send `Authorization: Bearer <PAPERBID_API_TOKEN>` or ?token=." : "Invalid API token." });
  const platform = q.get("platform");
  if (platform !== "meta" && platform !== "google") return apiError(400, { code: "invalid_parameter", field: "platform", message: "platform must be meta or google" });
  const state = getState(workspaceFrom(req));
  try {
    const r = exportDaily(state, { platform, accountId: q.get("account_id") ?? q.get("accountId") ?? undefined, level: q.get("level") ?? undefined, since: q.get("since") ?? undefined, until: q.get("until") ?? undefined });
    const format = (q.get("format") ?? "csv").toLowerCase();
    const filename = `paperbid-${platform}-${r.level}-${r.since}_${r.until}`;
    if (format === "json") return json(r, 200, { "x-paperbid-workspace": state.id });
    if (format !== "csv") return apiError(400, { code: "invalid_parameter", field: "format", message: "format must be csv or json" });
    return new Response(toCsv(r.columns, csvSafeRows(r.rows)), {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `${q.get("download") === "0" ? "inline" : "attachment"}; filename="${filename}.csv"`,
        "x-paperbid-workspace": state.id,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof ExportError) return apiError(400, { code: "invalid_parameter", field: e.field, message: e.message });
    throw e;
  }
}, { auth: false });
export const OPTIONS = preflight;
