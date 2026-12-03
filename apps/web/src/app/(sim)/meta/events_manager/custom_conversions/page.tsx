// Custom conversions. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { CustomConversionsPage } from "@/components/meta/create/tools/events-manager";

export const metadata: Metadata = { title: "Custom conversions | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <CustomConversionsPage />
    </Suspense>
  );
}
