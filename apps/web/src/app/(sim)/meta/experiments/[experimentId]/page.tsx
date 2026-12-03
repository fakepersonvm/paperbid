// Experiment detail and results. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ExperimentRoute } from "@/components/meta/create/tools/experiments";

export const metadata: Metadata = { title: "Test results | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <ExperimentRoute />
    </Suspense>
  );
}
