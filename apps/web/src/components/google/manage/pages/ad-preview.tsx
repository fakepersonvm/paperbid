"use client";
// Ad Preview and Diagnosis (Tools > Troubleshooting): preview a search without accruing impressions and see whether
// your ad would show, and if not, why (keyword doesn't match, negative keyword, paused, disapproved/under review,
// location, ad schedule, budget, billing). Uses the delivery team's `google.adPreview` query when available and a
// local diagnosis otherwise. Source: https://support.google.com/google-ads/answer/6150271 (verified 2026-11).
// OWNER: google ui-manage.

import { useMemo, useState } from "react";
import { CircleCheck, CircleAlert, Search } from "lucide-react";
import { query, type SimState } from "@paperbid/engine";
import { cn } from "@/components/ui/cn";
import { model, spec, type GoogleCampaign, type GoogleResponsiveSearchAd } from "@/components/google/shell/engine";
import { CoachTip, GButton, GInput, GSelect, Notice } from "@/components/google/shell/ui";
import { ManageFrame, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { displayUrl } from "../lib/entities";
import { negativeBlocks, negativesFor, norm } from "../lib/search-terms";

export function AdPreviewPage() {
  return <ManageFrame>{(s) => <AdPreviewView s={s} />}</ManageFrame>;
}

interface Diagnosis {
  showing: boolean;
  campaign?: GoogleCampaign;
  ad?: GoogleResponsiveSearchAd;
  keyword?: string;
  reasons: Array<{ title: string; body: string }>;
}

const stem = (w: string) => w.replace(/(ies)$/, "y").replace(/(es|s)$/, "");
const toks = (t: string) => norm(t).replace(/[^\p{L}\p{N}\s]/gu, "").split(" ").filter(Boolean);

function matches(term: string, text: string, mt: "BROAD" | "PHRASE" | "EXACT"): boolean {
  const a = toks(term).map(stem);
  const b = toks(text).map(stem);
  if (!b.length) return false;
  if (mt === "EXACT") return a.length === b.length && [...a].sort().join(" ") === [...b].sort().join(" ");
  if (mt === "PHRASE") {
    for (let i = 0; i + b.length <= a.length; i++) if (b.every((w, j) => a[i + j] === w)) return true;
    return false;
  }
  const hit = b.filter((w) => a.includes(w)).length;
  return hit >= Math.ceil(b.length / 2);
}

function inSchedule(s: SimState, c: GoogleCampaign): boolean {
  const sched = model.campaignCriteriaOf(s, c.id, "AD_SCHEDULE");
  if (!sched.length) return true;
  const d = new Date(s.now);
  const day = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][d.getUTCDay()];
  const mins = d.getUTCHours() * 60;
  return sched.some((x) => x.target.kind === "AD_SCHEDULE" && x.target.dayOfWeek === day && x.target.startHour * 60 + x.target.startMinute <= mins && mins < x.target.endHour * 60 + x.target.endMinute);
}

