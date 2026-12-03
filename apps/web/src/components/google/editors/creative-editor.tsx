"use client";
// Ad editors for Display (responsive display ad), Demand Gen (image, video, carousel, product), Video (responsive
// video, skippable in-stream, non-skippable, bumper, in-feed) and App campaigns, with format-specific limits
// from spec/ads.ts and live previews. Sources: https://support.google.com/google-ads/answer/6363750 (RDA),
// https://support.google.com/google-ads/answer/13695777 (Demand Gen), https://support.google.com/google-ads/answer/2375464
// (video ad formats), https://support.google.com/google-ads/answer/6247380 (App). Verified 2026-11. OWNER: google ui-create.

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { AdStrengthMeter, GButton, GCard, GField, GIconButton, GSelect, GTextField } from "@/components/google/create/ui";
import { APP_AD_LIMITS, CALLS_TO_ACTION, DEMAND_GEN_LIMITS, RDA_LIMITS, VIDEO_AD_LIMITS, type Brand, type GoogleAdStrength, type GoogleAsset, type GoogleCampaignSubtype, type GoogleCampaignType } from "@/components/google/create/lib/engine";
import { creativeIssues, emptyCreative, type CreativeDraft, type DemandGenFormat } from "@/components/google/create/lib/wizard";
import type { ImageChoice } from "@/components/google/create/lib/images";
import { ImagePicker, TextAssetList, VideoPicker } from "./fields";
import { AppAdPreview, DisplayAdPreview, FeedAdPreview, YouTubeInStreamPreview } from "./previews";
import { descriptionIdeas, headlineIdeas } from "./rsa-editor";

export function longHeadlineIdeas(brand: Brand | null): string[] {
  return (brand?.creatives?.longHeadlines ?? []).filter((t) => t.length <= 90);
}

const VIDEO_FORMATS: Array<{ id: CreativeDraft["format"]; label: string; description: string; adType: string }> = [
  { id: "RESPONSIVE", label: "Video responsive ad", description: "Combines your video with headlines, descriptions and a call to action; serves in-stream, in-feed and Shorts", adType: "VIDEO_RESPONSIVE_AD" },
  { id: "IN_STREAM", label: "Skippable in-stream ad", description: "Plays before, during or after other videos; viewers can skip after 5 seconds", adType: "IN_STREAM_VIDEO_AD" },
  { id: "NON_SKIPPABLE", label: "Non-skippable in-stream ad", description: "15 seconds or shorter (30 seconds on TV screens); viewers can't skip", adType: "NON_SKIPPABLE_VIDEO_AD" },
  { id: "BUMPER", label: "Bumper ad", description: "6 seconds or shorter, non-skippable", adType: "BUMPER_AD" },
  { id: "IN_FEED", label: "In-feed video ad", description: "Thumbnail with text in YouTube search results, related videos and the home feed", adType: "IN_FEED_VIDEO_AD" },
];

const DG_FORMATS: Array<{ id: DemandGenFormat; label: string }> = [
  { id: "IMAGE", label: "Single image ad" },
  { id: "VIDEO", label: "Video ad" },
  { id: "CAROUSEL", label: "Carousel image ad" },
  { id: "PRODUCT", label: "Product ad" },
];

