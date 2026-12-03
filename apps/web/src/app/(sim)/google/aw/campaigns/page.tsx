// /google/aw/campaigns — Campaigns. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { CampaignsPage } from "@/components/google/manage/pages/campaigns";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Campaigns" };

export default function CampaignsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CampaignsPage />
    </Suspense>
  );
}
