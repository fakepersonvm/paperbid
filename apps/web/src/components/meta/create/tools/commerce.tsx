"use client";
// OWNER: meta ui-create. Commerce Manager: catalogs (online products and other verticals), items with
// the required fields (id, title, description, availability, condition, price, link, image_link,
// brand), product sets defined by filters, data sources (manual, scheduled data feed, partner),
// connected datasets (events / content_ids matching), issues, settings.
// Sources (verified 2026-11): spec/tools.ts; https://www.facebook.com/business/help/120325381656392

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Package, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { useMetaAccountData, useMetaRun, safeQuery, metaHref } from "@/lib/meta/create/hooks";
import { fmtDate, fmtDateTime, isValidUrl, money } from "@/lib/meta/create/format";
import {
  CATALOG_LIMITS,
  CATALOG_VERTICALS,
  CATALOG_VERTICAL_LABELS,
  PRODUCT_AVAILABILITY,
  PRODUCT_CONDITION,
  PRODUCT_SET_FILTER_FIELDS,
  PRODUCT_SET_FILTER_OPERATORS,
  type MetaCatalog,
  type MetaCatalogVertical,
  type MetaProduct,
  type MetaProductSetFilter,
} from "@/lib/meta/create/engine";
import type { SimState } from "@paperbid/engine";
import { AccountGate, Card, LinkTabs, MetaToolPage } from "../ui/page-shell";
import { KV, MBadge, MBanner, MButton, MCheckbox, MDialog, MEmpty, MField, MInput, MNumberInput, MSelect, MTextInput, TABLE } from "../ui/primitives";