/** Sim heuristic Ad Strength for non-RSA creatives (asset count & variety vs Google's recommendations). */
export function creativeStrength(c: CreativeDraft, type: GoogleCampaignType): { strength: GoogleAdStrength; actionItems: string[] } {
  const filled = (a: string[]) => a.filter((x) => x.trim()).length;
  const items: string[] = [];
  let score = 0;
  const part = (have: number, want: number, w: number, item: string) => {
    if (have < want) items.push(item);
    score += w * Math.min(1, have / want);
  };
  if (type === "DISPLAY") {
    part(filled(c.headlines), 5, 0.25, "Add more headlines");
    part(filled(c.descriptions), 5, 0.2, "Add more descriptions");
    part(c.images.length, 5, 0.35, "Add more images");
    part(c.logos.length, 1, 0.1, "Add a logo");
    part(c.videos.length, 1, 0.1, "Add a video");
  } else if (type === "DEMAND_GEN") {
    if (c.format === "CAROUSEL") part(c.cards.length, 5, 0.7, "Add more cards");
    else {
      part(filled(c.headlines), 5, 0.3, "Add more headlines");
      part(filled(c.descriptions), 5, 0.3, "Add more descriptions");
      if (c.format === "VIDEO") part(c.videos.length, 3, 0.3, "Add more videos");
      else part(c.images.length, 5, 0.3, "Add more images");
    }
    part(c.logos.length, 1, 0.1, "Add a logo");
  } else return { strength: "UNSPECIFIED", actionItems: [] };
  if (creativeIssues(c, type).some((i) => i.severity === "error")) return { strength: "INCOMPLETE", actionItems: items };
  return { strength: score >= 0.9 ? "EXCELLENT" : score >= 0.7 ? "GOOD" : score >= 0.45 ? "AVERAGE" : "POOR", actionItems: items };
}

export function allowedVideoFormats(subtype: GoogleCampaignSubtype): Array<(typeof VIDEO_FORMATS)[number]> {
  const allowed: Record<string, string[]> = {
    VIDEO_REACH_EFFICIENT: ["RESPONSIVE", "BUMPER", "IN_STREAM"],
    VIDEO_REACH_NON_SKIPPABLE: ["NON_SKIPPABLE", "BUMPER"],
    VIDEO_REACH_TARGET_FREQUENCY: ["RESPONSIVE", "BUMPER", "IN_STREAM", "NON_SKIPPABLE"],
    VIDEO_VIEWS: ["RESPONSIVE", "IN_FEED"],
    VIDEO_SEQUENCE: ["IN_STREAM", "BUMPER", "NON_SKIPPABLE"],
  };
  return VIDEO_FORMATS.filter((f) => (allowed[subtype] ?? ["RESPONSIVE"]).includes(f.id));
}