function diagnose(s: ReadyScope, term: string, geoId: number, device: string): Diagnosis {
  const g = s.state.google;
  const today = s.today;
  const reasons: Diagnosis["reasons"] = [];
  const acct = s.state.accounts[s.customerId];
  if (acct && (acct.status === "unsettled" || acct.balance <= 0)) return { showing: false, reasons: [{ title: "Account not active", body: "Your ads aren't running because there's a problem with your billing (paper-money balance is $0.00)." }] };
  const campaigns = Object.values(g.campaigns).filter((c) => c.customerId === s.customerId && c.type === "SEARCH" && !c.isDraft && c.status !== "REMOVED");
  if (!campaigns.length) return { showing: false, reasons: [{ title: "No Search campaigns", body: "Ad Preview checks Search campaigns. Create a Search campaign with keywords and ads." }] };
  const geo = spec.GEO_TARGETS.find((x) => x.id === geoId);
  let best: Diagnosis | null = null;
  for (const c of campaigns) {
    const kws = Object.values(g.adGroupCriteria).filter((k) => k.campaignId === c.id && !k.negative && k.target.kind === "KEYWORD" && k.status !== "REMOVED");
    const match = kws.find((k) => k.target.kind === "KEYWORD" && matches(term, k.target.text, k.target.matchType));
    if (!match) continue;
    const kwText = match.target.kind === "KEYWORD" ? model.formatKeyword(match.target.text, match.target.matchType) : "";
    const ag = g.adGroups[match.adGroupId];
    const why = (title: string, body: string): Diagnosis => ({ showing: false, campaign: c, keyword: kwText, reasons: [{ title, body }] });
    let d: Diagnosis | null = null;
    if (c.status === "PAUSED") d = why("Campaign paused", `"${c.name}" is paused.`);
    else if (model.campaignFlight(c, today) === "PENDING") d = why("Campaign pending", `"${c.name}" starts on ${c.startDate}.`);
    else if (model.campaignFlight(c, today) === "ENDED") d = why("Campaign ended", `"${c.name}" ended on ${c.endDate}.`);
    else if (!ag || ag.status !== "ENABLED") d = why("Ad group paused", `The ad group "${ag?.name ?? ""}" isn't enabled.`);
    else if (match.status === "PAUSED") d = why("Keyword paused", `${kwText} matches, but it's paused.`);
    else if (negativesFor(s.state, c.id, ag.id).some((n) => negativeBlocks(term, n))) d = why("Negative keyword", "A negative keyword is preventing your ad from showing for this search.");
    else {
      const ads = model.adsOf(s.state, ag.id).filter((a): a is GoogleResponsiveSearchAd => a.status === "ENABLED" && a.type === "RESPONSIVE_SEARCH_AD");
      const ok = ads.filter((a) => a.policy.approvalStatus === "APPROVED" || a.policy.approvalStatus === "APPROVED_LIMITED" || a.policy.reviewStatus === "ELIGIBLE_MAY_SERVE");
      const locs = model.campaignCriteriaOf(s.state, c.id, "LOCATION").filter((x) => !x.negative);
      const excluded = model.campaignCriteriaOf(s.state, c.id, "LOCATION").filter((x) => x.negative && x.target.kind === "LOCATION" && x.target.geoTargetConstantId === geoId);
      const covers = (targetId: number) => {
        if (targetId === geoId) return true;
        const t = spec.GEO_TARGETS.find((x) => x.id === targetId);
        return !!t && !!geo && geo.canonicalName.endsWith(t.canonicalName);
      };
      const inLoc = !locs.length || locs.some((x) => x.target.kind === "LOCATION" && covers(x.target.geoTargetConstantId));
      const devMod = model.campaignCriteriaOf(s.state, c.id, "DEVICE").find((x) => x.target.kind === "DEVICE" && x.target.device === device)?.bidModifier;
      const budget = g.budgets[c.budgetId];
      if (!ads.length) d = why("No ads", "This ad group has no enabled responsive search ads.");
      else if (!ok.length) d = why(ads.some((a) => a.policy.approvalStatus === "DISAPPROVED") ? "Ad disapproved" : "Ad under review", ads.some((a) => a.policy.approvalStatus === "DISAPPROVED") ? "Your ads in this ad group are disapproved. Fix them in Policy manager." : "Your ads are still being reviewed. Most reviews finish within one business day.");
      else if (excluded.length || !inLoc) d = why("Location not targeted", `Your campaign doesn't target ${geo?.canonicalName ?? "this location"}.`);
      else if (devMod === 0) d = why("Device excluded", "Your campaign has a −100% bid adjustment for this device.");
      else if (!inSchedule(s.state, c)) d = why("Outside ad schedule", "Your ad schedule doesn't include the current time.");
      else if (budget && budget.period === "DAILY" && budget.amount && budget.serving.spentToday >= model.maxDailyCharge(budget.amount)) d = why("Budget limited", "Your campaign reached its daily spending limit for today.");
      else if (match.servingStatus === "BELOW_FIRST_PAGE_BID" || match.servingStatus === "RARELY_SHOWN_LOW_QUALITY_SCORE") d = { showing: false, campaign: c, keyword: kwText, ad: ok[0], reasons: [{ title: "Low Ad Rank", body: "Your ad isn't showing because its Ad Rank is too low. Improve ad quality or raise your bid." }] };
      else d = { showing: true, campaign: c, keyword: kwText, ad: ok[0], reasons: [] };
    }
    if (d.showing) return d;
    best ??= d;
  }
  if (best) return best;
  reasons.push({ title: "Keyword doesn't match", body: "None of your enabled keywords match this search. Add a keyword, use broader match types, or turn on AI Max search term matching." });
  return { showing: false, reasons };
}

