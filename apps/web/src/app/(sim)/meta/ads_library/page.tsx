// Ad Library (public search UI). OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AdsLibraryPage } from "@/components/meta/create/tools/ads-library";

export const metadata: Metadata = { title: "Ad Library | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <AdsLibraryPage />
    </Suspense>
  );
}
