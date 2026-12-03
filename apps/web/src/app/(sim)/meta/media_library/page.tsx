// Media library (images/videos upload, rename, delete, used in). OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { MediaLibraryPage } from "@/components/meta/create/tools/media-library";

export const metadata: Metadata = { title: "Media library | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <MediaLibraryPage />
    </Suspense>
  );
}
