// /google/merchant/products/detail — Product details. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { ProductDetailPage } from "@/components/google/merchant/pages";

export const metadata: Metadata = { title: "Product details" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <ProductDetailPage />
    </Suspense>
  );
}
