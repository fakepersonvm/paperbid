"use client";
// OWNER: meta ui-create. Ad level of the edit view, mirroring Ads Manager late 2026: ad name,
// partnership ad, identity (Facebook Page + Instagram account), ad setup (create ad / use existing
// post), format (single image or video, carousel, collection, flexible, Advantage+ catalog ads),
// multi-advertiser ads, media (library, brand assets, upload; per-placement media), text options (up
// to 5 primary texts / headlines / descriptions with recommended-length counters), call to action,
// destination per conversion location, Advantage+ creative enhancements (opt-in one by one since
// MAPI v22), tracking (dataset, app/offline events, URL parameters with dynamic parameters).
// Review status (In review / Rejected + Request review / Approved (limited)) shows on top.
// Sources: spec/creative.ts, spec/statuses.ts, docs/policy-and-chaos.md (verified 2026-11).

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Link2, Plus, RotateCcw, Sparkles, Trash2, X } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useSimState } from "@/lib/sim/provider";
import { useMetaAccountData, useMetaRun, metaHref } from "@/lib/meta/create/hooks";
import { errorFor, type FieldErrorMap } from "@/lib/meta/create/errors";
import { domainOf, fmtDateTime } from "@/lib/meta/create/format";
import { aspectLabel } from "@/lib/meta/create/media";
import {
  AD_FORMAT_INFO,
  CAROUSEL_LIMITS,
  CREATIVE_ENHANCEMENTS,
  CTAS_BY_DESTINATION,
  CTA_LABELS,
  FLEXIBLE_LIMITS,
  PLACEMENTS,
  TEXT_LIMITS,
  emptyCreativeSpec,
  withDraft,
  type MetaAdDestination,
  type MetaCarouselCard,
  type MetaConversionLocation,
  type MetaCreativeSpec,
  type MetaCtaType,
  type MetaMediaRef,
} from "@/lib/meta/create/engine";
import { useEditorStore, useEntity } from "./store";
import { MediaPicker } from "./media-picker";
import { resolveMedia } from "../ad-preview";
import { ReviewCoachTip } from "@/components/meta/manage/coaching";
import { CharCounter, InfoTip, MBadge, MBanner, MButton, MCheckbox, MDialog, MField, MInput, MRadio, MSection, MSelect, MTextInput, MToggle } from "../ui/primitives";

const DEST_LABEL: Record<MetaAdDestination, string> = {
  WEBSITE: "Website",
  INSTANT_FORM: "Instant form",
  MESSENGER: "Messenger",
  WHATSAPP: "WhatsApp",
  INSTAGRAM_DIRECT: "Instagram",
  APP: "App",
  PHONE_CALL: "Phone call",
  FACEBOOK_PAGE: "Facebook Page",
  INSTAGRAM_PROFILE: "Instagram profile",
  INSTANT_EXPERIENCE: "Instant Experience",
  NONE: "No destination",
};

function destinationsFor(loc: MetaConversionLocation, messagingApps: string[]): MetaAdDestination[] {
  switch (loc) {
    case "APP":
      return ["APP"];
    case "MESSAGING_APPS": {
      const m: MetaAdDestination[] = [];
      if (messagingApps.includes("messenger") || messagingApps.length === 0) m.push("MESSENGER");
      if (messagingApps.includes("instagram")) m.push("INSTAGRAM_DIRECT");
      if (messagingApps.includes("whatsapp")) m.push("WHATSAPP");
      return m;
    }
    case "INSTANT_FORMS":
    case "INSTANT_FORMS_AND_MESSENGER":
      return ["INSTANT_FORM"];
    case "WEBSITE_AND_INSTANT_FORMS":
      return ["WEBSITE", "INSTANT_FORM"];
    case "CALLS":
      return ["PHONE_CALL"];
    case "FACEBOOK_PAGE":
      return ["FACEBOOK_PAGE"];
    case "INSTAGRAM_OR_FACEBOOK":
      return ["INSTAGRAM_PROFILE", "FACEBOOK_PAGE"];
    case "ON_YOUR_AD":
    case "NONE":
      return ["WEBSITE", "NONE"];
    default:
      return ["WEBSITE"];
  }
}

/** Dynamic URL parameters Meta replaces at click time. */
const DYNAMIC_PARAMS = ["{{campaign.id}}", "{{adset.id}}", "{{ad.id}}", "{{campaign.name}}", "{{adset.name}}", "{{ad.name}}", "{{placement}}", "{{site_source_name}}"];

function TextOptions({ label, values, onChange, limit, multiline, placeholder, errors, field, info }: { label: string; values: string[]; onChange: (v: string[]) => void; limit: { recommended: number; max: number; maxOptions: number }; multiline?: boolean; placeholder: string; errors: FieldErrorMap; field: string; info?: string }) {
  const list = values.length ? values : [""];
  return (
    <MField label={label} info={info} error={errorFor(errors, field)}>
      <div className="space-y-2">
        {list.map((v, i) => (
          <div key={i} className="space-y-1">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <MTextInput multiline={multiline} value={v} placeholder={i === 0 ? placeholder : `${label} option ${i + 1}`} maxLength={limit.max} error={!!errorFor(errors, `${field}.${i}`)} onCommit={(t) => onChange(list.map((x, j) => (j === i ? t : x)))} aria-label={`${label} ${i + 1}`} />
              </div>
              {list.length > 1 && (
                <button type="button" aria-label={`Remove ${label.toLowerCase()} option`} onClick={() => onChange(list.filter((_, j) => j !== i))} className="mt-2 rounded p-1 text-(--m-ink-3) hover:bg-(--m-hover) hover:text-(--m-red)">
                  <X className="size-4" />
                </button>
              )}
            </div>
            <div className="flex items-center justify-between">
              {errorFor(errors, `${field}.${i}`) ? <p className="text-[12px] text-(--m-red)">{errorFor(errors, `${field}.${i}`)}</p> : v.length > limit.recommended ? <p className="text-[12px] text-(--m-yellow)">Text may be cut off after {limit.recommended} characters in some placements.</p> : <span />}
              <CharCounter value={v} recommended={limit.recommended} max={limit.max} />
            </div>
          </div>
        ))}
        {list.length < limit.maxOptions && (
          <MButton size="sm" variant="link" icon={<Plus className="size-4" />} onClick={() => onChange([...list, ""])}>
            Add text option
          </MButton>
        )}
      </div>
    </MField>
  );
}

