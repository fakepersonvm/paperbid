"use client";
// Ad previews for the simulated Google surfaces: Search text ad (mobile / desktop), responsive display,
// Demand Gen (Discover/Gmail/YouTube feed), YouTube in-stream, Shopping product card, app ad.
// Visual approximations with our own styling: no Google logos. OWNER: google ui-create.

import type { ReactNode } from "react";
import { Play, Star } from "lucide-react";
import { cn } from "@/components/ui/cn";
import type { SimImage } from "@/components/google/create/lib/engine";
import { displayUrl } from "@/components/google/create/lib/format";

export function SimImg({ image, className, rounded = true }: { image: SimImage | null | undefined; className?: string; rounded?: boolean }) {
  if (!image) return <div className={cn("flex items-center justify-center bg-[#f0f2f4] text-xs text-[#9aa0a6]", rounded && "rounded", className)}>No image</div>;
  if (image.dataUrl)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image.dataUrl} alt={image.alt} className={cn("object-cover", rounded && "rounded", className)} />;
  return (
    <div className={cn("flex items-center justify-center text-2xl font-semibold", rounded && "rounded", className)} style={{ background: image.placeholder.background, color: image.placeholder.foreground }} aria-label={image.alt}>
      {image.placeholder.glyph}
    </div>
  );
}

export function PreviewFrame({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <figure className={cn("rounded-lg border border-[#d8dbe0] bg-[#f7f8f9] p-3", className)}>
      <figcaption className="mb-2 text-[11px] font-medium uppercase tracking-wide text-[#5b6168]">{label}</figcaption>
      {children}
    </figure>
  );
}

export interface SearchAdPreviewProps {
  headlines: string[];
  descriptions: string[];
  finalUrl: string;
  path1?: string | null;
  path2?: string | null;
  businessName?: string;
  sitelinks?: Array<{ linkText: string; description1?: string | null }>;
  callouts?: string[];
  device?: "mobile" | "desktop";
  logo?: SimImage | null;
}