export function CommercePage() {
  return (
    <MetaToolPage tool="Commerce Manager" title="Catalogs" subtitle="A catalog holds the items you want to advertise. Use it for Advantage+ catalog ads, collection ads and shopping on Facebook and Instagram.">
      <AccountGate>{(accountId) => <CatalogList accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

function CatalogList({ accountId }: { accountId: string }) {
  const state = useSimState();
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(`${data?.brand?.name ?? "My"} catalog`);
  const [vertical, setVertical] = useState<MetaCatalogVertical>("commerce");
  const catalogs = Object.values(state?.meta.catalogs ?? {}).filter((c) => c.businessId === data?.business?.id);
  return (
    <div className="space-y-4">
      <MButton variant="success" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
        Create catalog
      </MButton>
      {catalogs.length === 0 ? (
        <Card>
          <MEmpty icon={<ShoppingBag className="size-6" />} title="Create a catalog" body="Add your products to a catalog, then promote them with Advantage+ catalog ads that show people the items they're most likely to buy." />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {catalogs.map((c) => {
            const items = Object.values(state?.meta.products ?? {}).filter((p) => p.catalogId === c.id);
            return (
              <Link key={c.id} href={metaHref(accountId, `/meta/commerce/catalogs/${c.id}/items`)} className="block rounded-lg border border-(--m-rule) bg-(--m-card) p-4 hover:border-(--m-blue)">
                <p className="text-[15px] font-bold">{c.name}</p>
                <p className="text-[12px] text-(--m-ink-3)">
                  {CATALOG_VERTICAL_LABELS[c.vertical]} · Catalog ID {c.id}
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2 text-[12px]">
                  <div>
                    <p className="text-(--m-ink-3)">Items</p>
                    <p className="font-semibold">{items.length}</p>
                  </div>
                  <div>
                    <p className="text-(--m-ink-3)">Data sources</p>
                    <p className="font-semibold">{c.feeds.length}</p>
                  </div>
                  <div>
                    <p className="text-(--m-ink-3)">Datasets</p>
                    <p className="font-semibold">{c.datasetIds.length}</p>
                  </div>
                </div>
                {items.some((p) => p.reviewStatus === "rejected") && <p className="mt-2 text-[12px] font-semibold text-(--m-yellow)">{items.filter((p) => p.reviewStatus === "rejected").length} items rejected</p>}
              </Link>
            );
          })}
        </div>
      )}
      <MDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Create a catalog"
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setOpen(false)}>Cancel</MButton>
            <MButton
              variant="primary"
              disabled={!name.trim() || !data?.business}
              onClick={async () => {
                const r = await run({ type: "meta.catalog.create", payload: { businessId: data!.business!.id, name: name.trim(), vertical, accountIds: [accountId] } }, { success: "Catalog created" });
                if (r.ok) setOpen(false);
              }}
            >
              Create
            </MButton>
          </>
        }
      >
        <div className="space-y-3">
          <MField label="Catalog type">
            <MSelect value={vertical} onChange={(e) => setVertical(e.target.value as MetaCatalogVertical)} options={CATALOG_VERTICALS.map((v) => ({ value: v, label: CATALOG_VERTICAL_LABELS[v] }))} />
          </MField>
          <MField label="Catalog name">
            <MTextInput value={name} debounceMs={0} onCommit={setName} />
          </MField>
          <p className="text-[12px] text-(--m-ink-3)">The catalog belongs to {data?.business?.name ?? "your business portfolio"} and is connected to this ad account.</p>
        </div>
      </MDialog>
    </div>
  );
}

const CAT_TABS = [
  { id: "items", label: "Items" },
  { id: "sets", label: "Sets" },
  { id: "data_sources", label: "Data sources" },
  { id: "events", label: "Events" },
  { id: "issues", label: "Issues" },
  { id: "settings", label: "Settings" },
] as const;

export function CatalogRoute() {
  const p = useParams<{ catalogId: string; tab: string }>();
  return <CatalogPage catalogId={p.catalogId} tab={p.tab} />;
}

export function CatalogPage({ catalogId, tab }: { catalogId: string; tab: string }) {
  const state = useSimState();
  const c = state?.meta.catalogs[catalogId];
  return (
    <MetaToolPage tool="Commerce Manager" title={c?.name ?? "Catalog"} subtitle={c ? `${CATALOG_VERTICAL_LABELS[c.vertical]} · Catalog ID ${c.id}` : undefined}>
      <AccountGate>
        {(accountId) =>
          !c ? (
            <Card>
              <MEmpty title="Catalog not found" action={<Link className="text-(--m-blue) hover:underline" href={metaHref(accountId, "/meta/commerce")}>Back to catalogs</Link>} />
            </Card>
          ) : (
            <div className="space-y-4">
              <LinkTabs value={tab} tabs={CAT_TABS.map((t) => ({ ...t, href: metaHref(accountId, `/meta/commerce/catalogs/${c.id}/${t.id}`) }))} />
              {tab === "items" && <Items catalog={c} />}
              {tab === "sets" && <Sets catalog={c} />}
              {tab === "data_sources" && <Feeds catalog={c} />}
              {tab === "events" && <CatalogEvents catalog={c} accountId={accountId} />}
              {tab === "issues" && <Issues catalog={c} />}
              {tab === "settings" && <CatalogSettings catalog={c} />}
            </div>
          )
        }
      </AccountGate>
    </MetaToolPage>
  );
}

const reviewBadge = (p: MetaProduct) => (p.reviewStatus === "approved" ? <MBadge tone="green">Approved</MBadge> : p.reviewStatus === "rejected" ? <MBadge tone="red">Rejected</MBadge> : <MBadge tone="blue">In review</MBadge>);

function emptyItem(brand: string): Partial<MetaProduct> {
  return { retailerId: "", title: "", description: "", availability: "in stock", condition: "new", price: 0, link: "https://", imageSrc: "", brand };
}

function Items({ catalog: c }: { catalog: MetaCatalog }) {
  const state = useSimState();
  const run = useMetaRun();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [item, setItem] = useState<Partial<MetaProduct>>(() => emptyItem(state?.meta.businesses[c.businessId]?.name ?? ""));
  const [count, setCount] = useState<number | null>(12);
  const [error, setError] = useState<string | null>(null);
  const products = Object.values(state?.meta.products ?? {}).filter((p) => p.catalogId === c.id && (p.title.toLowerCase().includes(q.toLowerCase()) || p.retailerId.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <MButton variant="primary" icon={<Plus className="size-4" />} onClick={() => setAddOpen(true)}>
          Add items
        </MButton>
        {sel.length > 0 && (
          <MButton variant="outline" icon={<Trash2 className="size-4" />} onClick={async () => { const r = await run({ type: "meta.catalog.deleteProducts", payload: { productIds: sel } }, { success: `${sel.length} items deleted` }); if (r.ok) setSel([]); }}>
            Delete {sel.length}
          </MButton>
        )}
        <MInput className="ml-auto w-64" placeholder="Search by title or content ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
      </div>
      <Card>
        {products.length === 0 ? (
          <MEmpty icon={<Package className="size-6" />} title="No items yet" body="Add items manually, from a data feed, or generate them from this business's product list." action={<MButton variant="primary" onClick={() => setAddOpen(true)}>Add items</MButton>} />
        ) : (
          <div className={TABLE.wrap + " rounded-none border-0"}>
            <table className={TABLE.table}>
              <thead>
                <tr>
                  <th className={TABLE.th}>
                    <input type="checkbox" aria-label="Select all" className="accent-(--m-blue)" checked={sel.length === products.length} onChange={(e) => setSel(e.target.checked ? products.map((p) => p.id) : [])} />
                  </th>
                  {["Item", "Content ID", "Price", "Availability", "Condition", "Review", "Updated"].map((h) => (
                    <th key={h} className={TABLE.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className={TABLE.tr}>
                    <td className={TABLE.td}>
                      <input type="checkbox" aria-label={`Select ${p.title}`} className="accent-(--m-blue)" checked={sel.includes(p.id)} onChange={(e) => setSel(e.target.checked ? [...sel, p.id] : sel.filter((x) => x !== p.id))} />
                    </td>
                    <td className={TABLE.td}>
                      <div className="flex items-center gap-2.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {p.imageSrc ? <img src={p.imageSrc} alt="" className="size-10 rounded object-cover" /> : <span className="size-10 rounded bg-(--m-card-2)" />}
                        <div className="min-w-0">
                          <p className="max-w-64 truncate font-semibold">{p.title}</p>
                          <p className="max-w-64 truncate text-[11px] text-(--m-ink-3)">{p.brand}{p.productType ? ` · ${p.productType}` : ""}</p>
                        </div>
                      </div>
                    </td>
                    <td className={TABLE.td + " font-mono text-[12px]"}>{p.retailerId}</td>
                    <td className={TABLE.td}>
                      {p.salePrice !== null ? (
                        <>
                          <span className="font-semibold">{money(p.salePrice)}</span> <span className="text-[11px] text-(--m-ink-3) line-through">{money(p.price)}</span>
                        </>
                      ) : (
                        money(p.price)
                      )}
                    </td>
                    <td className={TABLE.td}>
                      <MSelect className="w-36" value={p.availability} onChange={(e) => void run({ type: "meta.catalog.updateProduct", payload: { productId: p.id, changes: { availability: e.target.value } } }, { success: "Item updated" })} options={PRODUCT_AVAILABILITY.map((a) => ({ value: a, label: a }))} />
                    </td>
                    <td className={TABLE.td + " capitalize"}>{p.condition}</td>
                    <td className={TABLE.td}>
                      {reviewBadge(p)}
                      {p.rejectionReason && <p className="mt-0.5 max-w-48 text-[11px] text-(--m-red)">{p.rejectionReason}</p>}
                    </td>
                    <td className={TABLE.td}>{fmtDate(p.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[12px] text-(--m-ink-3)">
        {products.length} items. The simulator keeps up to {CATALOG_LIMITS.productsPerCatalogSim} items per catalog.
      </p>
      <MDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add items"
        width="max-w-2xl"
        footer={<MButton onClick={() => setAddOpen(false)}>Close</MButton>}
      >
        <div className="space-y-5">
          {error && <MBanner tone="error">{error}</MBanner>}
          <div className="rounded-md border border-(--m-rule) p-3">
            <p className="text-[13px] font-bold">Add from this business&apos;s product list</p>
            <p className="text-[12px] text-(--m-ink-3)">Generates realistic catalog items from the business&apos;s products, with prices, availability and images (like a feed import).</p>
            <div className="mt-2 flex items-center gap-2">
              <MNumberInput className="w-24" value={count} min={1} max={CATALOG_LIMITS.productsPerCatalogSim} onCommit={setCount} />
              <MButton variant="primary" onClick={async () => { setError(null); const r = await run({ type: "meta.catalog.addProducts", payload: { catalogId: c.id, generateFromBrand: { count: Math.round(count ?? 12) } } }, { quiet: true, success: "Items added" }); if (r.ok) setAddOpen(false); else setError(r.error?.message ?? "Couldn't add items."); }}>
                Add items
              </MButton>
            </div>
          </div>
          <div className="space-y-3 rounded-md border border-(--m-rule) p-3">
            <p className="text-[13px] font-bold">Add manually</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <MField label="Content ID (id)">
                <MInput value={item.retailerId ?? ""} onChange={(e) => setItem({ ...item, retailerId: e.target.value })} placeholder="SKU-1001" />
              </MField>
              <MField label="Title">
                <MInput value={item.title ?? ""} maxLength={200} onChange={(e) => setItem({ ...item, title: e.target.value })} />
              </MField>
              <MField label="Description" className="sm:col-span-2">
                <MInput value={item.description ?? ""} maxLength={9999} onChange={(e) => setItem({ ...item, description: e.target.value })} />
              </MField>
              <MField label="Website link">
                <MInput value={item.link ?? ""} onChange={(e) => setItem({ ...item, link: e.target.value })} error={!!item.link && item.link !== "https://" && !isValidUrl(item.link)} />
              </MField>
              <MField label="Image link" hint="URL or bundled path like /brands/...">
                <MInput value={item.imageSrc ?? ""} onChange={(e) => setItem({ ...item, imageSrc: e.target.value })} />
              </MField>
              <MField label="Price (USD)">
                <MNumberInput value={item.price ?? null} prefix="$" min={0} onCommit={(v) => setItem({ ...item, price: v ?? 0 })} />
              </MField>
              <MField label="Sale price" optional>
                <MNumberInput value={item.salePrice ?? null} prefix="$" min={0} onCommit={(v) => setItem({ ...item, salePrice: v })} />
              </MField>
              <MField label="Availability">
                <MSelect value={item.availability ?? "in stock"} onChange={(e) => setItem({ ...item, availability: e.target.value as MetaProduct["availability"] })} options={PRODUCT_AVAILABILITY.map((a) => ({ value: a, label: a }))} />
              </MField>
              <MField label="Condition">
                <MSelect value={item.condition ?? "new"} onChange={(e) => setItem({ ...item, condition: e.target.value as MetaProduct["condition"] })} options={PRODUCT_CONDITION.map((a) => ({ value: a, label: a }))} />
              </MField>
              <MField label="Brand">
                <MInput value={item.brand ?? ""} onChange={(e) => setItem({ ...item, brand: e.target.value })} />
              </MField>
              <MField label="Product type" optional>
                <MInput value={item.productType ?? ""} onChange={(e) => setItem({ ...item, productType: e.target.value || null })} />
              </MField>
            </div>
            <MButton variant="primary" onClick={async () => { setError(null); const r = await run({ type: "meta.catalog.addProducts", payload: { catalogId: c.id, products: [item] } }, { quiet: true, success: "Item added" }); if (r.ok) setItem(emptyItem(item.brand ?? "")); else setError(r.error?.message ?? "Couldn't add the item."); }}>
              Add item
            </MButton>
          </div>
        </div>
      </MDialog>
    </div>
  );
}

function matches(p: MetaProduct, f: MetaProductSetFilter): boolean {
  const fieldVal = (): string | number | null => {
    switch (f.field) {
      case "brand":
        return p.brand;
      case "product_type":
        return p.productType;
      case "google_product_category":
        return p.googleProductCategory;
      case "price":
        return p.price;
      case "sale_price":
        return p.salePrice;
      case "availability":
        return p.availability;
      case "condition":
        return p.condition;
      case "retailer_id":
        return p.retailerId;
      case "title":
        return p.title;
      default: {
        const m = f.field.match(/^custom_label_(\d)$/);
        return m ? p.customLabels[Number(m[1])] ?? null : null;
      }
    }
  };
  const v = fieldVal();
  const s = String(v ?? "").toLowerCase();
  const t = Array.isArray(f.value) ? f.value.map((x) => x.toLowerCase()) : String(f.value).toLowerCase();
  switch (f.operator) {
    case "is":
      return s === t;
    case "is_not":
      return s !== t;
    case "contains":
      return s.includes(String(t));
    case "does_not_contain":
      return !s.includes(String(t));
    case "is_any_of":
      return (Array.isArray(t) ? t : String(t).split(",").map((x) => x.trim())).includes(s);
    case "is_greater_than":
      return Number(v) > Number(f.value);
    case "is_less_than":
      return Number(v) < Number(f.value);
  }
}

export function previewSet(state: SimState | null, catalogId: string, filters: MetaProductSetFilter[]): { count: number; sample: MetaProduct[] } {
  const q = safeQuery<{ count: number; sample: MetaProduct[] }>(state, "meta.productSet.preview", { catalogId, filters });
  if (q && typeof q.count === "number") return q;
  const items = Object.values(state?.meta.products ?? {}).filter((p) => p.catalogId === catalogId && filters.every((f) => matches(p, f)));
  return { count: items.length, sample: items.slice(0, 6) };
}

function Sets({ catalog: c }: { catalog: MetaCatalog }) {
  const state = useSimState();
  const run = useMetaRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [filters, setFilters] = useState<MetaProductSetFilter[]>([{ field: "availability", operator: "is", value: "in stock" }]);
  const sets = Object.values(state?.meta.productSets ?? {}).filter((s) => s.catalogId === c.id);
  const preview = useMemo(() => previewSet(state, c.id, filters), [state, c.id, filters]);
  return (
    <div className="space-y-3">
      <MButton variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
        Create set
      </MButton>
      <Card>
        {sets.length === 0 ? (
          <MEmpty title="No sets" body="Sets group items from your catalog, like a category or items on sale. Use a set in an ad set to choose which products to promote." />
        ) : (
          <ul className="divide-y divide-(--m-rule-2)">
            {sets.map((s) => {
              const pv = previewSet(state, c.id, s.filters);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold">{s.name}</p>
                    <p className="text-[12px] text-(--m-ink-3)">{s.productIds ? `${s.productIds.length} items picked manually` : s.filters.length ? s.filters.map((f) => `${f.field} ${f.operator.replace(/_/g, " ")} ${Array.isArray(f.value) ? f.value.join(", ") : f.value}`).join(" and ") : "All items"} · {s.productIds?.length ?? pv.count} items · ID {s.id}</p>
                  </div>
                  <MButton size="sm" variant="ghost" onClick={() => void run({ type: "meta.productSet.delete", payload: { productSetId: s.id, id: s.id } }, { success: "Set deleted" })}>
                    Delete
                  </MButton>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <MDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Create a set"
        subtitle="Filter your catalog items. All filters must match."
        width="max-w-2xl"
        footer={
          <>
            <MButton onClick={() => setOpen(false)}>Cancel</MButton>
            <MButton variant="primary" disabled={!name.trim()} onClick={async () => { const r = await run({ type: "meta.productSet.create", payload: { catalogId: c.id, name: name.trim(), filters } }, { success: "Set created" }); if (r.ok) { setOpen(false); setName(""); } }}>
              Create
            </MButton>
          </>
        }
      >
        <div className="space-y-3">
          <MField label="Set name">
            <MTextInput value={name} debounceMs={0} placeholder="Example: In stock under $100" onCommit={setName} />
          </MField>
          {filters.map((f, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <MSelect className="w-44" value={f.field} onChange={(e) => setFilters(filters.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)))} options={PRODUCT_SET_FILTER_FIELDS.map((x) => ({ value: x, label: x }))} />
              <MSelect className="w-40" value={f.operator} onChange={(e) => setFilters(filters.map((x, j) => (j === i ? { ...x, operator: e.target.value as MetaProductSetFilter["operator"] } : x)))} options={PRODUCT_SET_FILTER_OPERATORS.map((x) => ({ value: x, label: x.replace(/_/g, " ") }))} />
              <MInput className="min-w-32 flex-1" value={Array.isArray(f.value) ? f.value.join(", ") : String(f.value)} onChange={(e) => setFilters(filters.map((x, j) => (j === i ? { ...x, value: x.operator === "is_any_of" ? e.target.value.split(",").map((v) => v.trim()) : x.operator.startsWith("is_greater") || x.operator.startsWith("is_less") ? Number(e.target.value) || 0 : e.target.value } : x)))} />
              <button type="button" aria-label="Remove filter" onClick={() => setFilters(filters.filter((_, j) => j !== i))} className="text-(--m-ink-3) hover:text-(--m-red)">
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
          <MButton size="sm" variant="link" icon={<Plus className="size-4" />} onClick={() => setFilters([...filters, { field: "price", operator: "is_less_than", value: 100 }])}>
            Add filter
          </MButton>
          <div className="rounded-md bg-(--m-card-2) p-3">
            <p className="text-[13px] font-semibold">{preview.count} matching items</p>
            <div className="mt-2 grid grid-cols-6 gap-2">
              {preview.sample.map((p) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={p.id} src={p.imageSrc} alt={p.title} title={p.title} className="aspect-square rounded object-cover" />
              ))}
            </div>
          </div>
        </div>
      </MDialog>
    </div>
  );
}

function Feeds({ catalog: c }: { catalog: MetaCatalog }) {
  const run = useMetaRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("Product feed");
  const [type, setType] = useState<"manual" | "scheduled_feed" | "partner">("scheduled_feed");
  const [url, setUrl] = useState("https://www.example.com/feeds/products.csv");
  const [schedule, setSchedule] = useState<"hourly" | "daily" | "weekly">("daily");
  return (
    <div className="space-y-3">
      <MButton variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
        Add items (data source)
      </MButton>
      <Card>
        {c.feeds.length === 0 ? (
          <MEmpty title="No data sources" body="Use a data feed to keep your catalog updated automatically, or add items manually." />
        ) : (
          <div className={TABLE.wrap + " rounded-none border-0"}>
            <table className={TABLE.table}>
              <thead>
                <tr>
                  {["Data source", "Type", "Schedule", "Items", "Errors", "Last upload", ""].map((h) => (
                    <th key={h} className={TABLE.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {c.feeds.map((f) => (
                  <tr key={f.id} className={TABLE.tr}>
                    <td className={TABLE.td}>
                      <p className="font-semibold">{f.name}</p>
                      {f.url && <p className="max-w-64 truncate text-[11px] text-(--m-ink-3)">{f.url}</p>}
                    </td>
                    <td className={TABLE.td}>{f.type === "scheduled_feed" ? "Data feed (scheduled)" : f.type === "manual" ? "Manual" : "Partner platform"}</td>
                    <td className={TABLE.td + " capitalize"}>{f.schedule ?? "—"}</td>
                    <td className={TABLE.td}>{f.itemCount}</td>
                    <td className={TABLE.td}>{f.errors ? <MBadge tone="red">{f.errors}</MBadge> : "0"}</td>
                    <td className={TABLE.td}>{fmtDateTime(f.lastUploadAt)}</td>
                    <td className={TABLE.td}>
                      <MButton size="xs" variant="ghost" onClick={() => void run({ type: "meta.catalog.deleteFeed", payload: { catalogId: c.id, feedId: f.id } }, { success: "Data source deleted" })}>
                        Delete
                      </MButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <MDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Add a data source"
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setOpen(false)}>Cancel</MButton>
            <MButton variant="primary" onClick={async () => { const r = await run({ type: "meta.catalog.addFeed", payload: { catalogId: c.id, name, type, url: type === "scheduled_feed" ? url : undefined, schedule: type === "scheduled_feed" ? schedule : undefined } }, { success: "Data source added" }); if (r.ok) setOpen(false); }}>
              Add
            </MButton>
          </>
        }
      >
        <div className="space-y-3">
          <MField label="Upload method">
            <MSelect value={type} onChange={(e) => setType(e.target.value as typeof type)} options={[{ value: "scheduled_feed", label: "Data feed: scheduled" }, { value: "manual", label: "Manual" }, { value: "partner", label: "Partner platform" }]} />
          </MField>
          <MField label="Data source name">
            <MInput value={name} onChange={(e) => setName(e.target.value)} />
          </MField>
          {type === "scheduled_feed" && (
            <>
              <MField label="Feed URL" hint="CSV, TSV, XML (RSS/ATOM) or Google Sheets.">
                <MInput value={url} onChange={(e) => setUrl(e.target.value)} />
              </MField>
              <MField label="Repeat">
                <MSelect value={schedule} onChange={(e) => setSchedule(e.target.value as typeof schedule)} options={[{ value: "hourly", label: "Hourly" }, { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }]} />
              </MField>
            </>
          )}
        </div>
      </MDialog>
    </div>
  );
}

function CatalogEvents({ catalog: c, accountId }: { catalog: MetaCatalog; accountId: string }) {
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  return (
    <Card className="space-y-3 p-4">
      <h2 className="text-[15px] font-bold">Connect event sources</h2>
      <p className="text-[13px] text-(--m-ink-2)">Connect the datasets that send events with content_ids so Advantage+ catalog ads can show people the items they viewed or added to cart.</p>
      {(data?.datasets ?? []).length === 0 && <MBanner tone="warning">No datasets. Create one in Events Manager first.</MBanner>}
      {(data?.datasets ?? []).map((d) => (
        <MCheckbox key={d.id} checked={c.datasetIds.includes(d.id)} onChange={(v) => v && void run({ type: "meta.catalog.connectDataset", payload: { catalogId: c.id, datasetId: d.id } }, { success: "Dataset connected" })} label={d.name} description={`Dataset ID ${d.id}${c.datasetIds.includes(d.id) ? " · Connected" : ""}`} disabled={c.datasetIds.includes(d.id)} />
      ))}
    </Card>
  );
}

function Issues({ catalog: c }: { catalog: MetaCatalog }) {
  const state = useSimState();
  const rejected = Object.values(state?.meta.products ?? {}).filter((p) => p.catalogId === c.id && p.reviewStatus === "rejected");
  const missingImage = Object.values(state?.meta.products ?? {}).filter((p) => p.catalogId === c.id && !p.imageSrc);
  const oos = Object.values(state?.meta.products ?? {}).filter((p) => p.catalogId === c.id && p.availability === "out of stock");
  if (!c.issues.length && !rejected.length && !missingImage.length && !oos.length)
    return (
      <Card>
        <MEmpty title="No issues found" body="We'll show problems with your items here, like rejected items or missing required fields." />
      </Card>
    );
  return (
    <div className="space-y-2">
      {c.issues.map((i) => (
        <MBanner key={i.code} tone={i.severity === "error" ? "error" : i.severity === "warning" ? "warning" : "info"} title={i.title}>
          {i.message}
        </MBanner>
      ))}
      {rejected.length > 0 && <MBanner tone="error" title={`${rejected.length} items rejected`}>These items don&apos;t follow Commerce Policies and won&apos;t appear in ads: {rejected.slice(0, 5).map((p) => p.title).join(", ")}{rejected.length > 5 ? "…" : ""}.</MBanner>}
      {missingImage.length > 0 && <MBanner tone="warning" title={`${missingImage.length} items missing an image`}>Items need image_link to appear in ads.</MBanner>}
      {oos.length > 0 && <MBanner tone="info" title={`${oos.length} items out of stock`}>Out-of-stock items aren&apos;t shown in Advantage+ catalog ads.</MBanner>}
    </div>
  );
}

function CatalogSettings({ catalog: c }: { catalog: MetaCatalog }) {
  const state = useSimState();
  return (
    <Card className="max-w-xl p-4">
      <h2 className="text-[15px] font-bold">Settings</h2>
      <div className="mt-2">
        <KV k="Catalog name" v={c.name} />
        <KV k="Catalog ID" v={<span className="font-mono">{c.id}</span>} />
        <KV k="Catalog type" v={CATALOG_VERTICAL_LABELS[c.vertical]} />
        <KV k="Business portfolio" v={state?.meta.businesses[c.businessId]?.name ?? c.businessId} />
        <KV k="Connected ad accounts" v={c.accountIds.map((a) => state?.accounts[a]?.name ?? a).join(", ") || "None"} />
        <KV k="Created" v={fmtDate(c.createdAt)} />
      </div>
    </Card>
  );
}
