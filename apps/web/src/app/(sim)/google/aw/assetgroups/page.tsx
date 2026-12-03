// /google/aw/assetgroups — Asset groups. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AssetGroupsPage } from "@/components/google/manage/pages/asset-groups";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Asset groups" };

export default function AssetGroupsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AssetGroupsPage />
    </Suspense>
  );
}
