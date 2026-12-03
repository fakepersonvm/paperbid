// /google/aw/brandlists — Brand lists. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { BrandListsPage } from "@/components/google/create/tools/library";

export const metadata: Metadata = { title: "Brand lists" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <BrandListsPage />
    </Suspense>
  );
}
