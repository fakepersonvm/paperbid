// /google/aw/ads — Ads. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AdsPage } from "@/components/google/manage/pages/ads";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Ads" };

export default function AdsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdsPage />
    </Suspense>
  );
}
