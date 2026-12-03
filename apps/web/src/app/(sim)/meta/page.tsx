// /meta -> Ads Manager campaigns (keeps ?act=). OWNER: meta ui-manage.
import { redirect } from "next/navigation";

export default async function MetaIndex({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const act = typeof sp.act === "string" ? `?act=${encodeURIComponent(sp.act)}` : "";
  redirect(`/meta/adsmanager/manage/campaigns${act}`);
}
