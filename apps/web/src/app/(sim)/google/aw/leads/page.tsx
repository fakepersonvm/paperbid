// /google/aw/leads: Local Services Leads inbox. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { LeadsPage } from "@/components/google/create/tools/leads";

export const metadata: Metadata = { title: "Leads" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <LeadsPage />
    </Suspense>
  );
}
