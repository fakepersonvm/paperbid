// /google/aw/ads/edit — Edit ad. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { AdPage } from "@/components/google/create/entity/forms";

export const metadata: Metadata = { title: "Edit ad" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <AdPage mode="edit" />
    </Suspense>
  );
}
