// /google/aw/assets — Assets. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AssetsPage } from "@/components/google/manage/pages/assets";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Assets" };

export default function AssetsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AssetsPage />
    </Suspense>
  );
}
