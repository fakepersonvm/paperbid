// /google/aw/keywords — Search keywords. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { KeywordsPage } from "@/components/google/manage/pages/keywords";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Search keywords" };

export default function KeywordsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <KeywordsPage />
    </Suspense>
  );
}
