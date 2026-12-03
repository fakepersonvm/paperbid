"use client";
// OWNER: meta ui-create. Fixed contract (docs/platforms/meta.md 6.3): <AdPreview accountId adId? creative?
// identity? placement? size?/>. Renders a simulated ad preview per placement: Facebook Feed, Instagram
// feed, Stories/Status, Reels, right column, search results, Marketplace, in-stream, Messenger,
// Threads, Audience Network. Text truncates at the recommended lengths (spec TEXT_LIMITS: 125 primary,
// 40 headline, 30 description) with "See more", like Ads Manager previews. Neutral icons only; no
// Meta/Facebook/Instagram logos.

import { useMemo, useState, type ReactNode } from "react";
import {
  Bookmark,
  ChevronRight,
  ChevronUp,
  Globe,
  Heart,
  ImageIcon,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Phone,
  Play,
  Repeat2,
  Search,
  Send,
  Share2,
  ShoppingBag,
  ThumbsUp,
  Volume2,
} from "lucide-react";
import type { SimState } from "@paperbid/engine";
import { useSimState } from "@/lib/sim/provider";
import { cn } from "@/components/ui/cn";
import { domainOf } from "@/lib/meta/create/format";
import { CTA_LABELS, PLACEMENTS, TEXT_LIMITS, withDraft, type MetaCreativeSpec, type MetaMediaRef, type MetaPlacementPosition, type MetaState, type MetaProduct } from "@/lib/meta/create/engine";

export interface AdPreviewProps {
  accountId: string;
  /** Preview a saved ad (with draft overlay) or an unsaved creative. */
  adId?: string;
  creative?: MetaState["ads"][string]["creative"];
  identity?: { pageId: string | null; instagramAccountId: string | null };
  placement?: string; // MetaPlacementPosition; default "facebook:feed"
  size?: "sm" | "md" | "lg";
}

const WIDTH = { sm: 260, md: 320, lg: 375 } as const;

type Group = "feeds" | "stories_status_reels" | "instream" | "search" | "apps_and_sites";

export interface ResolvedMedia {
  src: string | null;
  kind: "image" | "video";
  aspect: number; // w/h
  duration?: number;
  processing?: boolean;
}

export function resolveMedia(state: SimState | null, ref: MetaMediaRef | null | undefined): ResolvedMedia | null {
  if (!ref || !state) return null;
  if (ref.kind === "image") {
    const img = state.meta.images[ref.id];
    if (!img) return null;
    return { src: img.src, kind: "image", aspect: img.width && img.height ? img.width / img.height : 1 };
  }
  const v = state.meta.videos[ref.id];
  if (!v) return null;
  const thumb = ref.thumbnailImageHash ? state.meta.images[ref.thumbnailImageHash]?.src : null;
  return { src: thumb ?? v.thumbnailSrc ?? v.src, kind: "video", aspect: v.width && v.height ? v.width / v.height : 16 / 9, duration: v.durationSec, processing: v.status === "processing" };
}

function groupOf(placement: MetaPlacementPosition): Group {
  const g = PLACEMENTS[placement]?.group ?? "feeds";
  return g === "messages" ? "feeds" : (g as Group);
}

function truncate(s: string, n: number): { text: string; more: boolean } {
  if (s.length <= n) return { text: s, more: false };
  const cut = s.slice(0, n);
  const sp = cut.lastIndexOf(" ");
  return { text: (sp > n * 0.6 ? cut.slice(0, sp) : cut).trimEnd(), more: true };
}

interface PreviewModel {
  pageName: string;
  igUsername: string;
  avatar: string | null;
  primary: string;
  headline: string;
  description: string;
  cta: string | null;
  domain: string;
  media: ResolvedMedia | null;
  cards: { media: ResolvedMedia | null; headline: string; description: string; cta: string | null }[];
  products: MetaProduct[];
  format: MetaCreativeSpec["format"];
  overlays: boolean;
  comments: boolean;
  multiMedia: number;
  destinationType: MetaCreativeSpec["destination"]["type"];
  /** Engagement the ad has actually earned in the sim (null for drafts / unsaved creatives / no delivery). */
  engagement: Engagement | null;
}

interface Engagement {
  reactions: number;
  comments: number;
  shares: number;
}

/**
 * Real simulated engagement for a saved ad (reporting rows, so reporting delay applies). Ads Manager
 * previews of unpublished ads show no reactions, comments or shares, so drafts get null.
 */
function adEngagement(state: SimState | null, adId: string | undefined): Engagement | null {
  if (!state || !adId) return null;
  const e: Engagement = { reactions: 0, comments: 0, shares: 0 };
  const delay = state.settings.reportingDelay;
  for (const r of state.stats) {
    if (r.adId !== adId || r.platform !== "meta" || r.segment) continue;
    if (delay && r.availableAt && r.availableAt > state.now) continue;
    e.reactions += r.metrics.post_reactions ?? 0;
    e.comments += r.metrics.post_comments ?? 0;
    e.shares += r.metrics.post_shares ?? 0;
  }
  return e.reactions + e.comments + e.shares > 0 ? e : null;
}

const countFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const plural = (n: number, one: string, many: string) => `${countFmt.format(n)} ${n === 1 ? one : many}`;

function buildModel(state: SimState | null, accountId: string, creative: MetaCreativeSpec | null, identity: { pageId: string | null; instagramAccountId: string | null; useFacebookPageForInstagram?: boolean } | null, placement: MetaPlacementPosition): PreviewModel {
  const acct = state?.accounts[accountId];
  const brand = acct ? state?.brands[acct.brandId] : undefined;
  const settings = state?.meta.accounts[accountId];
  const pageId = identity?.pageId ?? settings?.defaultPageId ?? null;
  const page = pageId ? state?.meta.pages[pageId] : undefined;
  const igId = identity?.instagramAccountId ?? settings?.defaultInstagramAccountId ?? null;
  const ig = igId ? state?.meta.instagramAccounts[igId] : undefined;
  const pageName = page?.name ?? brand?.identity?.pageName ?? brand?.name ?? "Your Page";
  const igUsername = identity?.useFacebookPageForInstagram ? pageName.toLowerCase().replace(/[^a-z0-9]+/g, "") : ig?.username ?? brand?.identity?.instagramHandle?.replace(/^@/, "") ?? pageName.toLowerCase().replace(/[^a-z0-9]+/g, "");
  let avatar: string | null = null;
  const pi = page?.profileImage;
  if (pi) avatar = state?.meta.images[pi]?.src ?? (pi.startsWith("/") || pi.startsWith("data:") ? pi : null);
  avatar ??= brand?.identity?.logo ?? null;

  const c = creative;
  const group = groupOf(placement);
  let primary = c?.primaryTexts.find((t) => t.trim()) ?? "";
  let headline = c?.headlines.find((t) => t.trim()) ?? "";
  let description = c?.descriptions.find((t) => t.trim()) ?? "";
  let mediaRef: MetaMediaRef | null = c?.placementCustomizations?.[group] ?? c?.media[0] ?? null;
  let products: MetaProduct[] = [];
  if (c?.format === "EXISTING_POST" && c.existingPost) {
    const post = state?.meta.posts[c.existingPost.postId];
    if (post) {
      primary = post.message;
      mediaRef = post.media[0] ?? null;
    }
  }
  if (c?.format === "COLLECTION" && c.collection) mediaRef = c.collection.coverMedia;
  if ((c?.format === "CATALOG" || c?.format === "COLLECTION") && state) {
    const catalogId = c.catalog?.catalogId ?? c.collection?.catalogId ?? null;
    if (catalogId) products = Object.values(state.meta.products).filter((p) => p.catalogId === catalogId && p.availability === "in stock").sort((a, b) => b.popularity - a.popularity).slice(0, 6);
    if (c.format === "CATALOG" && products[0]) {
      headline ||= products[0].title;
      description ||= `$${(products[0].salePrice ?? products[0].price).toFixed(2)}`;
    }
  }
  const cards =
    c?.format === "CAROUSEL" && c.carousel
      ? c.carousel.cards.map((card) => ({ media: resolveMedia(state, card.media), headline: card.headline, description: card.description, cta: card.callToAction && card.callToAction !== "NO_BUTTON" ? CTA_LABELS[card.callToAction] : null }))
      : c?.format === "CATALOG"
        ? products.map((p) => ({ media: p.imageSrc ? { src: p.imageSrc, kind: "image" as const, aspect: 1 } : null, headline: p.title, description: `$${(p.salePrice ?? p.price).toFixed(2)}`, cta: c.callToAction !== "NO_BUTTON" ? CTA_LABELS[c.callToAction] : null }))
        : [];
  const url = c?.destination.url ?? brand?.website ?? null;
  return {
    pageName,
    igUsername,
    avatar,
    primary,
    headline,
    description,
    cta: c && c.callToAction !== "NO_BUTTON" ? CTA_LABELS[c.callToAction] : null,
    domain: (c?.destination.displayLink || domainOf(url)).toUpperCase(),
    media: resolveMedia(state, mediaRef) ?? (products[0]?.imageSrc && c?.format === "CATALOG" ? { src: products[0].imageSrc, kind: "image", aspect: 1 } : null),
    cards,
    products,
    format: c?.format ?? "SINGLE_IMAGE",
    overlays: !!c?.enhancements?.add_overlays,
    comments: !!c?.enhancements?.relevant_comments,
    multiMedia: c?.format === "FLEXIBLE" ? c.media.length : 0,
    destinationType: c?.destination.type ?? "WEBSITE",
    engagement: null,
  };
}

// ------------------------------------------------------------------ building blocks

function Avatar({ src, name, size = 36, ring }: { src: string | null; name: string; size?: number; ring?: boolean }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#E4E6EB] text-[11px] font-bold text-[#465A69]", ring && "ring-2 ring-[#E1306C] ring-offset-1")} style={{ width: size, height: size }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        name.slice(0, 2).toUpperCase()
      )}
    </span>
  );
}

