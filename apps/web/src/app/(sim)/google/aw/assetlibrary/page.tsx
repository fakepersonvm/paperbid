// /google/aw/assetlibrary — Asset library. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { AssetLibraryPage } from "@/components/google/create/tools/library";

export const metadata: Metadata = { title: "Asset library" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <AssetLibraryPage />
    </Suspense>
  );
}
