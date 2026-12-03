// Connect data flow (pixel / CAPI / partner / offline). OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ConnectDataPage } from "@/components/meta/create/tools/events-manager";

export const metadata: Metadata = { title: "Connect data | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <ConnectDataPage />
    </Suspense>
  );
}
