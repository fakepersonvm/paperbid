// /google/merchant/products — All products. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { ProductsPage } from "@/components/google/merchant/pages";

export const metadata: Metadata = { title: "All products" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <ProductsPage />
    </Suspense>
  );
}
