"use client";
// OWNER: meta ui-create. Right-column cards of the ad set editor: "Audience definition" gauge and
// "Estimated daily results", as Ads Manager shows them while you build an ad set. Data comes from the
// delivery team's estimate queries with a market-model fallback (lib/meta/create/estimates.ts).

import { useMemo } from "react";
import type { ReactNode } from "react";
import { useSimState } from "@/lib/sim/provider";
import { estimateAudience, estimateDailyResults } from "@/lib/meta/create/estimates";
import { compact } from "@/lib/meta/create/format";
import { formatAudienceRange, type MetaAdSetEditable, type MetaCampaignEditable } from "@/lib/meta/create/engine";
import { InfoTip } from "../ui/primitives";
import { toZonedDate } from "@/lib/sim/display-zone.ts";

const BREADTH_COPY = {
  too_narrow: { label: "Your audience selection is too specific for your ad to be delivered.", pos: 0.06, tone: "var(--m-red)" },
  specific: { label: "Your audience selection is fairly specific.", pos: 0.28, tone: "var(--m-yellow)" },
  defined: { label: "Your audience is defined.", pos: 0.52, tone: "var(--m-green)" },
  broad: { label: "Your audience selection is fairly broad.", pos: 0.82, tone: "var(--m-green)" },
} as const;

function Card({ title, info, children }: { title: string; info?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-(--m-rule) bg-(--m-card) p-4">
      <h3 className="mb-3 flex items-center gap-1.5 text-[15px] font-bold text-(--m-ink)">
        {title}
        {info && <InfoTip text={info} />}
      </h3>
      {children}
    </section>
  );
}

function Gauge({ pos }: { pos: number }) {
  const angle = Math.PI * (1 - pos);
  const x = 60 + 44 * Math.cos(angle);
  const y = 60 - 44 * Math.sin(angle);
  return (
    <div className="w-40 text-(--m-ink)">
    <svg viewBox="0 0 120 66" className="w-full" role="img" aria-label="Audience definition gauge">
      <path d="M 12 60 A 48 48 0 0 1 36 18.4" stroke="var(--m-yellow)" strokeWidth="9" fill="none" strokeLinecap="round" />
      <path d="M 39 16.6 A 48 48 0 0 1 81 16.6" stroke="var(--m-green)" strokeWidth="9" fill="none" />
      <path d="M 84 18.4 A 48 48 0 0 1 108 60" stroke="var(--m-yellow)" strokeWidth="9" fill="none" strokeLinecap="round" />
      <line x1="60" y1="60" x2={x} y2={y} stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="60" cy="60" r="4" fill="currentColor" />
    </svg>
      {/* Labels sit below the arc ends (outside the SVG) so they never touch the arc or needle. */}
      <div className="mt-1 flex justify-between px-0.5 text-[11px] leading-none text-(--m-ink-3)" aria-hidden="true">
        <span>Specific</span>
        <span>Broad</span>
      </div>
    </div>
  );
}

export function AudienceDefinitionCard({ accountId, campaign, adSet }: { accountId: string; campaign: MetaCampaignEditable; adSet: MetaAdSetEditable }) {
  const state = useSimState();
  const key = JSON.stringify([adSet.audience, adSet.placements, campaign.specialAdCategories]);
  const est = useMemo(
    () => estimateAudience(state, accountId, adSet.audience, campaign.specialAdCategories, adSet.placements),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, accountId, state?.brands, state?.meta.customAudiences],
  );
  if (!est) return null;
  const copy = BREADTH_COPY[est.breadth];
  return (
    <Card title="Audience definition" info="Estimated audience size is based on your targeting and placement selections. With Advantage+ audience, the estimate reflects your audience controls since delivery can go beyond your suggestions.">
      <div className="flex flex-col items-center">
        <Gauge pos={copy.pos} />
        <p className="mt-1 text-center text-[13px] font-semibold text-(--m-ink)">{copy.label}</p>
      </div>
      <div className="mt-3 border-t border-(--m-rule-2) pt-3 text-[13px]">
        <p className="text-(--m-ink-3)">Estimated audience size</p>
        <p className="mt-0.5 font-bold text-(--m-ink)">{est.upper < 1000 ? "Below 1,000" : `${est.lower.toLocaleString("en-US")} - ${est.upper.toLocaleString("en-US")}`}</p>
        {adSet.audience.advantageAudience && <p className="mt-1 text-[12px] text-(--m-ink-3)">Advantage+ audience can reach beyond your audience suggestions.</p>}
        {est.warnings.slice(0, 3).map((w) => (
          <p key={w} className="mt-1.5 text-[12px] leading-4 text-(--m-yellow)">
            {w}
          </p>
        ))}
        <p className="mt-2 text-[11px] leading-4 text-(--m-ink-3)">Estimates may vary significantly over time based on your targeting selections and available data.</p>
      </div>
    </Card>
  );
}

