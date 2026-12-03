// Leads Center. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { LeadsCenterPage } from "@/components/meta/create/tools/instant-forms";

export const metadata: Metadata = { title: "Leads Center | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <LeadsCenterPage />
    </Suspense>
  );
}
