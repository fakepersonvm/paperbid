// /meta/commerce/catalogs/<id> -> Items tab (keeps ?act=). OWNER: meta ui-create.
import { redirect } from "next/navigation";

export default async function CatalogIndex({ params, searchParams }: { params: Promise<{ catalogId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ catalogId }, sp] = await Promise.all([params, searchParams]);
  const act = typeof sp.act === "string" ? `?act=${encodeURIComponent(sp.act)}` : "";
  redirect(`/meta/commerce/catalogs/${encodeURIComponent(catalogId)}/items${act}`);
}
