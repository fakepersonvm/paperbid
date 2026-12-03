"use client";
// Performance Max asset group editor: listing groups (with Merchant Center), final URL & display paths,
// images (≤20), logos (≤5), videos (≤15, ≥10s), headlines (3–15 ≤30, one ≤15), long headlines (1–5 ≤90),
// descriptions (2–5 ≤90, one ≤60), business name (≤25), call to action, search themes (≤50) and an audience
// signal, with live Ad Strength and channel previews. Sources: https://support.google.com/google-ads/answer/14528373 ,
// https://support.google.com/google-ads/answer/14530211 , https://support.google.com/google-ads/answer/16451273 .
// Verified 2026-11. OWNER: google ui-create.

import { useMemo, useState } from "react";
import { cn } from "@/components/ui/cn";
import { AdStrengthMeter, GBanner, GButton, GCard, GDialog, GField, GInput, GRadio, GSelect, GTextField } from "@/components/google/create/ui";
import { CALLS_TO_ACTION, LISTING_DIMENSIONS, PMAX_ASSET_GROUP_LIMITS, pmaxAdStrength, type Brand, type GoogleState, type MerchantProduct } from "@/components/google/create/lib/engine";
import { assetGroupIssues, type AssetGroupDraft, type AudienceSelection } from "@/components/google/create/lib/wizard";
import { displayUrl } from "@/components/google/create/lib/format";
import { ImagePicker, TagInput, TextAssetList, VideoPicker } from "./fields";
import { DisplayAdPreview, FeedAdPreview, SearchAdPreview, ShoppingAdPreview, YouTubeInStreamPreview } from "./previews";
import { AudiencePicker } from "./targeting";
import { useGRun } from "@/components/google/create/hooks";
import { longHeadlineIdeas } from "./creative-editor";
import { headlineIdeas, descriptionIdeas } from "./rsa-editor";

const L = PMAX_ASSET_GROUP_LIMITS;

export function listingValues(products: MerchantProduct[], dim: string): string[] {
  const vals = new Set<string>();
  for (const p of products) {
    if (dim === "PRODUCT_BRAND" && p.brand) vals.add(p.brand);
    else if (dim === "PRODUCT_ITEM_ID") vals.add(p.offerId);
    else if (dim === "PRODUCT_CONDITION") vals.add(p.condition);
    else if (dim.startsWith("PRODUCT_CATEGORY_L") && p.googleProductCategory) {
      const lvl = Number(dim.slice(-1));
      const part = p.googleProductCategory.split(">").map((s) => s.trim())[lvl - 1];
      if (part) vals.add(part);
    } else if (dim.startsWith("PRODUCT_TYPE_L")) {
      const lvl = Number(dim.slice(-1));
      const part = (p.productTypes[0] ?? "").split(">").map((s) => s.trim())[lvl - 1];
      if (part) vals.add(part);
    } else if (dim.startsWith("PRODUCT_CUSTOM_ATTRIBUTE_")) {
      const v = p.customLabels[Number(dim.slice(-1))];
      if (v) vals.add(v);
    } else if (dim === "PRODUCT_CHANNEL") vals.add(p.channel.toLowerCase());
  }
  return [...vals].sort();
}

