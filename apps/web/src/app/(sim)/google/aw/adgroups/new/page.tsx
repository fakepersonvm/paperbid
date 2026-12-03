// /google/aw/adgroups/new — New ad group. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { NewAdGroupPage } from "@/components/google/create/entity/forms";

export const metadata: Metadata = { title: "New ad group" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <NewAdGroupPage />
    </Suspense>
  );
}
