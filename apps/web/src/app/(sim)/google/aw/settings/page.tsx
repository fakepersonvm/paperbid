// /google/aw/settings — Campaign settings. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { CampaignSettingsPage } from "@/components/google/create/entity/campaign-settings";

export const metadata: Metadata = { title: "Campaign settings" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <CampaignSettingsPage />
    </Suspense>
  );
}