/** Google Search text ad as it appears in results (Sponsored label, display URL, headlines joined with " | "). */
export function SearchAdPreview({ headlines, descriptions, finalUrl, path1, path2, businessName, sitelinks = [], callouts = [], device = "mobile", logo }: SearchAdPreviewProps) {
  const h = headlines.filter(Boolean);
  const d = descriptions.filter(Boolean);
  const url = finalUrl ? displayUrl(finalUrl, path1, path2) : "www.example.com";
  return (
    <div className={cn("rounded-lg bg-white p-4 font-[Arial,sans-serif] shadow-sm", device === "mobile" ? "max-w-[360px]" : "max-w-[600px]")}>
      <div className="mb-1 flex items-center gap-2">
        {logo ? <SimImg image={logo} className="size-7 rounded-full" /> : <span className="flex size-7 items-center justify-center rounded-full bg-[#f0f2f4] text-xs font-bold text-[#5b6168]">{(businessName || url.replace("www.", "")).charAt(0).toUpperCase()}</span>}
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm text-[#1f2226]">{businessName || url.replace(/^www\./, "").split("/")[0]}</p>
          <p className="truncate text-xs text-[#4d5156]">{url}</p>
        </div>
      </div>
      <p className="mb-1 text-[11px] font-bold text-[#1f2226]">Sponsored</p>
      <p className={cn("leading-snug text-[#1c2f9c]", device === "mobile" ? "text-lg" : "text-xl")}>{h.length ? h.join(" | ") : "Headline 1 | Headline 2 | Headline 3"}</p>
      <p className="mt-1 text-sm leading-snug text-[#4d5156]">{d.length ? d.join(" ") : "Your description will appear here."}</p>
      {callouts.filter(Boolean).length > 0 && <p className="mt-1 text-sm text-[#4d5156]">{callouts.filter(Boolean).slice(0, 4).join(" · ")}</p>}
      {sitelinks.filter((s) => s.linkText).length > 0 &&
        (device === "mobile" ? (
          <div className="mt-2 flex gap-2 overflow-x-auto">
            {sitelinks.filter((s) => s.linkText).slice(0, 4).map((s, i) => (
              <span key={i} className="whitespace-nowrap rounded-full border border-[#d8dbe0] px-3 py-1 text-sm text-[#1c2f9c]">
                {s.linkText}
              </span>
            ))}
          </div>
        ) : (
          <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1">
            {sitelinks.filter((s) => s.linkText).slice(0, 4).map((s, i) => (
              <div key={i}>
                <p className="text-base text-[#1c2f9c]">{s.linkText}</p>
                {s.description1 && <p className="text-xs text-[#4d5156]">{s.description1}</p>}
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}

export function DisplayAdPreview({ headline, longHeadline, description, businessName, image, logo, cta, variant = "landscape" }: { headline: string; longHeadline?: string; description: string; businessName: string; image: SimImage | null; logo?: SimImage | null; cta?: string; variant?: "landscape" | "square" | "native" }) {
  const ctaText = !cta || cta === "Automated" ? "Open" : cta;
  if (variant === "square")
    return (
      <div className="w-[250px] overflow-hidden rounded bg-white font-[Arial,sans-serif] shadow-sm">
        <SimImg image={image} rounded={false} className="h-[150px] w-full" />
        <div className="space-y-1 p-3">
          <p className="text-sm font-bold leading-snug text-[#1f2226]">{headline || "Your headline"}</p>
          <p className="line-clamp-2 text-xs text-[#5b6168]">{description || "Your description"}</p>
          <div className="flex items-center justify-between pt-1">
            <span className="flex items-center gap-1 text-[11px] text-[#5b6168]">
              {logo && <SimImg image={logo} className="size-4" />}
              {businessName || "Business"}
            </span>
            <span className="rounded-full bg-(--g-primary-fixed) px-3 py-1 text-xs font-medium text-white">{ctaText}</span>
          </div>
        </div>
      </div>
    );
  if (variant === "native")
    return (
      <div className="flex w-[320px] gap-3 rounded bg-white p-3 font-[Arial,sans-serif] shadow-sm">
        <SimImg image={image} className="size-20 shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-medium leading-snug text-[#1f2226]">{longHeadline || headline || "Your long headline"}</p>
          <p className="mt-0.5 text-[11px] text-[#5b6168]">Ad · {businessName || "Business"}</p>
        </div>
      </div>
    );
  return (
    <div className="w-[320px] overflow-hidden rounded bg-white font-[Arial,sans-serif] shadow-sm">
      <SimImg image={image} rounded={false} className="h-[167px] w-full" />
      <div className="flex items-center gap-3 p-3">
        {logo && <SimImg image={logo} className="size-9 shrink-0 rounded-full" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-[#1f2226]">{longHeadline || headline || "Your long headline"}</p>
          <p className="truncate text-xs text-[#5b6168]">{businessName || "Business"}</p>
        </div>
        <span className="shrink-0 rounded-full bg-(--g-primary-fixed) px-3 py-1 text-xs font-medium text-white">{ctaText}</span>
      </div>
    </div>
  );
}

export function FeedAdPreview({ surface, headline, description, businessName, image, logo, cta }: { surface: "Discover" | "Gmail" | "YouTube"; headline: string; description: string; businessName: string; image: SimImage | null; logo?: SimImage | null; cta?: string }) {
  if (surface === "Gmail")
    return (
      <div className="w-[320px] rounded bg-white p-3 font-[Arial,sans-serif] shadow-sm">
        <div className="flex items-start gap-3">
          {logo ? <SimImg image={logo} className="size-9 shrink-0 rounded-full" /> : <span className="size-9 shrink-0 rounded-full bg-[#f0f2f4]" />}
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-bold text-[#1f2226]">
              <span className="rounded bg-[#f0f2f4] px-1 text-[10px] font-bold text-[#1f2226]">Ad</span>
              {businessName || "Business"}
            </p>
            <p className="truncate text-sm text-[#1f2226]">{headline || "Your headline"}</p>
            <p className="truncate text-xs text-[#5b6168]">{description || "Your description"}</p>
          </div>
          <Star className="size-4 text-[#9aa0a6]" aria-hidden="true" />
        </div>
      </div>
    );
  return (
    <div className="w-[320px] overflow-hidden rounded-xl bg-white font-[Arial,sans-serif] shadow-sm">
      <div className="relative">
        <SimImg image={image} rounded={false} className="h-[180px] w-full" />
        {surface === "YouTube" && <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1 text-[10px] text-white">Ad</span>}
      </div>
      <div className="flex gap-3 p-3">
        {logo ? <SimImg image={logo} className="size-9 shrink-0 rounded-full" /> : <span className="size-9 shrink-0 rounded-full bg-[#f0f2f4]" />}
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-medium leading-snug text-[#1f2226]">{headline || "Your headline"}</p>
          <p className="mt-0.5 text-xs text-[#5b6168]">
            <span className="font-bold text-[#1f2226]">Sponsored</span> · {businessName || "Business"}
          </p>
        </div>
      </div>
      {cta && cta !== "Automated" && <div className="mx-3 mb-3 rounded-full bg-[#eceefb] py-1.5 text-center text-sm font-medium text-[#323e9e]">{cta}</div>}
    </div>
  );
}

export function YouTubeInStreamPreview({ title, headline, cta, businessName, skippable = true, durationSeconds }: { title: string; headline?: string; cta?: string; businessName: string; skippable?: boolean; durationSeconds?: number }) {
  return (
    <div className="w-[360px] overflow-hidden rounded-lg bg-black font-[Arial,sans-serif] text-white shadow-sm">
      <div className="relative flex h-[200px] items-center justify-center bg-gradient-to-br from-[#3a3e44] to-[#1f2226]">
        <Play className="size-12 opacity-80" aria-hidden="true" />
        <span className="absolute left-2 top-2 max-w-[70%] truncate text-xs opacity-90">{title || "Your video"}</span>
        <span className="absolute bottom-10 left-2 rounded bg-[#e2a310] px-1 text-[10px] font-bold text-black">Sponsored</span>
        {skippable ? <span className="absolute bottom-10 right-0 bg-black/70 px-3 py-1.5 text-xs">Skip Ad ▸</span> : <span className="absolute bottom-10 right-2 text-xs opacity-80">Ad · {durationSeconds ?? 15}s</span>}
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
          <div className="h-1 w-1/4 bg-[#e2a310]" />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 bg-[#1f2226] px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm">{headline || title || "Headline"}</p>
          <p className="truncate text-[11px] text-white/60">{businessName}</p>
        </div>
        <span className="shrink-0 rounded-full bg-[#3ea6ff] px-3 py-1 text-xs font-medium text-black">{!cta || cta === "Automated" ? "Learn more" : cta}</span>
      </div>
    </div>
  );
}

export function ShoppingAdPreview({ title, price, salePrice, merchant, image }: { title: string; price: number; salePrice?: number | null; merchant: string; image?: SimImage | null }) {
  return (
    <div className="w-[170px] rounded-lg bg-white p-2 font-[Arial,sans-serif] shadow-sm">
      <SimImg image={image} className="mb-2 h-[130px] w-full" />
      <p className="line-clamp-2 text-sm text-[#1f2226]">{title}</p>
      <p className="mt-1 text-sm font-bold text-[#1f2226]">
        ${(salePrice ?? price).toFixed(2)}
        {salePrice != null && salePrice < price && <span className="ml-1 text-xs font-normal text-[#5b6168] line-through">${price.toFixed(2)}</span>}
      </p>
      <p className="text-xs text-[#5b6168]">{merchant}</p>
      <p className="mt-0.5 text-[10px] font-bold text-[#5b6168]">Sponsored</p>
    </div>
  );
}

export function AppAdPreview({ appName, headline, description, store }: { appName: string; headline: string; description: string; store: "GOOGLE_PLAY" | "APPLE_APP_STORE" }) {
  return (
    <div className="w-[320px] rounded-lg bg-white p-3 font-[Arial,sans-serif] shadow-sm">
      <div className="flex items-center gap-3">
        <span className="flex size-12 items-center justify-center rounded-xl bg-[#eceefb] text-lg font-bold text-(--g-primary-fixed)">{(appName || "A").charAt(0)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-[#1f2226]">{headline || appName || "Your app"}</p>
          <p className="truncate text-xs text-[#5b6168]">
            Ad · {appName || "App"} · {store === "GOOGLE_PLAY" ? "Android" : "iOS"}
          </p>
          <p className="text-xs text-[#5b6168]">4.6 ★ · Free</p>
        </div>
        <span className="rounded-full bg-(--g-primary-fixed) px-3 py-1.5 text-xs font-medium text-white">Install</span>
      </div>
      <p className="mt-2 line-clamp-2 text-xs text-[#3a3e44]">{description || "Your description"}</p>
    </div>
  );
}
