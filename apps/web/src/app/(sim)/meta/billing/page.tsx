// /meta/billing (shell deep links for billing notifications) -> Billing & payments. OWNER: meta ui-manage.
import { redirect } from "next/navigation";

export default async function MetaBillingRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const act = typeof sp.act === "string" ? `?act=${encodeURIComponent(sp.act)}` : "";
  redirect(`/meta/billing_hub/payment_activity${act}`);
}
