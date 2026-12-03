// /google/aw/changehistory — Change history. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ChangeHistoryPage } from "@/components/google/manage/pages/change-history";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Change history" };

export default function ChangeHistoryRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ChangeHistoryPage />
    </Suspense>
  );
}
