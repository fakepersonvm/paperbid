// Dataset tabs: overview, test_events, diagnostics, history, settings. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { DatasetRoute } from "@/components/meta/create/tools/events-manager";

export const metadata: Metadata = { title: "Dataset | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <DatasetRoute />
    </Suspense>
  );
}
