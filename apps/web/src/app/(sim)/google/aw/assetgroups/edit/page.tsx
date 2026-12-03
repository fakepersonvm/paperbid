// /google/aw/assetgroups/edit — Edit asset group. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { AssetGroupPage } from "@/components/google/create/entity/forms";

export const metadata: Metadata = { title: "Edit asset group" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <AssetGroupPage mode="edit" />
    </Suspense>
  );
}
