"use client";
// New campaign steps after Bidding: Campaign settings, AI Max, Keywords and ads, Assets, Asset group, Ad group, Ads.
// Sources: https://support.google.com/google-ads/answer/15910187 (AI Max), /2453972 (negatives), /1722038 (locations),
// /2404244 (ad schedule), /15973205 (Demand Gen channel controls), /16451273 (PMax controls). Verified 2026-11.
// OWNER: google ui-create.

import { accountZoneLabel } from "@/lib/sim/display-zone.ts";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { GBanner, GButton, GCard, GCheckbox, GField, GIconButton, GInput, GPanel, GRadio, GSelect, GTextarea, GTextField, GToggle } from "../ui";
import { CALLOUT_LIMITS, CONTENT_SUITABILITY, PMAX_CONTROLS, RSA_LIMITS, type GoogleCampaignType } from "../lib/engine";
import { emptyRsa, type WizardDraft } from "../lib/wizard";
import { keywordsForPayload } from "../lib/keywords";
import { AudiencePicker, DemographicsEditor, DeviceEditor, LanguageEditor, LocationEditor, ScheduleEditor, languageSummary, locationSummary } from "@/components/google/editors/targeting";
import { KeywordEditor } from "@/components/google/editors/keyword-editor";
import { RsaEditor } from "@/components/google/editors/rsa-editor";
import { SitelinksEditor, SnippetEditor, StringListEditor } from "@/components/google/editors/asset-editors";
import { ImagePicker } from "@/components/google/editors/fields";
import { AssetGroupEditor } from "@/components/google/editors/asset-group-editor";
import { CreativeList } from "@/components/google/editors/creative-editor";
import { DatesFields } from "./step-setup";
import type { StepProps } from "./types";

const err = (issues: StepProps["issues"], f: string) => issues.find((i) => (i.field === f || i.field.startsWith(f + ".")) && i.severity === "error")?.message ?? null;

