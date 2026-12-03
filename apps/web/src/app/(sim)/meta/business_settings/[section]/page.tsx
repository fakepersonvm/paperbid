// Business settings sections. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { BusinessSettingsRoute } from "@/components/meta/create/tools/business-settings";

export const metadata: Metadata = { title: "Business settings | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <BusinessSettingsRoute />
    </Suspense>
  );
}
