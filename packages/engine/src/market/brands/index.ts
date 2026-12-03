// OWNER: market team. The fictional brand templates learners can pick from.
import type { FullBrand } from "../types.ts";
import { northloop } from "./northloop.ts";
import { greenquellLabs } from "./greenquell-labs.ts";
import { brazoswickPlumbing } from "./brazoswick-plumbing.ts";
import { remitrove } from "./remitrove.ts";
import { tempowyn } from "./tempowyn.ts";
import { cocinaZarzalito } from "./cocina-zarzalito.ts";
import { mesavaneHomeLending } from "./mesavane-home-lending.ts";
import { scrivlaneAcademy } from "./scrivlane-academy.ts";
import { brindlebowl } from "./brindlebowl.ts";
import { dustwrenCleaning } from "./dustwren-cleaning.ts";

/** Fictional brand templates, in the order onboarding shows them. Treat as read-only. */
export const FICTIONAL_BRANDS: readonly FullBrand[] = [
  northloop,
  greenquellLabs,
  brazoswickPlumbing,
  remitrove,
  tempowyn,
  cocinaZarzalito,
  mesavaneHomeLending,
  scrivlaneAcademy,
  brindlebowl,
  dustwrenCleaning,
];

/**
 * Template ids retired on 2026-12-02 because they matched real businesses (see domains.test.ts), mapped to their
 * replacements. brand.addFictional and saved-workspace loading (core/pack.ts, core/migrate.ts) still accept them.
 */
export const LEGACY_TEMPLATE_IDS: Readonly<Record<string, string>> = {
  "bayou-city-plumbing": "brazoswick-plumbing",
  ledgerly: "remitrove",
  "keystone-lending": "mesavane-home-lending",
  "tidy-nest": "dustwren-cleaning",
  pacepal: "tempowyn",
  "inkwell-academy": "scrivlane-academy",
  "hearth-hound": "brindlebowl",
  "lucias-cocina": "cocina-zarzalito",
  "verdant-labs": "greenquell-labs",
};

/** Current template id for `id`, following LEGACY_TEMPLATE_IDS. */
export function currentTemplateId(id: string): string {
  return Object.hasOwn(LEGACY_TEMPLATE_IDS, id) ? LEGACY_TEMPLATE_IDS[id]! : id;
}

/** The fictional template with this id (current or legacy alias), if any. */
export function findFictionalTemplate(id: string): FullBrand | undefined {
  const cur = currentTemplateId(id);
  return FICTIONAL_BRANDS.find((b) => b.id === cur);
}