export function SettingsStep({ d, set, ctx, issues }: StepProps) {
  const t = d.type as GoogleCampaignType;
  const tz = accountZoneLabel(ctx.customer?.timeZone ?? ctx.account?.timezone, ctx.now);
  const lists = Object.values(ctx.g.sharedSets).filter((s) => s.customerId === ctx.accountId && s.status !== "REMOVED");
  const negLists = lists.filter((s) => s.type === "NEGATIVE_KEYWORDS");
  const brandLists = lists.filter((s) => s.type === "BRAND_LIST");
  const hasDates = !["DEMAND_GEN", "VIDEO"].includes(t) && d.budgetMode !== "TOTAL";
  return (
    <div className="space-y-5">
      {t === "DISPLAY" && <GBanner tone="warning">Display campaigns are moving into Demand Gen. Google hasn&apos;t announced the date when new Display campaigns can only be created in Demand Gen; you can upgrade existing ones with the migration tool.</GBanner>}
      <GCard padded={false} title="Campaign settings" description="To reach the right people, start by defining key settings for your campaign">
        {t === "SEARCH" && (
          <GPanel title="Networks" summary={["Google Search Network", d.networks.partners && "Search partners", d.networks.display && "Display Network"].filter(Boolean).join(", ")} defaultOpen>
            <GCheckbox checked={d.networks.partners} onChange={(v) => set({ networks: { ...d.networks, partners: v } })} label="Include Google search partners" description="Ads can appear near search results on other sites that partner with Google" />
            <GCheckbox checked={d.networks.display} onChange={(v) => set({ networks: { ...d.networks, display: v } })} label="Include Google Display Network" description="Easy way to get additional conversions at similar or lower costs than Search with unused Search budget" />
          </GPanel>
        )}
        {t === "SHOPPING" && (
          <>
            <GPanel title="Networks" summary={d.networks.partners ? "Search partners, YouTube, Discover and Gmail" : "YouTube, Discover and Gmail"}>
              <GCheckbox checked={d.networks.partners} onChange={(v) => set({ networks: { ...d.networks, partners: v } })} label="Include Google search partners" />
            </GPanel>
            <GPanel title="Campaign priority" summary={["Low (default)", "Medium", "High"][d.shopping.priority]}>
              <p className="mb-2 text-sm text-(--g-text-2)">When more than one Shopping campaign advertises the same product, the higher-priority campaign bids. Performance Max takes priority over Standard Shopping for the same products.</p>
              {(["Low (default)", "Medium", "High"] as const).map((l, i) => (
                <GRadio key={l} name="prio" value={String(i)} checked={d.shopping.priority === i} onChange={() => set({ shopping: { ...d.shopping, priority: i as 0 | 1 | 2 } })} label={l} />
              ))}
            </GPanel>
            <GPanel title="Inventory filter" summary={d.shopping.inventoryFilter ? `Brand: ${d.shopping.inventoryFilter}` : "All products"}>
              <GTextField label="Limit to products from brand" optional value={d.shopping.inventoryFilter} onChange={(v) => set({ shopping: { ...d.shopping, inventoryFilter: v } })} double={false} />
            </GPanel>
          </>
        )}
        {t === "VIDEO" && (
          <GPanel title="Networks" summary={["YouTube videos", d.videoNetworks.youtubeSearch && "YouTube search results", d.videoNetworks.videoPartners && "Video partners on the Display Network"].filter(Boolean).join(", ")}>
            <GCheckbox checked={d.videoNetworks.youtubeSearch} onChange={(v) => set({ videoNetworks: { ...d.videoNetworks, youtubeSearch: v } })} label="YouTube search results" disabled={d.subtype !== "VIDEO_VIEWS"} />
            <GCheckbox checked={d.videoNetworks.youtubeVideos} onChange={() => {}} disabled label="YouTube videos" />
            <GCheckbox checked={d.videoNetworks.videoPartners} onChange={(v) => set({ videoNetworks: { ...d.videoNetworks, videoPartners: v } })} label="Video partners on the Display Network" />
          </GPanel>
        )}
        <GPanel title="Locations" summary={locationSummary(d.locationPreset, d.locations)} error={err(issues, "locations")} defaultOpen={t === "SEARCH"}>
          <LocationEditor preset={d.locationPreset} onPreset={(p) => set({ locationPreset: p })} locations={d.locations} onLocations={(l) => set({ locations: l })} targetType={d.geoTargetType} onTargetType={(x) => set({ geoTargetType: x })} />
        </GPanel>
        <GPanel title="Languages" summary={languageSummary(d.languages)}>
          <LanguageEditor value={d.languages} onChange={(v) => set({ languages: v })} />
        </GPanel>
        {(t === "SEARCH" || t === "SHOPPING") && (
          <GPanel title="Audience segments" summary={d.audiences.length ? `${d.audiences.length} segment${d.audiences.length > 1 ? "s" : ""} (${d.audienceMode === "OBSERVATION" ? "Observation" : "Targeting"})` : "Select audience segments to add to your campaign (optional)"}>
            <AudiencePicker value={d.audiences} onChange={(v) => set({ audiences: v })} g={ctx.g} customerId={ctx.accountId} mode={d.audienceMode} onMode={(m) => set({ audienceMode: m })} />
          </GPanel>
        )}
        {t === "SEARCH" && (
          <GPanel title="Broad match keywords" summary={d.broadMatch ? "On: Use broad match keywords for all keywords in this campaign" : "Off"}>
            <GToggle checked={d.broadMatch} onChange={(v) => set({ broadMatch: v })} label="Use broad match keywords for your campaign" description="Broad match lets your ads show on related searches. Phrase and exact match keywords are treated as broad. Works best with Smart Bidding." />
          </GPanel>
        )}
        {t === "PERFORMANCE_MAX" && (
          <>
            <GPanel title="Devices" summary={d.devices.length ? d.devices.map((x) => x.toLowerCase()).join(", ") : "Show on all devices"}>
              <DeviceEditor value={d.devices} onChange={(v) => set({ devices: v })} />
            </GPanel>
            <GPanel title="Demographics" summary={d.ageRanges.length || d.genders.length ? "Custom" : "All ages and genders"}>
              <DemographicsEditor ages={d.ageRanges} genders={d.genders} onAges={(v) => set({ ageRanges: v })} onGenders={(v) => set({ genders: v })} genderBeta={PMAX_CONTROLS.genderTargeting === "BETA"} />
            </GPanel>
            <GPanel title="Final URL expansion" summary={d.pmax.finalUrlExpansion ? "On: Send traffic to the most relevant URLs on your website" : "Off: Only send traffic to the URLs you provide"}>
              <GToggle checked={d.pmax.finalUrlExpansion} onChange={(v) => set({ pmax: { ...d.pmax, finalUrlExpansion: v } })} label="Send traffic to the most relevant URLs on your website" description="Google may replace your final URL with a more relevant landing page and generate text and assets to match it." />
              {d.pmax.finalUrlExpansion && (
                <GField label="Exclude URLs" hint="One URL or 'URL contains' rule per line" className="mt-3">
                  <GTextarea rows={3} value={d.pmax.urlExclusions} onChange={(e) => set({ pmax: { ...d.pmax, urlExclusions: e.target.value } })} placeholder={"https://www.example.com/careers\n/blog/"} />
                </GField>
              )}
            </GPanel>
            <GPanel title="Asset optimization" summary={[d.pmax.textCustomization && "Text customization", d.pmax.imageEnhancement && "Image enhancement", d.pmax.videoEnhancement && "Video enhancement"].filter(Boolean).join(", ") || "Off"}>
              <GToggle checked={d.pmax.textCustomization} onChange={(v) => set({ pmax: { ...d.pmax, textCustomization: v } })} label="Text customization" description="Customize text assets using your landing page, ads and keywords" />
              <GToggle checked={d.pmax.imageEnhancement} onChange={(v) => set({ pmax: { ...d.pmax, imageEnhancement: v } })} label="Image enhancement" description="Resize and crop images to fit more placements" />
              <GToggle checked={d.pmax.videoEnhancement} onChange={(v) => set({ pmax: { ...d.pmax, videoEnhancement: v } })} label="Video enhancement" description="Create additional video orientations and lengths" />
              <GToggle checked={d.pmax.landingPageImages} onChange={(v) => set({ pmax: { ...d.pmax, landingPageImages: v } })} label="Landing page images" description="Use images from your landing pages" />
              <GToggle checked={d.pmax.autoGeneratedVideos} onChange={(v) => set({ pmax: { ...d.pmax, autoGeneratedVideos: v } })} label="Automatically created videos" description="Google may create videos from your assets if you don't add any" />
            </GPanel>
            <GPanel title="Brand exclusions" summary={d.brandExclusionListIds.length ? `${d.brandExclusionListIds.length} brand list(s)` : "None"}>
              <ListPicker lists={brandLists} value={d.brandExclusionListIds} onChange={(v) => set({ brandExclusionListIds: v })} empty="No brand lists yet. Create one in Tools > Shared library > Brand lists." note="Brand exclusions apply to Search and Shopping inventory." />
            </GPanel>
          </>
        )}
        {(t === "SEARCH" || t === "SHOPPING" || t === "PERFORMANCE_MAX") && (
          <GPanel title="Negative keywords" summary={keywordsForPayload(d.negativeKeywordsText).length || d.negativeKeywordListIds.length ? `${keywordsForPayload(d.negativeKeywordsText).length} keywords, ${d.negativeKeywordListIds.length} lists` : "None"}>
            <div className="space-y-4">
              <KeywordEditor negative value={d.negativeKeywordsText} onChange={(v) => set({ negativeKeywordsText: v })} brand={ctx.brand} accountSpend={ctx.account?.amountSpent ?? 0} />
              {negLists.length > 0 && <ListPicker lists={negLists} value={d.negativeKeywordListIds} onChange={(v) => set({ negativeKeywordListIds: v })} empty="" label="Negative keyword lists" />}
              {t === "PERFORMANCE_MAX" && <p className="text-xs text-(--g-text-2)">Performance Max negative keywords apply to Search and Shopping inventory (up to 10,000).</p>}
            </div>
          </GPanel>
        )}
        {(t === "DISPLAY" || t === "VIDEO" || t === "DEMAND_GEN") && (
          <>
            {t !== "DEMAND_GEN" && (
              <GPanel title="Content exclusions" summary={CONTENT_SUITABILITY.inventoryTypes.find((i) => i.id === (d.inventoryType ?? ctx.customer?.contentSuitability.inventoryType ?? "STANDARD"))?.label}>
                {CONTENT_SUITABILITY.inventoryTypes.map((i) => (
                  <GRadio key={i.id} name="inv" value={i.id} checked={(d.inventoryType ?? ctx.customer?.contentSuitability.inventoryType ?? "STANDARD") === i.id} onChange={() => set({ inventoryType: i.id as "EXPANDED" | "STANDARD" | "LIMITED" })} label={i.label} description={i.description} />
                ))}
              </GPanel>
            )}
            <GPanel title="Frequency capping" summary={d.frequencyCap.enabled ? `${d.frequencyCap.events} impressions per ${d.frequencyCap.timeUnit.toLowerCase()}` : "No cap on impressions"}>
              <GCheckbox checked={d.frequencyCap.enabled} onChange={(v) => set({ frequencyCap: { ...d.frequencyCap, enabled: v } })} label="Cap impressions" />
              {d.frequencyCap.enabled && (
                <div className="flex items-center gap-2 pl-7">
                  <GInput className="w-20" value={d.frequencyCap.events} onChange={(e) => set({ frequencyCap: { ...d.frequencyCap, events: e.target.value } })} aria-label="Impressions" />
                  <span className="text-sm">impressions per</span>
                  <GSelect className="w-32" value={d.frequencyCap.timeUnit} onChange={(e) => set({ frequencyCap: { ...d.frequencyCap, timeUnit: e.target.value as "DAY" | "WEEK" | "MONTH" } })} options={[{ value: "DAY", label: "day" }, { value: "WEEK", label: "week" }, { value: "MONTH", label: "month" }]} />
                </div>
              )}
            </GPanel>
            {d.subtype === "VIDEO_REACH_TARGET_FREQUENCY" && (
              <GPanel title="Target frequency" summary={`${d.targetFrequency} times per week`}>
                <GSelect className="w-40" value={d.targetFrequency} onChange={(e) => set({ targetFrequency: e.target.value })} options={["2", "3", "4"].map((n) => ({ value: n, label: `${n} times per week` }))} />
              </GPanel>
            )}
          </>
        )}
        {t !== "APP" && (
          <GPanel title="Ad schedule" summary={d.schedule.length ? `${d.schedule.length} time period(s)` : "All day"} error={err(issues, "adSchedule")}>
            <ScheduleEditor value={d.schedule} onChange={(v) => set({ schedule: v })} timeZone={tz} />
          </GPanel>
        )}
        {hasDates && (
          <GPanel title="Start and end dates" summary={`Start date: ${d.startDate}  End date: ${d.endDate ?? "Not set"}`} error={err(issues, "startDate") ?? err(issues, "endDate")}>
            <DatesFields d={d} set={set} issues={issues} />
          </GPanel>
        )}
        <GPanel title="Campaign URL options" summary={d.trackingTemplate || d.finalUrlSuffix ? "Custom" : "No options set"} error={err(issues, "trackingTemplate")}>
          <div className="space-y-3">
            <GTextField label="Tracking template" optional value={d.trackingTemplate} onChange={(v) => set({ trackingTemplate: v })} placeholder="{lpurl}?utm_source=google&utm_medium=cpc" double={false} error={err(issues, "trackingTemplate")} />
            <GTextField label="Final URL suffix" optional value={d.finalUrlSuffix} onChange={(v) => set({ finalUrlSuffix: v })} placeholder="utm_campaign={campaignid}" double={false} />
          </div>
        </GPanel>
      </GCard>
    </div>
  );
}

