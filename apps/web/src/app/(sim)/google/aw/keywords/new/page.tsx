// /google/aw/keywords/new — Add keywords. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { AddKeywordsPage } from "@/components/google/create/entity/forms";

export const metadata: Metadata = { title: "Add keywords" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <AddKeywordsPage />
    </Suspense>
  );
}
