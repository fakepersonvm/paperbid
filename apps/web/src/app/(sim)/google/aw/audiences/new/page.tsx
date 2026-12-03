// /google/aw/audiences/new — New audience. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { AudienceManagerPage } from "@/components/google/create/tools/audiences";

export const metadata: Metadata = { title: "New audience" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <AudienceManagerPage initialTab="audiences" />
    </Suspense>
  );
}
