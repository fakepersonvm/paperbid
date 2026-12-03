// /google/aw/assetgroups/new — New asset group. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { AssetGroupPage } from "@/components/google/create/entity/forms";

export const metadata: Metadata = { title: "New asset group" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <AssetGroupPage mode="new" />
    </Suspense>
  );
}
