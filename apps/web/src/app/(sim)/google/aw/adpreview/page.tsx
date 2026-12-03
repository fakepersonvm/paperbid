// /google/aw/adpreview — Ad Preview and Diagnosis. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AdPreviewPage } from "@/components/google/manage/pages/ad-preview";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Ad Preview and Diagnosis" };

export default function AdPreviewRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdPreviewPage />
    </Suspense>
  );
}
