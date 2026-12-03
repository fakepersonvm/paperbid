// Commerce Manager: catalogs. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { CommercePage } from "@/components/meta/create/tools/commerce";

export const metadata: Metadata = { title: "Commerce Manager | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <CommercePage />
    </Suspense>
  );
}