function tryEngine(state: SimState, params: Record<string, unknown>): unknown {
  try {
    return query(state, "google.adPreview", params);
  } catch {
    return null;
  }
}

function AdPreviewView({ s }: { s: ReadyScope }) {
  const [term, setTerm] = useState("");
  const [geo, setGeo] = useState(2840);
  const [lang, setLang] = useState(1000);
  const [device, setDevice] = useState("MOBILE");
  const [submitted, setSubmitted] = useState<{ term: string; geo: number; device: string; lang: number } | null>(null);
  const result = useMemo(() => {
    if (!submitted) return null;
    const engine = tryEngine(s.state, { customerId: s.customerId, query: submitted.term, geoTargetConstantId: submitted.geo, device: submitted.device, language: submitted.lang }) as { showing?: boolean; reasons?: Array<{ title?: string; message?: string; body?: string }> } | null;
    const local = diagnose(s, submitted.term, submitted.geo, submitted.device);
    if (engine && typeof engine.showing === "boolean") {
      const reasons = (engine.reasons ?? []).map((r) => ({ title: r.title ?? "Diagnosis", body: r.body ?? r.message ?? "" }));
      return { ...local, showing: engine.showing, reasons: reasons.length ? reasons : local.reasons };
    }
    return local;
  }, [submitted, s]);
  const brand = s.account ? s.state.brands[s.account.brandId] : undefined;
  return (
    <>
      <PageHeader scope={s} title="Ad Preview and Diagnosis" showScope={false} showDate={false} />
      <div className="space-y-4 px-4 pb-8 sm:px-6">
        <CoachTip title="Don't search for your own ads">
          Searching for your own ads on Google adds impressions without clicks, which can lower your CTR. Use this tool instead: it previews results without counting impressions.
        </CoachTip>
        <form
          className="flex flex-wrap items-end gap-3 rounded-lg border border-(--g-border) bg-(--g-surface) p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (term.trim()) setSubmitted({ term: term.trim(), geo, device, lang });
          }}
        >
          <label className="block min-w-64 flex-1 text-[13px]">
            <span className="mb-1 block text-xs font-medium text-(--g-text-2)">Search term</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-(--g-text-2)" aria-hidden="true" />
              <GInput value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Enter a search term" className="pl-9" />
            </span>
          </label>
          <label className="block text-[13px]">
            <span className="mb-1 block text-xs font-medium text-(--g-text-2)">Location</span>
            <GSelect value={geo} onChange={(e) => setGeo(Number(e.target.value))}>
              {spec.GEO_TARGETS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.canonicalName.replace(/,/g, ", ")}
                </option>
              ))}
            </GSelect>
          </label>
          <label className="block text-[13px]">
            <span className="mb-1 block text-xs font-medium text-(--g-text-2)">Language</span>
            <GSelect value={lang} onChange={(e) => setLang(Number(e.target.value))}>
              {spec.LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </GSelect>
          </label>
          <label className="block text-[13px]">
            <span className="mb-1 block text-xs font-medium text-(--g-text-2)">Device</span>
            <GSelect value={device} onChange={(e) => setDevice(e.target.value)}>
              {spec.DEVICES.filter((d) => d.id !== "CONNECTED_TV").map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </GSelect>
          </label>
          <GButton type="submit" variant="primary" disabled={!term.trim()}>
            Preview
          </GButton>
        </form>
        {result && submitted && (
          <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
            <section aria-label="Search results preview" className={cn("rounded-lg border border-(--g-border) bg-(--g-surface) p-5", device === "MOBILE" && "mx-auto w-full max-w-sm")}>
              <p className="mb-3 flex items-center gap-2 rounded-full border border-(--g-border) px-4 py-2 text-sm">
                <Search className="size-4 text-(--g-text-2)" aria-hidden="true" />
                {submitted.term}
              </p>
              {result.showing && result.ad ? (
                <article className="mb-5">
                  <p className="text-xs font-bold">Sponsored</p>
                  <p className="mt-1 flex items-center gap-2 text-[13px]">
                    <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-full bg-(--g-surface-3) text-[11px]">
                      {(brand?.name ?? "A").charAt(0)}
                    </span>
                    <span>
                      <span className="block leading-tight">{brand?.name ?? "Your business"}</span>
                      <span className="block text-xs leading-tight text-(--g-text-2)">{displayUrl(result.ad.finalUrls[0], result.ad.path1, result.ad.path2)}</span>
                    </span>
                  </p>
                  <h3 className="mt-1 text-lg leading-6 text-[#1c2f9c] dark:text-[#a4b0f5]">{result.ad.headlines.filter((h) => h.pinnedField === "HEADLINE_1").concat(result.ad.headlines.filter((h) => h.pinnedField !== "HEADLINE_1")).slice(0, 3).map((h) => h.text).join(" | ")}</h3>
                  <p className="text-[13px] text-(--g-text-2)">{result.ad.descriptions.slice(0, 2).map((d) => d.text).join(" ")}</p>
                </article>
              ) : null}
              {[1, 2, 3].map((i) => (
                <div key={i} className="mb-4 space-y-1.5" aria-hidden="true">
                  <div className="h-3 w-40 rounded bg-(--g-surface-3)" />
                  <div className="h-4 w-72 max-w-full rounded bg-(--g-surface-3)" />
                  <div className="h-3 w-full rounded bg-(--g-surface-2)" />
                </div>
              ))}
              <p className="text-center text-xs text-(--g-text-3)">Simulated preview. Organic results are placeholders.</p>
            </section>
            <aside className="rounded-lg border border-(--g-border) bg-(--g-surface) p-4 text-[13px]">
              <h2 className="flex items-center gap-2 text-[15px] font-medium">
                {result.showing ? <CircleCheck className="size-5 text-(--g-green)" aria-hidden="true" /> : <CircleAlert className="size-5 text-(--g-red)" aria-hidden="true" />}
                {result.showing ? "Your ad is showing" : "Your ad isn't showing"}
              </h2>
              {result.campaign && (
                <dl className="mt-3 space-y-1">
                  <div>
                    <dt className="inline text-(--g-text-2)">Campaign: </dt>
                    <dd className="inline">{result.campaign.name}</dd>
                  </div>
                  {result.keyword && (
                    <div>
                      <dt className="inline text-(--g-text-2)">Keyword: </dt>
                      <dd className="inline">{result.keyword}</dd>
                    </div>
                  )}
                </dl>
              )}
              {result.reasons.map((r) => (
                <Notice key={r.title} tone={result.showing ? "info" : "warning"} className="mt-3">
                  <span className="block font-medium">{r.title}</span>
                  {r.body}
                </Notice>
              ))}
              {result.showing && <p className="mt-3 text-(--g-text-2)">Whether your ad shows on a real search also depends on the auction at that moment, so it can vary.</p>}
            </aside>
          </div>
        )}
      </div>
    </>
  );
}