function Media({ media, aspect, overlay, className, dark }: { media: ResolvedMedia | null; aspect: number; overlay?: string; className?: string; dark?: boolean }) {
  return (
    <div className={cn("relative w-full overflow-hidden", dark ? "bg-[#111]" : "bg-[#F0F2F5]", className)} style={{ aspectRatio: String(aspect) }}>
      {media?.src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={media.src} alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        <div className={cn("absolute inset-0 flex flex-col items-center justify-center gap-1 text-[12px]", dark ? "text-white/60" : "text-[#8A97A3]")}>
          <ImageIcon className="size-7" aria-hidden />
          Add media to see your ad
        </div>
      )}
      {media?.kind === "video" && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-black/45 text-white">
            <Play className="size-6 fill-white" />
          </span>
          {media.processing && <span className="absolute top-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">Processing…</span>}
          {media.duration ? <span className="absolute right-2 bottom-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">{Math.floor(media.duration / 60)}:{String(Math.round(media.duration % 60)).padStart(2, "0")}</span> : null}
        </div>
      )}
      {/* Add overlays (Advantage+ creative): text sits in the top safe zone so CTA bars and captions never cover it. */}
      {overlay && media?.src && <div className="absolute inset-x-3 top-3 line-clamp-2 rounded-md bg-white/90 px-2.5 py-1.5 text-[13px] font-bold text-[#1C2B33] shadow">{overlay}</div>}
    </div>
  );
}

