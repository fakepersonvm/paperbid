// /google/aw/searchterms — Search terms. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { SearchTermsPage } from "@/components/google/manage/pages/search-terms";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Search terms" };

export default function SearchTermsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SearchTermsPage />
    </Suspense>
  );
}
