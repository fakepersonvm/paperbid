// Experiments list. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ExperimentsPage } from "@/components/meta/create/tools/experiments";

export const metadata: Metadata = { title: "Experiments | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <ExperimentsPage />
    </Suspense>
  );
}
