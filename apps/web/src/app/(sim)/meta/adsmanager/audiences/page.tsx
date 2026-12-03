// Audiences (custom, lookalike, saved). OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AudiencesPage } from "@/components/meta/create/tools/audiences";

export const metadata: Metadata = { title: "Audiences | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <AudiencesPage />
    </Suspense>
  );
}
