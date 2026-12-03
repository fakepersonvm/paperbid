// /google/aw/keywords/negative — Negative search keywords. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { NegativeKeywordsPage } from "@/components/google/manage/pages/negative-keywords";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Negative search keywords" };

export default function NegativeKeywordsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NegativeKeywordsPage />
    </Suspense>
  );
}
