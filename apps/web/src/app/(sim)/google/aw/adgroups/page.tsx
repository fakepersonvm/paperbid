// /google/aw/adgroups — Ad groups. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AdGroupsPage } from "@/components/google/manage/pages/ad-groups";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Ad groups" };

export default function AdGroupsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdGroupsPage />
    </Suspense>
  );
}