export function AssetGroupEditor({ value, onChange, brand, g, customerId, merchantId, keywordsHint, errors: extErrors }: {
  value: AssetGroupDraft;
  onChange(v: AssetGroupDraft): void;
  brand: Brand | null;
  g: GoogleState;
  customerId: string | null;
  merchantId: string | null;
  keywordsHint?: string[];
  errors?: Record<string, string>;
}) {
  const set = (patch: Partial<AssetGroupDraft>) => onChange({ ...value, ...patch });
  const products = useMemo(() => (merchantId ? Object.values(g.merchant.products).filter((p) => p.merchantId === merchantId) : []), [g, merchantId]);
  const issues = assetGroupIssues(value, !!merchantId);
  const err = (f: string) => extErrors?.[f] ?? issues.find((i) => i.field === `assetGroups.0.${f}` && i.severity === "error")?.message ?? null;
  const counts = {
    headlines: value.headlines.filter((h) => h.trim()).length,
    longHeadlines: value.longHeadlines.filter((h) => h.trim()).length,
    descriptions: value.descriptions.filter((h) => h.trim()).length,
    businessName: !!value.businessName.trim(),
    landscapeImages: value.images.filter((i) => i.fieldType === "MARKETING_IMAGE").length,
    squareImages: value.images.filter((i) => i.fieldType === "SQUARE_MARKETING_IMAGE").length,
    portraitImages: value.images.filter((i) => i.fieldType === "PORTRAIT_MARKETING_IMAGE").length,
    logos: value.logos.length,
    videos: value.videos.length,
    searchThemes: value.searchThemes.length,
    hasAudienceSignal: !!value.audienceId,
  };
  const strength = pmaxAdStrength(counts);
  const audiences = Object.values(g.audiences).filter((a) => a.customerId === customerId && a.status !== "REMOVED");
  const libraryAssets = Object.values(g.assets).filter((a) => a.customerId === customerId);
  const themeIdeas = (keywordsHint?.length ? keywordsHint : (brand?.google?.keywords ?? []).filter((k) => !k.branded).slice(0, 12).map((k) => k.text)).filter((t) => !value.searchThemes.includes(t));
  const [channel, setChannel] = useState<"Search" | "Display" | "YouTube" | "Discover" | "Gmail" | "Shopping">("Search");
  const [audOpen, setAudOpen] = useState(false);
  const land = value.images.find((i) => i.fieldType === "MARKETING_IMAGE")?.image ?? value.images[0]?.image ?? null;
  const sq = value.images.find((i) => i.fieldType === "SQUARE_MARKETING_IMAGE")?.image ?? land;
  const logo = value.logos.find((i) => i.fieldType === "LOGO")?.image ?? null;
  const h = value.headlines.filter((x) => x.trim());
  const d = value.descriptions.filter((x) => x.trim());
  const lh = value.longHeadlines.filter((x) => x.trim());
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-4">
        <GCard title="Asset group name">
          <GTextField value={value.name} onChange={(v) => set({ name: v })} error={err("name")} max={256} double={false} />
        </GCard>

        {merchantId && (
          <GCard title="Listing groups" description="Choose the products from your Merchant Center feed that this asset group can show">
            <div className="space-y-2">
              <GRadio name="lg" value="ALL" checked={value.listing.mode === "ALL"} onChange={() => set({ listing: { ...value.listing, mode: "ALL", values: [] } })} label={`Use all products (${products.length})`} />
              <GRadio name="lg" value="SELECTED" checked={value.listing.mode === "SELECTED"} onChange={() => set({ listing: { ...value.listing, mode: "SELECTED" } })} label="Use a selection of products" />
              {value.listing.mode === "SELECTED" && (
                <div className="space-y-2 pl-7">
                  <GSelect
                    className="w-64"
                    value={value.listing.dimension}
                    onChange={(e) => set({ listing: { ...value.listing, dimension: e.target.value as AssetGroupDraft["listing"]["dimension"], values: [] } })}
                    options={LISTING_DIMENSIONS.filter((l) => !/L[2-5]$/.test(l.kind)).map((l) => ({ value: l.kind, label: l.label }))}
                    aria-label="Listing group dimension"
                  />
                  <div className="max-h-48 overflow-y-auto rounded border border-(--g-border) p-2">
                    {listingValues(products, value.listing.dimension).map((v) => (
                      <label key={v} className="flex items-center gap-2 py-1 text-sm">
                        <input
                          type="checkbox"
                          className="accent-(--g-primary)"
                          checked={value.listing.values.includes(v)}
                          onChange={(e) => set({ listing: { ...value.listing, values: e.target.checked ? [...value.listing.values, v] : value.listing.values.filter((x) => x !== v) } })}
                        />
                        {v}
                        <span className="text-xs text-(--g-text-2)">({products.filter((p) => listingValues([p], value.listing.dimension).includes(v)).length})</span>
                      </label>
                    ))}
                    {listingValues(products, value.listing.dimension).length === 0 && <p className="py-3 text-center text-xs text-(--g-text-2)">No products have this attribute.</p>}
                  </div>
                  <p className="text-xs text-(--g-text-2)">Everything else in &apos;All products&apos; is excluded.</p>
                  {err("listingGroups") && <p className="text-xs text-(--g-red)">{err("listingGroups")}</p>}
                </div>
              )}
            </div>
          </GCard>
        )}

        <GCard title="Final URL" description="Final URL expansion may send people to more relevant pages on your site">
          <div className="space-y-3">
            <GTextField value={value.finalUrl} onChange={(v) => set({ finalUrl: v })} placeholder="https://www.example.com" error={err("finalUrls")} />
            <GField label="Display path" error={err("path1") ?? err("path2")}>
              <div className="flex flex-wrap items-center gap-2 text-sm text-(--g-text-2)">
                <span>{value.finalUrl ? displayUrl(value.finalUrl).split("/")[0] : "www.example.com"}</span>/
                <GInput className="w-36" value={value.path1} onChange={(e) => set({ path1: e.target.value })} aria-label="Path 1" />/
                <GInput className="w-36" value={value.path2} onChange={(e) => set({ path2: e.target.value })} aria-label="Path 2" />
              </div>
            </GField>
          </div>
        </GCard>

        <GCard title="Assets" description={merchantId ? "Add creative assets to show ads on all channels. Without them, your asset group only shows Shopping ads from your feed." : "Add text, images and videos. Google combines them into ads across channels."}>
          <div className="space-y-6">
            <div>
              <ImagePicker label="Images" brand={brand} value={value.images} onChange={(v) => set({ images: v })} fields={["MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE", "PORTRAIT_MARKETING_IMAGE"]} max={L.imagesMax} libraryAssets={libraryAssets} hint="Add up to 20 images. Required: at least 1 landscape (1.91:1) and 1 square (1:1)." />
              {err("assets.images") && <p className="mt-1 text-xs text-(--g-red)">{err("assets.images")}</p>}
            </div>
            <div>
              <ImagePicker label="Logos" brand={brand} value={value.logos} onChange={(v) => set({ logos: v })} fields={["LOGO", "LANDSCAPE_LOGO"]} max={5} logos libraryAssets={libraryAssets} hint="Add up to 5 logos. Required: 1 square logo (1:1)." />
              {err("assets.logos") && <p className="mt-1 text-xs text-(--g-red)">{err("assets.logos")}</p>}
            </div>
            <div>
              <VideoPicker label="Videos" brand={brand} value={value.videos} onChange={(v) => set({ videos: v })} max={L.videos.max} minSeconds={L.videos.minDurationSeconds} hint="Videos must be at least 10 seconds long. If you don't add any, Google may create videos for you from your assets." />
            </div>
            <div>
              <TextAssetList label="Headlines" values={value.headlines} onChange={(v) => set({ headlines: v })} min={L.headlines.min} max={L.headlines.max} maxChars={L.headlines.maxChars} suggestions={headlineIdeas(brand, keywordsHint ?? [])} />
              {err("assets.headlines") && <p className="mt-1 text-xs text-(--g-red)">{err("assets.headlines")}</p>}
            </div>
            <div>
              <TextAssetList label="Long headlines" values={value.longHeadlines} onChange={(v) => set({ longHeadlines: v })} min={L.longHeadlines.min} max={L.longHeadlines.max} maxChars={L.longHeadlines.maxChars} kind="description" suggestions={longHeadlineIdeas(brand)} addLabel="Long headline" />
              {err("assets.longHeadlines") && <p className="mt-1 text-xs text-(--g-red)">{err("assets.longHeadlines")}</p>}
            </div>
            <div>
              <TextAssetList label="Descriptions" values={value.descriptions} onChange={(v) => set({ descriptions: v })} min={L.descriptions.min} max={L.descriptions.max} maxChars={L.descriptions.maxChars} kind="description" suggestions={descriptionIdeas(brand)} multiline />
              {err("assets.descriptions") && <p className="mt-1 text-xs text-(--g-red)">{err("assets.descriptions")}</p>}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <GTextField label="Business name" value={value.businessName} onChange={(v) => set({ businessName: v })} max={L.businessNameMaxChars} error={err("assets.businessName")} hint="Must match your domain or your verified business name" />
              <GField label="Call to action">
                <GSelect value={value.callToAction} onChange={(e) => set({ callToAction: e.target.value })} options={CALLS_TO_ACTION.map((c) => ({ value: c, label: c }))} />
              </GField>
            </div>
          </div>
        </GCard>

        <GCard title="Signals" description="Signals help Google find people likely to convert. Performance Max can still show ads to people outside your signals.">
          <div className="space-y-5">
            <TagInput label="Search themes" values={value.searchThemes} onChange={(v) => set({ searchThemes: v })} max={L.searchThemes.max} maxChars={L.searchThemes.maxChars} placeholder="Add a search theme" hint="Add up to 50 search themes: words or phrases people use when searching for what you offer." />
            {themeIdeas.length > 0 && value.searchThemes.length < L.searchThemes.max && (
              <div className="flex flex-wrap gap-1.5">
                {themeIdeas.slice(0, 10).map((t) => (
                  <button key={t} type="button" onClick={() => set({ searchThemes: [...value.searchThemes, t] })} className="rounded-full border border-(--g-primary-soft) bg-(--g-primary-soft) px-2.5 py-1 text-xs text-(--g-nav-active-text) hover:opacity-90">
                    + {t}
                  </button>
                ))}
              </div>
            )}
            <div>
              <p className="mb-1 text-sm font-medium">Audience signal</p>
              <div className="flex flex-wrap items-center gap-2">
                <GSelect
                  className="w-72"
                  value={value.audienceId ?? ""}
                  onChange={(e) => set({ audienceId: e.target.value || null })}
                  options={[{ value: "", label: "No audience signal" }, ...audiences.map((a) => ({ value: a.id, label: a.name }))]}
                  aria-label="Audience signal"
                />
                <GButton size="sm" variant="text" onClick={() => setAudOpen(true)}>
                  Create an audience
                </GButton>
              </div>
            </div>
          </div>
        </GCard>
        {issues.filter((i) => i.severity === "warning").map((i) => (
          <GBanner key={i.message} tone="warning">
            {i.message}
          </GBanner>
        ))}
      </div>

      <aside className="space-y-4 xl:sticky xl:top-4 xl:self-start">
        <div className="rounded-lg border border-(--g-border) bg-(--g-surface) p-4">
          <AdStrengthMeter strength={strength.strength} actionItems={strength.actionItems} />
        </div>
        <div className="rounded-lg border border-(--g-border) bg-(--g-surface-2) p-4">
          <p className="mb-2 text-sm font-medium">Preview</p>
          <div className="mb-3 flex flex-wrap gap-1">
            {(["Search", "Display", "YouTube", "Discover", "Gmail", ...(merchantId ? (["Shopping"] as const) : [])] as const).map((c) => (
              <button key={c} type="button" onClick={() => setChannel(c)} className={cn("rounded-full border px-2.5 py-1 text-xs", channel === c ? "border-(--g-primary) bg-(--g-primary-soft) text-(--g-primary)" : "border-(--g-border) text-(--g-text-2)")}>
                {c}
              </button>
            ))}
          </div>
          <div className="flex justify-center">
            {channel === "Search" && <SearchAdPreview headlines={h.slice(0, 3)} descriptions={d.slice(0, 2)} finalUrl={value.finalUrl} path1={value.path1} path2={value.path2} businessName={value.businessName} logo={logo} />}
            {channel === "Display" && <DisplayAdPreview headline={h[0] ?? ""} longHeadline={lh[0]} description={d[0] ?? ""} businessName={value.businessName} image={land} logo={logo} cta={value.callToAction} />}
            {channel === "YouTube" && <YouTubeInStreamPreview title={value.videos[0]?.title ?? "Auto-generated video"} headline={h[0]} cta={value.callToAction} businessName={value.businessName} />}
            {channel === "Discover" && <FeedAdPreview surface="Discover" headline={lh[0] ?? h[0] ?? ""} description={d[0] ?? ""} businessName={value.businessName} image={land} logo={logo} cta={value.callToAction} />}
            {channel === "Gmail" && <FeedAdPreview surface="Gmail" headline={h[0] ?? ""} description={d[0] ?? ""} businessName={value.businessName} image={sq} logo={logo} />}
            {channel === "Shopping" && (
              <div className="flex gap-2">
                {products.slice(0, 2).map((p) => (
                  <ShoppingAdPreview key={p.key} title={p.title} price={p.price} salePrice={p.salePrice} merchant={brand?.name ?? "Store"} />
                ))}
                {products.length === 0 && <p className="text-xs text-(--g-text-2)">No products in your feed yet.</p>}
              </div>
            )}
          </div>
          <p className="mt-3 text-[11px] text-(--g-text-2)">Ads may look different depending on the channel. Google combines your assets automatically.</p>
        </div>
      </aside>
      {audOpen && <QuickAudienceDialog customerId={customerId} g={g} onClose={() => setAudOpen(false)} onCreated={(id) => set({ audienceId: id })} />}
    </div>
  );
}

