// /learn: guided scenario library. OWNER: scenarios team.
import type { Metadata } from "next";
import { Suspense } from "react";
import { LearnLibrary } from "@/components/learn/library";
import { share } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Learn: guided scenarios",
  // The scenario library is public reading, unlike the per-browser simulator screens around it.
  robots: { index: true, follow: true },
  ...share({
    title: "16 graded scenarios for Meta Ads and Google Ads | Paperbid",
    description: "Fix a CPA spike, rescue a campaign stuck in Learning limited, pace a Black Friday budget. Each scenario gives you a brief, a paper budget and a grade.",
    path: "/learn",
  }),
};

export default function LearnPage() {
  return (
    <Suspense fallback={<div className="ps-surface flex-1" aria-busy="true" />}>
      <LearnLibrary />
    </Suspense>
  );
}
