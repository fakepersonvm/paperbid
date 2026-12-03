// Social and search metadata shared by the public pages. Next replaces a parent's openGraph and twitter
// objects wholesale when a child sets them, so every page that sets its own title goes through share() to
// keep the card image, site name and card type.
import type { Metadata } from "next";

export const SITE_NAME = "Paperbid";
export const HOME_TITLE = "Paperbid: paper trading for paid media";
/** Search snippet (about 155 characters). */
export const HOME_DESCRIPTION =
  "A free, open-source simulator for Meta Ads and Google Ads. Launch campaigns with paper money, fast-forward time and see what breaks before real budgets do.";
/** Link-preview line: shorter than the search snippet and worded differently, so cards don't echo the title. */
export const HOME_SHARE = "Launch campaigns with paper money, fast-forward a week in seconds, and live through the learning phase, ad rejections and outages. No sign-up.";
export const SHARE_IMAGE = {
  url: "/og.png",
  width: 1200,
  height: 630,
  alt: "Paperbid: paper trading for Meta Ads and Google Ads. Free and open-source. A screenshot of the simulated Meta Ads campaigns view.",
};

export function share({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  return {
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", url: path, title, description, images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE] },
  };
}