function MediaThumb({ refm, onRemove, onReplace, label }: { refm: MetaMediaRef; onRemove?: () => void; onReplace?: () => void; label?: string }) {
  const state = useSimState();
  const m = resolveMedia(state, refm);
  const img = refm.kind === "image" ? state?.meta.images[refm.id] : undefined;
  const vid = refm.kind === "video" ? state?.meta.videos[refm.id] : undefined;
  const w = img?.width ?? vid?.width ?? 0;
  const h = img?.height ?? vid?.height ?? 0;
  return (
    <div className="flex items-center gap-3 rounded-md border border-(--m-rule) p-2">
      <div className="relative size-14 shrink-0 overflow-hidden rounded bg-(--m-card-2)">
        {m?.src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={m.src} alt="" className="size-full object-cover" />
        )}
      </div>
      <div className="min-w-0 flex-1 text-[12px]">
        {label && <p className="font-semibold text-(--m-ink)">{label}</p>}
        <p className="truncate text-(--m-ink)">{img?.name ?? vid?.title ?? "Missing media"}</p>
        <p className="text-(--m-ink-3)">
          {refm.kind === "video" ? `Video · ${Math.round(vid?.durationSec ?? 0)}s · ` : "Image · "}
          {w && h ? `${w} x ${h} · ${aspectLabel(w, h)}` : ""}
          {vid?.status === "processing" && <span className="ml-1 text-(--m-blue)">Processing</span>}
        </p>
      </div>
      {onReplace && (
        <MButton size="xs" variant="outline" onClick={onReplace}>
          Replace
        </MButton>
      )}
      {onRemove && (
        <button type="button" aria-label="Remove media" onClick={onRemove} className="rounded p-1 text-(--m-ink-3) hover:bg-(--m-hover) hover:text-(--m-red)">
          <Trash2 className="size-4" />
        </button>
      )}
    </div>
  );
}

