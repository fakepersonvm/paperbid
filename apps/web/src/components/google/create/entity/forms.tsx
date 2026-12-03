"use client";
// Create/edit flows for existing campaigns: new ad group, new/edit ad (RSA, display, Demand Gen, video, app),
// add keywords (and negatives), new/edit PMax asset group, new asset, plus the compact ad group / keyword edit
// forms used by GoogleEditPanel. Editing an ad creates a new ad and removes the old one (stats reset), like
// Google Ads (https://support.google.com/google-ads/answer/7684791). Verified 2026-11. OWNER: google ui-create.

import { useMemo, useState } from "react";
import { GBanner, GButton, GCard, GChoiceCard, GEmpty, GField, GInput, GPage, GRadio, GSelect, GSpinner, GTabs, GTextField } from "../ui";
import { fieldError, safeQuery, useGHref, useGNavigate, useGRun, useGoogle, useParam, type GoogleContext } from "../hooks";
import { ASSET_TYPES, BID_STRATEGIES, CAMPAIGN_TYPES, MATCH_TYPES, RSA_LIMITS, type GoogleAdGroup, type GoogleAssetData, type GoogleAssetType, type GoogleCampaign, type KeywordMatchType } from "../lib/engine";
import type { SimError } from "@paperbid/engine";
import { assetGroupIssues, assetGroupPayload, creativeIssues, creativePayload, defaultCreativeFormat, emptyAssetGroup, emptyCreative, emptyRsa, rsaPayload, type AssetGroupDraft, type CreativeDraft, type RsaDraft } from "../lib/wizard";
import { assetGroupDraftFromState, creativeDraftFromAd, rsaDraftFromAd } from "../lib/convert";
import { keywordsForPayload } from "../lib/keywords";
import { rsaFieldErrors } from "../lib/rsa";
import { parseMoney } from "../lib/format";
import type { ImageChoice, VideoChoice } from "../lib/images";
import { RsaEditor } from "@/components/google/editors/rsa-editor";
import { CreativeEditor } from "@/components/google/editors/creative-editor";
import { KeywordEditor } from "@/components/google/editors/keyword-editor";
import { AssetGroupEditor } from "@/components/google/editors/asset-group-editor";
import { AssetDataEditor, CREATABLE_ASSET_TYPES, assetDataIssues, emptyAssetData } from "@/components/google/editors/asset-editors";
import { NoAccount } from "../wizard/campaign-wizard";

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** Create library assets for new images/videos (Google stores media as assets) and return their ids. */
export async function ensureMediaAssets(run: ReturnType<typeof useGRun>, ctx: GoogleContext, images: ImageChoice[], videos: VideoChoice[]): Promise<{ ids: Record<string, string>; error: string | null }> {
  const ids: Record<string, string> = {};
  for (const im of images) {
    if (im.assetId) continue;
    const r = await run<{ id: string }>("google.asset.create", { customerId: ctx.accountId, name: im.image.alt || null, data: { type: "IMAGE", image: im.image } }, { quietErrors: true });
    if (!r.ok || !r.data?.id) return { ids, error: r.error?.message ?? "Couldn't upload an image" };
    ids[im.key] = r.data.id;
  }
  for (const v of videos) {
    if (v.assetId) continue;
    const r = await run<{ id: string }>("google.asset.create", { customerId: ctx.accountId, name: v.title, data: { type: "YOUTUBE_VIDEO", youtubeVideoId: v.youtubeVideoId, title: v.title, durationSeconds: v.durationSeconds, orientation: v.orientation } }, { quietErrors: true });
    if (!r.ok || !r.data?.id) return { ids, error: r.error?.message ?? "Couldn't add a video" };
    ids[`yt:${v.youtubeVideoId}`] = r.data.id;
  }
  return { ids, error: null };
}

function creativeMedia(c: CreativeDraft): { images: ImageChoice[]; videos: VideoChoice[] } {
  return { images: [...c.images, ...c.logos, ...c.cards.map((k) => k.image).filter((x): x is ImageChoice => !!x)], videos: c.videos };
}

function CampaignPicker({ ctx, value, onChange, filter, label = "Campaign" }: { ctx: GoogleContext; value: string | null; onChange(id: string): void; filter?: (c: GoogleCampaign) => boolean; label?: string }) {
  const list = Object.values(ctx.g.campaigns).filter((c) => c.customerId === ctx.accountId && c.status !== "REMOVED" && (!filter || filter(c)));
  return (
    <GField label={label}>
      <GSelect value={value ?? ""} onChange={(e) => onChange(e.target.value)} options={[{ value: "", label: list.length ? "Select a campaign" : "No eligible campaigns" }, ...list.map((c) => ({ value: c.id, label: `${c.name} (${CAMPAIGN_TYPES[c.type].label})` }))]} />
    </GField>
  );
}

function AdGroupPicker({ ctx, campaignId, value, onChange }: { ctx: GoogleContext; campaignId: string | null; value: string | null; onChange(id: string): void }) {
  const list = Object.values(ctx.g.adGroups).filter((a) => a.customerId === ctx.accountId && a.status !== "REMOVED" && (!campaignId || a.campaignId === campaignId));
  return (
    <GField label="Ad group">
      <GSelect value={value ?? ""} onChange={(e) => onChange(e.target.value)} options={[{ value: "", label: list.length ? "Select an ad group" : "No ad groups" }, ...list.map((a) => ({ value: a.id, label: `${a.name} · ${ctx.g.campaigns[a.campaignId]?.name ?? ""}` }))]} />
    </GField>
  );
}

