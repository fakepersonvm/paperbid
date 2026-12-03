"use client";
// Review campaign: blocking errors and warnings per step, a summary of every setting, and the inline policy
// check Google runs before publishing (src/policy via the `policy.preview` query: real policy names, explanations,
// fixes and help links). Source: https://support.google.com/google-ads/answer/6327680 (review statuses),
// https://support.google.com/adspolicy/answer/6021546 (editorial). Verified 2026-11. OWNER: google ui-create.

import { AlertTriangle, CheckCircle2, ExternalLink, XCircle } from "lucide-react";
import { AdStrengthMeter, GBanner, GButton, GCard, KeyValue } from "../ui";
import { safeQuery } from "../hooks";
import { AD_STRENGTH_LABEL, BID_STRATEGIES, CAMPAIGN_TYPES, OBJECTIVES, rsaAdStrength, type AdReviewInput, type ReviewOutcome } from "../lib/engine";
import { STEP_LABELS, lsaDailyFromWeekly, lsaOf, resolvedBidType, type WizardDraft } from "../lib/wizard";
import { keywordsForPayload } from "../lib/keywords";
import { money, parseMoney } from "../lib/format";
import { languageSummary, locationSummary } from "@/components/google/editors/targeting";
import type { StepProps } from "./types";

/** Collect all reviewable text in the draft for the policy dry run. */
export function reviewInput(d: WizardDraft, brand: StepProps["ctx"]["brand"]): AdReviewInput {
  const headlines: string[] = [];
  const descriptions: string[] = [];
  const longHeadlines: string[] = [];
  let finalUrl = d.reachWays.websiteUrl;
  let displayPaths: string[] | undefined;
  if (d.type === "SEARCH") {
    for (const g of d.adGroups)
      for (const a of g.ads) {
        headlines.push(...a.headlines.map((h) => h.text).filter(Boolean));
        descriptions.push(...a.descriptions.map((h) => h.text).filter(Boolean));
        finalUrl = a.finalUrl || finalUrl;
        displayPaths ??= [a.path1, a.path2].filter(Boolean);
      }
  } else if (d.type === "PERFORMANCE_MAX") {
    headlines.push(...d.assetGroup.headlines.filter(Boolean));
    longHeadlines.push(...d.assetGroup.longHeadlines.filter(Boolean));
    descriptions.push(...d.assetGroup.descriptions.filter(Boolean));
    finalUrl = d.assetGroup.finalUrl || finalUrl;
  } else {
    for (const c of d.creatives) {
      headlines.push(...c.headlines.filter(Boolean), ...c.cards.map((k) => k.headline).filter(Boolean));
      longHeadlines.push(...c.longHeadlines.filter(Boolean));
      descriptions.push(...c.descriptions.filter(Boolean));
      finalUrl = c.finalUrl || finalUrl;
    }
  }
  return {
    platform: "google",
    entity: "ad",
    adFormat: d.type === "SEARCH" ? "responsive_search_ad" : d.type === "PERFORMANCE_MAX" ? "performance_max" : d.type === "DISPLAY" ? "responsive_display_ad" : d.type === "DEMAND_GEN" ? "demand_gen" : d.type === "VIDEO" ? "video" : "app",
    headlines: [...new Set(headlines)].slice(0, 20),
    longHeadlines: [...new Set(longHeadlines)].slice(0, 10),
    descriptions: [...new Set(descriptions)].slice(0, 10),
    displayPaths: displayPaths?.slice(0, 2),
    sitelinks: d.type === "SEARCH" ? d.sitelinks.filter((s) => s.linkText).map((s) => ({ text: s.linkText, description1: s.description1 || undefined, description2: s.description2 || undefined })).slice(0, 20) : undefined,
    callouts: d.type === "SEARCH" ? d.callouts.filter(Boolean).slice(0, 20) : undefined,
    structuredSnippets: d.type === "SEARCH" && d.snippet.header ? d.snippet.values.filter(Boolean).slice(0, 20) : undefined,
    businessName: (d.type === "PERFORMANCE_MAX" ? d.assetGroup.businessName : d.businessName) || undefined,
    landingPage: finalUrl ? { finalUrl } : undefined,
    brand: brand ? { name: brand.name, vertical: brand.vertical, website: brand.website, description: brand.description, competitors: (brand.competitors ?? []).map((c) => ({ name: c.name })) } : undefined,
  };
}

