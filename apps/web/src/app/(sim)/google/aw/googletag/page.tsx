// /google/aw/googletag — Google tag. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { GoogleTagPage } from "@/components/google/create/goals/conversions";

export const metadata: Metadata = { title: "Google tag" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <GoogleTagPage />
    </Suspense>
  );
}
