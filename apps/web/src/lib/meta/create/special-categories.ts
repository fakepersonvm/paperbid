// OWNER: meta ui-create. Which audience options a campaign's special ad categories lock, read from the
// engine's spec so the editor, the campaign banner and the local validation mirror agree with publish
// validation. Sources: spec/special-ad-categories.ts; Meta Business Help Center 2220749868045706
// ("audience exclusion targeting ... limited or unavailable", re-read 2026-11-30) and 298000447747885.

import { RESTRICTED_CATEGORY_RULES, SPECIAL_AD_CATEGORIES, SPECIAL_AD_CATEGORY_MESSAGES, type MetaAudienceTargeting, type MetaSpecialAdCategory } from "./engine.ts";

/** Housing, employment and financial products and services restrict targeting; politics doesn't. */
export const restrictsTargeting = (categories: readonly MetaSpecialAdCategory[]) => categories.some((c) => SPECIAL_AD_CATEGORIES[c].restrictsTargeting);

/** Can this ad set exclude custom or lookalike audiences? */
export const audienceExclusionsAllowed = (categories: readonly MetaSpecialAdCategory[]) => !restrictsTargeting(categories) || RESTRICTED_CATEGORY_RULES.allowCustomAudienceExclusion;

/** Can this ad set include lookalike audiences (or use Advantage lookalike)? */
export const lookalikesAllowed = (categories: readonly MetaSpecialAdCategory[]) => !restrictsTargeting(categories) || RESTRICTED_CATEGORY_RULES.allowLookalikes;

/** The audience problems the special ad category rules raise, keyed by the field the editor shows them on. */
export function specialCategoryAudienceIssues(categories: readonly MetaSpecialAdCategory[], a: MetaAudienceTargeting, isLookalike: (id: string) => boolean): { field: string; message: string }[] {
  if (!restrictsTargeting(categories)) return [];
  const out: { field: string; message: string }[] = [];
  if (!audienceExclusionsAllowed(categories) && a.excludedCustomAudienceIds.length) out.push({ field: "audience.excludedCustomAudienceIds", message: SPECIAL_AD_CATEGORY_MESSAGES.audienceExclusionsNotAllowed });
  if (!lookalikesAllowed(categories) && (a.customAudienceIds.some(isLookalike) || a.advantageLookalike)) out.push({ field: "audience.customAudienceIds", message: SPECIAL_AD_CATEGORY_MESSAGES.lookalikeNotAllowed });
  return out;
}
