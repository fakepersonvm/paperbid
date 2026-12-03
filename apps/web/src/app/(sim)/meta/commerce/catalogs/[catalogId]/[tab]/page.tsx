// Catalog tabs: items, sets, data_sources, events, issues, settings. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { CatalogRoute } from "@/components/meta/create/tools/commerce";

export const metadata: Metadata = { title: "Catalog | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <CatalogRoute />
    </Suspense>
  );
}
