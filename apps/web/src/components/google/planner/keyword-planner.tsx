"use client";
// Keyword Planner (simulated): Discover new keywords (from keywords or a website), Get search volume and
// forecasts, keyword ideas table with refine/filters, add to plan, forecasts with a bid curve, saved plans,
// and create a Search campaign from a plan. Columns and rounding follow spec/keyword-planner.ts. Sources:
// https://support.google.com/google-ads/answer/7337243 , https://support.google.com/google-ads/answer/3022575 .
// Verified 2026-11. OWNER: google ui-create.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowLeft, Download, Globe, Search, TrendingUp, Trash2 } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { GBanner, GButton, GCard, GCheckbox, GChip, GDialog, GEmpty, GField, GInput, GPage, GRadio, GSelect, GSpinner, GTable, GTabs, GTextField, GTextarea, KeyValue, type GColumn } from "@/components/google/create/ui";
import { safeQuery, useGHref, useGRun, useGoogle, useParam } from "@/components/google/create/hooks";
import { GEO_TARGETS, KEYWORD_PLANNER, LANGUAGES, MATCH_TYPES, addDays, type KeywordMatchType } from "@/components/google/create/lib/engine";
import { engineForecast, ideaRows, seedsFromUrl, type IdeaRow } from "@/components/google/create/lib/planner";
import { parseKeywordBox } from "@/components/google/create/lib/keywords";
import { decimal, gDate, money, num, pct } from "@/components/google/create/lib/format";
import { NoAccount } from "@/components/google/create/wizard/campaign-wizard";
import { emptyPlan, planKey, useWorkingPlan, writeWorkingPlan, type WorkingPlan } from "./working-plan";
import { csvCell } from "@/components/google/manage/lib/report";

function Targeting({ geo, lang, network, onGeo, onLang, onNetwork }: { geo: number; lang: number; network: string; onGeo(v: number): void; onLang(v: number): void; onNetwork(v: string): void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Globe className="size-4 text-(--g-text-2)" aria-hidden="true" />
      <GSelect className="w-56" value={String(geo)} onChange={(e) => onGeo(Number(e.target.value))} options={GEO_TARGETS.map((g) => ({ value: String(g.id), label: g.canonicalName.split(",").join(", ") }))} aria-label="Location" />
      <GSelect className="w-40" value={String(lang)} onChange={(e) => onLang(Number(e.target.value))} options={LANGUAGES.map((l) => ({ value: String(l.id), label: l.name }))} aria-label="Language" />
      <GSelect className="w-56" value={network} onChange={(e) => onNetwork(e.target.value)} options={[{ value: "GOOGLE_SEARCH", label: "Google" }, { value: "GOOGLE_SEARCH_AND_PARTNERS", label: "Google and search partners" }]} aria-label="Network" />
    </div>
  );
}

