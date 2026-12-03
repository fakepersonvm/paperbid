// /google/aw/campaigns/new — New campaign. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { CampaignWizard } from "@/components/google/create/wizard/campaign-wizard";

export const metadata: Metadata = { title: "New campaign" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <CampaignWizard />
    </Suspense>
  );
}
