// /learn: guided scenario library. OWNER: scenarios team.
import type { Metadata } from "next";
import { Suspense } from "react";
import { LearnLibrary } from "@/components/learn/library";

export const metadata: Metadata = { title: "Learn: guided scenarios" };

export default function LearnPage() {
  return (
    <Suspense fallback={<div className="ps-surface flex-1" aria-busy="true" />}>
      <LearnLibrary />
    </Suspense>
  );
}