export function CreativeEditor({ value, onChange, type, subtype, brand, libraryAssets, hasMerchant, appName, appStore, errors = {} }: {
  value: CreativeDraft;
  onChange(v: CreativeDraft): void;
  type: GoogleCampaignType;
  subtype: GoogleCampaignSubtype;
  brand: Brand | null;
  libraryAssets: GoogleAsset[];
  hasMerchant?: boolean;
  appName?: string;
  appStore?: "GOOGLE_PLAY" | "APPLE_APP_STORE";
  errors?: Record<string, string>;
}) {
  const set = (p: Partial<CreativeDraft>) => onChange({ ...value, ...p });
  const issues = creativeIssues(value, type);
  const err = (f: string) => errors[f] ?? issues.find((i) => i.field === f && i.severity === "error")?.message ?? null;
  const strength = creativeStrength(value, type);
  const img = value.images.find((i) => i.fieldType === "MARKETING_IMAGE")?.image ?? value.images[0]?.image ?? null;
  const sq = value.images.find((i) => i.fieldType === "SQUARE_MARKETING_IMAGE")?.image ?? img;
  const logo = value.logos[0]?.image ?? null;
  const h0 = value.headlines.find((x) => x.trim()) ?? "";
  const d0 = value.descriptions.find((x) => x.trim()) ?? "";
  const [surface, setSurface] = useState<"Discover" | "Gmail" | "YouTube">("YouTube");

  const urlFields = (
    <div className="grid gap-4 sm:grid-cols-2">
      <GTextField label="Final URL" value={value.finalUrl} onChange={(v) => set({ finalUrl: v })} placeholder="https://www.example.com" error={err("finalUrls")} />
      {type === "VIDEO" ? (
        <GTextField label="Display URL" value={value.displayUrl} onChange={(v) => set({ displayUrl: v })} placeholder="www.example.com" optional max={255} double={false} />
      ) : (
        <GTextField label="Ad name" value={value.name} onChange={(v) => set({ name: v })} optional max={255} double={false} />
      )}
    </div>
  );
  const businessName = (max: number) => <GTextField label="Business name" value={value.businessName} onChange={(v) => set({ businessName: v })} max={max} error={err("businessName")} />;
  const cta = (
    <GField label="Call to action">
      <GSelect value={value.callToAction} onChange={(e) => set({ callToAction: e.target.value })} options={CALLS_TO_ACTION.map((c) => ({ value: c, label: c }))} />
    </GField>
  );
  const errLine = (f: string) => err(f) && <p className="mt-1 text-xs text-(--g-red)">{err(f)}</p>;

  let body: React.ReactNode = null;
  let preview: React.ReactNode = null;
  if (type === "DISPLAY") {
    body = (
      <>
        {urlFields}
        <div>
          <ImagePicker label="Images" value={value.images} onChange={(v) => set({ images: v })} brand={brand} fields={["MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE", "PORTRAIT_MARKETING_IMAGE"]} max={RDA_LIMITS.images.max} libraryAssets={libraryAssets} hint="Add up to 15 images. Required: 1 landscape (1.91:1) and 1 square (1:1)." />
          {errLine("images")}
        </div>
        <ImagePicker label="Logos" value={value.logos} onChange={(v) => set({ logos: v })} brand={brand} fields={["LOGO", "LANDSCAPE_LOGO"]} max={RDA_LIMITS.logos.max} logos libraryAssets={libraryAssets} />
        <VideoPicker label="Videos (optional)" value={value.videos} onChange={(v) => set({ videos: v })} brand={brand} max={RDA_LIMITS.videos.max} />
        <div>
          <TextAssetList label="Headlines" values={value.headlines} onChange={(v) => set({ headlines: v })} min={1} max={RDA_LIMITS.headlines.max} maxChars={RDA_LIMITS.headlines.maxChars} suggestions={headlineIdeas(brand, [])} />
          {errLine("headlines")}
        </div>
        <div>
          <GTextField label="Long headline" value={value.longHeadlines[0] ?? ""} onChange={(v) => set({ longHeadlines: [v] })} max={RDA_LIMITS.longHeadline.maxChars} error={err("longHeadline")} />
        </div>
        <div>
          <TextAssetList label="Descriptions" values={value.descriptions} onChange={(v) => set({ descriptions: v })} min={1} max={RDA_LIMITS.descriptions.max} maxChars={RDA_LIMITS.descriptions.maxChars} kind="description" multiline suggestions={descriptionIdeas(brand)} />
          {errLine("descriptions")}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {businessName(RDA_LIMITS.businessNameMaxChars)}
          {cta}
        </div>
      </>
    );
    preview = (
      <div className="space-y-3">
        <DisplayAdPreview headline={h0} longHeadline={value.longHeadlines[0]} description={d0} businessName={value.businessName} image={img} logo={logo} cta={value.callToAction} />
        <DisplayAdPreview variant="square" headline={h0} description={d0} businessName={value.businessName} image={sq} logo={logo} cta={value.callToAction} />
        <DisplayAdPreview variant="native" headline={h0} longHeadline={value.longHeadlines[0]} description={d0} businessName={value.businessName} image={sq} />
      </div>
    );
  } else if (type === "DEMAND_GEN") {
    const f = value.format as DemandGenFormat;
    body = (
      <>
        <GField label="Ad format">
          <div className="flex flex-wrap gap-2">
            {DG_FORMATS.map((x) => (
              <button
                key={x.id}
                type="button"
                disabled={x.id === "PRODUCT" && !hasMerchant}
                title={x.id === "PRODUCT" && !hasMerchant ? "Link a Merchant Center account to use product ads" : undefined}
                onClick={() => set({ format: x.id, cards: x.id === "CAROUSEL" && value.cards.length === 0 ? [card(value), card(value)] : value.cards })}
                className={cn("rounded-full border px-3 py-1.5 text-sm disabled:opacity-40", f === x.id ? "border-(--g-primary) bg-(--g-primary-soft) text-(--g-primary)" : "border-(--g-border)")}
              >
                {x.label}
              </button>
            ))}
          </div>
        </GField>
        {f !== "CAROUSEL" && urlFields}
        {f === "IMAGE" && (
          <div>
            <ImagePicker label="Images" value={value.images} onChange={(v) => set({ images: v })} brand={brand} fields={["MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE", "PORTRAIT_MARKETING_IMAGE", "TALL_PORTRAIT_MARKETING_IMAGE"]} max={DEMAND_GEN_LIMITS.images.max} libraryAssets={libraryAssets} hint="Landscape, square, portrait and vertical images help your ads show on more surfaces, including YouTube Shorts." />
            {errLine("images")}
          </div>
        )}
        {f === "VIDEO" && (
          <div>
            <VideoPicker label="Videos" value={value.videos} onChange={(v) => set({ videos: v })} brand={brand} max={DEMAND_GEN_LIMITS.videos.max} />
            {errLine("videos")}
          </div>
        )}
        {f === "CAROUSEL" && <CarouselCards value={value} onChange={onChange} brand={brand} libraryAssets={libraryAssets} err={err} />}
        <div>
          <ImagePicker label="Logo" value={value.logos} onChange={(v) => set({ logos: v })} brand={brand} fields={["LOGO"]} max={DEMAND_GEN_LIMITS.logos.max} logos libraryAssets={libraryAssets} />
          {errLine("logoImageAssetIds")}
        </div>
        {f === "CAROUSEL" ? (
          <>
            <GTextField label="Headline" value={value.headlines[0] ?? ""} onChange={(v) => set({ headlines: [v] })} max={DEMAND_GEN_LIMITS.headlines.maxChars} error={err("headline")} />
            <GTextField label="Description" value={value.descriptions[0] ?? ""} onChange={(v) => set({ descriptions: [v] })} max={DEMAND_GEN_LIMITS.descriptions.maxChars} error={err("description")} multiline rows={2} />
          </>
        ) : (
          <>
            <div>
              <TextAssetList label="Headlines" values={value.headlines} onChange={(v) => set({ headlines: v })} min={1} max={DEMAND_GEN_LIMITS.headlines.max} maxChars={DEMAND_GEN_LIMITS.headlines.maxChars} suggestions={headlineIdeas(brand, [])} />
              {errLine("headlines")}
            </div>
            {f === "VIDEO" && (
              <div>
                <TextAssetList label="Long headlines" values={value.longHeadlines} onChange={(v) => set({ longHeadlines: v })} min={1} max={DEMAND_GEN_LIMITS.longHeadlines.max} maxChars={DEMAND_GEN_LIMITS.longHeadlines.maxChars} kind="description" suggestions={longHeadlineIdeas(brand)} addLabel="Long headline" />
                {errLine("longHeadlines")}
              </div>
            )}
            <div>
              <TextAssetList label="Descriptions" values={value.descriptions} onChange={(v) => set({ descriptions: v })} min={1} max={DEMAND_GEN_LIMITS.descriptions.max} maxChars={DEMAND_GEN_LIMITS.descriptions.maxChars} kind="description" multiline suggestions={descriptionIdeas(brand)} />
              {errLine("descriptions")}
            </div>
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {businessName(DEMAND_GEN_LIMITS.businessNameMaxChars)}
          {cta}
        </div>
      </>
    );
    const cardImg = value.cards[0]?.image?.image ?? null;
    preview = (
      <div className="space-y-3">
        <div className="flex gap-1">
          {(["YouTube", "Discover", "Gmail"] as const).map((s) => (
            <button key={s} type="button" onClick={() => setSurface(s)} className={cn("rounded-full border px-2.5 py-1 text-xs", surface === s ? "border-(--g-primary) bg-(--g-primary-soft) text-(--g-primary)" : "border-(--g-border) text-(--g-text-2)")}>
              {s}
            </button>
          ))}
        </div>
        {f === "VIDEO" && surface === "YouTube" ? (
          <YouTubeInStreamPreview title={value.videos[0]?.title ?? ""} headline={h0} cta={value.callToAction} businessName={value.businessName} />
        ) : (
          <FeedAdPreview surface={surface} headline={h0} description={d0} businessName={value.businessName} image={f === "CAROUSEL" ? cardImg : img} logo={logo} cta={value.callToAction} />
        )}
      </div>
    );
  } else if (type === "VIDEO") {
    const formats = allowedVideoFormats(subtype);
    const fmt = formats.find((x) => x.id === value.format) ?? formats[0]!;
    const maxSec = fmt.id === "BUMPER" ? VIDEO_AD_LIMITS.bumperMaxSeconds : fmt.id === "NON_SKIPPABLE" ? VIDEO_AD_LIMITS.nonSkippableMaxSeconds : undefined;
    body = (
      <>
        <GField label="Ad format">
          <div className="space-y-2">
            {formats.map((x) => (
              <label key={x.id} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm", fmt.id === x.id ? "border-(--g-primary) bg-(--g-primary-soft)" : "border-(--g-border)")}>
                <input type="radio" name="vfmt" className="mt-0.5 accent-(--g-primary)" checked={fmt.id === x.id} onChange={() => set({ format: x.id, videos: [] })} />
                <span>
                  <span className="font-medium">{x.label}</span>
                  <span className="block text-xs text-(--g-text-2)">{x.description}</span>
                </span>
              </label>
            ))}
          </div>
        </GField>
        <div>
          <VideoPicker label="YouTube video" value={value.videos} onChange={(v) => set({ videos: v })} brand={brand} max={1} maxSeconds={maxSec} />
          {errLine("youtubeVideoAssetIds")}
        </div>
        {urlFields}
        {fmt.id === "RESPONSIVE" && (
          <>
            <TextAssetList label="Headlines" values={value.headlines} onChange={(v) => set({ headlines: v })} min={1} max={VIDEO_AD_LIMITS.responsive.headlines.max} maxChars={VIDEO_AD_LIMITS.responsive.headlines.maxChars} />
            <TextAssetList label="Long headlines" values={value.longHeadlines} onChange={(v) => set({ longHeadlines: v })} min={1} max={VIDEO_AD_LIMITS.responsive.longHeadlines.max} maxChars={VIDEO_AD_LIMITS.responsive.longHeadlines.maxChars} kind="description" addLabel="Long headline" suggestions={longHeadlineIdeas(brand)} />
            <TextAssetList label="Descriptions" values={value.descriptions} onChange={(v) => set({ descriptions: v })} min={1} max={VIDEO_AD_LIMITS.responsive.descriptions.max} maxChars={VIDEO_AD_LIMITS.responsive.descriptions.maxChars} kind="description" />
            {errLine("headlines") ?? errLine("longHeadlines") ?? errLine("descriptions")}
          </>
        )}
        {fmt.id === "IN_FEED" && (
          <>
            <GTextField label="Headline" value={value.headlines[0] ?? ""} onChange={(v) => set({ headlines: [v] })} max={VIDEO_AD_LIMITS.inFeed.headlineMaxChars} error={err("headline")} />
            <GTextField label="Description line 1" value={value.descriptions[0] ?? ""} onChange={(v) => set({ descriptions: [v, value.descriptions[1] ?? ""] })} max={VIDEO_AD_LIMITS.inFeed.descriptionLineMaxChars} error={err("description1")} />
            <GTextField label="Description line 2" value={value.descriptions[1] ?? ""} onChange={(v) => set({ descriptions: [value.descriptions[0] ?? "", v] })} max={VIDEO_AD_LIMITS.inFeed.descriptionLineMaxChars} optional />
          </>
        )}
        {fmt.id !== "IN_FEED" && (
          <GTextField label="Call to action" value={value.callToAction === "Automated" ? "" : value.callToAction} onChange={(v) => set({ callToAction: v || "Automated" })} max={VIDEO_AD_LIMITS.responsive.callToActionMaxChars} optional placeholder="e.g. Shop now" error={err("callToAction")} />
        )}
        <GTextField label="Ad name" value={value.name} onChange={(v) => set({ name: v })} optional max={255} double={false} />
      </>
    );
    preview = <YouTubeInStreamPreview title={value.videos[0]?.title ?? ""} headline={h0} cta={value.callToAction} businessName={brand?.name ?? ""} skippable={fmt.id === "IN_STREAM" || fmt.id === "RESPONSIVE"} durationSeconds={value.videos[0]?.durationSeconds} />;
  } else if (type === "APP") {
    body = (
      <>
        <div>
          <TextAssetList label="Headlines" values={value.headlines} onChange={(v) => set({ headlines: v })} min={1} max={APP_AD_LIMITS.headlines.max} maxChars={APP_AD_LIMITS.headlines.maxChars} />
          {errLine("headlines")}
        </div>
        <div>
          <TextAssetList label="Descriptions" values={value.descriptions} onChange={(v) => set({ descriptions: v })} min={1} max={APP_AD_LIMITS.descriptions.max} maxChars={APP_AD_LIMITS.descriptions.maxChars} kind="description" />
          {errLine("descriptions")}
        </div>
        <ImagePicker label="Images" value={value.images} onChange={(v) => set({ images: v })} brand={brand} fields={["MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE", "PORTRAIT_MARKETING_IMAGE", "TALL_PORTRAIT_MARKETING_IMAGE"]} max={APP_AD_LIMITS.images.max} libraryAssets={libraryAssets} />
        <VideoPicker label="Videos" value={value.videos} onChange={(v) => set({ videos: v })} brand={brand} max={APP_AD_LIMITS.videos.max} />
        <p className="text-xs text-(--g-text-2)">HTML5 assets: not available in the simulator.</p>
      </>
    );
    preview = <AppAdPreview appName={appName ?? ""} headline={h0} description={d0} store={appStore ?? "GOOGLE_PLAY"} />;
  }

  const warnings = issues.filter((i) => i.severity === "warning");
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-5">
        {body}
        {warnings.map((w) => (
          <p key={w.message} className="text-xs text-(--g-yellow)">
            {w.message}
          </p>
        ))}
      </div>
      <aside className="space-y-4 xl:sticky xl:top-4 xl:self-start">
        {strength.strength !== "UNSPECIFIED" && (
          <div className="rounded-lg border border-(--g-border) bg-(--g-surface) p-4">
            <AdStrengthMeter strength={strength.strength} actionItems={strength.actionItems} />
          </div>
        )}
        <div className="rounded-lg border border-(--g-border) bg-(--g-surface-2) p-4">
          <p className="mb-3 text-sm font-medium">Preview</p>
          <div className="flex justify-center">{preview}</div>
        </div>
      </aside>
    </div>
  );
}

function card(v: CreativeDraft) {
  return { headline: "", finalUrl: v.finalUrl, image: null as ImageChoice | null, callToAction: "Automated" };
}

function CarouselCards({ value, onChange, brand, libraryAssets, err }: { value: CreativeDraft; onChange(v: CreativeDraft): void; brand: Brand | null; libraryAssets: GoogleAsset[]; err(f: string): string | null }) {
  const L = DEMAND_GEN_LIMITS.carouselCards;
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-medium">Cards</p>
        <p className="text-xs text-(--g-text-2)">
          {value.cards.length}/{L.max} (minimum {L.min})
        </p>
      </div>
      {err("cards") && <p className="text-xs text-(--g-red)">{err("cards")}</p>}
      {value.cards.map((c, i) => (
        <GCard
          key={i}
          title={`Card ${i + 1}`}
          actions={
            value.cards.length > L.min ? (
              <GIconButton label="Remove card" onClick={() => onChange({ ...value, cards: value.cards.filter((_, j) => j !== i) })}>
                <Trash2 className="size-4" />
              </GIconButton>
            ) : undefined
          }
        >
          <div className="space-y-3">
            <ImagePicker label="Image" value={c.image ? [c.image] : []} onChange={(v) => onChange({ ...value, cards: value.cards.map((x, j) => (j === i ? { ...x, image: v[0] ?? null } : x)) })} brand={brand} fields={["MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE", "PORTRAIT_MARKETING_IMAGE"]} max={1} libraryAssets={libraryAssets} />
            {err(`cards.${i}.image`) && <p className="text-xs text-(--g-red)">{err(`cards.${i}.image`)}</p>}
            <GTextField label="Card headline" value={c.headline} onChange={(t) => onChange({ ...value, cards: value.cards.map((x, j) => (j === i ? { ...x, headline: t } : x)) })} max={L.headlineMaxChars} error={err(`cards.${i}.headline`)} />
            <GTextField label="Final URL" value={c.finalUrl} onChange={(t) => onChange({ ...value, cards: value.cards.map((x, j) => (j === i ? { ...x, finalUrl: t } : x)) })} error={err(`cards.${i}.finalUrl`)} />
          </div>
        </GCard>
      ))}
      {value.cards.length < L.max && (
        <GButton variant="text" size="sm" onClick={() => onChange({ ...value, cards: [...value.cards, card(value)] })}>
          <Plus className="size-4" /> Card
        </GButton>
      )}
    </div>
  );
}

