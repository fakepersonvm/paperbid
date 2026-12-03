// /google/aw/billing/documents — Documents. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { DocumentsPage } from "@/components/google/create/admin/billing";

export const metadata: Metadata = { title: "Documents" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <DocumentsPage />
    </Suspense>
  );
}
