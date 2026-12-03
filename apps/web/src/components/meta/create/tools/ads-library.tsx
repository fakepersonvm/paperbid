"use client";
// OWNER: meta ui-create. Ad Library (public transparency site, lighter look): search ads by keyword or
// advertiser, filter by country, ad category, active status, platform and media type. Every active ad
// is listed; EU/UK-delivered ads and ads about social issues, elections or politics also show
// transparency data (spend and impression ranges, beneficiary/payer, "Paid for by").
// Entries: state.meta.adLibrary (fictional competitors seeded by delivery from market data) plus the
// workspace's own published ads. While delivery hasn't seeded entries yet, competitor entries are
// derived here from each brand's fictional competitors (display only).
// Sources (verified 2026-11): https://www.facebook.com/ads/library ; spec/tools.ts AD_LIBRARY.

import { useMemo, useState } from "react";
import { ChevronDown, Info, Layers, Search } from "lucide-react";
import { hash, type SimState } from "@paperbid/engine";
import { cn } from "@/components/ui/cn";
import { useSimState } from "@/lib/sim/provider";
import { safeQuery } from "@/lib/meta/create/hooks";
import { fmtDate } from "@/lib/meta/create/format";
import { AD_LIBRARY, COUNTRIES, CTA_LABELS, PUBLISHER_PLATFORM_LABELS, SPECIAL_AD_CATEGORIES, withDraft, type MetaAdLibraryEntry, type MetaPublisherPlatform, type MetaSpecialAdCategory } from "@/lib/meta/create/engine";
import { MBadge, MButton, MDialog, MInput, MSelect } from "../ui/primitives";
import { toZonedDate } from "@/lib/sim/display-zone.ts";

const CATEGORY_LABEL: Record<string, string> = { all: "All ads", issues_elections_politics: "Issues, elections or politics", housing: "Housing", employment: "Employment", financial_products_services: "Financial products and services" };
const CAT_ENUM: Record<string, MetaSpecialAdCategory> = { issues_elections_politics: "ISSUES_ELECTIONS_POLITICS", housing: "HOUSING", employment: "EMPLOYMENT", financial_products_services: "FINANCIAL_PRODUCTS_SERVICES" };

function derivedEntries(state: SimState): MetaAdLibraryEntry[] {
  const out: MetaAdLibraryEntry[] = [];
  for (const brand of Object.values(state.brands)) {
    const texts = brand.creatives?.primaryTexts ?? [];
    const heads = brand.creatives?.headlines ?? [];
    const imgs = brand.creatives?.images ?? [];
    (brand.competitors ?? []).forEach((c, ci) => {
      if (c.monthlyBudget.meta <= 0) return;
      const n = 1 + (hash(state.seed, c.id, "n") % 3);
      for (let i = 0; i < n; i++) {
        const h = hash(state.seed, c.id, i);
        const text = texts[(h + ci) % Math.max(1, texts.length)]?.text ?? `Discover ${c.name}.`;
        const started = new Date(new Date(state.now).getTime() - (3 + (h % 60)) * 86_400_000).toISOString().slice(0, 10);
        out.push({
          id: String(1_000_000_000_000_000 + (h % 899_999_999_999_999)).slice(0, 16),
          advertiserName: c.name,
          pageId: null,
          adId: null,
          brandId: brand.id,
          status: h % 5 === 0 ? "inactive" : "active",
          startedRunning: started,
          endedRunning: h % 5 === 0 ? state.now.slice(0, 10) : null,
          platforms: (["facebook", "instagram", "audience_network", "messenger", "threads"] as MetaPublisherPlatform[]).filter((_, k) => k < 2 || (h >> k) % 2 === 0),
          primaryText: text.replace(new RegExp(brand.name, "gi"), c.name),
          headline: (heads[(h >> 3) % Math.max(1, heads.length)]?.text ?? c.name).replace(new RegExp(brand.name, "gi"), c.name),
          mediaSrc: imgs.length ? `/brands/_generic/${["hero", "lifestyle", "promo", "product", "banner"][h % 5]}.svg` : null,
          callToAction: (["SHOP_NOW", "LEARN_MORE", "SIGN_UP", "GET_OFFER"] as const)[h % 4],
          linkUrl: `https://${c.domain}`,
          category: (brand.policy?.metaSpecialAdCategories?.[0] as MetaSpecialAdCategory | undefined) ?? null,
          transparency: h % 3 === 0 ? { spendRange: AD_LIBRARY.spendRangesUSD[(h >> 2) % 6]!, impressionsRange: AD_LIBRARY.impressionRanges[(h >> 4) % 6]!, paidForBy: null } : null,
          versions: 1 + ((h >> 5) % 4),
        });
      }
    });
  }
  return out;
}