export function KeywordPlannerHome() {
  const ctx = useGoogle();
  const href = useGHref();
  const router = useRouter();
  const [open, setOpen] = useState<"discover" | "volume" | null>(null);
  const [mode, setMode] = useState<"KEYWORDS" | "WEBSITE">("KEYWORDS");
  const [seeds, setSeeds] = useState<string[]>([]);
  const [seedDraft, setSeedDraft] = useState("");
  const [url, setUrl] = useState("");
  const [scope, setScope] = useState("Use the entire site");
  const [volText, setVolText] = useState("");
  const [geo, setGeo] = useState(2840);
  const [lang, setLang] = useState(1000);
  const [net, setNet] = useState("GOOGLE_SEARCH");
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const addSeed = () => {
    const items = seedDraft.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    setSeeds((s) => [...new Set([...s, ...items])].slice(0, KEYWORD_PLANNER.discoverModes[0].maxSeeds));
    setSeedDraft("");
  };
  return (
    <GPage title="Keyword Planner" subtitle="Get keyword ideas and forecasts for your Search campaigns" width="narrow" actions={<GLink href={href("/google/aw/keywordplanner/plans")}>Saved plans</GLink>}>
      <div className="grid gap-4 md:grid-cols-2">
        {KEYWORD_PLANNER.entryPoints.map((e) => (
          <button key={e.id} type="button" onClick={() => setOpen(e.id === "DISCOVER" ? "discover" : "volume")} className={cn("rounded-lg border bg-(--g-surface) p-6 text-left hover:shadow-md", open === (e.id === "DISCOVER" ? "discover" : "volume") ? "border-(--g-primary) ring-2 ring-(--g-primary)" : "border-(--g-border)")}>
            {e.id === "DISCOVER" ? <Search className="mb-3 size-7 text-(--g-primary)" /> : <TrendingUp className="mb-3 size-7 text-(--g-primary)" />}
            <p className="text-base font-medium">{e.label}</p>
            <p className="mt-1 text-sm text-(--g-text-2)">{e.description}</p>
          </button>
        ))}
      </div>
      {open === "discover" && (
        <GCard className="mt-5" title="Discover new keywords">
          <GTabs<"KEYWORDS" | "WEBSITE">
            tabs={[
              { id: "KEYWORDS", label: "Start with keywords" },
              { id: "WEBSITE", label: "Start with a website" },
            ]}
            value={mode}
            onChange={setMode}
          />
          {mode === "KEYWORDS" ? (
            <div className="space-y-3">
              <p className="text-sm text-(--g-text-2)">Enter products or services closely related to your business (up to {KEYWORD_PLANNER.discoverModes[0].maxSeeds}).</p>
              <div className="flex gap-2">
                <GInput value={seedDraft} onChange={(e) => setSeedDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSeed())} placeholder="Try &quot;meal delivery&quot; or &quot;leather boots&quot;" />
                <GButton onClick={addSeed}>Add</GButton>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {seeds.map((s) => (
                  <GChip key={s} onRemove={() => setSeeds(seeds.filter((x) => x !== s))}>
                    {s}
                  </GChip>
                ))}
              </div>
              <GTextField label="Enter a site to filter unrelated keywords" optional value={url} onChange={setUrl} placeholder={ctx.brand?.website ?? "https://www.example.com"} double={false} />
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-(--g-text-2)">Enter a domain or a page to see keyword ideas based on its content.</p>
              <GTextField value={url} onChange={setUrl} placeholder={ctx.brand?.website ?? "https://www.example.com"} double={false} />
              <div className="flex gap-6">
                {KEYWORD_PLANNER.discoverModes[1].scopes.map((s) => (
                  <GRadio key={s} name="scope" value={s} checked={scope === s} onChange={setScope} label={s} />
                ))}
              </div>
            </div>
          )}
          <div className="mt-4 flex items-center justify-between gap-3">
            <Targeting geo={geo} lang={lang} network={net} onGeo={setGeo} onLang={setLang} onNetwork={setNet} />
            <GButton
              variant="primary"
              disabled={mode === "KEYWORDS" ? seeds.length === 0 && !seedDraft.trim() : !url.trim()}
              onClick={() => {
                const s = [...seeds, ...seedDraft.split(/[,\n]/).map((x) => x.trim()).filter(Boolean)];
                router.push(href("/google/aw/keywordplanner/ideas", { seeds: mode === "KEYWORDS" ? s.join(",") : null, url: url.trim() || null, geo, lang, net }));
              }}
            >
              Get results
            </GButton>
          </div>
        </GCard>
      )}
      {open === "volume" && (
        <GCard className="mt-5" title="Get search volume and forecasts">
          <p className="mb-2 text-sm text-(--g-text-2)">Enter or paste your keywords, one per line or separated by commas.</p>
          <GTextarea rows={8} value={volText} onChange={(e) => setVolText(e.target.value)} placeholder={"house cleaning\n[maid service]\n\"deep cleaning\""} />
          <div className="mt-4 flex items-center justify-between gap-3">
            <Targeting geo={geo} lang={lang} network={net} onGeo={setGeo} onLang={setLang} onNetwork={setNet} />
            <GButton
              variant="primary"
              disabled={!volText.trim()}
              onClick={() => {
                const parsed = parseKeywordBox(volText.split(",").join("\n")).filter((k) => !k.error && !k.duplicate);
                const key = planKey(ctx.state?.id, ctx.accountId);
                writeWorkingPlan(key, { ...emptyPlan(), geoTargetConstantIds: [geo], languageConstantIds: [lang], network: net as WorkingPlan["network"], keywords: parsed.map((k) => ({ text: k.text, matchType: k.matchType, maxCpc: null, adGroup: "Ad group 1" })) });
                router.push(href("/google/aw/keywordplanner/forecast"));
              }}
            >
              Get started
            </GButton>
          </div>
        </GCard>
      )}
    </GPage>
  );
}

function GLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex h-9 items-center rounded-full border border-(--g-border) bg-(--g-surface) px-5 text-sm font-medium text-(--g-primary) hover:bg-(--g-hover)">
      {children}
    </Link>
  );
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 60},${18 - (v / max) * 16}`).join(" ");
  return (
    <svg width="60" height="20" aria-hidden="true" className="inline-block align-middle">
      <polyline points={pts} fill="none" stroke="var(--g-primary)" strokeWidth="1.5" />
    </svg>
  );
}

export function KeywordIdeasPage() {
  const ctx = useGoogle();
  const href = useGHref();
  const run = useGRun();
  const seedsParam = useParam("seeds");
  const urlParam = useParam("url");
  const geo = Number(useParam("geo") ?? 2840);
  const lang = Number(useParam("lang") ?? 1000);
  const net = useParam("net") ?? "GOOGLE_SEARCH";
  const [brandFilter, setBrandFilter] = useState<"ALL" | "NON_BRAND" | "BRAND">("ALL");
  const [excludeAccount, setExcludeAccount] = useState(false);
  const [minVol, setMinVol] = useState("");
  const [comp, setComp] = useState<string>("ALL");
  const [textFilter, setTextFilter] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [match, setMatch] = useState<KeywordMatchType>("BROAD");
  const [agOpen, setAgOpen] = useState(false);
  const [agId, setAgId] = useState("");
  const [sort, setSort] = useState<"relevance" | "volume" | "bid">("relevance");
  const key = planKey(ctx.state?.id, ctx.accountId);
  const plan = useWorkingPlan(key);
  const exact = (ctx.account?.amountSpent ?? 0) >= KEYWORD_PLANNER.exactVolumeMinSpend;
  const accountKeywords = useMemo(() => new Set(Object.values(ctx.g.adGroupCriteria).filter((k) => k.customerId === ctx.accountId && k.target.kind === "KEYWORD" && !k.negative && k.status !== "REMOVED").map((k) => (k.target as { text: string }).text.toLowerCase())), [ctx.g, ctx.accountId]);
  const seeds = useMemo(() => {
    const s = (seedsParam ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    return s.length ? s : ctx.brand && urlParam ? seedsFromUrl(ctx.brand, urlParam) : [];
  }, [seedsParam, urlParam, ctx.brand]);
  const rows = useMemo(() => {
    if (!ctx.brand) return [];
    // Prefer the delivery team's query (market conditions, geo/language factors, your impression share); fall back to the local model.
    type EngRow = { keyword: string; avgMonthlySearches: number | null; avgMonthlySearchesRange: string; threeMonthChange: number | null; yoyChange: number | null; competition: "Low" | "Medium" | "High"; competitionIndex: number; adImpressionShare: number | null; topOfPageBidLow: number; topOfPageBidHigh: number; accountStatus: string | null; brandOrNonBrand: string; theme: string; monthlySearchVolumes: Array<{ searches: number }> };
    const eng = safeQuery<{ keywordsYouProvided?: EngRow[]; keywordIdeas?: EngRow[] }>(ctx.state, "google.keywordPlanner.ideas", { customerId: ctx.accountId, seeds, url: urlParam ?? undefined, geoTargetConstantIds: [geo], languageConstantIds: [lang], network: net, includeBrand: true, limit: 300 });
    const engRows = [...(eng?.keywordsYouProvided ?? []), ...(eng?.keywordIdeas ?? [])];
    if (engRows.length)
      return engRows.map((r): IdeaRow & { impressionShare: number | null } => {
        const monthly = r.monthlySearchVolumes.map((m) => m.searches);
        const avg = r.avgMonthlySearches ?? Math.round(monthly.reduce((a, b) => a + b, 0) / Math.max(1, monthly.length));
        return {
          keyword: r.keyword,
          avgMonthlySearches: avg,
          volumeLabel: r.avgMonthlySearches != null ? r.avgMonthlySearches.toLocaleString("en-US") : r.avgMonthlySearchesRange,
          threeMonthChange: r.threeMonthChange == null ? null : Math.round(r.threeMonthChange * 100),
          yoyChange: r.yoyChange == null ? null : Math.round(r.yoyChange * 100),
          competition: r.competition,
          competitionIndex: Math.round(r.competitionIndex),
          topOfPageBidLow: r.topOfPageBidLow,
          topOfPageBidHigh: r.topOfPageBidHigh,
          branded: r.brandOrNonBrand !== "Non-brand",
          theme: r.theme,
          inAccount: r.accountStatus === "In account",
          monthly,
          impressionShare: r.adImpressionShare,
        };
      });
    const base = ideaRows(ctx.brand, seeds, { today: ctx.today, exactVolumes: exact, accountKeywords });
    const geoW = GEO_TARGETS.find((g) => g.id === geo)?.populationWeight ?? 1;
    return base.map((r) => ({ ...(geoW === 1 ? r : { ...r, avgMonthlySearches: Math.round(r.avgMonthlySearches * geoW), monthly: r.monthly.map((m) => Math.round(m * geoW)) }), impressionShare: null as number | null }));
  }, [ctx.brand, ctx.state, ctx.accountId, ctx.today, seeds, urlParam, geo, lang, net, exact, accountKeywords]);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const filtered = rows
    .filter((r) => (brandFilter === "ALL" ? true : brandFilter === "BRAND" ? r.branded : !r.branded))
    .filter((r) => !excludeAccount || !r.inAccount)
    .filter((r) => !minVol || r.avgMonthlySearches >= Number(minVol))
    .filter((r) => comp === "ALL" || r.competition === comp)
    .filter((r) => !textFilter || r.keyword.includes(textFilter.toLowerCase()));
  const sorted = sort === "relevance" ? filtered : [...filtered].sort((a, b) => (sort === "volume" ? b.avgMonthlySearches - a.avgMonthlySearches : b.topOfPageBidHigh - a.topOfPageBidHigh));
  const inPlan = new Set((plan?.keywords ?? []).map((k) => k.text));
  const addToPlan = (texts: string[]) => {
    const p = plan ?? { ...emptyPlan(), geoTargetConstantIds: [geo] };
    const next = { ...p, keywords: [...p.keywords, ...texts.filter((t) => !inPlan.has(t)).map((t) => ({ text: t, matchType: match, maxCpc: null, adGroup: rows.find((r) => r.keyword === t)?.theme || "Ad group 1" }))] };
    writeWorkingPlan(key, next);
    setSelected(new Set());
  };
  const download = () => {
    const header = ["Keyword", "Avg. monthly searches", "Three month change", "YoY change", "Competition", "Competition (indexed value)", "Top of page bid (low range)", "Top of page bid (high range)"];
    // RFC 4180 quoting plus the spreadsheet formula guard (csvCell).
    const lines = [header.map(csvCell).join(","), ...sorted.map((r) => [r.keyword, String(r.avgMonthlySearches), r.threeMonthChange == null ? "" : `${r.threeMonthChange}%`, r.yoyChange == null ? "" : `${r.yoyChange}%`, r.competition, String(r.competitionIndex), String(r.topOfPageBidLow), String(r.topOfPageBidHigh)].map(csvCell).join(","))];
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "Keyword Stats.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const searchAdGroups = Object.values(ctx.g.adGroups).filter((a) => a.customerId === ctx.accountId && a.status !== "REMOVED" && ctx.g.campaigns[a.campaignId]?.type === "SEARCH");
  const cols: GColumn<IdeaRow & { impressionShare: number | null }>[] = [
    { id: "keyword", header: "Keyword (by relevance)", cell: (r) => <span className="text-(--g-text)">{r.keyword}{r.inAccount && <span className="ml-2 rounded bg-(--g-surface-2) px-1 text-[10px] text-(--g-text-2)">In account</span>}{inPlan.has(r.keyword) && <span className="ml-2 rounded bg-(--g-primary-soft) px-1 text-[10px] text-(--g-primary)">In plan</span>}</span> },
    { id: "vol", header: "Avg. monthly searches", align: "right", cell: (r) => (exact ? <span className="inline-flex items-center gap-2"><Spark values={r.monthly} />{num(r.avgMonthlySearches)}</span> : r.volumeLabel) },
    { id: "3m", header: "Three month change", align: "right", cell: (r) => (r.threeMonthChange == null ? "—" : `${r.threeMonthChange}%`) },
    { id: "yoy", header: "YoY change", align: "right", cell: (r) => (r.yoyChange == null ? "—" : `${r.yoyChange}%`) },
    { id: "comp", header: "Competition", cell: (r) => r.competition },
    { id: "ais", header: "Ad impression share", align: "right", cell: (r) => (r.impressionShare != null ? (r.impressionShare < 0.1 ? "<10%" : pct(r.impressionShare, 0)) : "—") },
    { id: "low", header: "Top of page bid (low range)", align: "right", cell: (r) => money(r.topOfPageBidLow) },
    { id: "high", header: "Top of page bid (high range)", align: "right", cell: (r) => money(r.topOfPageBidHigh) },
  ];
  return (
    <GPage
      title="Keyword ideas"
      breadcrumbs={<Link href={href("/google/aw/keywordplanner")} className="inline-flex items-center gap-1 hover:underline"><ArrowLeft className="size-3" /> Keyword Planner</Link>}
      subtitle={seeds.length ? `Showing ideas for: ${seeds.join(", ")}${urlParam ? ` · ${urlParam}` : ""}` : urlParam ? `Showing ideas for ${urlParam}` : "Showing ideas for your business"}
      actions={
        <>
          <GButton size="sm" variant="text" onClick={download}>
            <Download className="size-4" /> Download keyword ideas
          </GButton>
          <GLink href={href("/google/aw/keywordplanner/forecast")}>Forecast ({plan?.keywords.length ?? 0})</GLink>
        </>
      }
    >
      {!exact && <div className="mb-4"><GBanner tone="info">Your account has limited spend history, so search volumes are shown as ranges. Spend more to see exact averages.</GBanner></div>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_240px]">
        <GCard padded={false}>
          <div className="flex flex-wrap items-center gap-2 border-b border-(--g-surface-3) px-4 py-3">
            <GInput className="w-56" placeholder="Filter keywords" value={textFilter} onChange={(e) => setTextFilter(e.target.value)} aria-label="Keyword text filter" />
            <GInput className="w-44" placeholder="Min. avg. monthly searches" value={minVol} onChange={(e) => setMinVol(e.target.value.replace(/\D/g, ""))} aria-label="Minimum searches" />
            <GSelect className="w-40" value={comp} onChange={(e) => setComp(e.target.value)} options={[{ value: "ALL", label: "Any competition" }, { value: "Low", label: "Low" }, { value: "Medium", label: "Medium" }, { value: "High", label: "High" }]} aria-label="Competition" />
            <GSelect className="w-44" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} options={[{ value: "relevance", label: "Sort: Relevance" }, { value: "volume", label: "Sort: Avg. monthly searches" }, { value: "bid", label: "Sort: Top of page bid" }]} aria-label="Sort" />
            <GCheckbox checked={excludeAccount} onChange={setExcludeAccount} label="Exclude keywords in my account" />
            <span className="ml-auto text-xs text-(--g-text-2)">{num(sorted.length)} keyword ideas available</span>
          </div>
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 bg-(--g-primary-soft) px-4 py-2 text-sm">
              <span>{selected.size} selected</span>
              <GSelect className="w-36" value={match} onChange={(e) => setMatch(e.target.value as KeywordMatchType)} options={(["BROAD", "PHRASE", "EXACT"] as const).map((m) => ({ value: m, label: MATCH_TYPES[m].label }))} aria-label="Match type" />
              <GButton size="sm" variant="primary" onClick={() => addToPlan([...selected])}>
                Add keywords to plan
              </GButton>
              {searchAdGroups.length > 0 && (
                <GButton size="sm" variant="outline" onClick={() => setAgOpen(true)}>
                  Add to existing ad group
                </GButton>
              )}
            </div>
          )}
          <GTable columns={cols} rows={sorted} rowKey={(r) => r.keyword} selectable selected={selected} onSelect={setSelected} empty={<GEmpty title="No keyword ideas match your filters" />} />
        </GCard>
        <aside className="space-y-3">
          <GCard title="Refine keywords">
            <p className="mb-2 text-xs font-medium text-(--g-text-2)">{KEYWORD_PLANNER.refineGroups[0]}</p>
            <GRadio name="brand" value="ALL" checked={brandFilter === "ALL"} onChange={() => setBrandFilter("ALL")} label="All" />
            <GRadio name="brand" value="NON_BRAND" checked={brandFilter === "NON_BRAND"} onChange={() => setBrandFilter("NON_BRAND")} label="Non-brands" />
            <GRadio name="brand" value="BRAND" checked={brandFilter === "BRAND"} onChange={() => setBrandFilter("BRAND")} label={`Brands (${ctx.brand?.name ?? ""} and competitors)`} />
          </GCard>
          <GCard title="Themes">
            <div className="flex flex-wrap gap-1.5">
              {[...new Set(rows.map((r) => r.theme).filter(Boolean))].slice(0, 12).map((t) => (
                <GChip key={t} onClick={() => setTextFilter(t.split(" ")[0] ?? "")}>
                  {t}
                </GChip>
              ))}
            </div>
          </GCard>
        </aside>
      </div>
      <GDialog
        open={agOpen}
        onClose={() => setAgOpen(false)}
        title="Add keywords to an existing ad group"
        footer={
          <>
            <GButton variant="text" onClick={() => setAgOpen(false)}>
              Cancel
            </GButton>
            <GButton
              variant="primary"
              disabled={!agId}
              onClick={async () => {
                const r = await run("google.keyword.add", { adGroupId: agId, keywords: [...selected].map((t) => ({ text: t, matchType: match, source: "KEYWORD_PLANNER" })) }, { success: `${selected.size} keywords added`, surface: "save" });
                if (r.ok) {
                  setAgOpen(false);
                  setSelected(new Set());
                }
              }}
            >
              Add keywords
            </GButton>
          </>
        }
      >
        <GField label="Ad group">
          <GSelect value={agId} onChange={(e) => setAgId(e.target.value)} options={[{ value: "", label: "Select an ad group" }, ...searchAdGroups.map((a) => ({ value: a.id, label: `${a.name} · ${ctx.g.campaigns[a.campaignId]?.name}` }))]} />
        </GField>
      </GDialog>
    </GPage>
  );
}

export function ForecastPage() {
  const ctx = useGoogle();
  const href = useGHref();
  const run = useGRun();
  const router = useRouter();
  const planIdParam = useParam("planId");
  const key = planKey(ctx.state?.id, ctx.accountId);
  const working = useWorkingPlan(key);
  const saved = planIdParam ? ctx.g.keywordPlans[planIdParam] : undefined;
  const plan: WorkingPlan | null = useMemo(
    () =>
      saved
    ? {
        name: saved.name,
        planId: saved.id,
        keywords: saved.adGroups.flatMap((a) => a.keywords.map((k) => ({ ...k, adGroup: a.name }))),
        negatives: saved.negativeKeywords,
        geoTargetConstantIds: saved.geoTargetConstantIds,
        languageConstantIds: saved.languageConstantIds,
        network: saved.network,
        bidStrategy: saved.bidStrategy.type,
        maxCpc: saved.bidStrategy.maxCpc,
        dailyBudget: saved.bidStrategy.dailyBudget,
        conversionRate: saved.conversionRate,
        conversionValue: saved.conversionValue,
      }
    : working,
    [saved, working],
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [budget, setBudget] = useState("");
  const [busy, setBusy] = useState(false);
  const start = addDays(ctx.today.slice(0, 8) + "01", 32).slice(0, 8) + "01";
  const end = addDays(addDays(start, 32).slice(0, 8) + "01", -1);
  // Forecasts come from the engine (google.keywordPlanner.forecast), the same auction model delivery uses.
  const result = useMemo(
    () =>
      ctx.state && ctx.accountId && plan && plan.keywords.length
        ? engineForecast(ctx.state, {
            customerId: ctx.accountId,
            keywords: plan.keywords,
            negatives: plan.negatives,
            geoTargetConstantIds: plan.geoTargetConstantIds,
            languageConstantIds: plan.languageConstantIds,
            network: plan.network,
            bidStrategy: plan.bidStrategy,
            maxCpc: plan.maxCpc,
            dailyBudget: plan.dailyBudget,
            conversionRate: plan.conversionRate,
            conversionValue: plan.conversionValue,
            forecastStart: start,
            forecastEnd: end,
          })
        : null,
    [ctx.state, ctx.accountId, plan, start, end],
  );
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const update = (p: Partial<WorkingPlan>) => writeWorkingPlan(key, { ...(plan ?? emptyPlan()), ...p, planId: plan?.planId ?? null });
  const payload = (p: WorkingPlan) => {
    const groups = new Map<string, WorkingPlan["keywords"]>();
    for (const k of p.keywords) groups.set(k.adGroup || "Ad group 1", [...(groups.get(k.adGroup || "Ad group 1") ?? []), k]);
    return {
      customerId: ctx.accountId,
      name: p.name,
      adGroups: [...groups.entries()].map(([name, kws]) => ({ name, maxCpc: null, keywords: kws.map((k) => ({ text: k.text, matchType: k.matchType, maxCpc: k.maxCpc })) })),
      negativeKeywords: p.negatives,
      geoTargetConstantIds: p.geoTargetConstantIds,
      languageConstantIds: p.languageConstantIds,
      network: p.network,
      bidStrategy: { type: p.bidStrategy, maxCpc: p.maxCpc, dailyBudget: p.dailyBudget, targetCpa: null },
      forecastStart: start,
      forecastEnd: end,
      conversionRate: p.conversionRate,
      conversionValue: p.conversionValue,
    };
  };
  const save = async () => {
    if (!plan) return null;
    setBusy(true);
    const r = plan.planId ? await run<{ id: string }>("google.keywordPlan.update", { planId: plan.planId, ...payload(plan) }, { success: "Plan saved", surface: "save" }) : await run<{ id: string }>("google.keywordPlan.create", payload(plan), { success: "Plan saved", surface: "save" });
    setBusy(false);
    if (!r.ok) return null;
    const id = plan.planId ?? r.data?.id ?? null;
    if (id && !saved) writeWorkingPlan(key, { ...plan, planId: id });
    return id;
  };
  if (!plan || plan.keywords.length === 0)
    return (
      <GPage title="Forecast" breadcrumbs={<Link href={href("/google/aw/keywordplanner")} className="hover:underline">Keyword Planner</Link>}>
        <GCard>
          <GEmpty title="Your plan doesn't have any keywords" action={<GLink href={href("/google/aw/keywordplanner")}>Find keywords</GLink>}>
            Add keywords from keyword ideas, or enter your own keywords to get search volume and forecasts.
          </GEmpty>
        </GCard>
      </GPage>
    );
  const t = result!.totals;
  const cards: Array<[string, string]> = [
    ["Conversions", decimal(Math.round(t.conversions * 10) / 10)],
    ["Conv. value", money(t.convValue)],
    ["Cost / conv.", money(t.costPerConv)],
    ["Clicks", num(t.clicks)],
    ["Impressions", num(t.impressions)],
    ["Cost", money(t.cost)],
    ["CTR", pct(t.ctr)],
    ["Avg. CPC", money(t.avgCpc)],
  ];
  return (
    <GPage
      title={plan.name}
      breadcrumbs={<Link href={href("/google/aw/keywordplanner")} className="hover:underline">Keyword Planner</Link>}
      subtitle={`Forecast for ${gDate(start)} – ${gDate(end)} · ${GEO_TARGETS.find((g) => g.id === plan.geoTargetConstantIds[0])?.name ?? "United States"} · ${LANGUAGES.find((l) => l.id === plan.languageConstantIds[0])?.name ?? "English"}`}
      actions={
        <>
          <GButton variant="outline" loading={busy} onClick={() => void save()}>
            Save plan
          </GButton>
          <GButton variant="primary" onClick={() => setCreateOpen(true)}>
            Create campaign
          </GButton>
        </>
      }
    >
      <div className="space-y-5">
        <GCard>
          <div className="grid gap-4 sm:grid-cols-4">
            <GTextField label="Plan name" value={plan.name} onChange={(v) => update({ name: v })} max={256} double={false} />
            <GField label="Bid strategy">
              <GSelect value={plan.bidStrategy} onChange={(e) => update({ bidStrategy: e.target.value as WorkingPlan["bidStrategy"] })} options={[{ value: "MAXIMIZE_CLICKS", label: "Maximize clicks" }, { value: "MAXIMIZE_CONVERSIONS", label: "Maximize conversions" }, { value: "MANUAL_CPC", label: "Manual CPC" }]} />
            </GField>
            {plan.bidStrategy === "MANUAL_CPC" ? (
              <GField label="Max. CPC">
                <GInput prefix="$" value={plan.maxCpc ?? ""} onChange={(e) => update({ maxCpc: e.target.value ? Number(e.target.value) : null })} />
              </GField>
            ) : (
              <GField label="Daily budget">
                <GInput prefix="$" value={plan.dailyBudget ?? ""} onChange={(e) => update({ dailyBudget: e.target.value ? Number(e.target.value) : null })} placeholder="No limit" />
              </GField>
            )}
            <GField label="Conversion rate" hint="Override the estimated rate">
              <GInput suffix="%" value={plan.conversionRate != null ? String(Math.round(plan.conversionRate * 10000) / 100) : ""} onChange={(e) => update({ conversionRate: e.target.value ? Number(e.target.value) / 100 : null })} placeholder="Estimated" />
            </GField>
          </div>
        </GCard>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {cards.map(([k, v]) => (
            <div key={k} className="rounded-lg border border-(--g-border) bg-(--g-surface) px-4 py-3">
              <p className="text-xs text-(--g-text-2)">{k}</p>
              <p className="mt-1 text-xl">{v}</p>
            </div>
          ))}
        </div>
        <GCard title="Forecast by max. CPC" description="How clicks and cost change with your bid">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={result!.curve} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="var(--g-surface-3)" strokeDasharray="3 3" />
                <XAxis dataKey="maxCpc" tickFormatter={(v: number) => `$${v}`} stroke="var(--g-text-2)" fontSize={12} />
                <YAxis yAxisId="l" stroke="var(--g-text-2)" fontSize={12} />
                <YAxis yAxisId="r" orientation="right" stroke="var(--g-text-2)" fontSize={12} tickFormatter={(v: number) => `$${v}`} />
                <Tooltip formatter={(v, n) => (n === "cost" ? money(Number(v)) : num(Number(v)))} labelFormatter={(l) => `Max. CPC $${l}`} />
                <Line yAxisId="l" type="monotone" dataKey="clicks" stroke="var(--g-chart-1)" strokeWidth={2} dot={false} name="clicks" />
                <Line yAxisId="r" type="monotone" dataKey="cost" stroke="var(--g-chart-2)" strokeWidth={2} dot={false} name="cost" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GCard>
        <GCard title="Keywords" padded={false}>
          <GTable
            rows={result!.rows.map((r, i) => ({ ...r, i }))}
            rowKey={(r) => `${r.text}:${r.matchType}`}
            columns={[
              { id: "k", header: "Keyword", cell: (r) => (r.matchType === "EXACT" ? `[${r.text}]` : r.matchType === "PHRASE" ? `"${r.text}"` : r.text) },
              {
                id: "m",
                header: "Match type",
                cell: (r) => (
                  <GSelect className="w-32" value={r.matchType} onChange={(e) => update({ keywords: plan.keywords.map((k, j) => (j === r.i ? { ...k, matchType: e.target.value as KeywordMatchType } : k)) })} options={(["BROAD", "PHRASE", "EXACT"] as const).map((m) => ({ value: m, label: MATCH_TYPES[m].label.split(" ")[0]! }))} aria-label="Match type" />
                ),
              },
              { id: "c", header: "Clicks", align: "right", cell: (r) => num(r.clicks) },
              { id: "i", header: "Impr.", align: "right", cell: (r) => num(r.impressions) },
              { id: "cost", header: "Cost", align: "right", cell: (r) => money(r.cost) },
              { id: "ctr", header: "CTR", align: "right", cell: (r) => pct(r.ctr) },
              { id: "cpc", header: "Avg. CPC", align: "right", cell: (r) => money(r.avgCpc) },
              { id: "conv", header: "Conversions", align: "right", cell: (r) => decimal(Math.round(r.conversions * 100) / 100) },
              {
                id: "x",
                header: "",
                cell: (r) => (
                  <button type="button" aria-label="Remove keyword" className="text-(--g-text-2) hover:text-(--g-red)" onClick={() => update({ keywords: plan.keywords.filter((_, j) => j !== r.i) })}>
                    <Trash2 className="size-4" />
                  </button>
                ),
              },
            ]}
          />
        </GCard>
        <p className="text-xs text-(--g-text-2)">Forecasts are estimates based on simulated search volume, competition and your settings. Actual performance will vary.</p>
      </div>
      <GDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create campaign"
        description="Create a Search campaign with your plan's keywords, grouped into ad groups. You'll add ads afterward."
        footer={
          <>
            <GButton variant="text" onClick={() => setCreateOpen(false)}>
              Cancel
            </GButton>
            <GButton
              variant="primary"
              loading={busy}
              disabled={!Number(budget)}
              onClick={async () => {
                const id = await save();
                if (!id) return;
                setBusy(true);
                const r = await run<{ id: string }>("google.keywordPlan.createCampaign", { planId: id, budgetAmount: Number(budget), status: "ENABLED" }, { success: "Campaign created", successDescription: "Add ads to your new ad groups so the campaign can serve.", surface: "publish" });
                setBusy(false);
                if (r.ok) router.push(href("/google/aw/campaigns"));
              }}
            >
              Create campaign
            </GButton>
          </>
        }
      >
        <KeyValue items={[["Keywords", num(plan.keywords.length)], ["Bid strategy", plan.bidStrategy === "MANUAL_CPC" ? "Manual CPC" : plan.bidStrategy === "MAXIMIZE_CLICKS" ? "Maximize clicks" : "Maximize conversions"]]} />
        <GField label="Average daily budget" className="mt-4">
          <GInput className="w-40" prefix="$" value={budget} onChange={(e) => setBudget(e.target.value)} />
        </GField>
      </GDialog>
    </GPage>
  );
}

export function SavedPlansPage() {
  const ctx = useGoogle();
  const href = useGHref();
  const run = useGRun();
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const plans = Object.values(ctx.g.keywordPlans).filter((p) => p.customerId === ctx.accountId && p.status !== "REMOVED");
  return (
    <GPage title="Saved plans" breadcrumbs={<Link href={href("/google/aw/keywordplanner")} className="hover:underline">Keyword Planner</Link>} actions={<GLink href={href("/google/aw/keywordplanner")}>New plan</GLink>}>
      <GCard padded={false}>
        <GTable
          rows={plans}
          rowKey={(p) => p.id}
          empty={<GEmpty title="You don't have any saved plans">Plans you save in Keyword Planner appear here.</GEmpty>}
          columns={[
            { id: "n", header: "Plan", cell: (p) => <Link className="text-(--g-primary) hover:underline" href={href("/google/aw/keywordplanner/forecast", { planId: p.id })}>{p.name}</Link> },
            { id: "k", header: "Keywords", align: "right", cell: (p) => num(p.adGroups.reduce((n, a) => n + a.keywords.length, 0)) },
            { id: "f", header: "Forecast period", cell: (p) => `${gDate(p.forecastStart)} – ${gDate(p.forecastEnd)}` },
            { id: "u", header: "Last modified", cell: (p) => gDate(p.updatedAt) },
            {
              id: "x",
              header: "",
              cell: (p) => (
                <GButton size="sm" variant="text" onClick={() => void run("google.keywordPlan.remove", { planId: p.id }, { success: "Plan removed" })}>
                  Remove
                </GButton>
              ),
            },
          ]}
        />
      </GCard>
    </GPage>
  );
}