export function DailyResultsCard({ accountId, campaign, adSet, adSetId }: { accountId: string; campaign: MetaCampaignEditable; adSet: MetaAdSetEditable; adSetId: string | null }) {
  const state = useSimState();
  const day = state ? toZonedDate(state.now) : undefined;
  const key = JSON.stringify([campaign.budget, campaign.advantageCampaignBudget, campaign.objective, adSet.budget, adSet.performanceGoal, adSet.audience, adSet.placements, adSet.schedule, adSet.conversionEvent]);
  const res = useMemo(
    () => {
      const aud = estimateAudience(state, accountId, adSet.audience, campaign.specialAdCategories, adSet.placements);
      return estimateDailyResults(state, accountId, campaign, adSet, adSetId, aud);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, accountId, adSetId, day],
  );
  if (!res) return null;
  const bar = (lo: number, hi: number, max: number) => (
    <div className="relative mt-1.5 h-1.5 rounded-full bg-(--m-rule-2)">
      <div className="absolute h-1.5 rounded-full bg-(--m-blue)" style={{ left: `${Math.min(95, (lo / max) * 100)}%`, width: `${Math.max(5, ((hi - lo) / max) * 100)}%` }} />
    </div>
  );
  return (
    <Card title="Estimated daily results" info="The accuracy of estimates is based on factors like past campaign data, the budget you entered, market data, targeting criteria and ad placements. Numbers are provided to give you an idea of performance for your budget, but are only estimates and don't guarantee results.">
      {!res.available ? (
        <p className="text-[13px] text-(--m-ink-3)">{res.note ?? "Estimated daily results aren't available for this ad set."}</p>
      ) : (
        <div className="space-y-3 text-[13px]">
          {res.reach && (
            <div>
              <p className="flex items-center justify-between">
                <span className="text-(--m-ink-2)">Reach</span>
                <span className="font-bold">
                  {compact(res.reach.lower)}-{compact(res.reach.upper)}
                </span>
              </p>
              {bar(res.reach.lower, res.reach.upper, res.reach.upper * 1.25)}
            </div>
          )}
          {res.results ? (
            <div>
              <p className="flex items-center justify-between gap-2">
                <span className="text-(--m-ink-2)">{res.results.label}</span>
                <span className="font-bold">
                  {compact(res.results.lower)}-{compact(res.results.upper)}
                </span>
              </p>
              {bar(res.results.lower, res.results.upper, Math.max(1, res.results.upper * 1.25))}
            </div>
          ) : (
            <p className="text-[12px] text-(--m-ink-3)">{res.note ?? "Results estimate not available."}</p>
          )}
          {res.source === "market" && <p className="text-[11px] leading-4 text-(--m-ink-3)">Estimate from market benchmarks for this business. Late-November auctions are more expensive than usual.</p>}
        </div>
      )}
    </Card>
  );
}

export function AudienceSizeInline({ lower, upper }: { lower: number; upper: number }) {
  return <span>{formatAudienceRange(lower, upper)}</span>;
}
