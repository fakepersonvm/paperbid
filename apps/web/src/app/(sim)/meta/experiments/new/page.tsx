// Create an A/B test or lift test. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { NewExperimentPage } from "@/components/meta/create/tools/experiments";

export const metadata: Metadata = { title: "Create a test | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <NewExperimentPage />
    </Suspense>
  );
}