function ListPicker({ lists, value, onChange, empty, note, label }: { lists: Array<{ id: string; name: string }>; value: string[]; onChange(v: string[]): void; empty: string; note?: string; label?: string }) {
  if (!lists.length) return <p className="text-sm text-(--g-text-2)">{empty}</p>;
  return (
    <div>
      {label && <p className="mb-1 text-sm font-medium">{label}</p>}
      {lists.map((l) => (
        <GCheckbox key={l.id} checked={value.includes(l.id)} onChange={(v) => onChange(v ? [...value, l.id] : value.filter((x) => x !== l.id))} label={l.name} />
      ))}
      {note && <p className="mt-1 text-xs text-(--g-text-2)">{note}</p>}
    </div>
  );
}

export function AiMaxStep({ d, set, ctx, issues }: StepProps) {
  const a = d.aiMax;
  const upd = (p: Partial<WizardDraft["aiMax"]>) => set({ aiMax: { ...a, ...p } });
  const brandLists = Object.values(ctx.g.sharedSets).filter((s) => s.customerId === ctx.accountId && s.type === "BRAND_LIST" && s.status !== "REMOVED");
  return (
    <div className="space-y-5">
      <GCard title="AI Max for Search campaigns" description="Expand your reach to more relevant searches and send people to the most relevant pages, with text that matches their search">
        <GToggle checked={a.enabled} onChange={(v) => upd({ enabled: v, textCustomization: v ? a.textCustomization : false, finalUrlExpansion: v ? a.finalUrlExpansion : false })} label="Optimize campaign with AI Max" description="Turns on search term matching for your ad groups, text customization and final URL expansion. You can turn individual features off." />
        {a.enabled && (
          <div className="mt-4 space-y-4 border-t border-(--g-surface-3) pt-4">
            <div>
              <p className="text-sm font-medium">Search term matching</p>
              <p className="text-sm text-(--g-text-2)">On for every ad group. Uses your keywords, assets and landing pages to match your ads to more relevant searches, including searches that don&apos;t match your keywords. Shows as &quot;AI Max&quot; in search terms reports.</p>
            </div>
            <GToggle checked={a.textCustomization} onChange={(v) => upd({ textCustomization: v, finalUrlExpansion: v ? a.finalUrlExpansion : false })} label="Text customization" description="Generate headlines and descriptions from your landing page, ads and keywords (formerly automatically created assets)" />
            <GToggle checked={a.finalUrlExpansion} disabled={!a.textCustomization} onChange={(v) => upd({ finalUrlExpansion: v })} label="Final URL expansion" description="Send traffic to the most relevant pages on your site. Requires text customization. Pins in your ads are ignored when a different URL is chosen." />
            {err(issues, "search.aiMax.finalUrlExpansion") && <p className="text-xs text-(--g-red)">{err(issues, "search.aiMax.finalUrlExpansion")}</p>}
            {a.finalUrlExpansion && (
              <GField label="URL exclusions" hint="Exclude pages, one URL or 'URL contains' rule per line" error={err(issues, "search.aiMax.urlExclusions")}>
                <GTextarea rows={3} value={a.urlExclusions} onChange={(e) => upd({ urlExclusions: e.target.value })} placeholder={"https://www.example.com/careers\n/support/"} />
              </GField>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <GField label="Text guidelines: term exclusions" hint="Words or phrases generated text shouldn't use (one per line)">
                <GTextarea rows={3} value={a.termExclusions} onChange={(e) => upd({ termExclusions: e.target.value })} />
              </GField>
              <GField label="Text guidelines: messaging restrictions" hint='Plain-language rules, e.g. "Don&apos;t imply discounts"'>
                <GTextarea rows={3} value={a.messagingRestrictions} onChange={(e) => upd({ messagingRestrictions: e.target.value })} />
              </GField>
            </div>
            <div>
              <p className="mb-1 text-sm font-medium">Brand exclusions</p>
              {brandLists.length ? (
                brandLists.map((l) => <GCheckbox key={l.id} checked={d.brandExclusionListIds.includes(l.id)} onChange={(v) => set({ brandExclusionListIds: v ? [...d.brandExclusionListIds, l.id] : d.brandExclusionListIds.filter((x) => x !== l.id) })} label={l.name} />)
              ) : (
                <p className="text-sm text-(--g-text-2)">Create brand lists in Tools &gt; Shared library &gt; Brand lists to exclude brand searches.</p>
              )}
            </div>
            <GBanner tone="info">Campaigns that are limited by budget get little benefit from AI Max. Make sure your budget can support the extra traffic.</GBanner>
          </div>
        )}
      </GCard>
    </div>
  );
}

export function KeywordsAndAdsStep({ d, set, ctx, issues }: StepProps) {
  const [active, setActive] = useState(0);
  const gi = Math.min(active, d.adGroups.length - 1);
  const g = d.adGroups[gi]!;
  const [adIdx, setAdIdx] = useState(0);
  const ai = Math.min(adIdx, g.ads.length - 1);
  const manual = d.bidType === "MANUAL_CPC";
  const updG = (p: Partial<typeof g>) => set({ adGroups: d.adGroups.map((x, i) => (i === gi ? { ...x, ...p } : x)) });
  const prefix = `adGroups.${gi}.ads.${ai}.`;
  const adErrors: Record<string, string> = {};
  for (const i of issues) if (i.field.startsWith(prefix) && i.severity === "error") adErrors[i.field.slice(prefix.length)] ??= i.message;
  const kws = keywordsForPayload(g.keywordsText).map((k) => k.text);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {d.adGroups.map((x, i) => (
          <button key={i} type="button" onClick={() => (setActive(i), setAdIdx(0))} className={`rounded-full border px-3 py-1.5 text-sm ${i === gi ? "border-(--g-primary) bg-(--g-primary-soft) text-(--g-primary)" : "border-(--g-border)"}`}>
            {x.name || `Ad group ${i + 1}`}
          </button>
        ))}
        <GButton size="sm" variant="text" onClick={() => (set({ adGroups: [...d.adGroups, { name: `Ad group ${d.adGroups.length + 1}`, keywordsText: "", cpcBid: g.cpcBid, ads: [emptyRsa(d.reachWays.websiteUrl)] }] }), setActive(d.adGroups.length), setAdIdx(0))}>
          <Plus className="size-4" /> New ad group
        </GButton>
      </div>
      <GCard
        title="Ad group"
        description="An ad group contains one or more ads and a set of related keywords"
        actions={
          d.adGroups.length > 1 ? (
            <GIconButton label="Remove ad group" onClick={() => (set({ adGroups: d.adGroups.filter((_, i) => i !== gi) }), setActive(0))}>
              <Trash2 className="size-4" />
            </GIconButton>
          ) : undefined
        }
      >
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
            <GTextField label="Ad group name" value={g.name} onChange={(v) => updG({ name: v })} error={err(issues, `adGroups.${gi}.name`)} max={256} double={false} />
            {manual && (
              <GField label="Default bid" error={err(issues, `adGroups.${gi}.cpcBid`)}>
                <GInput prefix="$" value={g.cpcBid} onChange={(e) => updG({ cpcBid: e.target.value })} error={err(issues, `adGroups.${gi}.cpcBid`)} />
              </GField>
            )}
          </div>
          <KeywordEditor value={g.keywordsText} onChange={(v) => updG({ keywordsText: v })} brand={ctx.brand} accountSpend={ctx.account?.amountSpent ?? 0} landingUrl={d.reachWays.websiteUrl} errors={issues.find((i) => i.field.startsWith(`adGroups.${gi}.keywords`) && i.severity === "error")?.message ?? null} />
          {issues.filter((i) => i.field === `adGroups.${gi}.keywords` && i.severity === "warning").map((w) => (
            <GBanner key={w.message} tone="warning">
              {w.message}
            </GBanner>
          ))}
        </div>
      </GCard>
      <GCard
        title="Ads"
        description="Responsive search ads: Google tests combinations of your headlines and descriptions to learn which perform best"
        actions={
          <div className="flex items-center gap-1">
            {g.ads.map((_, i) => (
              <button key={i} type="button" onClick={() => setAdIdx(i)} className={`rounded-full px-2.5 py-1 text-xs ${i === ai ? "bg-(--g-primary-soft) text-(--g-primary)" : "text-(--g-text-2)"}`}>
                Ad {i + 1}
              </button>
            ))}
            {g.ads.length < RSA_LIMITS.enabledPerAdGroup && (
              <GButton size="sm" variant="text" onClick={() => (updG({ ads: [...g.ads, emptyRsa(g.ads[0]?.finalUrl ?? d.reachWays.websiteUrl)] }), setAdIdx(g.ads.length))}>
                <Plus className="size-4" /> Ad
              </GButton>
            )}
            {g.ads.length > 1 && (
              <GIconButton label="Remove ad" onClick={() => (updG({ ads: g.ads.filter((_, i) => i !== ai) }), setAdIdx(0))}>
                <Trash2 className="size-4" />
              </GIconButton>
            )}
          </div>
        }
      >
        <RsaEditor
          value={g.ads[ai]!}
          onChange={(ad) => updG({ ads: g.ads.map((x, i) => (i === ai ? ad : x)) })}
          keywords={kws}
          brand={ctx.brand}
          errors={adErrors}
          businessName={d.businessName}
          sitelinks={d.sitelinks}
          callouts={d.callouts}
          finalUrlExpansion={d.aiMax.enabled && d.aiMax.finalUrlExpansion}
        />
      </GCard>
    </div>
  );
}

export function AssetsStep({ d, set, ctx }: StepProps) {
  const cr = ctx.brand?.creatives;
  const library = Object.values(ctx.g.assets).filter((a) => a.customerId === ctx.accountId);
  return (
    <div className="space-y-5">
      <GBanner tone="info">Assets can increase your ad&apos;s prominence and clickthrough rate. Account-level assets (Admin &gt; Assets) also show with this campaign.</GBanner>
      <GCard padded={false} title="Assets">
        <GPanel title="Business name" summary={d.businessName || "Not added"} defaultOpen>
          <GTextField value={d.businessName} onChange={(v) => set({ businessName: v })} max={25} hint="Must match your domain or your verified business name" />
        </GPanel>
        <GPanel title="Business logo" summary={d.businessLogo ? "1 logo" : "Not added"}>
          <ImagePicker label="Logo" value={d.businessLogo ? [d.businessLogo] : []} onChange={(v) => set({ businessLogo: v[0] ? { ...v[0], fieldType: "BUSINESS_LOGO" } : null })} brand={ctx.brand} fields={["BUSINESS_LOGO", "LOGO"]} max={1} logos libraryAssets={library} />
        </GPanel>
        <GPanel title="Images" summary={d.searchImages.length ? `${d.searchImages.length} images` : "Add images to your ads (optional)"}>
          <ImagePicker label="Images" value={d.searchImages} onChange={(v) => set({ searchImages: v })} brand={ctx.brand} fields={["SQUARE_MARKETING_IMAGE", "MARKETING_IMAGE"]} max={20} libraryAssets={library} hint="Square (1:1) images are required; landscape (1.91:1) are optional. Up to 20." />
        </GPanel>
        <GPanel title="Sitelinks" summary={d.sitelinks.length ? `${d.sitelinks.length} sitelinks` : "Add 4 or more sitelinks"} defaultOpen>
          <SitelinksEditor value={d.sitelinks} onChange={(v) => set({ sitelinks: v })} websiteUrl={d.reachWays.websiteUrl || ctx.brand?.website || ""} suggestions={cr?.sitelinks} />
        </GPanel>
        <GPanel title="Callouts" summary={d.callouts.length ? d.callouts.filter(Boolean).join(", ") : "Add 4 or more callouts"}>
          <StringListEditor label="Callout" value={d.callouts} onChange={(v) => set({ callouts: v })} maxChars={CALLOUT_LIMITS.textMaxChars} max={20} suggestions={cr?.callouts} />
        </GPanel>
        <GPanel title="Structured snippets" summary={d.snippet.header ? `${d.snippet.header}: ${d.snippet.values.filter(Boolean).join(", ")}` : "Not added"}>
          <SnippetEditor header={d.snippet.header} values={d.snippet.values} onChange={(h, v) => set({ snippet: { header: h, values: v } })} suggestions={cr?.structuredSnippets} />
        </GPanel>
        <GPanel title="Calls" summary={d.reachWays.phoneCalls ? `Added from your goal: ${d.reachWays.phone}` : d.call.enabled ? d.call.phone : "Not added"}>
          {d.reachWays.phoneCalls ? (
            <p className="text-sm text-(--g-text-2)">A call asset with {d.reachWays.phone} is added because you chose phone calls as a way to reach your goal.</p>
          ) : (
            <>
              <GCheckbox checked={d.call.enabled} onChange={(v) => set({ call: { ...d.call, enabled: v, phone: d.call.phone || ctx.brand?.identity?.phone || "" } })} label="Add a phone number" />
              {d.call.enabled && <GTextField className="mt-2 max-w-xs" label="Phone number" value={d.call.phone} onChange={(v) => set({ call: { ...d.call, phone: v } })} double={false} />}
            </>
          )}
        </GPanel>
      </GCard>
    </div>
  );
}

export function AssetGroupStep({ d, set, ctx, issues }: StepProps) {
  const errors: Record<string, string> = {};
  for (const i of issues) if (i.step === "assetGroup" && i.severity === "error") errors[i.field.replace(/^assetGroups\.0\./, "")] ??= i.message;
  return (
    <AssetGroupEditor
      value={d.assetGroup}
      onChange={(v) => set({ assetGroup: v })}
      brand={ctx.brand}
      g={ctx.g}
      customerId={ctx.accountId}
      merchantId={d.merchant.merchantId}
      keywordsHint={(ctx.brand?.google?.keywords ?? []).filter((k) => !k.branded).slice(0, 10).map((k) => k.text)}
      errors={errors}
    />
  );
}

export function AdGroupStep({ d, set, ctx, issues }: StepProps) {
  const t = d.type!;
  const ag = d.adGroup;
  const upd = (p: Partial<typeof ag>) => set({ adGroup: { ...ag, ...p } });
  const ch = ag.channels;
  const manual = d.bidType === "MANUAL_CPC";
  return (
    <div className="space-y-5">
      <GCard title={t === "SHOPPING" ? "Ad group" : "Ad group"} description={t === "SHOPPING" ? "Product groups use all products by default. You can subdivide them after the campaign is created." : undefined}>
        <div className="grid max-w-2xl gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
          <GTextField label="Ad group name" value={ag.name} onChange={(v) => upd({ name: v })} error={err(issues, "adGroups.0.name")} max={256} double={false} />
          {manual && (t === "SHOPPING" || t === "DISPLAY") && (
            <GField label={t === "SHOPPING" ? "Bid" : "Default bid"} error={err(issues, "adGroups.0.cpcBid")}>
              <GInput prefix="$" value={ag.cpcBid} onChange={(e) => upd({ cpcBid: e.target.value })} error={err(issues, "adGroups.0.cpcBid")} />
            </GField>
          )}
        </div>
      </GCard>
      {t === "DEMAND_GEN" && (
        <GCard title="Channels" description="Choose where your ads can show. From the week of December 1, 2026, Display is managed here instead of at the campaign level.">
          <GRadio name="ch" value="ALL_CHANNELS" checked={ch.strategy === "ALL_CHANNELS"} onChange={() => upd({ channels: { ...ch, strategy: "ALL_CHANNELS" } })} label="All Google channels (recommended)" description="YouTube, Discover, Gmail, Display Network and Maps" />
          <GRadio name="ch" value="ALL_OWNED_AND_OPERATED_CHANNELS" checked={ch.strategy === "ALL_OWNED_AND_OPERATED_CHANNELS"} onChange={() => upd({ channels: { ...ch, strategy: "ALL_OWNED_AND_OPERATED_CHANNELS" } })} label="Google owned and operated channels" description="YouTube, Discover, Gmail and Maps (no Display Network)" />
          <GRadio name="ch" value="SELECTED_CHANNELS" checked={ch.strategy === "SELECTED_CHANNELS"} onChange={() => upd({ channels: { ...ch, strategy: "SELECTED_CHANNELS" } })} label="Selected channels" />
          {ch.strategy === "SELECTED_CHANNELS" && (
            <div className="grid grid-cols-2 pl-7 sm:grid-cols-3">
              {(
                [
                  ["youtubeInStream", "YouTube In-Stream"],
                  ["youtubeInFeed", "YouTube In-Feed"],
                  ["youtubeShorts", "YouTube Shorts"],
                  ["discover", "Discover"],
                  ["gmail", "Gmail"],
                  ["display", "Display"],
                  ["maps", "Maps"],
                ] as const
              ).map(([k, l]) => (
                <GCheckbox key={k} checked={ch[k]} onChange={(v) => upd({ channels: { ...ch, [k]: v } })} label={l} />
              ))}
            </div>
          )}
          {err(issues, "adGroups.0.demandGen.channelControls") && <p className="text-xs text-(--g-red)">{err(issues, "adGroups.0.demandGen.channelControls")}</p>}
        </GCard>
      )}
      {t !== "SHOPPING" && t !== "APP" && (
        <>
          <GCard title="Audience" description={t === "DEMAND_GEN" ? "Reach people based on their interests, your data and lookalike segments" : "Choose who you want to reach"}>
            <AudiencePicker value={ag.audiences} onChange={(v) => upd({ audiences: v })} g={ctx.g} customerId={ctx.accountId} showMode={false} />
            {(t === "DISPLAY" || t === "DEMAND_GEN") && (
              <div className="mt-4 border-t border-(--g-surface-3) pt-4">
                <GToggle checked={ag.optimizedTargeting} onChange={(v) => upd({ optimizedTargeting: v })} label="Optimized targeting" description="Google may use your audience and assets as signals to reach more people likely to convert" />
              </div>
            )}
          </GCard>
          <GCard title="Demographics">
            <DemographicsEditor ages={ag.ageRanges} genders={ag.genders} onAges={(v) => upd({ ageRanges: v })} onGenders={(v) => upd({ genders: v })} />
          </GCard>
          {(t === "DISPLAY" || t === "VIDEO") && (
            <GCard title="Content (optional)" description="Narrow where your ads show using keywords, topics and placements">
              <div className="grid gap-4 sm:grid-cols-2">
                <GField label="Keywords" hint="Show ads on content related to these words (one per line)">
                  <GTextarea rows={4} value={ag.contentKeywords} onChange={(e) => upd({ contentKeywords: e.target.value })} />
                </GField>
                <GField label="Placements" hint="Websites, YouTube channels or videos (one per line)">
                  <GTextarea rows={4} value={ag.placements} onChange={(e) => upd({ placements: e.target.value })} placeholder={"example.com\nyoutube.com/@channel"} />
                </GField>
              </div>
            </GCard>
          )}
        </>
      )}
      {t === "APP" && (
        <GCard title="Ad assets" description="Google uses your text, images and videos to build ads across Search, Google Play, YouTube, Discover and the Display Network">
          <CreativeList value={d.creatives} onChange={(v) => set({ creatives: v })} type={t} subtype={d.subtype} brand={ctx.brand} libraryAssets={Object.values(ctx.g.assets).filter((a) => a.customerId === ctx.accountId)} appName={d.app.appName} appStore={d.app.appStore} finalUrl="" />
        </GCard>
      )}
    </div>
  );
}

export function AdsStep({ d, set, ctx, issues }: StepProps) {
  const errs = issues.filter((i) => i.step === "ads" && i.severity === "error");
  return (
    <div className="space-y-4">
      <GCard title="Ads">
        <CreativeList
          value={d.creatives}
          onChange={(v) => set({ creatives: v })}
          type={d.type!}
          subtype={d.subtype}
          brand={ctx.brand}
          libraryAssets={Object.values(ctx.g.assets).filter((a) => a.customerId === ctx.accountId)}
          hasMerchant={!!d.merchant.merchantId}
          finalUrl={d.reachWays.websiteUrl}
        />
      </GCard>
      {errs.length > 0 && (
        <GBanner tone="error" title="Fix these issues to continue">
          <ul className="list-disc pl-5">
            {errs.slice(0, 6).map((e) => (
              <li key={e.field + e.message}>{e.message}</li>
            ))}
          </ul>
        </GBanner>
      )}
    </div>
  );
}