/** List of creatives (ads) for one ad group with add/remove, used by the wizard Ads step and /ads/new. */
export function CreativeList({ value, onChange, type, subtype, brand, libraryAssets, hasMerchant, appName, appStore, finalUrl }: {
  value: CreativeDraft[];
  onChange(v: CreativeDraft[]): void;
  type: GoogleCampaignType;
  subtype: GoogleCampaignSubtype;
  brand: Brand | null;
  libraryAssets: GoogleAsset[];
  hasMerchant?: boolean;
  appName?: string;
  appStore?: "GOOGLE_PLAY" | "APPLE_APP_STORE";
  finalUrl: string;
}) {
  const [active, setActive] = useState(0);
  const idx = Math.min(active, Math.max(0, value.length - 1));
  const cur = value[idx];
  const label = (c: CreativeDraft, i: number) => c.name || `${type === "DISPLAY" ? "Responsive display ad" : type === "VIDEO" ? "Video ad" : type === "APP" ? "App ad" : DG_FORMATS.find((f) => f.id === c.format)?.label ?? "Ad"} ${i + 1}`;
  const defaultFormat: CreativeDraft["format"] = type === "DISPLAY" ? "DISPLAY" : type === "APP" ? "APP" : type === "VIDEO" ? allowedVideoFormats(subtype)[0]!.id : "IMAGE";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {value.map((c, i) => (
          <span key={i} className={cn("inline-flex items-center gap-1 rounded-full border pl-3 text-sm", idx === i ? "border-(--g-primary) bg-(--g-primary-soft) text-(--g-primary)" : "border-(--g-border)")}>
            <button type="button" onClick={() => setActive(i)} className="py-1">
              {label(c, i)}
            </button>
            {value.length > 1 ? (
              <GIconButton label="Remove ad" className="size-7" onClick={() => onChange(value.filter((_, j) => j !== i))}>
                <Trash2 className="size-3.5" />
              </GIconButton>
            ) : (
              <span className="w-2" />
            )}
          </span>
        ))}
        <GButton
          size="sm"
          variant="text"
          onClick={() => {
            onChange([...value, emptyCreative(defaultFormat, finalUrl, cur?.businessName ?? brand?.identity?.businessName ?? "")]);
            setActive(value.length);
          }}
        >
          <Plus className="size-4" /> New ad
        </GButton>
      </div>
      {cur && <CreativeEditor value={cur} onChange={(c) => onChange(value.map((x, j) => (j === idx ? c : x)))} type={type} subtype={subtype} brand={brand} libraryAssets={libraryAssets} hasMerchant={hasMerchant} appName={appName} appStore={appStore} />}
    </div>
  );
}
