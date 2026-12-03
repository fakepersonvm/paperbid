// /meta/billing_hub -> Payment activity (keeps ?act=). OWNER: meta ui-create.
import { redirect } from "next/navigation";

export default async function BillingHubIndex({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const act = typeof sp.act === "string" ? `?act=${encodeURIComponent(sp.act)}` : "";
  redirect(`/meta/billing_hub/payment_activity${act}`);
}