export function ReviewStep({ d, ctx, issues, goTo }: StepProps & { goTo(step: string): void }) {
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const lsa = d.type === "LOCAL_SERVICES";
  // Local Services ads are built from the Business Profile (no ad text to check before publishing).
  const review = lsa ? null : safeQuery<ReviewOutcome>(ctx.state, "policy.preview", { ad: reviewInput(d, ctx.brand) });
  const findings = review?.findings ?? [];
  const bt = resolvedBidType(d);
  const spec = d.type ? CAMPAIGN_TYPES[d.type] : null;
  const byStep = new Map<string, typeof errors>();
  for (const e of errors) byStep.set(e.step, [...(byStep.get(e.step) ?? []), e]);
  const kwCount = d.adGroups.reduce((n, g) => n + keywordsForPayload(g.keywordsText).length, 0);
  const weekly = parseMoney(lsaOf(d).weeklyBudget);
  const budget = lsa ? (weekly ? `${money(weekly)}/week (average ${money(lsaDailyFromWeekly(weekly))}/day)` : "—") : d.budgetMode === "TOTAL" ? `${money(parseMoney(d.totalBudget))} total` : d.budgetMode === "SHARED" ? ctx.g.budgets[d.sharedBudgetId ?? ""]?.name ?? "Shared budget" : `${money(parseMoney(d.dailyBudget))}/day`;
  return (
    <div className="space-y-5">
      {errors.length > 0 ? (
        <GBanner tone="error" title={`${errors.length} issue${errors.length > 1 ? "s" : ""} need${errors.length > 1 ? "" : "s"} your attention before you can publish`}>
          <ul className="mt-1 space-y-1">
            {[...byStep.entries()].map(([step, list]) => (
              <li key={step}>
                <button type="button" className="font-medium text-(--g-primary) hover:underline" onClick={() => goTo(step)}>
                  {STEP_LABELS[step] ?? step}
                </button>
                : {list[0]!.message}
                {list.length > 1 && ` (+${list.length - 1} more)`}
              </li>
            ))}
          </ul>
        </GBanner>
      ) : (
        <GBanner tone="success" title="Your campaign is ready to publish">
          Ads are reviewed after you publish. Most reviews finish within one business day.
        </GBanner>
      )}
      {warnings.length > 0 && (
        <GCard title="Warnings" description="You can publish with these warnings, but they may limit performance">
          <ul className="space-y-2">
            {warnings.map((w) => (
              <li key={w.field + w.message} className="flex items-start gap-2 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-(--g-yellow)" aria-hidden="true" />
                <span>
                  {w.message}{" "}
                  <button type="button" className="text-(--g-primary) hover:underline" onClick={() => goTo(w.step)}>
                    Fix it
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </GCard>
      )}
      {d.type === "SEARCH" && d.adGroups.some((g) => g.ads.length > 0) && (
        <GCard title="Ad strength" description="Ad strength rates how relevant and varied your responsive search ad assets are. Ads with Good or Excellent strength tend to get more impressions.">
          <ul className="divide-y divide-(--g-border)">
            {d.adGroups.flatMap((g, gi) =>
              g.ads.map((a, ai) => {
                const s = rsaAdStrength(a, keywordsForPayload(g.keywordsText).map((k) => k.text));
                const h = a.headlines.filter((x) => x.text.trim()).length;
                const ds = a.descriptions.filter((x) => x.text.trim()).length;
                return (
                  <li key={`${gi}-${ai}`} className="flex flex-wrap items-center gap-4 py-3 first:pt-0 last:pb-0">
                    <AdStrengthMeter strength={s.strength} compact />
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-medium">
                        {g.name || `Ad group ${gi + 1}`} · Responsive search ad{g.ads.length > 1 ? ` ${ai + 1}` : ""}
                      </p>
                      <p className="text-xs text-(--g-text-2)">
                        {h} headline{h === 1 ? "" : "s"}, {ds} description{ds === 1 ? "" : "s"}
                        {s.actionItems[0] ? ` · ${AD_STRENGTH_LABEL[s.strength]}: ${s.actionItems[0].charAt(0).toLowerCase()}${s.actionItems[0].slice(1)}` : ""}
                      </p>
                    </div>
                    <GButton size="sm" variant="text" onClick={() => goTo("keywordsAndAds")}>
                      Edit ads
                    </GButton>
                  </li>
                );
              }),
            )}
          </ul>
        </GCard>
      )}
      {!lsa && (
      <GCard title="Policy check" description="We checked your ad text and final URL against Google Ads policies. Ads are fully reviewed after you publish.">
        {!review ? (
          <p className="text-sm text-(--g-text-2)">Policy check isn&apos;t available right now.</p>
        ) : findings.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-(--g-green)">
            <CheckCircle2 className="size-4" aria-hidden="true" /> No policy issues found in your ad text
          </p>
        ) : (
          <ul className="space-y-3">
            {findings.map((f) => (
              <li key={f.policyId + f.triggers.map((t) => t.excerpt).join()} className="rounded-lg border border-(--g-border) p-3">
                <p className="flex items-center gap-2 text-sm font-medium">
                  {f.severity === "disapproved" ? <XCircle className="size-4 text-(--g-red)" aria-hidden="true" /> : <AlertTriangle className="size-4 text-(--g-yellow)" aria-hidden="true" />}
                  {f.policyName}
                  <span className="text-xs font-normal text-(--g-text-2)">
                    {f.section} · {f.severity === "disapproved" ? "Likely disapproved" : f.severity === "limited" ? "Eligible (limited)" : "Warning"}
                  </span>
                </p>
                <p className="mt-1 text-sm text-(--g-text)">{f.explanation}</p>
                {f.triggers.length > 0 && <p className="mt-1 text-xs text-(--g-text-2)">Found in: {f.triggers.map((t) => `${t.field}${t.excerpt ? ` "${t.excerpt}"` : ""}`).join("; ")}</p>}
                <p className="mt-1 text-xs text-(--g-text-2)">How to fix: {f.fix}</p>
                {f.coachingHint && ctx.state?.settings.coaching && <p className="mt-1 rounded bg-(--g-primary-soft) px-2 py-1 text-xs">Coaching: {f.coachingHint}</p>}
                <a href={f.helpUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-(--g-primary) hover:underline">
                  Learn more about this policy <ExternalLink className="size-3" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </GCard>
      )}
      <GCard title="Review your campaign settings">
        <KeyValue
          items={[
            ["Objective", OBJECTIVES.find((o) => o.id === d.objective)?.label ?? "—"],
            ["Campaign type", spec ? `${spec.label}${d.subtype !== "STANDARD" ? `: ${spec.subtypes.find((s) => s.id === d.subtype)?.label ?? d.subtype}` : ""}` : "—"],
            ["Campaign name", d.name || "—"],
            ["Conversion goals", lsa ? "Local Services leads" : d.goals.useAccountDefault ? "Account-default goals" : `${d.goals.selected.length} campaign-specific goal(s)`],
            ["Bidding", lsa ? `Maximize leads${d.setTarget && d.targetCpa ? `, target cost per lead ${money(parseMoney(d.targetCpa))}` : ""}` : bt ? `${BID_STRATEGIES[bt].label}${d.setTarget && d.targetCpa ? `, target CPA ${money(parseMoney(d.targetCpa))}` : ""}${d.setTarget && d.targetRoasPct ? `, target ROAS ${d.targetRoasPct}%` : ""}` : "—"],
            ["Budget", budget],
            ["Locations", `${locationSummary(d.locationPreset, d.locations)} (${d.geoTargetType === "PRESENCE" ? "Presence" : "Presence or interest"})`],
            ["Languages", languageSummary(d.languages)],
            ["Dates", `${d.startDate} – ${d.endDate ?? "No end date"}`],
            ...(d.type === "SEARCH"
              ? ([
                  ["Networks", ["Google Search", d.networks.partners && "Search partners", d.networks.display && "Display Network"].filter(Boolean).join(", ")],
                  ["AI Max", d.aiMax.enabled ? `On (text customization ${d.aiMax.textCustomization ? "on" : "off"}, final URL expansion ${d.aiMax.finalUrlExpansion ? "on" : "off"})` : "Off"],
                  ["Ad groups", `${d.adGroups.length} ad group(s), ${kwCount} keyword(s), ${d.adGroups.reduce((n, g) => n + g.ads.length, 0)} ad(s)`],
                  ["Assets", `${d.sitelinks.length} sitelinks, ${d.callouts.filter(Boolean).length} callouts${d.snippet.header ? ", 1 structured snippet" : ""}${d.businessName ? ", business name" : ""}`],
                ] as Array<[string, string]>)
              : []),
            ...(d.type === "PERFORMANCE_MAX" ? ([["Asset group", `${d.assetGroup.name}: ${d.assetGroup.headlines.filter(Boolean).length} headlines, ${d.assetGroup.images.length} images, ${d.assetGroup.videos.length} videos, ${d.assetGroup.searchThemes.length} search themes`]] as Array<[string, string]>) : []),
            ...(lsa
              ? ([
                  ["Job types", lsaOf(d).jobTypes.length ? lsaOf(d).jobTypes.join(", ") : "All job types"],
                  ["Lead types", ["Phone calls", lsaOf(d).messageLeads && "Messages", lsaOf(d).bookingLeads && "Bookings"].filter(Boolean).join(", ")],
                  ["Business Profile", ctx.customer?.links.businessProfileId ?? "Not linked"],
                ] as Array<[string, string]>)
              : []),
            ...(d.type && d.type !== "SEARCH" && d.type !== "PERFORMANCE_MAX" && !lsa ? ([["Ad group", `${d.adGroup.name}${d.creatives.length ? `, ${d.creatives.length} ad(s)` : ""}`]] as Array<[string, string]>) : []),
          ]}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          {(lsa ? ["serviceArea", "jobTypes", "budgetAndBidding"] : ["bidding", "settings", "budget"]).map((s) => (
            <GButton key={s} size="sm" variant="text" onClick={() => goTo(s)}>
              Edit {STEP_LABELS[s]?.toLowerCase()}
            </GButton>
          ))}
        </div>
      </GCard>
    </div>
  );
}
