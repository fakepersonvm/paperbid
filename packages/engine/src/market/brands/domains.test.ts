// OWNER: oss-docs team. Guards the fictional brand and competitor domains.
//
// Every domain below was checked on 2026-11-30 and returned NXDOMAIN (no DNS
// zone, so no website and no mail) with `dig <domain> SOA`, plus a registry
// lookup (Verisign RDAP for .com, Google Registry RDAP for .app, whois for .co
// and .io) showing it unregistered.
//
// Replaced on 2026-11-30 because they belonged to real sites or were registered:
//   pacepal.app (a live running app), stridewell.app (a live coaching app),
//   kibblewise.com (a live pet food review site), mossgrain.com (a live brand
//   studio), hearthandhound.co (a live GoDaddy site), inkwellacademy.co
//   (an expired Squarespace site), ledgerlyhq.com and saguarohomeloans.com
//   (registered and parked).
//
// Renamed on 2026-11-30 because the display names matched real businesses: PacePal (now Tempowyn), Stridewell
// (Gaitlark), Kibblewise (Chowquill) and Mossgrain (Lichenrow). Their new domains were checked the same way (NXDOMAIN,
// RDAP 404) and the names returned no web results.
//
// Second sweep (2026-11-30) over every brand, competitor and product name with web search plus `dig`:
//   Brands: Inkwell Academy (a live copywriting newsletter), Ledgerly (several live finance apps), Hearth & Hound
//   (a Los Angeles restaurant), Lucia's Cocina (a live restaurant listing), Tidy Nest (live cleaning businesses),
//   Keystone Home Lending (next to many Keystone lenders), Bayou City Plumbing (a Houston plumbing lead page) and
//   Verdant Labs (crowded "Verdant" name space) became Scrivlane Academy, Remitrove, Brindlebowl, Cocina Zarzalito,
//   Dustwren Cleaning, Mesavane Home Lending, Brazoswick Plumbing and Greenquell Labs. Northloop returned no business.
//   Competitors with generic or real-sounding names (Paystream, Bill Craft, RunLoop, El Farolito, Pawsome Kitchen,
//   Queen City Clean and others) became invented names. Template and competitor ids were kept so saved workspaces
//   load unchanged; only display names, domains, handles and art changed.
//   Template ids renamed on 2026-12-02 because the old ids (also public /brands/<id>/ art paths) carried those real
//   business names: bayou-city-plumbing, ledgerly, keystone-lending and tidy-nest, then pacepal, inkwell-academy,
//   hearth-hound, lucias-cocina and verdant-labs (now tempowyn, scrivlane-academy, brindlebowl, cocina-zarzalito and
//   greenquell-labs). LEGACY_TEMPLATE_IDS in index.ts; still accepted as aliases, and saved workspaces migrate on load,
//   core/migrate.ts schema 3. Every template id is now the slug of its fictional display name (RETIRED_TEMPLATE_IDS).
//   Every new name returned no web results and every new domain (and its bare .com) returned NXDOMAIN.
//
// Adding a brand or competitor? Pick an invented domain, confirm it with the
// checks above, then add it here. The test fails on any domain not in the list,
// so a real business's domain cannot slip in unreviewed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FICTIONAL_BRANDS, LEGACY_TEMPLATE_IDS, findFictionalTemplate } from "./index.ts";

const VETTED_FICTIONAL_DOMAINS = new Set([
  // northloop
  "northloopwear.com", "fernwhistlesupply.com", "corvatchoutfitters.com", "lichenrowsupply.com",
  // greenquell-labs (was verdant-labs)
  "greenquelldaily.com", "sproutformnutrition.com", "thimblerootwellness.com", "kinevrolabs.com",
  // brazoswick-plumbing (was bayou-city-plumbing)
  "brazoswickplumbing.com", "pelicrestrooter.com", "gulfwickplumbing.com", "bramblynhome.com",
  // remitrove (was ledgerly)
  "remitroveap.com", "paywhorlhq.com", "tallyforge.io", "billowrift.com",
  // tempowyn (was pacepal)
  "tempowyncoach.app", "gaitlarkrun.app", "pacequill.app", "runvessa.app",
  // cocina-zarzalito (was lucias-cocina)
  "zarzalitoatx.com", "casazinnalva-atx.com", "borlentotacos-atx.com", "elfaroquingrill.com",
  // mesavane-home-lending (was keystone-lending)
  "mesavanelendingaz.com", "saguarelhomeloans.com", "coppervanemortgage.com", "ocotillarylending.com",
  // scrivlane-academy (was inkwell-academy)
  "scrivlaneacademy.co", "wordwhittle.io", "copyquarry.com", "penstrokeschool.com",
  // brindlebowl (was hearth-hound)
  "brindlebowlkitchen.com", "chowquillpets.com", "pawtrundlekitchen.co", "bowlbriarco.com",
  // dustwren-cleaning (was tidy-nest)
  "dustwrenclt.com", "sparkwhitmaids.com", "queensbrimclean.com", "broomvistahome.com",
]);

/** Domains known to belong to real businesses. They must never come back. */
const REAL_BUSINESS_DOMAINS = [
  "pacepal.app", "stridewell.app", "kibblewise.com", "mossgrain.com", "pacepalrun.app", "stridewellrun.app", "kibblewisepets.com", "mossgrainsupply.com",
  "hearthandhound.co", "inkwellacademy.co", "ledgerlyhq.com", "saguarohomeloans.com", "tidynest.com",
];

/**
 * Display names that matched real businesses (or sat in a crowded real-name space) and were renamed.
 * They must not come back as a brand, page, competitor or product name.
 */
