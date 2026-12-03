// /meta/events_manager/datasets/<id> -> Overview tab (keeps ?act=). OWNER: meta ui-create.
import { redirect } from "next/navigation";

export default async function DatasetIndex({ params, searchParams }: { params: Promise<{ datasetId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ datasetId }, sp] = await Promise.all([params, searchParams]);
  const act = typeof sp.act === "string" ? `?act=${encodeURIComponent(sp.act)}` : "";
  redirect(`/meta/events_manager/datasets/${encodeURIComponent(datasetId)}/overview${act}`);
}
