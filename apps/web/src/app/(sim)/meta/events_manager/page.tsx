// Events Manager: data sources list. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { EventsManagerPage } from "@/components/meta/create/tools/events-manager";

export const metadata: Metadata = { title: "Events Manager | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <EventsManagerPage />
    </Suspense>
  );
}