const RETIRED_NAMES = [
  "PacePal", "Stridewell", "Kibblewise", "Mossgrain",
  "Inkwell Academy", "Ledgerly", "Hearth & Hound", "Hearth and Hound", "Lucia's Cocina", "Tidy Nest", "Keystone Home Lending",
  "Bayou City Plumbing", "Verdant Labs", "Paystream", "Billcraft", "RunLoop", "Tempo Trails", "El Farolito", "Pawsome Kitchen",
  "Rover Bowl", "Queen City Clean", "BrightBroom", "Sparkwell", "Copperline", "Desert Bloom", "Saguaro Home Loans",
  "Wordsmith Collective", "The Copy Forge", "Taco Republica", "Casa Mezcalita", "Lone Star Rooter", "Gulf Coast Plumbing",
  "Bluebell Home", "Kinetica", "Hollowtree", "Kestrel Outfitters", "Driftwood & Pine",
];

/** Template ids that carried a real business's name. Each must stay an alias in LEGACY_TEMPLATE_IDS, never a template. */
const RETIRED_TEMPLATE_IDS = [
  "bayou-city-plumbing", "ledgerly", "keystone-lending", "tidy-nest",
  "pacepal", "inkwell-academy", "hearth-hound", "lucias-cocina", "verdant-labs",
];

function brandDomains(): { where: string; domain: string }[] {
  const out: { where: string; domain: string }[] = [];
  for (const b of FICTIONAL_BRANDS) {
    out.push({ where: `${b.id}.website`, domain: new URL(b.website).hostname.replace(/^www\./, "") });
    for (const c of b.competitors ?? []) out.push({ where: `${b.id}.competitors.${c.id}`, domain: c.domain.replace(/^www\./, "") });
  }
  return out;
}

test("every brand and competitor domain is on the vetted fictional list", () => {
  const unvetted = brandDomains().filter((d) => !VETTED_FICTIONAL_DOMAINS.has(d.domain));
  assert.deepEqual(unvetted, [], "check new domains with dig/RDAP and add them to VETTED_FICTIONAL_DOMAINS");
});

test("no brand uses a domain known to belong to a real business", () => {
  const all = JSON.stringify(FICTIONAL_BRANDS);
  for (const real of REAL_BUSINESS_DOMAINS) {
    const re = new RegExp(`(^|[^a-z0-9.-])${real.replace(/\./g, "\\.")}($|[^a-z0-9-])`);
    assert.equal(re.test(all), false, `${real} belongs to a real business`);
  }
});

test("brand websites use https and their own vetted domain", () => {
  for (const b of FICTIONAL_BRANDS) {
    const u = new URL(b.website);
    assert.equal(u.protocol, "https:", b.id);
    assert.ok(VETTED_FICTIONAL_DOMAINS.has(u.hostname), `${b.id}: ${u.hostname}`);
  }
});

test("no brand, page, competitor or product uses a retired real-business name", () => {
  const hits: string[] = [];
  for (const b of FICTIONAL_BRANDS) {
    const names: unknown[] = [b.name, b.pageName, b.instagramHandle, ...(b.competitors ?? []).map((c) => c.name), ...(b.catalog ?? []).map((p) => p.title)];
    for (const n of names) for (const r of RETIRED_NAMES) if (typeof n === "string" && n.toLowerCase().includes(r.toLowerCase())) hits.push(`${b.id}: ${n} (${r})`);
  }
  assert.deepEqual(hits, []);
});

test("app store links use the brand's current name, not a retired one", () => {
  for (const b of FICTIONAL_BRANDS) {
    const app = b.meta?.app;
    if (!app) continue;
    for (const url of [app.storeUrlIos, app.storeUrlAndroid]) {
      for (const r of RETIRED_NAMES) assert.equal(url?.toLowerCase().includes(r.toLowerCase().replace(/\s+/g, "")), false, `${b.id}: ${url}`);
    }
  }
});

test("retired template ids are aliases only: no template, asset id or art path uses them", () => {
  const all = JSON.stringify(FICTIONAL_BRANDS);
  for (const [old, cur] of Object.entries(LEGACY_TEMPLATE_IDS)) {
    assert.equal(FICTIONAL_BRANDS.some((b) => b.id === old), false, old);
    assert.equal(all.includes(`/brands/${old}/`), false, `${old} art path`);
    assert.equal(all.includes(`"${old}:`), false, `${old} asset id`);
    assert.equal(findFictionalTemplate(old)?.id, cur, `${old} resolves to ${cur}`);
  }
});

test("every retired template id is a legacy alias, and every template id is the slug of its display name", () => {
  for (const old of RETIRED_TEMPLATE_IDS) assert.ok(Object.hasOwn(LEGACY_TEMPLATE_IDS, old), `${old} is missing from LEGACY_TEMPLATE_IDS`);
  const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  for (const b of FICTIONAL_BRANDS) assert.equal(b.id, slug(b.name), `${b.id} should be named after "${b.name}"`);
});

test("no template id, asset id or art path uses a retired real-business name", () => {
  const all = JSON.stringify(FICTIONAL_BRANDS);
  const words = RETIRED_NAMES.map((n) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
  for (const b of FICTIONAL_BRANDS) for (const w of words) assert.equal(b.id.includes(w), false, `${b.id} contains ${w}`);
  for (const old of RETIRED_TEMPLATE_IDS) {
    assert.equal(all.includes(`/brands/${old}/`), false, `${old} art path`);
    assert.equal(all.includes(`"${old}:`), false, `${old} asset id`);
  }
});