function ErrorBanner({ error }: { error: SimError | string | null }) {
  if (!error) return null;
  const e = typeof error === "string" ? { message: error } : error;
  return (
    <GBanner tone="error" title="Your changes weren't saved">
      {e.message}
      {"platformCode" in e && e.platformCode ? ` (${e.platformCode})` : ""}
    </GBanner>
  );
}

// ---------------------------------------------------------------------------------------------
// New ad group
// ---------------------------------------------------------------------------------------------

export function NewAdGroupPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const nav = useGNavigate();
  const [campaignId, setCampaignId] = useState<string | null>(useParam("campaignId"));
  const [name, setName] = useState("");
  const [cpc, setCpc] = useState("");
  const [keywords, setKeywords] = useState("");
  const [rsa, setRsa] = useState<RsaDraft>(() => emptyRsa(ctx.brand?.website ?? ""));
  const [creative, setCreative] = useState<CreativeDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SimError | string | null>(null);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const c = campaignId ? ctx.g.campaigns[campaignId] : undefined;
  const spec = c ? CAMPAIGN_TYPES[c.type] : null;
  const manual = c?.bidding.type === "MANUAL_CPC";
  const cr = creative ?? (c ? emptyCreative(defaultCreativeFormat(c.type, c.subtype), ctx.brand?.website ?? "", ctx.brand?.identity?.businessName ?? "") : null);
  const save = async () => {
    if (!c) return;
    setError(null);
    if (!name.trim()) return setError("Enter an ad group name");
    if (manual && !parseMoney(cpc)) return setError("Enter a default bid");
    setBusy(true);
    let ads: unknown[] = [];
    if (c.type === "SEARCH") {
      const errs = rsaFieldErrors(rsa);
      if (rsa.headlines.some((h) => h.text.trim()) && Object.keys(errs).length) {
        setBusy(false);
        return setError(Object.values(errs)[0]!);
      }
      if (rsa.headlines.some((h) => h.text.trim())) ads = [rsaPayload(rsa)];
    } else if (cr && c.type !== "SHOPPING") {
      const issues = creativeIssues(cr, c.type).filter((i) => i.severity === "error");
      if (issues.length) {
        setBusy(false);
        return setError(issues[0]!.message);
      }
      const m = creativeMedia(cr);
      const media = await ensureMediaAssets(run, ctx, m.images, m.videos);
      if (media.error) {
        setBusy(false);
        return setError(media.error);
      }
      ads = [creativePayload(cr, c.type, c.subtype, media.ids)];
    } else if (c.type === "SHOPPING") ads = [{ type: "SHOPPING_PRODUCT_AD", finalUrls: [] }];
    const subtype = spec!.subtypes.find((s) => s.id === c.subtype) ?? spec!.subtypes[0]!;
    const r = await run<{ id: string }>(
      "google.adGroup.create",
      {
        campaignId: c.id,
        name: name.trim(),
        type: subtype.defaultAdGroupType,
        ...(manual ? { cpcBid: parseMoney(cpc) } : {}),
        ...(c.type === "SEARCH" ? { keywords: keywordsForPayload(keywords) } : {}),
        ...(c.type === "DEMAND_GEN" ? { demandGen: { channelControls: { strategy: "ALL_CHANNELS", selected: { youtubeInStream: true, youtubeInFeed: true, youtubeShorts: true, discover: true, gmail: true, display: true, maps: true } }, locations: [], languages: [] } } : {}),
        ads,
      },
      { success: "Ad group created", surface: "save", quietErrors: true },
    );
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "Couldn't save");
    nav("/google/aw/adgroups", { campaignId: c.id });
  };
  return (
    <GPage title="New ad group" width="wide">
      <div className="space-y-5">
        <GCard>
          <div className="grid gap-4 sm:grid-cols-2">
            <CampaignPicker ctx={ctx} value={campaignId} onChange={setCampaignId} filter={(x) => CAMPAIGN_TYPES[x.type].hasAdGroups} />
            <GTextField label="Ad group name" value={name} onChange={setName} max={256} double={false} />
            {manual && (
              <GField label="Default bid" hint="Max. CPC used by keywords without their own bid">
                <GInput className="w-40" prefix="$" value={cpc} onChange={(e) => setCpc(e.target.value)} />
              </GField>
            )}
          </div>
          {c?.type === "PERFORMANCE_MAX" && <p className="mt-2 text-sm text-(--g-red)">Performance Max campaigns use asset groups instead of ad groups.</p>}
        </GCard>
        {c?.type === "SEARCH" && (
          <>
            <GCard title="Keywords">
              <KeywordEditor value={keywords} onChange={setKeywords} brand={ctx.brand} accountSpend={ctx.account.amountSpent} />
            </GCard>
            <GCard title="Ad">
              <RsaEditor value={rsa} onChange={setRsa} keywords={keywordsForPayload(keywords).map((k) => k.text)} brand={ctx.brand} finalUrlExpansion={c.search?.aiMax.finalUrlExpansion} />
            </GCard>
          </>
        )}
        {c && c.type !== "SEARCH" && c.type !== "SHOPPING" && c.type !== "PERFORMANCE_MAX" && cr && (
          <GCard title="Ad">
            <CreativeEditor value={cr} onChange={setCreative} type={c.type} subtype={c.subtype} brand={ctx.brand} libraryAssets={Object.values(ctx.g.assets).filter((a) => a.customerId === ctx.accountId)} hasMerchant={!!c.demandGen?.merchant} appName={c.app?.appId} appStore={c.app?.appStore} />
          </GCard>
        )}
        {c?.type === "SHOPPING" && <GBanner tone="info">Shopping ad groups show product ads from your Merchant Center feed. All products are included; subdivide product groups after saving.</GBanner>}
        <ErrorBanner error={error} />
        <div className="flex justify-end gap-2">
          <GButton variant="text" onClick={() => history.back()}>
            Cancel
          </GButton>
          <GButton variant="primary" loading={busy} disabled={!c || c.type === "PERFORMANCE_MAX"} onClick={() => void save()}>
            Save ad group
          </GButton>
        </div>
      </div>
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// New / edit ad
// ---------------------------------------------------------------------------------------------

export function AdPage({ mode }: { mode: "new" | "edit" }) {
  const ctx = useGoogle();
  const adId = useParam("adId");
  const initialAg = useParam("adGroupId");
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const ad = adId ? ctx.g.ads[adId] : undefined;
  if (mode === "edit" && !ad)
    return (
      <GPage title="Edit ad">
        <GCard>
          <GEmpty title="Ad not found">Open an ad from the Ads table to edit it.</GEmpty>
        </GCard>
      </GPage>
    );
  return (
    <GPage title={mode === "edit" ? "Edit ad" : "New ad"} width="wide">
      <AdForm key={ad?.id ?? "new"} ctx={ctx} adId={ad?.id ?? null} initialAdGroupId={ad?.adGroupId ?? initialAg} />
    </GPage>
  );
}

export function AdForm({ ctx, adId, initialAdGroupId, onDone }: { ctx: GoogleContext; adId: string | null; initialAdGroupId: string | null; onDone?: () => void }) {
  const run = useGRun();
  const nav = useGNavigate();
  const existing = adId ? ctx.g.ads[adId] : undefined;
  const [adGroupId, setAdGroupId] = useState<string | null>(initialAdGroupId);
  const ag: GoogleAdGroup | undefined = adGroupId ? ctx.g.adGroups[adGroupId] : undefined;
  const c = ag ? ctx.g.campaigns[ag.campaignId] : undefined;
  const [rsa, setRsa] = useState<RsaDraft>(() => (existing && rsaDraftFromAd(existing)) || emptyRsa(ctx.brand?.website ?? ""));
  const [creative, setCreative] = useState<CreativeDraft | null>(() => (existing && existing.type !== "RESPONSIVE_SEARCH_AD" ? creativeDraftFromAd(existing, ctx.g) : null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SimError | string | null>(null);
  const keywords = ag ? Object.values(ctx.g.adGroupCriteria).filter((k) => k.adGroupId === ag.id && k.target.kind === "KEYWORD" && !k.negative && k.status !== "REMOVED").map((k) => (k.target as { text: string }).text) : [];
  const enabledRsas = ag ? Object.values(ctx.g.ads).filter((a) => a.adGroupId === ag.id && a.type === "RESPONSIVE_SEARCH_AD" && a.status === "ENABLED" && a.id !== adId).length : 0;
  const cr = creative ?? (c && c.type !== "SEARCH" ? emptyCreative(defaultCreativeFormat(c.type, c.subtype), ctx.brand?.website ?? "", ctx.brand?.identity?.businessName ?? "") : null);
  const save = async (exempt?: string[]) => {
    if (!ag || !c) return;
    setError(null);
    setBusy(true);
    let ad: Record<string, unknown>;
    if (c.type === "SEARCH") {
      const errs = rsaFieldErrors(rsa);
      if (Object.keys(errs).length) {
        setBusy(false);
        return setError(Object.values(errs)[0]!);
      }
      ad = rsaPayload(rsa);
    } else {
      const issues = creativeIssues(cr!, c.type).filter((i) => i.severity === "error");
      if (issues.length) {
        setBusy(false);
        return setError(issues[0]!.message);
      }
      const m = creativeMedia(cr!);
      const media = await ensureMediaAssets(run, ctx, m.images, m.videos);
      if (media.error) {
        setBusy(false);
        return setError(media.error);
      }
      ad = creativePayload(cr!, c.type, c.subtype, media.ids);
    }
    const r = existing
      ? await run<{ id: string }>("google.ad.update", { adId: existing.id, ad, ...(exempt ? { exemptPolicyTopics: exempt } : {}) }, { success: "Ad saved", successDescription: "Editing creates a new ad that's reviewed again. Stats for the old ad stay with the removed ad.", surface: "save", quietErrors: true })
      : await run<{ id: string }>("google.ad.create", { adGroupId: ag.id, ad, ...(exempt ? { exemptPolicyTopics: exempt } : {}) }, { success: "Ad created", successDescription: "Your ad is under review.", surface: "save", quietErrors: true });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "Couldn't save");
    if (onDone) onDone();
    else nav("/google/aw/ads", { campaignId: c.id, adGroupId: ag.id });
  };
  const policyErr = typeof error === "object" && error && String(error.platformCode ?? "").startsWith("POLICY_FINDING_ERROR");
  return (
    <div className="space-y-5">
      {!existing && (
        <GCard>
          <AdGroupPicker ctx={ctx} campaignId={null} value={adGroupId} onChange={setAdGroupId} />
        </GCard>
      )}
      {existing && <GBanner tone="info">Editing an ad creates a new ad and removes the old one. The new ad is reviewed again and its statistics start from zero.</GBanner>}
      {c?.type === "SEARCH" && !existing && enabledRsas >= RSA_LIMITS.enabledPerAdGroup && <GBanner tone="error">Ad groups can have up to 3 enabled responsive search ads. Pause or remove an ad to add a new one.</GBanner>}
      {c?.type === "SEARCH" && (
        <GCard title="Responsive search ad">
          <RsaEditor value={rsa} onChange={setRsa} keywords={keywords} brand={ctx.brand} finalUrlExpansion={c.search?.aiMax.finalUrlExpansion} compact={!!onDone} />
        </GCard>
      )}
      {c && c.type !== "SEARCH" && c.type !== "SHOPPING" && cr && (
        <GCard title={c.type === "DISPLAY" ? "Responsive display ad" : c.type === "VIDEO" ? "Video ad" : c.type === "APP" ? "App ad" : "Demand Gen ad"}>
          <CreativeEditor value={cr} onChange={setCreative} type={c.type} subtype={c.subtype} brand={ctx.brand} libraryAssets={Object.values(ctx.g.assets).filter((a) => a.customerId === ctx.accountId)} hasMerchant={!!c.demandGen?.merchant} appName={c.app?.appId} appStore={c.app?.appStore} />
        </GCard>
      )}
      {c?.type === "SHOPPING" && <GBanner tone="info">Shopping ads are created automatically from your product data.</GBanner>}
      {c?.type === "PERFORMANCE_MAX" && <GBanner tone="info">Performance Max uses asset groups. Edit the asset group instead.</GBanner>}
      <ErrorBanner error={error} />
      <div className="flex justify-end gap-2">
        <GButton variant="text" onClick={() => (onDone ? onDone() : history.back())}>
          Cancel
        </GButton>
        {policyErr && (
          <GButton variant="outline" onClick={() => void save(exemptTopics(ctx, c?.type === "SEARCH" ? [...rsa.headlines.map((h) => h.text), ...rsa.descriptions.map((h) => h.text)] : [...(cr?.headlines ?? []), ...(cr?.descriptions ?? [])], c?.type === "SEARCH" ? rsa.finalUrl : (cr?.finalUrl ?? "")))}>
            Submit for review
          </GButton>
        )}
        <GButton variant="primary" loading={busy} disabled={!c || c.type === "SHOPPING" || c.type === "PERFORMANCE_MAX" || (c.type === "SEARCH" && !existing && enabledRsas >= RSA_LIMITS.enabledPerAdGroup)} onClick={() => void save()}>
          {existing ? "Save ad" : "Save ad"}
        </GButton>
      </div>
    </div>
  );
}

/** Exemptible (appealable) policy topics found by the policy dry run for some ad text. */
function exemptTopics(ctx: GoogleContext, texts: string[], finalUrl: string): string[] {
  const r = safeQuery<{ findings: Array<{ appealable: boolean; topic: string }> }>(ctx.state, "policy.preview", { ad: { platform: "google", entity: "ad", headlines: texts.filter(Boolean).slice(0, 20), landingPage: finalUrl ? { finalUrl } : undefined } });
  return [...new Set((r?.findings ?? []).filter((f) => f.appealable).map((f) => f.topic))];
}

// ---------------------------------------------------------------------------------------------
// Add keywords
// ---------------------------------------------------------------------------------------------

export function AddKeywordsPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const nav = useGNavigate();
  const [tab, setTab] = useState<"keywords" | "negative">(useParam("negative") ? "negative" : "keywords");
  const [adGroupId, setAdGroupId] = useState<string | null>(useParam("adGroupId"));
  const [campaignId, setCampaignId] = useState<string | null>(useParam("campaignId"));
  const [text, setText] = useState("");
  const [finalUrl, setFinalUrl] = useState("");
  const [level, setLevel] = useState<"AD_GROUP" | "CAMPAIGN" | "ACCOUNT">("CAMPAIGN");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SimError | string | null>(null);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const ag = adGroupId ? ctx.g.adGroups[adGroupId] : undefined;
  const kws = keywordsForPayload(text);
  const save = async () => {
    setError(null);
    if (!kws.length) return setError("Add at least one keyword");
    setBusy(true);
    let r;
    if (tab === "keywords") {
      if (!ag) {
        setBusy(false);
        return setError("Select an ad group");
      }
      r = await run("google.keyword.add", { adGroupId: ag.id, keywords: kws.map((k) => ({ ...k, ...(finalUrl.trim() ? { finalUrl: finalUrl.trim() } : {}) })) }, { success: `${kws.length} keyword${kws.length > 1 ? "s" : ""} added`, surface: "save", quietErrors: true });
    } else {
      const ownerId = level === "AD_GROUP" ? adGroupId : level === "CAMPAIGN" ? campaignId : ctx.accountId;
      if (!ownerId) {
        setBusy(false);
        return setError(level === "AD_GROUP" ? "Select an ad group" : "Select a campaign");
      }
      r = await run("google.negativeKeyword.add", { level, ownerId, keywords: kws }, { success: `${kws.length} negative keyword${kws.length > 1 ? "s" : ""} added`, surface: "save", quietErrors: true });
    }
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "Couldn't save");
    nav(tab === "keywords" ? "/google/aw/keywords" : "/google/aw/keywords/negative", { campaignId: ag?.campaignId ?? campaignId, adGroupId: tab === "keywords" ? ag?.id : null });
  };
  return (
    <GPage title={tab === "keywords" ? "Add keywords" : "Add negative keywords"} width="wide">
      <GTabs<"keywords" | "negative">
        tabs={[
          { id: "keywords", label: "Search keywords" },
          { id: "negative", label: "Negative search keywords" },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="space-y-5">
        <GCard>
          {tab === "keywords" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <AdGroupPicker ctx={ctx} campaignId={null} value={adGroupId} onChange={(id) => setAdGroupId(id)} />
              <GTextField label="Final URL" optional value={finalUrl} onChange={setFinalUrl} placeholder="Use the ad's final URL" double={false} />
              {ag && ctx.g.campaigns[ag.campaignId]?.type !== "SEARCH" && <p className="text-sm text-(--g-red) sm:col-span-2">{CAMPAIGN_TYPES[ctx.g.campaigns[ag.campaignId]!.type].label} campaigns don&apos;t use search keywords.</p>}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-6">
                <GRadio name="lvl" value="AD_GROUP" checked={level === "AD_GROUP"} onChange={() => setLevel("AD_GROUP")} label="Ad group" />
                <GRadio name="lvl" value="CAMPAIGN" checked={level === "CAMPAIGN"} onChange={() => setLevel("CAMPAIGN")} label="Campaign" />
                <GRadio name="lvl" value="ACCOUNT" checked={level === "ACCOUNT"} onChange={() => setLevel("ACCOUNT")} label="Account (Search, Shopping and Performance Max)" />
              </div>
              {level === "CAMPAIGN" && <CampaignPicker ctx={ctx} value={campaignId} onChange={setCampaignId} filter={(c) => CAMPAIGN_TYPES[c.type].supportsNegativeKeywords} />}
              {level === "AD_GROUP" && <AdGroupPicker ctx={ctx} campaignId={null} value={adGroupId} onChange={setAdGroupId} />}
              <p className="text-xs text-(--g-text-2)">Negative keywords don&apos;t match close variants. {MATCH_TYPES.PHRASE.negativeBehavior}</p>
            </div>
          )}
        </GCard>
        <GCard>
          <KeywordEditor value={text} onChange={setText} brand={ctx.brand} accountSpend={ctx.account.amountSpent} negative={tab === "negative"} />
        </GCard>
        <ErrorBanner error={error} />
        <div className="flex justify-end gap-2">
          <GButton variant="text" onClick={() => history.back()}>
            Cancel
          </GButton>
          <GButton variant="primary" loading={busy} onClick={() => void save()}>
            Save
          </GButton>
        </div>
      </div>
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// Asset groups
// ---------------------------------------------------------------------------------------------

export function AssetGroupPage({ mode }: { mode: "new" | "edit" }) {
  const ctx = useGoogle();
  const agParam = useParam("assetGroupId");
  const legacyParam = useParam("adGroupId");
  const assetGroupId = agParam ?? legacyParam;
  const campaignParam = useParam("campaignId");
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const ag = mode === "edit" && assetGroupId ? ctx.g.assetGroups[assetGroupId] : undefined;
  if (mode === "edit" && !ag)
    return (
      <GPage title="Edit asset group">
        <GCard>
          <GEmpty title="Asset group not found">Open an asset group from the Asset groups table.</GEmpty>
        </GCard>
      </GPage>
    );
  return (
    <GPage title={mode === "edit" ? `Edit asset group: ${ag!.name}` : "New asset group"} width="full">
      <AssetGroupForm key={ag?.id ?? "new"} ctx={ctx} assetGroupId={ag?.id ?? null} initialCampaignId={ag?.campaignId ?? campaignParam} />
    </GPage>
  );
}

export function AssetGroupForm({ ctx, assetGroupId, initialCampaignId, onDone }: { ctx: GoogleContext; assetGroupId: string | null; initialCampaignId: string | null; onDone?: () => void }) {
  const run = useGRun();
  const nav = useGNavigate();
  const existing = assetGroupId ? ctx.g.assetGroups[assetGroupId] : undefined;
  const initial = useMemo(() => (existing ? assetGroupDraftFromState(existing, ctx.g) : null), [existing, ctx.g]);
  const [campaignId, setCampaignId] = useState<string | null>(initialCampaignId);
  const [d, setD] = useState<AssetGroupDraft>(() => initial ?? { ...emptyAssetGroup(ctx.brand?.website ?? "", ctx.brand?.identity?.businessName ?? ""), name: `Asset Group ${Object.values(ctx.g.assetGroups).filter((a) => a.campaignId === initialCampaignId).length + 1}` });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SimError | string | null>(null);
  const c = campaignId ? ctx.g.campaigns[campaignId] : undefined;
  const merchantId = c?.performanceMax?.merchant?.merchantId ?? null;
  const save = async () => {
    if (!c) return setError("Select a Performance Max campaign");
    setError(null);
    const errs = assetGroupIssues(d, !!merchantId).filter((i) => i.severity === "error");
    if (errs.length) return setError(errs[0]!.message);
    setBusy(true);
    const media = await ensureMediaAssets(run, ctx, [...d.images, ...d.logos], d.videos);
    if (media.error) {
      setBusy(false);
      return setError(media.error);
    }
    const p = assetGroupPayload(d, media.ids);
    let r;
    if (!existing) {
      r = await run<{ id: string }>("google.assetGroup.create", { campaignId: c.id, ...p }, { success: "Asset group created", surface: "save", quietErrors: true });
    } else {
      // Diff assets: remove links that disappeared, add new ones.
      const keep = new Set<string>();
      const add: { headlines: string[]; longHeadlines: string[]; descriptions: string[]; businessName?: string; images: unknown[]; logos: unknown[]; videos: unknown[] } = { headlines: [], longHeadlines: [], descriptions: [], images: [], logos: [], videos: [] };
      const textLinks = (field: string, values: string[], bucket: string[]) => {
        for (const v of values.map((x) => x.trim()).filter(Boolean)) {
          const hit = Object.entries(initial!.linkIds).find(([k]) => k.startsWith(field + ":") && ctx.g.assets[k.split(":")[1]!]?.data.type === "TEXT" && (ctx.g.assets[k.split(":")[1]!]!.data as { text: string }).text === v);
          if (hit) keep.add(hit[1]);
          else bucket.push(v);
        }
      };
      textLinks("HEADLINE", d.headlines, add.headlines);
      textLinks("LONG_HEADLINE", d.longHeadlines, add.longHeadlines);
      textLinks("DESCRIPTION", d.descriptions, add.descriptions);
      const bn: string[] = [];
      textLinks("BUSINESS_NAME", [d.businessName], bn);
      if (bn[0]) add.businessName = bn[0];
      for (const im of [...d.images, ...d.logos]) {
        const hit = im.assetId ? initial!.linkIds[`${im.fieldType}:${im.assetId}`] : undefined;
        if (hit) keep.add(hit);
        else (im.fieldType === "LOGO" || im.fieldType === "LANDSCAPE_LOGO" ? add.logos : add.images).push(im.assetId ? { assetId: im.assetId, fieldType: im.fieldType } : { assetId: media.ids[im.key], fieldType: im.fieldType });
      }
      for (const v of d.videos) {
        const hit = v.assetId ? initial!.linkIds[`YOUTUBE_VIDEO:${v.assetId}`] : undefined;
        if (hit) keep.add(hit);
        else add.videos.push({ assetId: v.assetId ?? media.ids[`yt:${v.youtubeVideoId}`], youtubeVideoId: v.youtubeVideoId });
      }
      const remove = Object.values(initial!.linkIds).filter((id) => !keep.has(id) && ctx.g.assetLinks[id]?.fieldType !== "CALL_TO_ACTION_SELECTION");
      r = await run("google.assetGroup.update", { assetGroupId: existing.id, name: d.name.trim(), finalUrls: [d.finalUrl.trim()], path1: d.path1 || null, path2: d.path2 || null, addAssets: add, removeAssetLinkIds: remove }, { quietErrors: true, surface: "save" });
      if (r.ok && JSON.stringify(d.searchThemes) !== JSON.stringify(initial!.searchThemes)) r = await run("google.assetGroup.setSearchThemes", { assetGroupId: existing.id, themes: d.searchThemes }, { quietErrors: true });
      if (r.ok && d.audienceId !== initial!.audienceId) r = await run("google.assetGroup.setAudienceSignal", { assetGroupId: existing.id, audienceId: d.audienceId }, { quietErrors: true });
      if (r.ok && JSON.stringify(d.listing) !== JSON.stringify(initial!.listing))
        r = await run("google.listingGroup.setTree", { ownerKind: "ASSET_GROUP", ownerId: existing.id, tree: (p.listingGroups as object | undefined) ?? { type: "UNIT_INCLUDED" } }, { quietErrors: true });
      if (r.ok) (await import("@/components/ui/toast")).toast({ title: "Asset group saved", description: "Changed assets are reviewed again.", variant: "success" });
    }
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "Couldn't save");
    if (onDone) onDone();
    else nav("/google/aw/assetgroups", { campaignId: c.id });
  };
  return (
    <div className="space-y-5">
      {!existing && (
        <GCard>
          <CampaignPicker ctx={ctx} value={campaignId} onChange={setCampaignId} filter={(x) => x.type === "PERFORMANCE_MAX"} label="Performance Max campaign" />
        </GCard>
      )}
      <AssetGroupEditor value={d} onChange={setD} brand={ctx.brand} g={ctx.g} customerId={ctx.accountId} merchantId={merchantId} />
      <ErrorBanner error={error} />
      <div className="sticky bottom-0 flex justify-end gap-2 border-t border-(--g-border) bg-(--g-bg) py-3">
        <GButton variant="text" onClick={() => (onDone ? onDone() : history.back())}>
          Cancel
        </GButton>
        <GButton variant="primary" loading={busy} disabled={!c} onClick={() => void save()}>
          Save
        </GButton>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// New asset
// ---------------------------------------------------------------------------------------------

export function NewAssetPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const nav = useGNavigate();
  const href = useGHref();
  const [type, setType] = useState<GoogleAssetType | null>((useParam("type") as GoogleAssetType | null) ?? null);
  const [data, setData] = useState<GoogleAssetData | null>(null);
  const [level, setLevel] = useState<"CUSTOMER" | "CAMPAIGN" | "AD_GROUP">("CAMPAIGN");
  const [ownerId, setOwnerId] = useState<string | null>(useParam("campaignId"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SimError | string | null>(null);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const website = ctx.brand?.website ?? "";
  const cur = data ?? (type ? emptyAssetData(type, website) : null);
  const spec = type ? ASSET_TYPES[type] : undefined;
  const levels = spec?.levels ?? ["CUSTOMER", "CAMPAIGN", "AD_GROUP"];
  const fieldType = type === "IMAGE" ? "AD_IMAGE" : (type as string);
  const save = async () => {
    if (!cur || !type) return;
    setError(null);
    const issues = assetDataIssues(cur);
    if (Object.keys(issues).length) return setError(Object.values(issues)[0]!);
    const owner = level === "CUSTOMER" ? ctx.accountId : ownerId;
    if (!owner) return setError(level === "CAMPAIGN" ? "Select a campaign" : "Select an ad group");
    const lvlOwnerCampaign = level === "CAMPAIGN" ? ctx.g.campaigns[owner] : level === "AD_GROUP" ? ctx.g.campaigns[ctx.g.adGroups[owner]?.campaignId ?? ""] : undefined;
    if (lvlOwnerCampaign && spec && !spec.campaignTypes.includes(lvlOwnerCampaign.type)) return setError(`${spec.label} assets aren't available for ${CAMPAIGN_TYPES[lvlOwnerCampaign.type].label} campaigns`);
    setBusy(true);
    const r = await run("google.asset.create", { customerId: ctx.accountId, name: null, data: cur, link: { level, ownerId: owner, fieldType } }, { success: `${spec?.label ?? "Asset"} saved`, successDescription: "Your asset is under review.", surface: "save", quietErrors: true });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "Couldn't save");
    nav("/google/aw/assets");
  };
  return (
    <GPage title="New asset" subtitle="Assets add more information to your ads, such as links, phone numbers and promotions">
      <div className="space-y-5">
        <GCard title="Asset type">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {CREATABLE_ASSET_TYPES.map((t) => (
              <GChoiceCard key={t.type} selected={type === t.type} onSelect={() => (setType(t.type), setData(null))} title={t.label} description={t.description} />
            ))}
          </div>
          <p className="mt-3 text-xs text-(--g-text-2)">
            Business name and logo, and images for Performance Max, are managed in your campaign&apos;s settings and asset groups. Browse everything in the{" "}
            <a className="text-(--g-primary)" href={href("/google/aw/assetlibrary")}>
              asset library
            </a>
            .
          </p>
        </GCard>
        {type && cur && (
          <>
            <GCard title="Add to">
              <div className="space-y-3">
                <div className="flex flex-wrap gap-6">
                  {levels.map((l) => (
                    <GRadio key={l} name="lvl" value={l} checked={level === l} onChange={() => (setLevel(l), setOwnerId(null))} label={l === "CUSTOMER" ? "Account" : l === "CAMPAIGN" ? "Campaign" : "Ad group"} />
                  ))}
                </div>
                {level === "CAMPAIGN" && <CampaignPicker ctx={ctx} value={ownerId} onChange={setOwnerId} filter={(c) => !spec || spec.campaignTypes.includes(c.type)} />}
                {level === "AD_GROUP" && <AdGroupPicker ctx={ctx} campaignId={null} value={ownerId} onChange={setOwnerId} />}
                {spec?.minToServe && spec.minToServe > 1 ? <p className="text-xs text-(--g-text-2)">At least {spec.minToServe} {spec.label.toLowerCase()}s are needed before they can show.</p> : null}
              </div>
            </GCard>
            <GCard title={spec?.label ?? "Asset"}>
              {type === "IMAGE" ? (
                <p className="text-sm text-(--g-text-2)">Add Search image assets from your campaign&apos;s Assets step, or upload images to the asset library.</p>
              ) : (
                <AssetDataEditor value={cur} onChange={setData} brandName={ctx.brand?.name} address={ctx.brand?.identity?.address ? `${ctx.brand.identity.address.city}, ${ctx.brand.identity.address.region} ${ctx.brand.identity.address.postalCode}` : undefined} />
              )}
            </GCard>
            <ErrorBanner error={error} />
            <div className="flex justify-end gap-2">
              <GButton variant="text" onClick={() => history.back()}>
                Cancel
              </GButton>
              <GButton variant="primary" loading={busy} disabled={type === "IMAGE"} onClick={() => void save()}>
                Save
              </GButton>
            </div>
          </>
        )}
      </div>
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// Compact edit forms for GoogleEditPanel
// ---------------------------------------------------------------------------------------------

export function AdGroupEditForm({ ctx, adGroupId, onDone }: { ctx: GoogleContext; adGroupId: string; onDone(): void }) {
  const run = useGRun();
  const ag = ctx.g.adGroups[adGroupId]!;
  const c = ctx.g.campaigns[ag.campaignId];
  const smart = c ? BID_STRATEGIES[c.bidding.type].smartBidding : false;
  const [name, setName] = useState(ag.name);
  const [cpc, setCpc] = useState(ag.cpcBid != null ? String(ag.cpcBid) : "");
  const [tcpa, setTcpa] = useState(ag.targetCpa != null ? String(ag.targetCpa) : "");
  const [troas, setTroas] = useState(ag.targetRoas != null ? String(Math.round(ag.targetRoas * 100)) : "");
  const [rotation, setRotation] = useState(ag.adRotation);
  const [mode, setMode] = useState(ag.audienceTargetingMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SimError | null>(null);
  const save = async () => {
    setBusy(true);
    const r = await run(
      "google.adGroup.update",
      {
        adGroupId,
        name: name.trim(),
        ...(c?.bidding.type === "MANUAL_CPC" || c?.type === "SHOPPING" ? { cpcBid: cpc ? Number(cpc) : null } : {}),
        ...(smart && (c?.bidding.type === "MAXIMIZE_CONVERSIONS" || c?.bidding.type === "TARGET_CPA") ? { targetCpa: tcpa ? Number(tcpa) : null } : {}),
        ...(smart && (c?.bidding.type === "MAXIMIZE_CONVERSION_VALUE" || c?.bidding.type === "TARGET_ROAS") ? { targetRoas: troas ? Number(troas) / 100 : null } : {}),
        adRotation: rotation,
        audienceTargetingMode: mode,
      },
      { success: "Ad group saved", surface: "save", quietErrors: true },
    );
    setBusy(false);
    if (!r.ok) return setError(r.error ?? null);
    onDone();
  };
  return (
    <div className="space-y-4">
      <GTextField label="Ad group name" value={name} onChange={setName} max={256} double={false} error={fieldError(error, "name")} />
      {(c?.bidding.type === "MANUAL_CPC" || c?.type === "SHOPPING") && (
        <GField label="Default max. CPC" error={fieldError(error, "cpcBid")}>
          <GInput className="w-40" prefix="$" value={cpc} onChange={(e) => setCpc(e.target.value)} />
        </GField>
      )}
      {smart && (c?.bidding.type === "MAXIMIZE_CONVERSIONS" || c?.bidding.type === "TARGET_CPA") && (
        <GField label="Target CPA (ad group)" optional hint="Overrides the campaign target for this ad group" error={fieldError(error, "targetCpa")}>
          <GInput className="w-40" prefix="$" value={tcpa} onChange={(e) => setTcpa(e.target.value)} />
        </GField>
      )}
      {smart && (c?.bidding.type === "MAXIMIZE_CONVERSION_VALUE" || c?.bidding.type === "TARGET_ROAS") && (
        <GField label="Target ROAS (ad group)" optional error={fieldError(error, "targetRoas")}>
          <GInput className="w-40" suffix="%" value={troas} onChange={(e) => setTroas(e.target.value)} />
        </GField>
      )}
      <GField label="Ad rotation">
        <GSelect value={rotation} onChange={(e) => setRotation(e.target.value as typeof rotation)} options={[{ value: "OPTIMIZE", label: "Optimize: Prefer best performing ads" }, { value: "ROTATE_FOREVER", label: "Do not optimize: Rotate ads indefinitely" }]} />
      </GField>
      <GField label="Audience segments setting">
        <GSelect value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} options={[{ value: "OBSERVATION", label: "Observation (recommended)" }, { value: "TARGETING", label: "Targeting" }]} />
      </GField>
      <ErrorBanner error={error} />
      <div className="flex justify-end gap-2">
        <GButton variant="text" onClick={onDone}>
          Cancel
        </GButton>
        <GButton variant="primary" loading={busy} onClick={() => void save()}>
          Save
        </GButton>
      </div>
    </div>
  );
}

export function KeywordEditForm({ ctx, criterionId, onDone }: { ctx: GoogleContext; criterionId: string; onDone(): void }) {
  const run = useGRun();
  const k = ctx.g.adGroupCriteria[criterionId]!;
  const t = k.target as { text: string; matchType: KeywordMatchType };
  const [text, setText] = useState(t.text);
  const [match, setMatch] = useState<KeywordMatchType>(t.matchType);
  const [cpc, setCpc] = useState(k.cpcBid != null ? String(k.cpcBid) : "");
  const [url, setUrl] = useState(k.finalUrls[0] ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SimError | null>(null);
  const textChanged = text.trim().toLowerCase() !== t.text || match !== t.matchType;
  const save = async () => {
    setBusy(true);
    let r;
    if (textChanged) {
      // Keyword text and match type are immutable: Google removes the keyword and adds a new one.
      r = await run("google.keyword.add", { adGroupId: k.adGroupId, keywords: [{ text: text.trim(), matchType: match, ...(cpc ? { cpcBid: Number(cpc) } : {}), ...(url ? { finalUrl: url } : {}) }] }, { quietErrors: true, surface: "save" });
      if (r.ok) r = await run("google.keyword.remove", { ids: [k.id] }, { quietErrors: true, success: "Keyword saved", successDescription: "Changing the text or match type creates a new keyword. The old keyword was removed." });
    } else r = await run("google.keyword.update", { criterionId: k.id, cpcBid: cpc ? Number(cpc) : null, finalUrls: url ? [url] : [] }, { quietErrors: true, success: "Keyword saved", surface: "save" });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? null);
    onDone();
  };
  return (
    <div className="space-y-4">
      <GTextField label="Keyword" value={text} onChange={setText} max={80} error={fieldError(error, "keywords") ?? fieldError(error, "text")} />
      <GField label="Match type">
        <GSelect value={match} onChange={(e) => setMatch(e.target.value as KeywordMatchType)} options={(["BROAD", "PHRASE", "EXACT"] as const).map((m) => ({ value: m, label: MATCH_TYPES[m].label }))} />
      </GField>
      {textChanged && <GBanner tone="info">Changing the keyword text or match type removes this keyword and adds a new one. Its statistics stay with the removed keyword.</GBanner>}
      <GField label="Max. CPC" optional hint="Used with Manual CPC bidding" error={fieldError(error, "cpcBid")}>
        <GInput className="w-40" prefix="$" value={cpc} onChange={(e) => setCpc(e.target.value)} />
      </GField>
      <GTextField label="Final URL" optional value={url} onChange={setUrl} double={false} error={fieldError(error, "finalUrls")} />
      <ErrorBanner error={error} />
      <div className="flex justify-end gap-2">
        <GButton variant="text" onClick={onDone}>
          Cancel
        </GButton>
        <GButton variant="primary" loading={busy} onClick={() => void save()}>
          Save
        </GButton>
      </div>
    </div>
  );
}
