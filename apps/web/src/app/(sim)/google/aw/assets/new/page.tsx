// /google/aw/assets/new — New asset. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { NewAssetPage } from "@/components/google/create/entity/forms";

export const metadata: Metadata = { title: "New asset" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <NewAssetPage />
    </Suspense>
  );
}