function ownEntries(state: SimState): MetaAdLibraryEntry[] {
  const out: MetaAdLibraryEntry[] = [];
  for (const ad of Object.values(state.meta.ads)) {
    if (!ad.publishedAt || ad.status === "DELETED" || ad.review.status === "REJECTED") continue;
    if (state.meta.adLibrary.some((e) => e.adId === ad.id)) continue;
    const a = withDraft(ad);
    const page = a.identity.pageId ? state.meta.pages[a.identity.pageId] : undefined;
    const camp = state.meta.campaigns[a.campaignId];
    const set = state.meta.adSets[a.adSetId];
    const m = a.creative.media[0];
    const src = m ? (m.kind === "image" ? state.meta.images[m.id]?.src : state.meta.videos[m.id]?.thumbnailSrc) ?? null : null;
    const eu = !!set?.audience.locations.include.some((l) => (AD_LIBRARY.transparencyCountries as readonly string[]).includes(l.countryCode));
    const political = camp?.specialAdCategories.includes("ISSUES_ELECTIONS_POLITICS");
    const active = a.status === "ACTIVE" && camp?.status === "ACTIVE" && set?.status === "ACTIVE";
    out.push({
      id: String(hash(state.seed, ad.id, "lib")).padStart(10, "7").slice(0, 10) + ad.id.slice(-6),
      advertiserName: page?.name ?? "Your Page",
      pageId: page?.id ?? null,
      adId: ad.id,
      brandId: null,
      status: active ? "active" : "inactive",
      startedRunning: toZonedDate(ad.delivery.firstDeliveredAt ?? ad.publishedAt),
      endedRunning: active ? null : toZonedDate(ad.delivery.lastDeliveredAt ?? ad.publishedAt),
      platforms: set?.placements.mode === "manual" ? set.placements.platforms : ["facebook", "instagram", "audience_network", "messenger", "threads"],
      primaryText: a.creative.primaryTexts[0] ?? "",
      headline: a.creative.headlines[0] ?? "",
      mediaSrc: src,
      callToAction: a.creative.callToAction,
      linkUrl: a.creative.destination.url,
      category: camp?.specialAdCategories[0] ?? null,
      transparency: eu || political ? { spendRange: ad.delivery.lifetimeSpend < 100 ? "<100" : ad.delivery.lifetimeSpend < 500 ? "100-499" : "500-999", impressionsRange: ad.delivery.lifetimeImpressions < 1000 ? "<1K" : "1K-5K", paidForBy: political ? state.meta.businesses[page?.businessId ?? ""]?.politicalAuthorization.disclaimers[0]?.paidForBy ?? null : null } : null,
      versions: Math.max(1, a.creative.primaryTexts.length, a.creative.media.length),
    });
  }
  return out;
}

