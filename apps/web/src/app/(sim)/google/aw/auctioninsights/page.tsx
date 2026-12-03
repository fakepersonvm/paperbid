// /google/aw/auctioninsights — Auction insights. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AuctionInsightsPage } from "@/components/google/manage/pages/auction-insights";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Auction insights" };

export default function AuctionInsightsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AuctionInsightsPage />
    </Suspense>
  );
}
