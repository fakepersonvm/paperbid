// Saved-workspace migrations, run on every load (unpackState, readWorkspaceExport). Pure, idempotent,
// and never called from apply() / advance(), so replays stay deterministic.
//
// Schema 1 -> 2: explicit UTC time zone for accounts saved before per-account time zones.
//   Those accounts have no `clockZone`, so the sim always counted their days in UTC, but their
//   `timezone` field still names the zone picked at creation (often the brand's, e.g.
//   America/Chicago), which the platform UIs show. Real Meta and Google don't let you change an ad
//   account's time zone (Meta closes the account and makes a new one; Google no longer supports
//   changes in serving accounts; sources in core/clock.ts), so the sim can't re-cut their history
//   into another zone. Instead the shown zone is corrected to the one the days were actually
//   computed in: `timezone` and `clockZone` become "Etc/UTC" (shown as "(GMT+00:00) UTC"), and the
//   account's Google customer record follows. Accounts that already have a `clockZone` (everything
//   created since per-account zones) are untouched.
//
// Schema 2 -> 3: retired brand template ids (2026-12-02). Nine templates were renamed because their old ids carried real
//   businesses' names (market/brands/index.ts LEGACY_TEMPLATE_IDS, e.g. "tidy-nest" -> "dustwren-cleaning", "pacepal" ->
//   "tempowyn"; every template except northloop), and their art moved from /brands/<old>/ to /brands/<new>/. For brands built from one of those templates, `templateId` becomes the
//   new id, every "/brands/<old>/" path in the state becomes "/brands/<new>/", and the template's image asset ids
//   ("<old>:hero") become "<new>:hero" wherever they appear (brand creatives, ads, keys). The brand's own id (the key in
//   `state.brands`, used by accounts) is the learner's and stays as saved. GTINs and keyword data were kept identical
//   across the rename (BrandSpec.hashKey), so nothing else changes. Pack/unpack also resolve old ids ({"$tpl": old}).

import { FICTIONAL_BRANDS, LEGACY_TEMPLATE_IDS } from "../market/brands/index.ts";
import { LEGACY_UTC_ZONE } from "./time.ts";
import type { SimState } from "./types.ts";

/** Current SimState schema. 2 = every ad account carries an explicit `clockZone`; 3 = no retired brand template ids. */
export const SCHEMA_VERSION = 3;

export interface MigrationReport {
  from: number;
  to: number;
  /** Account ids moved to an explicit Etc/UTC zone. */
  utcAccounts: string[];
  /** Brand ids whose retired template id, asset ids and image paths were renamed (schema 2 -> 3). */
  templateBrands: string[];
}

/** Bring a loaded state up to SCHEMA_VERSION in place and return it. */
export function migrateState(state: SimState, report?: MigrationReport): SimState {
  const from = typeof state.schemaVersion === "number" ? state.schemaVersion : 1;
  const utcAccounts: string[] = [];
  for (const acct of Object.values(state.accounts ?? {})) {
    if (!acct || typeof acct !== "object" || acct.clockZone) continue;
    acct.timezone = LEGACY_UTC_ZONE;
    acct.clockZone = LEGACY_UTC_ZONE;
    // Own properties only: an imported account whose id is "__proto__" must not reach Object.prototype.
    const customers = state.google?.customers;
    const customer = customers && typeof acct.id === "string" && Object.hasOwn(customers, acct.id) ? customers[acct.id] : undefined;
    if (customer) customer.timeZone = LEGACY_UTC_ZONE;
    utcAccounts.push(acct.id);
  }
  const templateBrands = migrateTemplateIds(state);
  if (from < SCHEMA_VERSION) state.schemaVersion = SCHEMA_VERSION;
  if (report) Object.assign(report, { from, to: state.schemaVersion, utcAccounts, templateBrands });
  return state;
}

/** Schema 2 -> 3. Returns the brand ids that pointed at a retired template. */
function migrateTemplateIds(state: SimState): string[] {
  const brands = Object.values(state.brands ?? {}) as { id?: string; templateId?: unknown }[];
  const hit = brands.filter((b) => b && typeof b.templateId === "string" && Object.hasOwn(LEGACY_TEMPLATE_IDS, b.templateId));
  // Cheap check first: the deep rewrite below only runs for saves that still mention a retired template.
  if (!hit.length) return [];
  const olds = [...new Set(hit.map((b) => b.templateId as string))];
  const pathRe = new RegExp(`/brands/(${olds.map(escapeRe).join("|")})/`, "g");
  const assetIds = new Map<string, string>(); // "<old>:hero" -> "<new>:hero"
  for (const old of olds) {
    const cur = LEGACY_TEMPLATE_IDS[old]!;
    const tpl = FICTIONAL_BRANDS.find((t) => t.id === cur);
    for (const img of tpl?.creatives?.images ?? []) if (img.id.startsWith(`${cur}:`)) assetIds.set(`${old}:${img.id.slice(cur.length + 1)}`, img.id);
  }
  const fix = (v: string): string => assetIds.get(v) ?? (v.includes("/brands/") ? v.replace(pathRe, (_m, old: string) => `/brands/${LEGACY_TEMPLATE_IDS[old]}/`) : v);
  const walk = (node: unknown): unknown => {
    if (typeof node === "string") return fix(node);
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) node[i] = walk(node[i]);
      return node;
    }
    if (node && typeof node === "object") {
      const o = node as Record<string, unknown>;
      for (const k of Object.keys(o)) {
        const v = walk(o[k]);
        const nk = fix(k);
        if (nk !== k && !Object.hasOwn(o, nk)) {
          delete o[k];
          o[nk] = v;
        } else o[k] = v;
      }
    }
    return node;
  };
  walk(state);
  for (const b of hit) b.templateId = LEGACY_TEMPLATE_IDS[b.templateId as string];
  return hit.map((b) => b.id ?? "").filter(Boolean);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