function UrlParamsBuilder({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const parse = (s: string) => Object.fromEntries(s.split("&").filter(Boolean).map((kv) => kv.split("=") as [string, string]));
  const [p, setP] = useState<Record<string, string>>({});
  const keys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  return (
    <>
      <MButton size="sm" variant="link" onClick={() => { setP({ utm_source: "facebook", utm_medium: "paid", utm_campaign: "{{campaign.name}}", utm_content: "{{ad.name}}", utm_term: "{{adset.name}}", ...parse(value) }); setOpen(true); }}>
        Build a URL parameter
      </MButton>
      <MDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Build a URL parameter"
        subtitle="Add parameters to the end of your website URL to track where visitors come from."
        footer={
          <>
            <MButton onClick={() => setOpen(false)}>Cancel</MButton>
            <MButton
              variant="primary"
              onClick={() => {
                onChange(Object.entries(p).filter(([k, v]) => k && v).map(([k, v]) => `${k}=${v}`).join("&"));
                setOpen(false);
              }}
            >
              Apply
            </MButton>
          </>
        }
      >
        <div className="space-y-3">
          {keys.map((k) => (
            <MField key={k} label={k === "utm_source" ? "Campaign source" : k === "utm_medium" ? "Campaign medium" : k === "utm_campaign" ? "Campaign name" : k === "utm_content" ? "Campaign content" : "Campaign term"} hint={k}>
              <MInput value={p[k] ?? ""} list="meta-dynamic-params" onChange={(e) => setP({ ...p, [k]: e.target.value })} />
            </MField>
          ))}
          <datalist id="meta-dynamic-params">
            {DYNAMIC_PARAMS.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
          <p className="text-[12px] text-(--m-ink-3)">Dynamic parameters: {DYNAMIC_PARAMS.join(", ")}</p>
          <p className="rounded bg-(--m-card-2) p-2 font-mono text-[11px] break-all text-(--m-ink-2)">{Object.entries(p).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("&")}</p>
        </div>
      </MDialog>
    </>
  );
}

function CarouselEditor({ accountId, creative, setCreative, errors }: { accountId: string; creative: MetaCreativeSpec; setCreative: (c: Partial<MetaCreativeSpec>) => void; errors: FieldErrorMap }) {
  const cards = creative.carousel?.cards ?? [];
  const [pickFor, setPickFor] = useState<number | null>(null);
  const ctas = CTAS_BY_DESTINATION[creative.destination.type] ?? CTAS_BY_DESTINATION.WEBSITE!;
  const setCards = (next: MetaCarouselCard[]) => setCreative({ carousel: { cards: next, autoOrderByPerformance: creative.carousel?.autoOrderByPerformance ?? true, endCard: creative.carousel?.endCard ?? true } });
  const add = () => setCards([...cards, { id: `card_${cards.length + 1}_${cards.map((c) => c.id).join("").length}`, media: { kind: "image", id: "" }, headline: "", description: "", url: creative.destination.url ?? "", callToAction: null }]);
  return (
    <div className="space-y-3">
      {errorFor(errors, "creative.carousel") && <MBanner tone="error">{errorFor(errors, "creative.carousel")}</MBanner>}
      <ol className="space-y-2">
        {cards.map((card, i) => (
          <li key={card.id} className="rounded-md border border-(--m-rule) p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[13px] font-semibold">Card {i + 1}</p>
              <div className="flex gap-1">
                <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => setCards(cards.map((c, j) => (j === i - 1 ? cards[i]! : j === i ? cards[i - 1]! : c)))} className="rounded p-1 text-(--m-ink-3) hover:bg-(--m-hover) disabled:opacity-30">
                  <ArrowUp className="size-4" />
                </button>
                <button type="button" aria-label="Move down" disabled={i === cards.length - 1} onClick={() => setCards(cards.map((c, j) => (j === i + 1 ? cards[i]! : j === i ? cards[i + 1]! : c)))} className="rounded p-1 text-(--m-ink-3) hover:bg-(--m-hover) disabled:opacity-30">
                  <ArrowDown className="size-4" />
                </button>
                <button type="button" aria-label="Remove card" onClick={() => setCards(cards.filter((_, j) => j !== i))} className="rounded p-1 text-(--m-ink-3) hover:bg-(--m-hover) hover:text-(--m-red)">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
            <div className="space-y-2">
              {card.media.id ? (
                <MediaThumb refm={card.media} onReplace={() => setPickFor(i)} />
              ) : (
                <MButton size="sm" variant="outline" icon={<ImagePlus className="size-4" />} onClick={() => setPickFor(i)}>
                  Add media
                </MButton>
              )}
              {errorFor(errors, `creative.carousel.cards.${i}.media`) && <p className="text-[12px] text-(--m-red)">{errorFor(errors, `creative.carousel.cards.${i}.media`)}</p>}
              <MField label="Headline" counter={<CharCounter value={card.headline} recommended={TEXT_LIMITS.carouselCardHeadline.recommended} max={TEXT_LIMITS.carouselCardHeadline.max} />}>
                <MTextInput value={card.headline} maxLength={TEXT_LIMITS.carouselCardHeadline.max} onCommit={(headline) => setCards(cards.map((c, j) => (j === i ? { ...c, headline } : c)))} />
              </MField>
              <MField label="Description" optional counter={<CharCounter value={card.description} recommended={TEXT_LIMITS.carouselCardDescription.recommended} max={TEXT_LIMITS.carouselCardDescription.max} />}>
                <MTextInput value={card.description} maxLength={TEXT_LIMITS.carouselCardDescription.max} onCommit={(description) => setCards(cards.map((c, j) => (j === i ? { ...c, description } : c)))} />
              </MField>
              {creative.destination.type === "WEBSITE" && (
                <MField label="Website URL" error={errorFor(errors, `creative.carousel.cards.${i}.url`)}>
                  <MTextInput value={card.url} placeholder="https://www.example.com/page" onCommit={(url) => setCards(cards.map((c, j) => (j === i ? { ...c, url } : c)))} />
                </MField>
              )}
              <MField label="Call to action" optional hint="Uses the ad's call to action when empty.">
                <MSelect value={card.callToAction ?? ""} onChange={(e) => setCards(cards.map((c, j) => (j === i ? { ...c, callToAction: (e.target.value || null) as MetaCtaType | null } : c)))} options={[{ value: "", label: "Same as ad" }, ...ctas.map((c) => ({ value: c, label: CTA_LABELS[c] }))]} />
              </MField>
            </div>
          </li>
        ))}
      </ol>
      {cards.length < CAROUSEL_LIMITS.maxCards && (
        <MButton size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={add}>
          Add card
        </MButton>
      )}
      <p className="text-[12px] text-(--m-ink-3)">
        {cards.length} of {CAROUSEL_LIMITS.maxCards} cards. Carousel ads need at least {CAROUSEL_LIMITS.minCards}. Recommended ratio: 1:1.
      </p>
      <MCheckbox checked={creative.carousel?.autoOrderByPerformance ?? true} onChange={(v) => setCreative({ carousel: { cards, autoOrderByPerformance: v, endCard: creative.carousel?.endCard ?? true } })} label="Automatically show the best performing cards first" />
      <MCheckbox checked={creative.carousel?.endCard ?? true} onChange={(v) => setCreative({ carousel: { cards, autoOrderByPerformance: creative.carousel?.autoOrderByPerformance ?? true, endCard: v } })} label="Add a card at the end with your Facebook Page profile picture" />
      <MediaPicker
        accountId={accountId}
        open={pickFor !== null}
        onClose={() => setPickFor(null)}
        title={`Select media for card ${pickFor !== null ? pickFor + 1 : ""}`}
        recommend="Recommended: 1:1, at least 1080 x 1080 pixels."
        onSelect={(refs) => {
          if (pickFor === null || !refs[0]) return;
          setCards(cards.map((c, j) => (j === pickFor ? { ...c, media: refs[0]! } : c)));
        }}
      />
    </div>
  );
}

export function AdForm({ id, accountId }: { id: string; accountId: string }) {
  const state = useSimState();
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const store = useEditorStore();
  const { entity: ad, set, errors } = useEntity("ad", id);
  const adSetRaw = ad ? state?.meta.adSets[ad.adSetId] : undefined;
  const campaignRaw = ad ? state?.meta.campaigns[ad.campaignId] : undefined;
  const s = useMemo(() => (adSetRaw ? { ...withDraft(adSetRaw), ...(store.pending[adSetRaw.id]?.changes ?? {}) } : null), [adSetRaw, store.pending]);
  const c = useMemo(() => (campaignRaw ? { ...withDraft(campaignRaw), ...(store.pending[campaignRaw.id]?.changes ?? {}) } : null), [campaignRaw, store.pending]);
  const [picker, setPicker] = useState<null | { mode: "main" | "flex" | "custom" | "collection"; group?: keyof MetaCreativeSpec["placementCustomizations"] }>(null);
  const [showAllEnh, setShowAllEnh] = useState(false);
  const savedCreatives = useMemo(
    () =>
      Object.values(state?.meta.creatives ?? {})
        .filter((sc) => sc.accountId === accountId && sc.id !== ad?.creativeId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 100),
    [state, accountId, ad?.creativeId],
  );
  const [postOpen, setPostOpen] = useState(false);
  const [postText, setPostText] = useState("");
  // The ad set's conversion location decides which destinations an ad can use. When it changes after
  // the ad was created (Website -> Instant forms), move the draft to an allowed destination so the
  // editor shows the right fields (e.g. the form picker) instead of saving an invalid destination.
  const allowedDests = s ? destinationsFor(s.conversionLocation, s.messagingApps) : [];
  const currentDest = ad ? ({ ...emptyCreativeSpec(), ...ad.creative } as MetaCreativeSpec).destination.type : null;
  const fixDest = ad && ad.publishedAt === null && currentDest && allowedDests[0] && !allowedDests.includes(currentDest) ? allowedDests[0] : null;
  useEffect(() => {
    if (!fixDest || !ad) return;
    const cur: MetaCreativeSpec = { ...emptyCreativeSpec(), ...ad.creative };
    const ctaOk = (CTAS_BY_DESTINATION[fixDest] ?? []).includes(cur.callToAction);
    set({ creative: { ...cur, destination: { ...cur.destination, type: fixDest }, callToAction: ctaOk ? cur.callToAction : (CTAS_BY_DESTINATION[fixDest]?.[0] ?? "LEARN_MORE") } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run when the required destination changes
  }, [fixDest]);
  if (!ad || !s || !c) return null;
  const cr: MetaCreativeSpec = { ...emptyCreativeSpec(), ...ad.creative };
  const setCreative = (p: Partial<MetaCreativeSpec>) => set({ creative: { ...cr, ...p } });
  const published = ad.publishedAt !== null;
  const dests = destinationsFor(s.conversionLocation, s.messagingApps);
  const ctas = CTAS_BY_DESTINATION[cr.destination.type] ?? CTAS_BY_DESTINATION.WEBSITE!;
  const pages = data?.pages ?? [];
  const igs = data?.instagramAccounts ?? [];
  const forms = Object.values(state?.meta.leadForms ?? {}).filter((f) => f.pageId === (ad.identity.pageId ?? s.pageId) && f.status !== "archived");
  const posts = Object.values(state?.meta.posts ?? {}).filter((p) => p.kind === "organic" && p.eligibleForAds && (p.pageId === ad.identity.pageId || (ad.identity.instagramAccountId && p.instagramAccountId === ad.identity.instagramAccountId)));
  const catalogId = c.catalogId;
  const kind = cr.format === "CAROUSEL" ? "carousel" : cr.media[0]?.kind === "video" ? "video" : "image";
  const enh = CREATIVE_ENHANCEMENTS.filter((e) => (e.appliesTo as readonly string[]).includes(kind));
  const enhOn = enh.filter((e) => cr.enhancements[e.id]).length;
  const setupMode = cr.format === "EXISTING_POST" ? "existing" : "create";
  const verticalCustom = cr.placementCustomizations.stories_status_reels;
  const finalUrl = cr.destination.url ? `${cr.destination.url}${ad.tracking.urlParameters ? (cr.destination.url.includes("?") ? "&" : "?") + ad.tracking.urlParameters.replace(/\{\{campaign\.name\}\}/g, encodeURIComponent(c.name)).replace(/\{\{adset\.name\}\}/g, encodeURIComponent(s.name)).replace(/\{\{ad\.name\}\}/g, encodeURIComponent(ad.name)).replace(/\{\{campaign\.id\}\}/g, c.id).replace(/\{\{adset\.id\}\}/g, s.id).replace(/\{\{ad\.id\}\}/g, ad.id).replace(/\{\{placement\}\}/g, "Facebook_Mobile_Feed").replace(/\{\{site_source_name\}\}/g, "fb") : ""}` : "";

  const setFormat = (format: MetaCreativeSpec["format"]) => {
    const p: Partial<MetaCreativeSpec> = { format };
    if (format === "CAROUSEL" && !cr.carousel) p.carousel = { cards: cr.media.slice(0, 2).map((m, i) => ({ id: `card_${i + 1}`, media: m, headline: cr.headlines[0] ?? "", description: "", url: cr.destination.url ?? "", callToAction: null })), autoOrderByPerformance: true, endCard: true };
    if (format !== "CAROUSEL") p.carousel = null;
    if (format === "SINGLE_IMAGE" || format === "SINGLE_VIDEO") p.media = cr.media.slice(0, 1);
    if (format === "CATALOG") p.catalog = { catalogId: catalogId ?? "", productSetId: s.productSetId, mediaStyle: "carousel" };
    else p.catalog = null;
    if (format === "COLLECTION") p.collection = { coverMedia: cr.media[0] ?? { kind: "image", id: "" }, catalogId: catalogId ?? Object.values(state?.meta.catalogs ?? {}).find((k) => k.businessId === data?.business?.id)?.id ?? null, productSetId: s.productSetId };
    else p.collection = null;
    if (format !== "EXISTING_POST") p.existingPost = null;
    setCreative(p);
  };

  const review = ad.review;
  return (
    <div className="space-y-4">
      {published && review.status === "PENDING_REVIEW" && (
        <MBanner tone="info" title="In review">
          Your ad is being reviewed to make sure it follows our Advertising Standards. Most ads are reviewed within 24 hours. Submitted {fmtDateTime(review.submittedAt)}.
        </MBanner>
      )}
      {published && review.status === "APPEAL_IN_REVIEW" && (
        <MBanner tone="info" title="Review requested">
          We&apos;re reviewing your ad again. You&apos;ll get a notification when there&apos;s a decision.
        </MBanner>
      )}
      {published && review.status === "REJECTED" && (
        <MBanner
          tone="error"
          title="Ad rejected"
          action={
            <div className="flex flex-wrap gap-2">
              <MButton size="sm" variant="outline" disabled={!!review.appeal && review.appeal.status !== "none"} onClick={() => void run({ type: "meta.ad.requestReview", payload: { adId: ad.id } }, { success: "Review requested", successDescription: "We'll let you know when we've reviewed your ad again." })}>
                Request review
              </MButton>
              {review.appeal?.status === "denied" && <span className="text-[12px] text-(--m-ink-3)">Your request was denied. Edit your ad to fix the issue and publish again.</span>}
            </div>
          }
        >
          <ul className="space-y-1.5">
            {review.reasons.map((r, i) => (
              <li key={i}>
                <span className="font-semibold">{r.title}.</span> {r.message}
              </li>
            ))}
            {review.reasons.length === 0 && <li>Your ad doesn&apos;t follow our Advertising Standards.</li>}
          </ul>
        </MBanner>
      )}
      {published && review.status === "REJECTED" && <ReviewCoachTip adId={ad.id} />}
      {published && review.status === "APPROVED_LIMITED" && (
        <MBanner tone="warning" title="Active with limited delivery">
          {review.reasons.map((r) => `${r.title}: ${r.message}${r.placements?.length ? ` (${r.placements.map((p) => PLACEMENTS[p]?.label ?? p).join(", ")})` : ""}`).join(" ")}
        </MBanner>
      )}

      <MSection id="sec-ad-setup" title="Ad name">
        <MField error={errorFor(errors, "name")}>
          <MTextInput aria-label="Ad name" value={ad.name} maxLength={400} error={!!errorFor(errors, "name")} onCommit={(name) => set({ name })} />
        </MField>
        <div className="mt-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold">Partnership ad</p>
            <p className="text-[12px] text-(--m-ink-3)">Run an ad with a creator or brand partner. Their handle appears with yours.</p>
          </div>
          <MToggle checked={cr.partnership !== null} label="Partnership ad" onChange={(v) => setCreative({ partnership: v ? { creatorUsername: "" } : null })} />
        </div>
        {cr.partnership && (
          <MField className="mt-2" label="Partner's Instagram username">
            <MTextInput value={cr.partnership.creatorUsername} placeholder="@creator" onCommit={(u) => setCreative({ partnership: { creatorUsername: u.replace(/^@/, "") } })} />
          </MField>
        )}
      </MSection>

      <MSection id="sec-ad-identity" title="Identity">
        <div className="grid gap-3 sm:grid-cols-2">
          <MField label="Facebook Page" error={errorFor(errors, "identity.pageId")} info="Your ad will show the name and profile picture of this Page.">
            <MSelect value={ad.identity.pageId ?? ""} placeholder="Select a Page" error={!!errorFor(errors, "identity.pageId")} onChange={(e) => set({ identity: { ...ad.identity, pageId: e.target.value } })} options={pages.map((p) => ({ value: p.id, label: p.name }))} />
          </MField>
          <MField label="Instagram account" info="Your ad will use this Instagram account's name and profile picture on Instagram.">
            <MSelect
              value={ad.identity.useFacebookPageForInstagram ? "__page" : ad.identity.instagramAccountId ?? ""}
              onChange={(e) => set({ identity: e.target.value === "__page" ? { ...ad.identity, instagramAccountId: null, useFacebookPageForInstagram: true } : { ...ad.identity, instagramAccountId: e.target.value || null, useFacebookPageForInstagram: false } })}
              options={[...igs.map((i) => ({ value: i.id, label: `@${i.username}` })), { value: "__page", label: "Use Facebook Page" }]}
            />
          </MField>
        </div>
      </MSection>

      <MSection id="sec-ad-creative" title="Ad setup">
        <div className="space-y-4">
          <MField label="Creative source">
            <MSelect
              value={setupMode}
              onChange={(e) => (e.target.value === "existing" ? setCreative({ format: "EXISTING_POST", existingPost: posts[0] ? { postId: posts[0].id } : null, carousel: null }) : setFormat(catalogId ? "CATALOG" : "SINGLE_IMAGE"))}
              options={[
                { value: "create", label: "Create ad" },
                { value: "existing", label: "Use existing post" },
              ]}
            />
          </MField>
          {setupMode === "create" && savedCreatives.length > 0 && (
            <MField label="Use saved ad creative" optional hint="Copies a saved creative's media, text, destination and identity into this ad. Manage them in Media library > Ad creatives.">
              <MSelect
                value=""
                placeholder="Choose an ad creative"
                onChange={(e) => {
                  const creativeId = e.target.value;
                  if (!creativeId) return;
                  void (async () => {
                    if (!(await store.flush())) return;
                    await run({ type: "meta.ad.update", payload: { adId: id, changes: { creativeId }, asDraft: true } }, { success: "Ad creative applied" });
                  })();
                }}
                options={savedCreatives.map((sc) => ({ value: sc.id, label: `${sc.name}${sc.adIds.length === 0 ? "" : ` (used in ${sc.adIds.length} ad${sc.adIds.length === 1 ? "" : "s"})`}` }))}
              />
            </MField>
          )}
          {setupMode === "create" && (
            <MField label="Format" info="Choose how you'd like to structure your ad.">
              <div className="space-y-2.5">
                {catalogId && <MRadio name={`fmt-${id}`} checked={cr.format === "CATALOG"} onChange={() => setFormat("CATALOG")} label={AD_FORMAT_INFO.CATALOG.label} description={AD_FORMAT_INFO.CATALOG.description} />}
                <MRadio name={`fmt-${id}`} checked={cr.format === "SINGLE_IMAGE" || cr.format === "SINGLE_VIDEO"} onChange={() => setFormat("SINGLE_IMAGE")} label={AD_FORMAT_INFO.SINGLE_IMAGE.label} description={AD_FORMAT_INFO.SINGLE_IMAGE.description} />
                <MRadio name={`fmt-${id}`} checked={cr.format === "CAROUSEL"} onChange={() => setFormat("CAROUSEL")} label={AD_FORMAT_INFO.CAROUSEL.label} description={AD_FORMAT_INFO.CAROUSEL.description} />
                <MRadio name={`fmt-${id}`} checked={cr.format === "COLLECTION"} disabled={!["OUTCOME_SALES", "OUTCOME_TRAFFIC", "OUTCOME_AWARENESS", "OUTCOME_ENGAGEMENT"].includes(c.objective)} onChange={() => setFormat("COLLECTION")} label={AD_FORMAT_INFO.COLLECTION.label} description={AD_FORMAT_INFO.COLLECTION.description} />
                <MRadio name={`fmt-${id}`} checked={cr.format === "FLEXIBLE"} onChange={() => setFormat("FLEXIBLE")} label={AD_FORMAT_INFO.FLEXIBLE.label} description={AD_FORMAT_INFO.FLEXIBLE.description} badge={<MBadge tone="blue">Recommended</MBadge>} />
              </div>
            </MField>
          )}
          <MCheckbox checked={cr.multiAdvertiserAds} onChange={(v) => setCreative({ multiAdvertiserAds: v })} label="Multi-advertiser ads" description="Your ads can appear alongside other ads in the same ad unit to help people discover more products and services." />
        </div>
      </MSection>

      <MSection id="sec-ad-media" title="Ad creative" info="Select the media and text for your ad. You can add up to 5 options for primary text, headline and description.">
        <div className="space-y-4">
          {setupMode === "existing" && (
            <MField label="Post" error={errorFor(errors, "creative.existingPost")}>
              {posts.length === 0 ? (
                <MBanner tone="info" title="No eligible posts" action={<MButton size="sm" variant="outline" onClick={() => setPostOpen(true)}>Create a post</MButton>}>
                  Publish an organic post on your Page or Instagram account to promote it.
                </MBanner>
              ) : (
                <div className="space-y-2">
                  {posts.map((p) => (
                    <label key={p.id} className={cn("flex cursor-pointer items-start gap-3 rounded-md border p-2.5", cr.existingPost?.postId === p.id ? "border-(--m-blue) bg-(--m-sel)" : "border-(--m-rule)")}>
                      <input type="radio" className="mt-1 accent-(--m-blue)" checked={cr.existingPost?.postId === p.id} onChange={() => setCreative({ existingPost: { postId: p.id } })} />
                      <span className="min-w-0 text-[13px]">
                        <span className="block text-[11px] text-(--m-ink-3)">{p.platform === "facebook" ? "Facebook post" : "Instagram post"} · {fmtDateTime(p.createdAt)}</span>
                        <span className="line-clamp-2">{p.message || "(No text)"}</span>
                      </span>
                    </label>
                  ))}
                  <MButton size="sm" variant="link" onClick={() => setPostOpen(true)}>
                    Create a post
                  </MButton>
                </div>
              )}
            </MField>
          )}

          {(cr.format === "SINGLE_IMAGE" || cr.format === "SINGLE_VIDEO") && (
            <MField label="Media" error={errorFor(errors, "creative.media")} info="Recommended: 1:1 or 4:5 for feeds and 9:16 for Stories and Reels.">
              {cr.media[0] ? (
                <MediaThumb refm={cr.media[0]} onReplace={() => setPicker({ mode: "main" })} onRemove={() => setCreative({ media: [], placementCustomizations: {} })} />
              ) : (
                <MButton variant="outline" icon={<ImagePlus className="size-4" />} onClick={() => setPicker({ mode: "main" })}>
                  Add media
                </MButton>
              )}
            </MField>
          )}

          {(cr.format === "SINGLE_IMAGE" || cr.format === "SINGLE_VIDEO") && cr.media[0] && (
            <div className="rounded-md bg-(--m-card-2) p-3">
              <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                Media per placement <InfoTip text="Customize media for groups of placements. For example, add a 9:16 version for Stories and Reels so it isn't cropped." />
              </p>
              <div className="mt-2 space-y-2">
                {(["feeds", "stories_status_reels", "search", "apps_and_sites"] as const).map((g) => {
                  const custom = cr.placementCustomizations[g];
                  const label = g === "feeds" ? "Feeds" : g === "stories_status_reels" ? "Stories, Status, Reels" : g === "search" ? "Search results" : "Apps and sites";
                  return custom ? (
                    <MediaThumb key={g} label={label} refm={custom} onReplace={() => setPicker({ mode: "custom", group: g })} onRemove={() => { const next = { ...cr.placementCustomizations }; delete next[g]; setCreative({ placementCustomizations: next }); }} />
                  ) : (
                    <div key={g} className="flex items-center justify-between gap-2 text-[13px]">
                      <span>
                        {label} <span className="text-(--m-ink-3)">· uses your main media</span>
                      </span>
                      <MButton size="xs" variant="outline" onClick={() => setPicker({ mode: "custom", group: g })}>
                        Edit
                      </MButton>
                    </div>
                  );
                })}
              </div>
              {!verticalCustom && <p className="mt-2 text-[12px] text-(--m-ink-3)">Tip: add 9:16 media for Stories and Reels. Vertical placements make up a large share of Advantage+ placements delivery.</p>}
            </div>
          )}

          {cr.format === "FLEXIBLE" && (
            <MField label={`Media (up to ${FLEXIBLE_LIMITS.maxMedia})`} error={errorFor(errors, "creative.media")} info="Add multiple images and videos. We'll show the best format and creative to each person, like a single image, a carousel or a video.">
              <div className="space-y-2">
                {cr.media.map((m, i) => (
                  <MediaThumb key={m.id + i} refm={m} onRemove={() => setCreative({ media: cr.media.filter((_, j) => j !== i) })} />
                ))}
                {cr.media.length < FLEXIBLE_LIMITS.maxMedia && (
                  <MButton variant="outline" icon={<ImagePlus className="size-4" />} onClick={() => setPicker({ mode: "flex" })}>
                    Add media
                  </MButton>
                )}
              </div>
            </MField>
          )}

          {cr.format === "CAROUSEL" && <CarouselEditor accountId={accountId} creative={cr} setCreative={setCreative} errors={errors} />}

          {cr.format === "COLLECTION" && (
            <div className="space-y-3">
              <MField label="Cover image or video" error={errorFor(errors, "creative.collection")}>
                {cr.collection?.coverMedia.id ? (
                  <MediaThumb refm={cr.collection.coverMedia} onReplace={() => setPicker({ mode: "collection" })} />
                ) : (
                  <MButton variant="outline" icon={<ImagePlus className="size-4" />} onClick={() => setPicker({ mode: "collection" })}>
                    Add cover media
                  </MButton>
                )}
              </MField>
              <MField label="Catalog" hint="Collection ads show 4 or more products from your catalog below the cover. People tap to open a fullscreen Instant Experience.">
                <MSelect value={cr.collection?.catalogId ?? ""} placeholder="Select a catalog" onChange={(e) => setCreative({ collection: { coverMedia: cr.collection?.coverMedia ?? { kind: "image", id: "" }, catalogId: e.target.value, productSetId: null } })} options={Object.values(state?.meta.catalogs ?? {}).filter((k) => k.businessId === data?.business?.id).map((k) => ({ value: k.id, label: k.name }))} />
              </MField>
            </div>
          )}

          {cr.format === "CATALOG" && (
            <MBanner tone="info" title="Advantage+ catalog ads">
              Products from your catalog{s.productSetId ? ` (product set: ${state?.meta.productSets[s.productSetId]?.name ?? s.productSetId})` : ""} are shown automatically based on what people are likely to buy. Media style:{" "}
              <select aria-label="Catalog media style" className="rounded border border-(--m-rule) bg-(--m-card) px-1 text-[12px]" value={cr.catalog?.mediaStyle ?? "carousel"} onChange={(e) => setCreative({ catalog: { catalogId: catalogId ?? "", productSetId: s.productSetId, mediaStyle: e.target.value as "carousel" | "collection" | "single" } })}>
                <option value="carousel">Carousel</option>
                <option value="collection">Collection</option>
                <option value="single">Single image</option>
              </select>
            </MBanner>
          )}

          {setupMode === "create" && (
            <>
              <TextOptions label="Primary text" field="creative.primaryTexts" values={cr.primaryTexts} onChange={(primaryTexts) => setCreative({ primaryTexts })} limit={TEXT_LIMITS.primaryText} multiline placeholder="Tell people what your ad is about" errors={errors} info="Primary text appears above your ad in most placements. Add up to 5 options: we'll show the one likely to perform best." />
              {cr.format !== "CAROUSEL" && <TextOptions label="Headline" field="creative.headlines" values={cr.headlines} onChange={(headlines) => setCreative({ headlines })} limit={TEXT_LIMITS.headline} placeholder="Write a short headline" errors={errors} />}
              {cr.format !== "CAROUSEL" && <TextOptions label="Description" field="creative.descriptions" values={cr.descriptions} onChange={(descriptions) => setCreative({ descriptions })} limit={TEXT_LIMITS.description} placeholder="Include additional details" errors={errors} info="The description appears in some placements, below the headline." />}
            </>
          )}
          {setupMode === "create" && (
            <MField label="Call to action" error={errorFor(errors, "creative.callToAction")}>
              <MSelect value={cr.callToAction} error={!!errorFor(errors, "creative.callToAction")} onChange={(e) => setCreative({ callToAction: e.target.value as MetaCtaType })} options={ctas.map((x) => ({ value: x, label: CTA_LABELS[x] }))} />
            </MField>
          )}
        </div>
      </MSection>

      <MSection id="sec-ad-destination" title="Destination" info="Tell us where to send people immediately after they tap or click your ad.">
        <div className="space-y-4">
          {dests.length > 1 && (
            <div className="space-y-2">
              {dests.map((d) => (
                <MRadio key={d} name={`dest-${id}`} checked={cr.destination.type === d} onChange={() => setCreative({ destination: { ...cr.destination, type: d }, callToAction: (CTAS_BY_DESTINATION[d] ?? []).includes(cr.callToAction) ? cr.callToAction : (CTAS_BY_DESTINATION[d]?.[0] ?? "LEARN_MORE") })} label={DEST_LABEL[d]} />
              ))}
            </div>
          )}
          {dests.length === 1 && <p className="text-[13px] font-semibold">{DEST_LABEL[dests[0]!]}</p>}
          {cr.destination.type === "WEBSITE" && (
            <>
              <MField label="Website URL" error={errorFor(errors, "creative.destination.url")}>
                <MTextInput value={cr.destination.url ?? ""} placeholder="https://www.example.com/page" error={!!errorFor(errors, "creative.destination.url")} onCommit={(url) => setCreative({ destination: { ...cr.destination, url: url.trim() || null } })} />
              </MField>
              {cr.destination.url && (
                <a href={cr.destination.url} target="_blank" rel="noreferrer noopener" className="-mt-2 inline-flex items-center gap-1 text-[12px] text-(--m-blue) hover:underline">
                  <Link2 className="size-3.5" /> Preview URL
                </a>
              )}
              <MField label="Display link" optional counter={<CharCounter value={cr.destination.displayLink ?? ""} recommended={TEXT_LIMITS.displayLink.recommended} max={TEXT_LIMITS.displayLink.max} />} hint="Enter the link you want to show on your ad instead of your website URL.">
                <MTextInput value={cr.destination.displayLink ?? ""} placeholder={domainOf(cr.destination.url) || "example.com"} onCommit={(displayLink) => setCreative({ destination: { ...cr.destination, displayLink: displayLink || null } })} />
              </MField>
            </>
          )}
          {cr.destination.type === "INSTANT_FORM" && (
            <MField label="Instant form" error={errorFor(errors, "creative.destination.leadFormId")} hint="Only published forms can be used. Published forms can't be edited; duplicate a form to change it.">
              <div className="flex gap-2">
                <MSelect className="flex-1" value={cr.destination.leadFormId ?? ""} placeholder="Select a form" error={!!errorFor(errors, "creative.destination.leadFormId")} onChange={(e) => setCreative({ destination: { ...cr.destination, leadFormId: e.target.value } })} options={forms.map((f) => ({ value: f.id, label: `${f.name}${f.status === "draft" ? " (Draft)" : ""}`, disabled: f.status !== "published" }))} />
                <a href={metaHref(accountId, "/meta/instant_forms", { new: 1 })} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-md border border-(--m-rule) px-3 text-[13px] font-semibold hover:bg-(--m-hover)">
                  Create form
                </a>
              </div>
            </MField>
          )}
          {(cr.destination.type === "MESSENGER" || cr.destination.type === "WHATSAPP" || cr.destination.type === "INSTAGRAM_DIRECT") && (
            <MField label="Message template" optional hint="Greeting people see when they start a conversation. Add frequently asked questions in the template to start conversations.">
              <MTextInput multiline value={cr.destination.messageTemplate ?? ""} placeholder="Hi! Please let us know how we can help you." onCommit={(messageTemplate) => setCreative({ destination: { ...cr.destination, messageTemplate: messageTemplate || null } })} />
            </MField>
          )}
          {cr.destination.type === "PHONE_CALL" && (
            <MField label="Phone number" error={errorFor(errors, "creative.destination.phoneNumber")}>
              <MTextInput value={cr.destination.phoneNumber ?? ""} placeholder={pages.find((p) => p.id === ad.identity.pageId)?.phone ?? "+1 555 010 0000"} onCommit={(phoneNumber) => setCreative({ destination: { ...cr.destination, phoneNumber: phoneNumber || null } })} />
            </MField>
          )}
          {cr.destination.type === "APP" && (
            <MField label="Deep link" optional hint="Send people to a specific place in your app. If they don't have the app, they go to the app store.">
              <MTextInput value={cr.destination.deepLink ?? ""} placeholder="myapp://product/123" onCommit={(deepLink) => setCreative({ destination: { ...cr.destination, deepLink: deepLink || null, appId: s.appId } })} />
            </MField>
          )}
          {(cr.destination.type === "FACEBOOK_PAGE" || cr.destination.type === "INSTAGRAM_PROFILE") && <p className="text-[13px] text-(--m-ink-2)">People who tap your ad go to your {cr.destination.type === "FACEBOOK_PAGE" ? "Facebook Page" : "Instagram profile"}.</p>}
          {cr.destination.type === "NONE" && <p className="text-[13px] text-(--m-ink-2)">Your ad won&apos;t link to a destination.</p>}
        </div>
      </MSection>

      {setupMode === "create" && cr.format !== "CATALOG" && (
        <MSection
          id="sec-ad-enhancements"
          title={
            <span className="flex items-center gap-1.5">
              <Sparkles className="size-4 text-(--m-blue)" /> Advantage+ creative
            </span>
          }
          info="Automatically create variations of your ad to show each person the version they're most likely to respond to. Each enhancement is opted in individually."
          right={<span className="text-[12px] text-(--m-ink-3)">{enhOn}/{enh.length} on</span>}
        >
          <div className="space-y-2.5">
            {(showAllEnh ? enh : enh.slice(0, 5)).map((e) => (
              <div key={e.id} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                    {e.label}
                    {e.ai && <MBadge tone="purple">Generative AI</MBadge>}
                  </p>
                  <p className="text-[12px] leading-4 text-(--m-ink-3)">{e.description}</p>
                </div>
                <MToggle size="sm" checked={!!cr.enhancements[e.id]} label={e.label} onChange={(v) => setCreative({ enhancements: { ...cr.enhancements, [e.id]: v } })} />
              </div>
            ))}
            {enh.length > 5 && (
              <MButton size="sm" variant="link" onClick={() => setShowAllEnh((v) => !v)}>
                {showAllEnh ? "Show fewer" : `See all ${enh.length} enhancements`}
              </MButton>
            )}
            <div className="flex gap-3">
              <MButton size="sm" variant="outline" onClick={() => setCreative({ enhancements: Object.fromEntries(enh.map((e) => [e.id, e.defaultOn])) })}>
                Use recommended
              </MButton>
              <MButton size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => setCreative({ enhancements: {} })}>
                Turn all off
              </MButton>
            </div>
          </div>
        </MSection>
      )}

      <MSection id="sec-ad-tracking" title="Tracking" info="Track event datasets that contain the conversions your ad might motivate. The dataset selected for the ad set's conversion event is tracked by default.">
        <div className="space-y-3">
          <MCheckbox checked={ad.tracking.websiteEvents} onChange={(v) => set({ tracking: { ...ad.tracking, websiteEvents: v, datasetId: v ? ad.tracking.datasetId ?? s.conversionEvent?.datasetId ?? data?.datasets[0]?.id ?? null : null } })} label="Website events" description="Track events from the dataset on your website, like purchases or leads, that this ad leads to." />
          {errorFor(errors, "tracking.websiteEvents") && <p className="pl-6 text-[13px] text-(--m-red)">{errorFor(errors, "tracking.websiteEvents")}</p>}
          {ad.tracking.websiteEvents && (
            <MField className="pl-6" label="Dataset" error={errorFor(errors, "tracking.datasetId")}>
              <MSelect value={ad.tracking.datasetId ?? ""} placeholder="Select a dataset" onChange={(e) => set({ tracking: { ...ad.tracking, datasetId: e.target.value } })} options={(data?.datasets ?? []).map((d) => ({ value: d.id, label: `${d.name} (${d.id})` }))} />
            </MField>
          )}
          <MCheckbox checked={ad.tracking.appEvents} onChange={(v) => set({ tracking: { ...ad.tracking, appEvents: v } })} label="App events" description={(data?.apps.length ?? 0) === 0 ? "No apps connected to this business." : undefined} />
          <MCheckbox checked={ad.tracking.offlineEvents} onChange={(v) => set({ tracking: { ...ad.tracking, offlineEvents: v } })} label="Offline events" />
          <MField label="URL parameters" optional error={errorFor(errors, "tracking.urlParameters")} counter={<span className="text-[12px] text-(--m-ink-3)">{ad.tracking.urlParameters.length}/{TEXT_LIMITS.urlParameters.max}</span>}>
            <MTextInput value={ad.tracking.urlParameters} placeholder="key1=value1&key2=value2" maxLength={TEXT_LIMITS.urlParameters.max} onCommit={(urlParameters) => set({ tracking: { ...ad.tracking, urlParameters: urlParameters.replace(/^\?/, "") } })} />
          </MField>
          <UrlParamsBuilder value={ad.tracking.urlParameters} onChange={(urlParameters) => set({ tracking: { ...ad.tracking, urlParameters } })} />
          {finalUrl && <p className="rounded bg-(--m-card-2) p-2 font-mono text-[11px] break-all text-(--m-ink-2)">{finalUrl}</p>}
        </div>
      </MSection>
      <p className="px-1 text-[12px] text-(--m-ink-3)">
        Ad ID: {ad.id}
        {ad.creativeId ? ` · Creative ID: ${ad.creativeId}` : ""}
      </p>

      <MediaPicker
        accountId={accountId}
        open={picker !== null}
        onClose={() => setPicker(null)}
        multiple={picker?.mode === "flex"}
        max={picker?.mode === "flex" ? FLEXIBLE_LIMITS.maxMedia - cr.media.length : 1}
        title={picker?.mode === "custom" ? "Select media for this placement group" : "Select media"}
        recommend={picker?.group === "stories_status_reels" ? "Recommended: 9:16, at least 1080 x 1920 pixels." : "Recommended: 1:1 or 4:5, at least 1080 x 1080 pixels."}
        onSelect={(refs) => {
          if (!picker || refs.length === 0) return;
          if (picker.mode === "main") {
            const m = refs[0]!;
            setCreative({ media: [m], format: m.kind === "video" ? "SINGLE_VIDEO" : "SINGLE_IMAGE" });
          } else if (picker.mode === "flex") setCreative({ media: [...cr.media, ...refs].slice(0, FLEXIBLE_LIMITS.maxMedia) });
          else if (picker.mode === "collection") setCreative({ collection: { coverMedia: refs[0]!, catalogId: cr.collection?.catalogId ?? null, productSetId: cr.collection?.productSetId ?? null } });
          else if (picker.group) setCreative({ placementCustomizations: { ...cr.placementCustomizations, [picker.group]: refs[0]! } });
        }}
      />
      <MDialog
        open={postOpen}
        onClose={() => setPostOpen(false)}
        title="Create a post"
        subtitle={`Publish an organic post on ${pages.find((p) => p.id === ad.identity.pageId)?.name ?? "your Page"} to use it as an ad.`}
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setPostOpen(false)}>Cancel</MButton>
            <MButton
              variant="primary"
              disabled={!postText.trim() || !ad.identity.pageId}
              onClick={async () => {
                const r = await run<{ id: string }>({ type: "meta.post.create", payload: { pageId: ad.identity.pageId, message: postText, media: cr.media.slice(0, 1) } }, { success: "Post published" });
                if (r.ok && r.data?.id) {
                  setCreative({ format: "EXISTING_POST", existingPost: { postId: r.data.id } });
                  setPostOpen(false);
                  setPostText("");
                }
              }}
            >
              Publish post
            </MButton>
          </>
        }
      >
        <MField label="Text">
          <MTextInput multiline value={postText} onCommit={setPostText} debounceMs={0} placeholder="What do you want to share?" />
        </MField>
        {cr.media[0] && <p className="mt-2 text-[12px] text-(--m-ink-3)">Your ad&apos;s current media will be attached to the post.</p>}
      </MDialog>
    </div>
  );
}