export function AdsLibraryPage() {
  const state = useSimState();
  const [country, setCountry] = useState("ALL");
  const [category, setCategory] = useState("all");
  const [q, setQ] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [active, setActive] = useState<"active" | "inactive" | "all">("active");
  const [platform, setPlatform] = useState<string>("all");
  const [media, setMedia] = useState<"all" | "image" | "video" | "none">("all");
  const [detail, setDetail] = useState<MetaAdLibraryEntry | null>(null);

  const entries = useMemo(() => {
    if (!state || submitted === null) return [];
    const qp = { q: submitted || undefined, country: country === "ALL" ? undefined : country, category, activeStatus: active, platforms: platform === "all" ? undefined : [platform], mediaType: media, limit: 200 };
    const fromQuery = safeQuery<{ results?: MetaAdLibraryEntry[] } | MetaAdLibraryEntry[]>(state, "meta.adLibrary.search", qp);
    const s = submitted.toLowerCase();
    const keep = (e: MetaAdLibraryEntry) =>
      (!s || e.advertiserName.toLowerCase().includes(s) || e.primaryText.toLowerCase().includes(s) || e.headline.toLowerCase().includes(s)) &&
      (category === "all" || e.category === CAT_ENUM[category]) &&
      (active === "all" || e.status === active) &&
      (platform === "all" || e.platforms.includes(platform as MetaPublisherPlatform)) &&
      (media === "all" || (media === "none" ? !e.mediaSrc : !!e.mediaSrc));
    let list: MetaAdLibraryEntry[] = fromQuery ? (Array.isArray(fromQuery) ? fromQuery : fromQuery.results ?? []) : [...state.meta.adLibrary, ...ownEntries(state)].filter(keep);
    // Delivery seeds competitor entries daily; until it has, derive them from the market data.
    if (state.meta.adLibrary.length === 0) list = [...list, ...derivedEntries(state).filter(keep)];
    return list.sort((a, b) => b.startedRunning.localeCompare(a.startedRunning));
  }, [state, submitted, country, category, active, platform, media]);

  return (
    <div className="min-h-full flex-1 bg-(--m-card) text-(--m-ink)">
      <div className="border-b border-(--m-rule) bg-(--m-card-2)">
        <div className="mx-auto max-w-[1100px] px-4 py-6">
          <p className="text-[12px] text-(--m-ink-3)">Meta Ads (simulated)</p>
          <h1 className="text-[26px] font-bold">Ad Library</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-(--m-ink-2)">The Ad Library provides advertising transparency by offering a comprehensive, searchable collection of all ads currently running across Meta technologies. (Simulated: advertisers here are fictional competitors from the market model, plus your own ads.)</p>
          <form
            className="mt-4 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setSubmitted(q.trim());
            }}
          >
            <MSelect className="w-48" value={country} onChange={(e) => setCountry(e.target.value)} options={[{ value: "ALL", label: "All" }, ...COUNTRIES.map((c) => ({ value: c.key, label: c.name }))]} aria-label="Country" />
            <MSelect className="w-64" value={category} onChange={(e) => setCategory(e.target.value)} options={AD_LIBRARY.categories.map((c) => ({ value: c, label: CATEGORY_LABEL[c] ?? c }))} aria-label="Ad category" />
            <MInput className="min-w-64 flex-1" prefix={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by keyword or advertiser" aria-label="Search" />
            <MButton type="submit" variant="primary">
              Search
            </MButton>
          </form>
        </div>
      </div>
      <div className="mx-auto max-w-[1100px] px-4 py-5">
        {submitted === null ? (
          <div className="py-12 text-center">
            <p className="text-[15px] font-bold">Search for ads</p>
            <p className="mt-1 text-[13px] text-(--m-ink-3)">Choose a country and category, then search by keyword or advertiser name. Leave the search empty to see all ads.</p>
            <MButton className="mt-3" variant="outline" onClick={() => setSubmitted("")}>
              See all ads
            </MButton>
          </div>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <p className="mr-auto text-[14px] font-bold">~{entries.length} results</p>
              <MSelect className="w-36" value={active} onChange={(e) => setActive(e.target.value as typeof active)} options={[{ value: "active", label: "Active ads" }, { value: "inactive", label: "Inactive ads" }, { value: "all", label: "Active and inactive" }]} aria-label="Active status" />
              <MSelect className="w-40" value={platform} onChange={(e) => setPlatform(e.target.value)} options={[{ value: "all", label: "All platforms" }, ...(Object.keys(PUBLISHER_PLATFORM_LABELS) as MetaPublisherPlatform[]).map((p) => ({ value: p, label: PUBLISHER_PLATFORM_LABELS[p] }))]} aria-label="Platform" />
              <MSelect className="w-36" value={media} onChange={(e) => setMedia(e.target.value as typeof media)} options={[{ value: "all", label: "All media types" }, { value: "image", label: "Images" }, { value: "video", label: "Videos" }, { value: "none", label: "No image or video" }]} aria-label="Media type" />
            </div>
            {entries.length === 0 ? (
              <p className="py-12 text-center text-[13px] text-(--m-ink-3)">No ads match your search. Try another keyword or change your filters.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {entries.slice(0, 60).map((e) => (
                  <article key={e.id} className="flex flex-col overflow-hidden rounded-lg border border-(--m-rule) bg-(--m-card)">
                    <div className="space-y-1 border-b border-(--m-rule-2) p-3 text-[12px]">
                      <p className="flex items-center gap-1.5">
                        <span className={cn("size-2 rounded-full", e.status === "active" ? "bg-(--m-green)" : "bg-(--m-gray-dot)")} />
                        <span className="font-semibold">{e.status === "active" ? "Active" : "Inactive"}</span>
                      </p>
                      <p className="text-(--m-ink-3)">Library ID: {e.id}</p>
                      <p className="text-(--m-ink-3)">
                        {e.status === "active" ? `Started running on ${fmtDate(e.startedRunning)}` : `${fmtDate(e.startedRunning)} - ${fmtDate(e.endedRunning)}`}
                      </p>
                      <p className="text-(--m-ink-3)">Platforms: {e.platforms.map((p) => PUBLISHER_PLATFORM_LABELS[p]).join(", ")}</p>
                      {e.category && <MBadge tone="blue">{SPECIAL_AD_CATEGORIES[e.category]?.label}</MBadge>}
                      {e.versions > 1 && (
                        <p className="flex items-center gap-1 text-(--m-ink-2)">
                          <Layers className="size-3.5" /> This ad has multiple versions
                        </p>
                      )}
                      <button type="button" className="mt-1 rounded-md border border-(--m-rule) px-2.5 py-1 font-semibold hover:bg-(--m-hover)" onClick={() => setDetail(e)}>
                        See ad details
                      </button>
                    </div>
                    <div className="flex-1 bg-white text-[#050505]">
                      <div className="flex items-center gap-2 px-3 pt-3">
                        <span className="flex size-8 items-center justify-center rounded-full bg-[#e4e6eb] text-[11px] font-bold text-[#65676b]">{e.advertiserName.slice(0, 2).toUpperCase()}</span>
                        <div>
                          <p className="text-[13px] leading-4 font-semibold">{e.advertiserName}</p>
                          <p className="text-[11px] text-[#65676b]">Sponsored{e.transparency?.paidForBy ? ` · Paid for by ${e.transparency.paidForBy}` : ""}</p>
                        </div>
                      </div>
                      <p className="line-clamp-4 px-3 py-2 text-[13px] leading-[18px] whitespace-pre-line">{e.primaryText}</p>
                      {e.mediaSrc && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={e.mediaSrc} alt="" className="aspect-square w-full object-cover" />
                      )}
                      <div className="flex items-center justify-between gap-2 bg-[#f0f2f5] px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-[11px] text-[#65676b] uppercase">{e.linkUrl?.replace(/^https?:\/\//, "").split("/")[0]}</p>
                          <p className="truncate text-[13px] font-semibold">{e.headline}</p>
                        </div>
                        {e.callToAction && e.callToAction !== "NO_BUTTON" && <span className="shrink-0 rounded-md bg-[#e4e6eb] px-2.5 py-1 text-[12px] font-semibold">{CTA_LABELS[e.callToAction]}</span>}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <MDialog open={!!detail} onClose={() => setDetail(null)} title="Ad details" subtitle={detail ? `Library ID: ${detail.id}` : undefined} width="max-w-lg" footer={<MButton onClick={() => setDetail(null)}>Close</MButton>}>
        {detail && (
          <div className="space-y-3 text-[13px]">
            <p>
              <span className="font-semibold">{detail.advertiserName}</span> · {detail.status === "active" ? "Active" : "Inactive"} · Started {fmtDate(detail.startedRunning)}
            </p>
            {detail.transparency ? (
              <div className="space-y-1 rounded-md bg-(--m-card-2) p-3">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Info className="size-4" /> Transparency
                </p>
                <p>Amount spent (USD): {detail.transparency.spendRange}</p>
                <p>Impressions: {detail.transparency.impressionsRange}</p>
                {detail.transparency.paidForBy && <p>Paid for by: {detail.transparency.paidForBy}</p>}
                <p className="text-[12px] text-(--m-ink-3)">Shown for ads delivered in the EU or UK and for ads about social issues, elections or politics (EU Digital Services Act / Meta transparency).</p>
              </div>
            ) : (
              <p className="text-(--m-ink-3)">Spend and reach data are only available for ads that reached people in the EU or UK and for ads about social issues, elections or politics.</p>
            )}
            {detail.versions > 1 && (
              <p className="flex items-center gap-1.5">
                <ChevronDown className="size-4" /> {detail.versions} versions of this ad are running.
              </p>
            )}
          </div>
        )}
      </MDialog>
    </div>
  );
}