function PrimaryText({ text, limit, className, prefix }: { text: string; limit: number; className?: string; prefix?: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  if (!text) return <p className={cn("text-[#8A97A3] italic", className)}>{prefix}Primary text</p>;
  const t = truncate(text, limit);
  return (
    <p className={cn("break-words whitespace-pre-line", className)}>
      {prefix}
      {expanded || !t.more ? text : t.text}
      {t.more && !expanded && (
        <>
          …{" "}
          <button type="button" className="font-semibold opacity-70 hover:underline" onClick={() => setExpanded(true)}>
            See more
          </button>
        </>
      )}
    </p>
  );
}

function CtaButton({ label, variant = "fb" }: { label: string | null; variant?: "fb" | "ig" | "dark" }) {
  if (!label) return null;
  return (
    <span
      className={cn(
        "inline-flex h-8 shrink-0 items-center rounded-md px-3 text-[13px] font-semibold whitespace-nowrap",
        variant === "fb" && "bg-[#E4E6EB] text-[#050505]",
        variant === "ig" && "bg-(--m-blue-fixed) text-white",
        variant === "dark" && "bg-white text-[#050505]",
      )}
    >
      {label}
    </span>
  );
}

function Carousel({ model, cardWidth, cta }: { model: PreviewModel; cardWidth: number; cta: "fb" | "ig" }) {
  return (
    <div className="flex gap-2 overflow-x-auto px-3 pb-3 [scrollbar-width:none]">
      {(model.cards.length ? model.cards : [{ media: null, headline: "Headline", description: "", cta: model.cta }, { media: null, headline: "Headline", description: "", cta: model.cta }]).map((card, i) => (
        <div key={i} className="shrink-0 overflow-hidden rounded-lg border border-[#DADDE1] bg-white" style={{ width: cardWidth }}>
          <Media media={card.media} aspect={1} />
          <div className="flex items-center justify-between gap-2 p-2">
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[#050505]">{truncate(card.headline || "Headline", TEXT_LIMITS.carouselCardHeadline.recommended).text}</p>
              {card.description && <p className="truncate text-[12px] text-[#65676B]">{card.description}</p>}
            </div>
            <CtaButton label={card.cta} variant={cta === "ig" ? "fb" : "fb"} />
          </div>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ placements

function FacebookFeed({ m, aspect }: { m: PreviewModel; aspect: number }) {
  return (
    <div className="bg-white text-[#050505]">
      <div className="flex items-center gap-2 px-3 pt-3">
        <Avatar src={m.avatar} name={m.pageName} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] leading-4 font-semibold">{m.pageName}</p>
          <p className="flex items-center gap-1 text-[12px] text-[#65676B]">
            Sponsored · <Globe className="size-3" aria-hidden />
          </p>
        </div>
        <MoreHorizontal className="size-5 text-[#65676B]" aria-hidden />
      </div>
      <PrimaryText text={m.primary} limit={TEXT_LIMITS.primaryText.recommended} className="px-3 py-2 text-[14px] leading-[19px]" />
      {m.format === "CAROUSEL" || m.format === "CATALOG" ? (
        <Carousel model={m} cardWidth={220} cta="fb" />
      ) : (
        <>
          <Media media={m.media} aspect={aspect} overlay={m.overlays ? m.headline : undefined} />
          {m.format === "COLLECTION" && m.products.length > 0 && (
            <div className="grid grid-cols-3 gap-0.5 bg-white">
              {m.products.slice(0, 3).map((p) => (
                <Media key={p.id} media={{ src: p.imageSrc, kind: "image", aspect: 1 }} aspect={1} />
              ))}
            </div>
          )}
          <div className="flex items-center justify-between gap-3 bg-[#F0F2F5] px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-[12px] text-[#65676B]">{m.domain || "WEBSITE.COM"}</p>
              <p className="truncate text-[15px] leading-5 font-semibold">{m.headline ? truncate(m.headline, TEXT_LIMITS.headline.recommended).text : <span className="text-[#8A97A3] italic">Headline</span>}</p>
              {m.description && <p className="truncate text-[13px] text-[#65676B]">{truncate(m.description, TEXT_LIMITS.description.recommended).text}</p>}
            </div>
            <CtaButton label={m.cta} />
          </div>
        </>
      )}
      {m.multiMedia > 1 && <p className="px-3 pt-1.5 text-[11px] text-[#65676B]">Flexible format: {m.multiMedia} media. People may see a carousel or single image.</p>}
      {m.engagement ? (
        <div className="mx-3 flex items-center justify-between border-b border-[#CED0D4] py-2 text-[13px] text-[#65676B]">
          <span className="flex items-center gap-1">
            {m.engagement.reactions > 0 && (
              <>
                {/* Neutral outline icon, not the platform's reaction badge. */}
                <ThumbsUp aria-hidden="true" className="size-3.5" />
                {countFmt.format(m.engagement.reactions)}
              </>
            )}
          </span>
          <span>
            {[m.engagement.comments > 0 && plural(m.engagement.comments, "comment", "comments"), m.engagement.shares > 0 && plural(m.engagement.shares, "share", "shares")].filter(Boolean).join(" · ")}
          </span>
        </div>
      ) : (
        <div className="mx-3 border-b border-[#CED0D4]" />
      )}
      <div className="flex justify-around px-3 py-1.5 text-[13px] font-semibold text-[#65676B]">
        <span className="flex items-center gap-1.5">
          <ThumbsUp className="size-4" /> Like
        </span>
        <span className="flex items-center gap-1.5">
          <MessageCircle className="size-4" /> Comment
        </span>
        <span className="flex items-center gap-1.5">
          <Share2 className="size-4" /> Share
        </span>
      </div>
      {m.comments && (
        <div className="px-3 pb-3">
          <p className="mb-1 text-[11px] font-semibold tracking-wide text-[#8A97A3] uppercase">Relevant comments · illustration</p>
          <div className="flex items-start gap-2 opacity-70">
            <Avatar src={null} name="?" size={28} />
            <p className="rounded-2xl border border-dashed border-[#CED0D4] bg-[#F7F8FA] px-3 py-1.5 text-[12px] text-[#65676B]">
              {m.engagement && m.engagement.comments > 0
                ? `The most relevant of this ad's ${plural(m.engagement.comments, "comment", "comments")} can show here.`
                : "Once people comment on your ad, the most relevant comments can show here."}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function InstagramFeed({ m, aspect }: { m: PreviewModel; aspect: number }) {
  return (
    <div className="bg-white text-[#000]">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <Avatar src={m.avatar} name={m.pageName} size={32} ring />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] leading-4 font-semibold">{m.igUsername}</p>
          <p className="text-[11px] text-[#737373]">Sponsored</p>
        </div>
        <MoreHorizontal className="size-5" aria-hidden />
      </div>
      {m.format === "CAROUSEL" || m.format === "CATALOG" ? (
        <div className="relative">
          <Media media={m.cards[0]?.media ?? null} aspect={1} />
          <span className="absolute top-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white">1/{Math.max(2, m.cards.length)}</span>
        </div>
      ) : (
        <Media media={m.media} aspect={aspect} overlay={m.overlays ? m.headline : undefined} />
      )}
      {m.cta && (
        <div className="flex items-center justify-between bg-(--m-blue-fixed) px-3 py-2.5 text-[13px] font-semibold text-white">
          {m.cta}
          <ChevronRight className="size-4" />
        </div>
      )}
      <div className="flex items-center gap-3.5 px-3 pt-2.5">
        <Heart className="size-6" />
        <MessageCircle className="size-6 -scale-x-100" />
        <Send className="size-6" />
        <Bookmark className="ml-auto size-6" />
      </div>
      {m.engagement && m.engagement.reactions > 0 && <p className="px-3 pt-1.5 text-[13px] font-semibold">{plural(m.engagement.reactions, "like", "likes")}</p>}
      <PrimaryText text={m.primary} limit={TEXT_LIMITS.primaryText.recommended} className="px-3 pt-1 pb-3 text-[13px] leading-[18px]" prefix={<span className="mr-1 font-semibold">{m.igUsername}</span>} />
    </div>
  );
}

function VerticalFrame({ m, kind }: { m: PreviewModel; kind: "story" | "reel" | "status" }) {
  const media = m.format === "CAROUSEL" || m.format === "CATALOG" ? m.cards[0]?.media ?? null : m.media;
  const fit = media && Math.abs(media.aspect - 9 / 16) > 0.08;
  return (
    <div className="relative overflow-hidden bg-[#111] text-white" style={{ aspectRatio: "9 / 16" }}>
      {media?.src ? (
        <>
          {fit && (
            // Advantage+ creative "visual touch-ups" would expand/crop; the preview letterboxes like Ads Manager.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={media.src} alt="" className="absolute inset-0 size-full scale-110 object-cover opacity-40 blur-xl" />
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={media.src} alt="" className={cn("absolute inset-0 size-full", fit ? "object-contain" : "object-cover")} />
        </>
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-[12px] text-white/60">
          <ImageIcon className="size-7" aria-hidden />
          Add 9:16 media for {kind === "reel" ? "Reels" : "Stories"}
        </div>
      )}
      {kind !== "reel" && (
        <div className="absolute inset-x-2 top-2 flex gap-1">
          <span className="h-0.5 flex-1 rounded bg-white" />
          <span className="h-0.5 flex-1 rounded bg-white/40" />
        </div>
      )}
      <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/50 to-transparent px-3 pt-5 pb-6">
        <Avatar src={m.avatar} name={m.pageName} size={30} />
        <div className="min-w-0 flex-1 drop-shadow">
          <p className="truncate text-[13px] leading-4 font-semibold">{kind === "status" ? m.pageName : m.igUsername}</p>
          <p className="text-[11px] text-white/80">Sponsored</p>
        </div>
        <MoreHorizontal className="size-5" />
      </div>
      {kind === "reel" ? (
        <>
          <div className="absolute right-2 bottom-24 flex flex-col items-center gap-4 text-[11px]">
            <span className="flex flex-col items-center gap-0.5">
              <Heart className="size-6" />
              {m.engagement && m.engagement.reactions > 0 ? countFmt.format(m.engagement.reactions) : null}
            </span>
            <span className="flex flex-col items-center gap-0.5">
              <MessageCircle className="size-6" />
              {m.engagement && m.engagement.comments > 0 ? countFmt.format(m.engagement.comments) : null}
            </span>
            <span className="flex flex-col items-center gap-0.5">
              <Send className="size-6" />
            </span>
            <MoreHorizontal className="size-5" />
          </div>
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pt-10 pb-3">
            <PrimaryText text={m.primary} limit={72} className="pr-10 text-[13px] leading-[18px] drop-shadow" />
            <p className="mt-1.5 flex items-center gap-1 text-[11px] text-white/80">
              <Music2 className="size-3" /> Original audio · {m.igUsername}
            </p>
            {m.cta && (
              <div className="mt-2 flex items-center justify-between rounded-md bg-white/20 px-3 py-2 text-[13px] font-semibold backdrop-blur">
                {m.cta}
                <ChevronRight className="size-4" />
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 bg-gradient-to-t from-black/70 to-transparent px-4 pt-12 pb-4">
          {m.primary && <PrimaryText text={m.primary} limit={90} className="w-full text-center text-[13px] leading-[18px] drop-shadow" />}
          {m.cta ? (
            <span className="flex flex-col items-center text-[12px] font-semibold">
              <ChevronUp className="size-4" />
              <span className="rounded-full bg-white px-4 py-1.5 text-[#050505]">{m.cta}</span>
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}

function RightColumn({ m }: { m: PreviewModel }) {
  return (
    <div className="bg-white p-3 text-[#050505]">
      <p className="mb-2 text-[13px] font-semibold text-[#65676B]">Sponsored</p>
      <div className="flex gap-2.5">
        <div className="w-[110px] shrink-0 overflow-hidden rounded-lg">
          <Media media={m.media} aspect={1.91} />
        </div>
        <div className="min-w-0">
          <p className="line-clamp-2 text-[13px] leading-4 font-semibold">{m.headline || <span className="text-[#8A97A3] italic">Headline</span>}</p>
          <p className="mt-0.5 truncate text-[12px] text-[#65676B]">{m.domain.toLowerCase() || "website.com"}</p>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-[#8A97A3]">Desktop only. Primary text and description aren&apos;t shown in this placement.</p>
    </div>
  );
}

function Marketplace({ m }: { m: PreviewModel }) {
  return (
    <div className="grid grid-cols-2 gap-2 bg-white p-2 text-[#050505]">
      <div>
        <div className="overflow-hidden rounded-lg">
          <Media media={m.media} aspect={1} />
        </div>
        <p className="mt-1 line-clamp-2 text-[13px] leading-4 font-semibold">{m.headline || "Headline"}</p>
        <p className="text-[12px] text-[#65676B]">Sponsored · {m.pageName}</p>
      </div>
      <div className="opacity-40">
        <div className="aspect-square rounded-lg bg-[#E4E6EB]" />
        <div className="mt-1 h-3 w-3/4 rounded bg-[#E4E6EB]" />
        <div className="mt-1 h-3 w-1/2 rounded bg-[#E4E6EB]" />
      </div>
    </div>
  );
}

function SearchResults({ m, ig }: { m: PreviewModel; ig?: boolean }) {
  return (
    <div className="bg-white text-[#050505]">
      <div className="flex items-center gap-2 border-b border-[#E4E6EB] px-3 py-2">
        <Search className="size-4 text-[#65676B]" />
        <span className="text-[13px] text-[#65676B]">{(m.headline || m.pageName).split(" ").slice(0, 2).join(" ").toLowerCase()}</span>
      </div>
      {ig ? <InstagramFeed m={m} aspect={4 / 5} /> : <FacebookFeed m={m} aspect={1} />}
    </div>
  );
}

function InStream({ m }: { m: PreviewModel }) {
  return (
    <div className="bg-[#18191A] text-white">
      <div className="relative">
        <Media media={m.media} aspect={16 / 9} dark />
        <span className="absolute top-2 left-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold">Ad · 0:05</span>
        <Volume2 className="absolute right-2 bottom-2 size-4" />
      </div>
      <div className="flex items-center gap-2 p-2.5">
        <Avatar src={m.avatar} name={m.pageName} size={28} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold">{m.headline || m.pageName}</p>
          <p className="truncate text-[11px] text-white/60">{m.domain.toLowerCase()}</p>
        </div>
        <CtaButton label={m.cta} variant="dark" />
      </div>
    </div>
  );
}

function MessengerInbox({ m, sponsored }: { m: PreviewModel; sponsored?: boolean }) {
  if (sponsored)
    return (
      <div className="space-y-2 bg-white p-3 text-[#050505]">
        <div className="flex items-end gap-2">
          <Avatar src={m.avatar} name={m.pageName} size={28} />
          <div className="max-w-[80%] overflow-hidden rounded-2xl bg-[#F0F2F5]">
            <Media media={m.media} aspect={1.91} />
            <div className="p-2.5">
              <PrimaryText text={m.primary} limit={TEXT_LIMITS.primaryText.recommended} className="text-[13px]" />
            </div>
          </div>
        </div>
        {m.cta && <div className="ml-9 inline-flex rounded-full border border-(--m-blue-fixed) px-3 py-1 text-[13px] font-semibold text-(--m-blue-fixed)">{m.cta}</div>}
        <p className="ml-9 text-[11px] text-[#65676B]">Sponsored message · only to people who already messaged {m.pageName}</p>
      </div>
    );
  return (
    <div className="bg-white text-[#050505]">
      {["Alex", "Priya"].map((n) => (
        <div key={n} className="flex items-center gap-2.5 px-3 py-2 opacity-40">
          <span className="size-11 rounded-full bg-[#E4E6EB]" />
          <div>
            <p className="text-[14px] font-semibold">{n}</p>
            <p className="text-[12px]">Sounds good!</p>
          </div>
        </div>
      ))}
      <div className="flex items-center gap-2.5 bg-[#F7F8FA] px-3 py-2">
        <div className="size-11 shrink-0 overflow-hidden rounded-lg">
          <Media media={m.media} aspect={1} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold">{m.pageName}</p>
          <p className="truncate text-[12px] text-[#65676B]">{m.headline || m.primary || "Headline"}</p>
          <p className="text-[11px] text-[#65676B]">Sponsored</p>
        </div>
        <CtaButton label={m.cta} />
      </div>
    </div>
  );
}

function Threads({ m }: { m: PreviewModel }) {
  return (
    <div className="flex gap-2.5 bg-white p-3 text-[#000]">
      <Avatar src={m.avatar} name={m.pageName} size={36} />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold">
          {m.igUsername} <span className="font-normal text-[#999]">· Sponsored</span>
        </p>
        <PrimaryText text={m.primary} limit={TEXT_LIMITS.primaryText.recommended} className="mt-0.5 text-[14px] leading-[19px]" />
        <div className="mt-2 overflow-hidden rounded-xl border border-[#E5E5E5]">
          <Media media={m.media} aspect={m.media ? Math.max(0.8, Math.min(1.91, m.media.aspect)) : 1} />
          {(m.headline || m.cta) && (
            <div className="flex items-center justify-between gap-2 p-2.5">
              <p className="truncate text-[13px] font-semibold">{m.headline}</p>
              <CtaButton label={m.cta} />
            </div>
          )}
        </div>
        <div className="mt-2 flex gap-4 text-[#444]">
          <Heart className="size-5" />
          <MessageCircle className="size-5" />
          <Repeat2 className="size-5" />
          <Send className="size-5" />
        </div>
      </div>
    </div>
  );
}

function AudienceNetwork({ m, rewarded }: { m: PreviewModel; rewarded?: boolean }) {
  if (rewarded)
    return (
      <div className="bg-[#111] text-white">
        <Media media={m.media} aspect={16 / 9} dark />
        <div className="flex items-center justify-between p-3 text-[12px]">
          <span>Reward in 0:25</span>
          <CtaButton label={m.cta} variant="dark" />
        </div>
      </div>
    );
  return (
    <div className="bg-[#F5F5F5] p-2 text-[#050505]">
      <div className="overflow-hidden rounded-md border border-[#DDD] bg-white">
        <div className="flex items-center gap-2 p-2">
          <Avatar src={m.avatar} name={m.pageName} size={24} />
          <p className="flex-1 truncate text-[12px] font-semibold">{m.pageName}</p>
          <span className="rounded border border-[#CCC] px-1 text-[9px] text-[#888]">Ad</span>
        </div>
        <Media media={m.media} aspect={1.91} />
        <div className="flex items-center justify-between gap-2 p-2">
          <p className="min-w-0 truncate text-[13px] font-semibold">{m.headline || "Headline"}</p>
          <CtaButton label={m.cta} />
        </div>
      </div>
      <p className="mt-1.5 text-center text-[10px] text-[#888]">Shown inside a partner app</p>
    </div>
  );
}

function Notification({ m }: { m: PreviewModel }) {
  return (
    <div className="flex items-center gap-2.5 bg-(--m-blue-fixed-soft) p-3 text-[#050505]">
      <Avatar src={m.avatar} name={m.pageName} size={44} />
      <div className="min-w-0 flex-1 text-[13px] leading-[17px]">
        <span className="font-semibold">{m.pageName}</span> {m.headline || m.primary.slice(0, 60) || "shared an update"}
        <p className="text-[11px] text-(--m-blue-fixed)">Sponsored</p>
      </div>
    </div>
  );
}

function ExploreGrid({ m }: { m: PreviewModel }) {
  return (
    <div className="grid grid-cols-3 gap-0.5 bg-white">
      <div className="relative col-span-2 row-span-2">
        <Media media={m.media} aspect={1} className="h-full" />
        <span className="absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">Sponsored</span>
      </div>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="aspect-square bg-[#EFEFEF]" />
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ public component

export function AdPreview({ accountId, adId, creative, identity, placement = "facebook:feed", size = "md" }: AdPreviewProps) {
  const state = useSimState();
  const pos = (PLACEMENTS[placement as MetaPlacementPosition] ? placement : "facebook:feed") as MetaPlacementPosition;
  const model = useMemo(() => {
    let spec: MetaCreativeSpec | null = creative ?? null;
    let ident: { pageId: string | null; instagramAccountId: string | null; useFacebookPageForInstagram?: boolean } | null = identity ?? null;
    if (adId && state?.meta.ads[adId]) {
      const ad = withDraft(state.meta.ads[adId]);
      spec ??= ad.creative;
      ident ??= ad.identity;
    }
    return { ...buildModel(state, accountId, spec, ident, pos), engagement: adEngagement(state, adId) };
  }, [state, accountId, adId, creative, identity, pos]);
  const m = model;
  const width = WIDTH[size];
  const mediaAspect = m.media?.aspect ?? 1;
  const feedAspect = mediaAspect < 0.9 ? 4 / 5 : mediaAspect > 1.5 ? 1.91 : 1;
  let body: ReactNode;
  switch (pos) {
    case "facebook:feed":
    case "facebook:profile_feed":
    case "facebook:business_explore":
    case "facebook:video_feeds":
      body = <FacebookFeed m={m} aspect={pos === "facebook:video_feeds" ? 4 / 5 : feedAspect} />;
      break;
    case "facebook:marketplace":
      body = <Marketplace m={m} />;
      break;
    case "facebook:right_hand_column":
      body = <RightColumn m={m} />;
      break;
    case "facebook:notification":
      body = <Notification m={m} />;
      break;
    case "facebook:search":
      body = <SearchResults m={m} />;
      break;
    case "instagram:ig_search":
      body = <SearchResults m={m} ig />;
      break;
    case "facebook:story":
    case "instagram:story":
      body = <VerticalFrame m={m} kind="story" />;
      break;
    case "whatsapp:status":
      body = <VerticalFrame m={m} kind="status" />;
      break;
    case "facebook:facebook_reels":
    case "instagram:reels":
    case "instagram:profile_reels":
      body = <VerticalFrame m={m} kind="reel" />;
      break;
    case "facebook:facebook_reels_overlay":
      body = (
        <div className="relative overflow-hidden bg-[#111]" style={{ aspectRatio: "9 / 16" }}>
          <div className="absolute inset-0 flex items-center justify-center text-[12px] text-white/40">Creator&apos;s reel</div>
          <div className="absolute inset-x-2 bottom-3 flex items-center gap-2 rounded-lg bg-white p-2 text-[#050505]">
            <div className="size-10 shrink-0 overflow-hidden rounded">
              <Media media={m.media} aspect={1} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-semibold">{m.headline || m.pageName}</p>
              <p className="text-[10px] text-[#65676B]">Sponsored</p>
            </div>
            <CtaButton label={m.cta} />
          </div>
        </div>
      );
      break;
    case "facebook:instream_video":
      body = <InStream m={m} />;
      break;
    case "instagram:stream":
    case "instagram:profile_feed":
    case "instagram:explore":
      body = <InstagramFeed m={m} aspect={feedAspect === 1.91 ? 1 : feedAspect} />;
      break;
    case "instagram:explore_home":
      body = <ExploreGrid m={m} />;
      break;
    case "messenger:messenger_home":
      body = <MessengerInbox m={m} />;
      break;
    case "messenger:sponsored_messages":
      body = <MessengerInbox m={m} sponsored />;
      break;
    case "threads:threads_stream":
      body = <Threads m={m} />;
      break;
    case "audience_network:classic":
      body = <AudienceNetwork m={m} />;
      break;
    case "audience_network:rewarded_video":
      body = <AudienceNetwork m={m} rewarded />;
      break;
    default:
      body = <FacebookFeed m={m} aspect={feedAspect} />;
  }
  return (
    <div className="overflow-hidden rounded-xl border border-[#DADDE1] bg-white shadow-sm" style={{ width, maxWidth: "100%", fontFamily: 'Helvetica, Arial, sans-serif' }} aria-label={`${PLACEMENTS[pos].label} preview`}>
      {body}
      {m.destinationType === "PHONE_CALL" && (
        <p className="flex items-center gap-1.5 border-t border-[#E4E6EB] px-3 py-1.5 text-[11px] text-[#65676B]">
          <Phone className="size-3" /> Tapping the button calls your business
        </p>
      )}
      {(m.destinationType === "INSTANT_FORM" || m.destinationType === "INSTANT_EXPERIENCE") && (
        <p className="flex items-center gap-1.5 border-t border-[#E4E6EB] px-3 py-1.5 text-[11px] text-[#65676B]">
          <ShoppingBag className="size-3" /> Opens {m.destinationType === "INSTANT_FORM" ? "an instant form" : "an Instant Experience"}
        </p>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ preview panel with placement picker

export const PREVIEW_PLACEMENT_GROUPS: { label: string; items: MetaPlacementPosition[] }[] = [
  { label: "Feeds", items: ["facebook:feed", "instagram:stream", "facebook:marketplace", "facebook:video_feeds", "facebook:right_hand_column", "instagram:explore", "instagram:explore_home", "facebook:business_explore", "facebook:profile_feed", "instagram:profile_feed", "threads:threads_stream", "facebook:notification"] },
  { label: "Stories, Status, Reels", items: ["instagram:story", "facebook:story", "instagram:reels", "facebook:facebook_reels", "instagram:profile_reels", "whatsapp:status"] },
  { label: "In-stream ads for videos and reels", items: ["facebook:instream_video", "facebook:facebook_reels_overlay"] },
  { label: "Search results", items: ["facebook:search", "instagram:ig_search"] },
  { label: "Messages", items: ["messenger:messenger_home", "messenger:sponsored_messages"] },
  { label: "Apps and sites", items: ["audience_network:classic", "audience_network:rewarded_video"] },
];

/** Preview column of the edit view: placement picker + preview + per-placement notes. */
export function AdPreviewPanel({ accountId, adId, creative, identity, placements }: { accountId: string; adId?: string; creative?: MetaCreativeSpec; identity?: { pageId: string | null; instagramAccountId: string | null }; placements?: MetaPlacementPosition[] | null }) {
  const allowed = useMemo(() => new Set(placements ?? PREVIEW_PLACEMENT_GROUPS.flatMap((g) => g.items)), [placements]);
  const groups = PREVIEW_PLACEMENT_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => allowed.has(i)) })).filter((g) => g.items.length);
  const [placement, setPlacement] = useState<MetaPlacementPosition>("facebook:feed");
  const current = allowed.has(placement) ? placement : groups[0]?.items[0] ?? "facebook:feed";
  const info = PLACEMENTS[current];
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-bold text-[#1C2B33]">Ad preview</h3>
        <select aria-label="Placement" value={current} onChange={(e) => setPlacement(e.target.value as MetaPlacementPosition)} className="h-8 max-w-[210px] rounded-md border border-[#CBD2D9] bg-white px-2 text-[13px] text-[#1C2B33]">
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.items.map((i) => (
                <option key={i} value={i}>
                  {PLACEMENTS[i].label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      {/* Wraps instead of scrolling so every quick placement stays visible in a narrow column. */}
      <div className="flex flex-wrap gap-1" role="group" aria-label="Quick placements">
        {(["facebook:feed", "instagram:stream", "instagram:story", "instagram:reels", "facebook:right_hand_column", "facebook:search"] as MetaPlacementPosition[])
          .filter((p) => allowed.has(p))
          .map((p) => (
            <button key={p} type="button" aria-pressed={current === p} onClick={() => setPlacement(p)} className={cn("rounded-full border px-2.5 py-1 text-[12px] whitespace-nowrap", current === p ? "border-(--m-blue) bg-(--m-blue-soft) font-semibold text-(--m-sel-ink)" : "border-(--m-rule) bg-(--m-card) text-(--m-ink-2) hover:bg-(--m-hover)")}>
              {PLACEMENTS[p].label.replace("Facebook ", "FB ").replace("Instagram ", "IG ")}
            </button>
          ))}
      </div>
      <div className="flex justify-center rounded-lg bg-[#E9EDF1] p-4">
        <AdPreview accountId={accountId} adId={adId} creative={creative} identity={identity} placement={current} size="md" />
      </div>
      <p className="text-[12px] leading-4 text-[#67788A]">
        Recommended ratio for {info.label}: <span className="font-semibold">{info.aspectRatio}</span>
        {info.videoOnly ? " · Video only" : ""}. Previews are simulated; actual rendering varies by device.
      </p>
    </div>
  );
}
