// Instant forms library. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { InstantFormsPage } from "@/components/meta/create/tools/instant-forms";

export const metadata: Metadata = { title: "Instant forms | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <InstantFormsPage />
    </Suspense>
  );
}
