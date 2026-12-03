// /google/aw/sharedbudgets — Shared budgets. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { SharedBudgetsPage } from "@/components/google/create/tools/library";

export const metadata: Metadata = { title: "Shared budgets" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <SharedBudgetsPage />
    </Suspense>
  );
}
