// /meta/business_settings -> Business info (keeps ?act=). OWNER: meta ui-create.
import { redirect } from "next/navigation";

export default async function BusinessSettingsIndex({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const act = typeof sp.act === "string" ? `?act=${encodeURIComponent(sp.act)}` : "";
  redirect(`/meta/business_settings/info${act}`);
}
