// Automated rules (list + create/edit dialog + history). OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { RulesPage } from "@/components/meta/create/tools/rules";

export const metadata: Metadata = { title: "Automated rules | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <RulesPage />
    </Suspense>
  );
}
