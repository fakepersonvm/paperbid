// /google/merchant/products/needs-attention — Needs attention. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { NeedsAttentionPage } from "@/components/google/merchant/pages";

export const metadata: Metadata = { title: "Needs attention" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <NeedsAttentionPage />
    </Suspense>
  );
}