/** Inline "Create an audience" for PMax signals / Demand Gen (google.audience.create). */
export function QuickAudienceDialog({ customerId, g, onClose, onCreated }: { customerId: string | null; g: GoogleState; onClose(): void; onCreated(id: string): void }) {
  const run = useGRun();
  const [name, setName] = useState("");
  const [segs, setSegs] = useState<AudienceSelection[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    if (!name.trim()) return setErr("Enter an audience name");
    setBusy(true);
    const r = await run<{ id: string }>(
      "google.audience.create",
      {
        customerId,
        name: name.trim(),
        description: "",
        userListIds: segs.filter((s) => s.segmentType === "USER_LIST").map((s) => s.segmentId),
        customSegmentIds: segs.filter((s) => s.segmentType === "CUSTOM_SEGMENT").map((s) => s.segmentId),
        googleSegmentIds: segs.filter((s) => s.segmentType !== "USER_LIST" && s.segmentType !== "CUSTOM_SEGMENT").map((s) => s.segmentId),
      },
      { success: "Audience saved", surface: "save", quietErrors: true },
    );
    setBusy(false);
    if (r.ok) {
      if (r.data?.id) onCreated(r.data.id);
      onClose();
    } else setErr(r.error?.message ?? "Couldn't save");
  };
  return (
    <GDialog
      open
      onClose={onClose}
      size="lg"
      title="Create an audience"
      footer={
        <>
          <GButton variant="text" onClick={onClose}>
            Cancel
          </GButton>
          <GButton variant="primary" loading={busy} onClick={() => void save()}>
            Save audience
          </GButton>
        </>
      }
    >
      <div className="space-y-4">
        <GTextField label="Audience name" value={name} onChange={setName} error={err} />
        <AudiencePicker value={segs} onChange={setSegs} g={g} customerId={customerId} showMode={false} />
      </div>
    </GDialog>
  );
}
