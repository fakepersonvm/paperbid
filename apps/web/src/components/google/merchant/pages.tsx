"use client";
// Merchant Center (simulated) pages: account setup, Overview, All products, Needs attention, Product details,
// add product (one by one / file upload / website import), Promotions, Performance, Data sources, Business info,
// Shipping and returns, Apps and services (Google Ads link). Statuses & issues from spec/merchant.ts. Sources:
// https://support.google.com/merchants/answer/7052112 (product data spec), /160491 (product status),
// /12471092 (needs attention), /12159157 (Merchant Center Next). Verified 2026-11. OWNER: google ui-create.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, Download, FileUp, Globe, Plus, ShoppingBag, XCircle } from "lucide-react";
import { GBanner, GButton, GCard, GCheckbox, GDialog, GEmpty, GField, GInput, GPage, GRadio, GSelect, GSpinner, GTable, GTabs, GTextField, KeyValue, StatusDot } from "@/components/google/create/ui";
import { useGRun } from "@/components/google/create/hooks";
import { DATA_SOURCE_TYPES, MERCHANT_PRODUCT_STATUS, PRODUCT_ATTRIBUTES, type MerchantDataSource, type MerchantIssue, type MerchantProduct, type MerchantProductStatus } from "@/components/google/create/lib/engine";
import { FEED_TEMPLATE, parseFeed, type FeedParseResult, type FeedProductInput } from "@/components/google/create/lib/feed";
import { gDate, gDateTime, money, num, pct } from "@/components/google/create/lib/format";
import { ShoppingAdPreview } from "@/components/google/editors/previews";
import { useMcHref, useMerchant } from "./shell";
import { selectStats } from "@/components/google/manage/lib/report";

type MC = ReturnType<typeof useMerchant>;

const products = (mc: MC): MerchantProduct[] => (mc.merchant ? Object.values(mc.g.merchant.products).filter((p) => p.merchantId === mc.merchant!.id) : []);
const dataSources = (mc: MC): MerchantDataSource[] => (mc.merchant ? Object.values(mc.g.merchant.dataSources).filter((d) => d.merchantId === mc.merchant!.id) : []);

function worstStatus(p: MerchantProduct): MerchantProductStatus {
  return p.status.shoppingAds;
}

function ProductStatus({ s }: { s: MerchantProductStatus }) {
  const d = MERCHANT_PRODUCT_STATUS[s];
  return <StatusDot tone={d.tone} label={d.label} title={d.explanation} />;
}

/** Gate: create a Merchant Center account if none exists. */
function useGate(): { mc: MC; gate: React.ReactNode | null } {
  const mc = useMerchant();
  if (!mc.ready) return { mc, gate: <GSpinner /> };
  if (!mc.merchant) return { mc, gate: <MerchantSetup mc={mc} /> };
  return { mc, gate: null };
}

export function MerchantSetup({ mc }: { mc: MC }) {
  const run = useGRun();
  const router = useRouter();
  const href = useMcHref();
  const [name, setName] = useState(mc.brand?.name ?? "");
  const [biz, setBiz] = useState(mc.brand?.identity?.businessName ?? mc.brand?.name ?? "");
  const [site, setSite] = useState(mc.brand?.website ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <GPage title="Set up Merchant Center" subtitle="Show your products on Google and use them in Shopping and Performance Max campaigns" width="narrow">
      <GCard title="Tell us about your business">
        <div className="max-w-lg space-y-4">
          <GTextField label="Account name" value={name} onChange={setName} double={false} />
          <GTextField label="Business name" value={biz} onChange={setBiz} hint="Shown to customers on Google" double={false} />
          <GTextField label="Website" value={site} onChange={setSite} placeholder="https://www.example.com" double={false} />
          <GBanner tone="info">Selling online? You&apos;ll need to verify and claim your website, add shipping and a return policy before products can show.</GBanner>
        </div>
        <div className="mt-5 flex justify-end">
          <GButton
            variant="primary"
            loading={busy}
            disabled={!name.trim() || !/^https?:\/\//.test(site)}
            onClick={async () => {
              setBusy(true);
              const r = await run<{ id: string; merchantId?: string }>("google.merchant.account.create", { name: name.trim(), businessName: biz.trim(), website: site.trim(), countries: ["US"] }, { success: "Merchant Center account created", surface: "save" });
              setBusy(false);
              const id = r.data?.merchantId ?? r.data?.id;
              if (r.ok) router.push(href("/google/merchant/overview", { mcid: id ?? null }));
            }}
          >
            Create account
          </GButton>
        </div>
      </GCard>
    </GPage>
  );
}

export function MerchantIndexPage() {
  const { mc, gate } = useGate();
  if (gate) return gate;
  return <OverviewBody mc={mc} />;
}

export function MerchantOverviewPage() {
  const { mc, gate } = useGate();
  if (gate) return gate;
  return <OverviewBody mc={mc} />;
}

function OverviewBody({ mc }: { mc: MC }) {
  const run = useGRun();
  const href = useMcHref();
  const m = mc.merchant!;
  const list = products(mc);
  const counts = (["APPROVED", "LIMITED", "NOT_APPROVED", "UNDER_REVIEW", "PROCESSING"] as MerchantProductStatus[]).map((s) => [s, list.filter((p) => worstStatus(p) === s).length] as const);
  const fix = async (issue: MerchantIssue) => {
    if (issue.code === "website_not_verified") return run("google.merchant.website.verifyAndClaim", { merchantId: m.id }, { success: "Website verified and claimed", surface: "action" });
    if (issue.code === "missing_shipping_settings") return run("google.merchant.businessInfo.update", { merchantId: m.id, shippingConfigured: true }, { success: "Shipping added", surface: "save" });
    if (issue.code === "missing_return_policy") return run("google.merchant.businessInfo.update", { merchantId: m.id, returnPolicyConfigured: true }, { success: "Return policy added", surface: "save" });
    if (issue.code === "phone_not_verified") return run("google.merchant.businessInfo.update", { merchantId: m.id, phoneVerified: true }, { success: "Phone number verified", surface: "save" });
    if (issue.code === "misrepresentation") return run("google.merchant.requestReview", { merchantId: m.id }, { success: "Review requested", successDescription: "Account reviews take about 7 days.", surface: "action" });
    return null;
  };
  const statusTone = m.status === "ACTIVE" ? "green" : m.status === "SUSPENDED" ? "red" : m.status === "WARNING" ? "yellow" : "grey";
  return (
    <GPage title={`Welcome, ${m.businessName}`} subtitle={`Merchant Center ID ${m.id}`}>
      <div className="space-y-5">
        {m.status === "SUSPENDED" && <GBanner tone="error" title="Your account is suspended">Your products can&apos;t show on Google. Fix the issues below and request a review.</GBanner>}
        {m.reviewRequest?.status === "IN_PROGRESS" && <GBanner tone="info">Account review in progress. Expected by {gDate(m.reviewRequest.resolvesAt)}.</GBanner>}
        <div className="grid gap-4 md:grid-cols-3">
          <GCard title="Account status">
            <StatusDot tone={statusTone} label={m.status === "ACTIVE" ? "Active" : m.status === "SUSPENDED" ? "Suspended" : m.status === "WARNING" ? "Warning" : "Under review"} />
            <p className="mt-2 text-xs text-(--g-text-2)">Programs: {[m.programs.freeListings && "Free listings", m.programs.shoppingAds && "Shopping ads", m.programs.localInventoryAds && "Local inventory ads"].filter(Boolean).join(", ") || "None"}</p>
          </GCard>
          <GCard title="Products">
            <ul className="space-y-1 text-sm">
              {counts.map(([s, n]) => (
                <li key={s} className="flex items-center justify-between">
                  <ProductStatus s={s} />
                  <span className="tabular-nums">{num(n)}</span>
                </li>
              ))}
            </ul>
            <Link className="mt-3 inline-block text-sm font-medium text-(--g-primary)" href={href("/google/merchant/products")}>
              View all products
            </Link>
          </GCard>
          <GCard title="Google Ads">
            {m.linkedCustomerIds.length ? (
              <p className="text-sm">Linked to {m.linkedCustomerIds.join(", ")}</p>
            ) : m.pendingLinkCustomerIds.length ? (
              <p className="text-sm">Link request pending acceptance in Google Ads ({m.pendingLinkCustomerIds.join(", ")})</p>
            ) : (
              <p className="text-sm text-(--g-text-2)">Not linked</p>
            )}
            <Link className="mt-3 inline-block text-sm font-medium text-(--g-primary)" href={href("/google/merchant/settings/apps-services")}>
              Manage links
            </Link>
          </GCard>
        </div>
        <GCard title="Needs attention" description="Fix these account issues to keep your products showing">
          {m.accountIssues.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-(--g-green)">
              <CheckCircle2 className="size-4" /> No account issues
            </p>
          ) : (
            <ul className="divide-y divide-(--g-surface-3)">
              {m.accountIssues.map((i) => (
                <li key={i.code} className="flex items-start justify-between gap-4 py-3">
                  <div>
                    <p className="flex items-center gap-2 text-sm font-medium">
                      {i.severity === "DISAPPROVED" ? <XCircle className="size-4 text-(--g-red)" /> : <AlertTriangle className="size-4 text-(--g-yellow)" />}
                      {i.title}
                    </p>
                    <p className="mt-0.5 text-sm text-(--g-text-2)">{i.detail}</p>
                    {i.deadline && <p className="mt-0.5 text-xs text-(--g-red)">Fix by {gDate(i.deadline)}</p>}
                  </div>
                  <GButton size="sm" variant="outline" onClick={() => void fix(i)}>
                    {i.code === "misrepresentation" ? "Request review" : "Fix"}
                  </GButton>
                </li>
              ))}
            </ul>
          )}
        </GCard>
        {list.length === 0 && (
          <GCard title="Add your products">
            <AddProductsLauncher mc={mc} />
          </GCard>
        )}
      </div>
    </GPage>
  );
}

function AddProductsLauncher({ mc }: { mc: MC }) {
  const href = useMcHref();
  const run = useGRun();
  const [busy, setBusy] = useState(false);
  const importBrand = async () => {
    setBusy(true);
    let ds = dataSources(mc).find((d) => d.type === "PRIMARY" && d.input === "WEBSITE");
    if (!ds) {
      const r = await run<{ dataSourceId: string }>("google.merchant.dataSource.create", { merchantId: mc.merchant!.id, name: "Products from your website", type: "PRIMARY", input: "WEBSITE", feedLabel: "US", contentLanguage: "en", countries: ["US"] }, { surface: "action" });
      // e.g. "Verify and claim your website to add products from it": shown, never swallowed.
      if (!r.ok) {
        setBusy(false);
        return;
      }
      ds = r.state.google.merchant.dataSources[r.data?.dataSourceId ?? ""];
    }
    await run("google.merchant.product.importFromBrand", { merchantId: mc.merchant!.id, dataSourceId: ds?.id, ...(mc.brand ? { brandId: mc.brand.id } : {}) }, { success: "Importing products from your website", successDescription: "Products are processed and reviewed. Most reviews finish within 3 business days.", surface: "action" });
    setBusy(false);
  };
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <button type="button" disabled={busy} onClick={() => void importBrand()} className="rounded-lg border border-(--g-border) p-4 text-left hover:shadow-md">
        <Globe className="mb-2 size-6 text-(--g-primary)" />
        <p className="text-sm font-medium">Add products from your website</p>
        <p className="text-xs text-(--g-text-2)">Import {mc.brand?.catalog?.length ?? 0} products from {mc.brand?.website ?? "your site"}</p>
      </button>
      <Link href={href("/google/merchant/settings/data-sources", { add: "file" })} className="rounded-lg border border-(--g-border) p-4 hover:shadow-md">
        <FileUp className="mb-2 size-6 text-(--g-primary)" />
        <p className="text-sm font-medium">Add products from a file</p>
        <p className="text-xs text-(--g-text-2)">Upload a CSV or TSV file</p>
      </Link>
      <Link href={href("/google/merchant/products", { add: "one" })} className="rounded-lg border border-(--g-border) p-4 hover:shadow-md">
        <Plus className="mb-2 size-6 text-(--g-primary)" />
        <p className="text-sm font-medium">Add products one by one</p>
        <p className="text-xs text-(--g-text-2)">Enter product details manually</p>
      </Link>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------------------------

export function ProductsPage() {
  const { mc, gate } = useGate();
  const router = useRouter();
  const href = useMcHref();
  const run = useGRun();
  const [filter, setFilter] = useState<"ALL" | MerchantProductStatus>("ALL");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [addOpen, setAddOpen] = useState(false);
  if (gate) return gate;
  const list = products(mc).filter((p) => (filter === "ALL" || worstStatus(p) === filter) && (!q || (p.title + p.offerId).toLowerCase().includes(q.toLowerCase())));
  return (
    <GPage
      title="All products"
      actions={
        <>
          <GButton variant="outline" onClick={() => setAddOpen(true)}>
            <Plus className="size-4" /> Add products
          </GButton>
        </>
      }
    >
      <GTabs<"ALL" | MerchantProductStatus>
        value={filter}
        onChange={setFilter}
        tabs={[
          { id: "ALL", label: "All", count: products(mc).length },
          ...(["APPROVED", "LIMITED", "NOT_APPROVED", "UNDER_REVIEW"] as MerchantProductStatus[]).map((s) => ({ id: s, label: MERCHANT_PRODUCT_STATUS[s].label, count: products(mc).filter((p) => worstStatus(p) === s).length })),
        ]}
      />
      <GCard padded={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-(--g-surface-3) px-4 py-3">
          <GInput className="w-72" placeholder="Search by title or ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
          {sel.size > 0 && (
            <GButton
              size="sm"
              variant="outline"
              onClick={async () => {
                if (!window.confirm(`Delete ${sel.size} product(s)?`)) return;
                await run("google.merchant.product.delete", { keys: [...sel] }, { success: `${sel.size} product(s) deleted` });
                setSel(new Set());
              }}
            >
              Delete {sel.size}
            </GButton>
          )}
        </div>
        <GTable
          rows={list}
          rowKey={(p) => p.key}
          selectable
          selected={sel}
          onSelect={setSel}
          onRowClick={(p) => router.push(href("/google/merchant/products/detail", { productKey: p.key }))}
          empty={<div className="p-6"><GEmpty title="No products yet">Add products to show them on Google.</GEmpty><AddProductsLauncher mc={mc} /></div>}
          columns={[
            { id: "t", header: "Product", cell: (p) => <span className="text-(--g-primary)">{p.title}</span> },
            { id: "id", header: "Item ID", cell: (p) => p.offerId },
            { id: "s", header: "Status (Shopping ads)", cell: (p) => <ProductStatus s={p.status.shoppingAds} /> },
            { id: "f", header: "Free listings", cell: (p) => <ProductStatus s={p.status.freeListings} /> },
            { id: "pr", header: "Price", align: "right", cell: (p) => (p.salePrice != null ? <span>{money(p.salePrice)} <span className="text-xs text-(--g-text-3) line-through">{money(p.price)}</span></span> : money(p.price)) },
            { id: "a", header: "Availability", cell: (p) => p.availability.replace("_", " ") },
            { id: "i", header: "Issues", align: "right", cell: (p) => (p.issues.length ? <span className="text-(--g-red)">{p.issues.length}</span> : "—") },
          ]}
        />
      </GCard>
      {addOpen && <AddProductDialog mc={mc} onClose={() => setAddOpen(false)} />}
    </GPage>
  );
}

const emptyProduct = (): FeedProductInput => ({
  offerId: "",
  title: "",
  description: "",
  link: "",
  imageLink: "",
  additionalImageLinks: [],
  price: 0,
  salePrice: null,
  availability: "in_stock",
  condition: "new",
  brand: null,
  gtin: null,
  mpn: null,
  identifierExists: true,
  googleProductCategory: null,
  productTypes: [],
  itemGroupId: null,
  color: null,
  size: null,
  gender: null,
  ageGroup: null,
  customLabels: [null, null, null, null, null],
  shippingPrice: null,
  costOfGoodsSold: null,
  channel: "ONLINE",
});

function productErrors(p: FeedProductInput): Record<string, string> {
  const e: Record<string, string> = {};
  const L = PRODUCT_ATTRIBUTES.limits;
  if (!p.offerId.trim()) e.offerId = "Missing value [id]";
  else if (p.offerId.length > L.id) e.offerId = `Text too long [id]. Use ${L.id} characters or fewer.`;
  if (!p.title.trim()) e.title = "Missing value [title]";
  else if (p.title.length > L.title) e.title = `Text too long [title]. Use ${L.title} characters or fewer.`;
  if (!p.description.trim()) e.description = "Missing value [description]";
  if (!/^https?:\/\//.test(p.link)) e.link = "Invalid URL [link]";
  if (!/^https?:\/\//.test(p.imageLink)) e.imageLink = "Invalid URL [image link]";
  if (!(p.price > 0)) e.price = "Invalid value [price]";
  if (p.salePrice != null && p.salePrice >= p.price) e.salePrice = "Sale price must be lower than price";
  return e;
}

function ProductForm({ value, onChange }: { value: FeedProductInput; onChange(v: FeedProductInput): void }) {
  const e = productErrors(value);
  const s = (p: Partial<FeedProductInput>) => onChange({ ...value, ...p });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <GTextField label="ID" value={value.offerId} onChange={(v) => s({ offerId: v })} max={50} double={false} error={e.offerId} />
      <GTextField label="Brand" value={value.brand ?? ""} onChange={(v) => s({ brand: v || null })} double={false} />
      <GTextField className="sm:col-span-2" label="Title" value={value.title} onChange={(v) => s({ title: v })} max={150} double={false} error={e.title} />
      <GTextField className="sm:col-span-2" label="Description" value={value.description} onChange={(v) => s({ description: v })} max={5000} double={false} multiline error={e.description} />
      <GTextField label="Link" value={value.link} onChange={(v) => s({ link: v })} double={false} error={e.link} />
      <GTextField label="Image link" value={value.imageLink} onChange={(v) => s({ imageLink: v })} double={false} error={e.imageLink} />
      <GField label="Price" error={e.price}>
        <GInput prefix="$" value={value.price || ""} onChange={(ev) => s({ price: Number(ev.target.value) || 0 })} />
      </GField>
      <GField label="Sale price" error={e.salePrice}>
        <GInput prefix="$" value={value.salePrice ?? ""} onChange={(ev) => s({ salePrice: ev.target.value ? Number(ev.target.value) : null })} />
      </GField>
      <GField label="Availability">
        <GSelect value={value.availability} onChange={(ev) => s({ availability: ev.target.value as FeedProductInput["availability"] })} options={PRODUCT_ATTRIBUTES.availability.map((a) => ({ value: a, label: a.replace("_", " ") }))} />
      </GField>
      <GField label="Condition">
        <GSelect value={value.condition} onChange={(ev) => s({ condition: ev.target.value as FeedProductInput["condition"] })} options={PRODUCT_ATTRIBUTES.condition.map((a) => ({ value: a, label: a }))} />
      </GField>
      <GTextField label="GTIN" optional value={value.gtin ?? ""} onChange={(v) => s({ gtin: v || null })} double={false} hint="Products with a GTIN get more visibility" />
      <GTextField label="MPN" optional value={value.mpn ?? ""} onChange={(v) => s({ mpn: v || null })} double={false} />
      <GTextField label="Google product category" optional value={value.googleProductCategory ?? ""} onChange={(v) => s({ googleProductCategory: v || null })} double={false} />
      <GTextField label="Product type" optional value={value.productTypes[0] ?? ""} onChange={(v) => s({ productTypes: v ? [v] : [] })} double={false} />
      <GTextField label="Custom label 0" optional value={value.customLabels[0] ?? ""} onChange={(v) => s({ customLabels: [v || null, ...value.customLabels.slice(1)] as FeedProductInput["customLabels"] })} double={false} />
      <GCheckbox checked={!value.identifierExists} onChange={(v) => s({ identifierExists: !v })} label="This product doesn't have a GTIN or MPN (identifier exists: no)" />
    </div>
  );
}

function AddProductDialog({ mc, onClose }: { mc: MC; onClose(): void }) {
  const run = useGRun();
  const [mode, setMode] = useState<"one" | "website">("one");
  const [p, setP] = useState<FeedProductInput>(emptyProduct);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const e = productErrors(p);
    if (Object.keys(e).length) return setErr(Object.values(e)[0]!);
    setBusy(true);
    let ds = dataSources(mc).find((d) => d.type === "PRIMARY" && d.input === "MANUAL");
    if (!ds) {
      const r = await run<{ dataSourceId: string }>("google.merchant.dataSource.create", { merchantId: mc.merchant!.id, name: "Products added one by one", type: "PRIMARY", input: "MANUAL", feedLabel: "US", contentLanguage: "en", countries: ["US"] }, { quietErrors: true });
      if (!r.ok) {
        setBusy(false);
        return setErr(r.error?.message ?? "Couldn't create a data source");
      }
      ds = r.state.google.merchant.dataSources[r.data?.dataSourceId ?? ""];
    }
    const r = await run("google.merchant.product.insert", { merchantId: mc.merchant!.id, dataSourceId: ds?.id, products: [p] }, { success: "Product added", successDescription: "Your product is processing.", surface: "save", quietErrors: true });
    setBusy(false);
    if (!r.ok) return setErr(r.error?.message ?? "Couldn't add the product");
    onClose();
  };
  return (
    <GDialog
      open
      onClose={onClose}
      size="lg"
      title="Add products"
      footer={
        mode === "one" ? (
          <>
            <GButton variant="text" onClick={onClose}>
              Cancel
            </GButton>
            <GButton variant="primary" loading={busy} onClick={() => void save()}>
              Save product
            </GButton>
          </>
        ) : undefined
      }
    >
      <div className="mb-4 flex gap-6">
        <GRadio name="addmode" value="one" checked={mode === "one"} onChange={() => setMode("one")} label="Add products one by one" />
        <GRadio name="addmode" value="website" checked={mode === "website"} onChange={() => setMode("website")} label="Other ways to add products" />
      </div>
      {mode === "one" ? <ProductForm value={p} onChange={setP} /> : <AddProductsLauncher mc={mc} />}
      {err && <p className="mt-3 text-sm text-(--g-red)">{err}</p>}
    </GDialog>
  );
}

export function NeedsAttentionPage() {
  const { mc, gate } = useGate();
  const href = useMcHref();
  if (gate) return gate;
  const list = products(mc);
  const groups = new Map<string, { issue: MerchantIssue; items: MerchantProduct[] }>();
  for (const p of list) for (const i of p.issues) {
    const g = groups.get(i.code) ?? { issue: i, items: [] };
    g.items.push(p);
    groups.set(i.code, g);
  }
  const sorted = [...groups.values()].sort((a, b) => (a.issue.severity === "DISAPPROVED" ? -1 : 1) - (b.issue.severity === "DISAPPROVED" ? -1 : 1) || b.items.length - a.items.length);
  return (
    <GPage title="Needs attention" subtitle="Fix product issues to show more products on Google">
      {sorted.length === 0 ? (
        <GCard>
          <GEmpty title="No product issues" icon={<CheckCircle2 className="size-10 text-(--g-green)" />}>All your products meet the requirements.</GEmpty>
        </GCard>
      ) : (
        <div className="space-y-3">
          {sorted.map(({ issue, items }) => (
            <GCard
              key={issue.code}
              title={
                <span className="flex items-center gap-2">
                  {issue.severity === "DISAPPROVED" ? <XCircle className="size-4 text-(--g-red)" /> : issue.severity === "DEMOTED" ? <AlertTriangle className="size-4 text-(--g-yellow)" /> : <CheckCircle2 className="size-4 text-(--g-text-3)" />}
                  {issue.title}
                </span>
              }
              description={`${items.length} product${items.length > 1 ? "s" : ""} · ${issue.severity === "DISAPPROVED" ? "Not approved" : issue.severity === "DEMOTED" ? "Limited performance" : "Info"} · ${issue.destinations.map((d) => d.replace(/_/g, " ").toLowerCase()).join(", ")}`}
            >
              <p className="text-sm">{issue.detail}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {items.slice(0, 8).map((p) => (
                  <Link key={p.key} href={href("/google/merchant/products/detail", { productKey: p.key })} className="rounded-full border border-(--g-border) px-3 py-1 text-xs text-(--g-primary) hover:bg-(--g-hover)">
                    {p.title}
                  </Link>
                ))}
                {items.length > 8 && <span className="text-xs text-(--g-text-2)">+{items.length - 8} more</span>}
              </div>
              <a className="mt-2 inline-block text-xs text-(--g-primary)" href={issue.documentationUrl} target="_blank" rel="noreferrer">
                Learn more
              </a>
            </GCard>
          ))}
        </div>
      )}
    </GPage>
  );
}

export function ProductDetailPage() {
  const { mc, gate } = useGate();
  const run = useGRun();
  const router = useRouter();
  const href = useMcHref();
  const key = useSearchParams().get("productKey");
  const p = key ? mc.g.merchant.products[key] : undefined;
  const [edit, setEdit] = useState<FeedProductInput | null>(null);
  if (gate) return gate;
  if (!p)
    return (
      <GPage title="Product details">
        <GCard>
          <GEmpty title="Product not found" action={<Link className="text-(--g-primary)" href={href("/google/merchant/products")}>All products</Link>} />
        </GCard>
      </GPage>
    );
  const toInput = (x: MerchantProduct): FeedProductInput => ({ offerId: x.offerId, title: x.title, description: x.description, link: x.link, imageLink: x.imageLink, additionalImageLinks: x.additionalImageLinks, price: x.price, salePrice: x.salePrice, availability: x.availability, condition: x.condition, brand: x.brand, gtin: x.gtin, mpn: x.mpn, identifierExists: x.identifierExists, googleProductCategory: x.googleProductCategory, productTypes: x.productTypes, itemGroupId: x.itemGroupId, color: x.color, size: x.size, gender: x.gender, ageGroup: x.ageGroup, customLabels: x.customLabels, shippingPrice: x.shippingPrice, costOfGoodsSold: x.costOfGoodsSold, channel: x.channel });
  return (
    <GPage
      title={p.title}
      subtitle={`ID ${p.offerId} · ${p.channel === "ONLINE" ? "online" : "local"}:${p.contentLanguage}:${p.feedLabel}:${p.offerId}`}
      breadcrumbs={<Link className="hover:underline" href={href("/google/merchant/products")}>All products</Link>}
      actions={
        <>
          <GButton variant="outline" onClick={() => setEdit(toInput(p))}>
            Edit
          </GButton>
          <GButton
            variant="text"
            onClick={async () => {
              if (!window.confirm("Delete this product?")) return;
              const r = await run("google.merchant.product.delete", { keys: [p.key] }, { success: "Product deleted" });
              if (r.ok) router.push(href("/google/merchant/products"));
            }}
          >
            Delete
          </GButton>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-5">
          <GCard title="Status">
            <KeyValue items={[["Shopping ads", <ProductStatus key="a" s={p.status.shoppingAds} />], ["Free listings", <ProductStatus key="b" s={p.status.freeListings} />], ["Last updated", gDateTime(p.updatedAt)], ["Expires", gDate(p.expiresAt)]]} />
          </GCard>
          <GCard title="Issues">
            {p.issues.length === 0 ? (
              <p className="text-sm text-(--g-green)">No issues</p>
            ) : (
              <ul className="space-y-2">
                {p.issues.map((i) => (
                  <li key={i.code} className="text-sm">
                    <p className="font-medium">{i.title}</p>
                    <p className="text-(--g-text-2)">{i.detail}</p>
                  </li>
                ))}
              </ul>
            )}
          </GCard>
          <GCard title="Product attributes">
            <KeyValue
              items={[
                ["Price", money(p.price)],
                ["Sale price", p.salePrice != null ? money(p.salePrice) : "—"],
                ["Availability", p.availability.replace("_", " ")],
                ["Condition", p.condition],
                ["Brand", p.brand ?? "—"],
                ["GTIN", p.gtin ?? "—"],
                ["MPN", p.mpn ?? "—"],
                ["Google product category", p.googleProductCategory ?? "—"],
                ["Product type", p.productTypes.join(", ") || "—"],
                ["Link", p.link],
                ["Image link", p.imageLink],
                ["Custom labels", p.customLabels.filter(Boolean).join(", ") || "—"],
              ]}
            />
          </GCard>
          {p.insights && (
            <GCard title="Price competitiveness">
              <KeyValue items={[["Benchmark price", money(p.insights.benchmarkPrice)], ["Click potential", p.insights.clickPotential?.toLowerCase() ?? "—"], ["Popularity rank", p.insights.popularityRank ?? "—"]]} />
            </GCard>
          )}
        </div>
        <aside>
          <ShoppingAdPreview title={p.title} price={p.price} salePrice={p.salePrice} merchant={mc.merchant!.businessName} image={p.imageLink.startsWith("/") ? { width: 800, height: 800, fileSizeBytes: 1, mimeType: "image/png", alt: p.title, placeholder: { background: "#eceefb", foreground: "#3b49b8", glyph: p.title.charAt(0) }, dataUrl: p.imageLink } : null} />
        </aside>
      </div>
      {edit && (
        <GDialog
          open
          onClose={() => setEdit(null)}
          size="lg"
          title="Edit product"
          footer={
            <>
              <GButton variant="text" onClick={() => setEdit(null)}>
                Cancel
              </GButton>
              <GButton
                variant="primary"
                onClick={async () => {
                  const e = productErrors(edit);
                  if (Object.keys(e).length) return;
                  const { offerId: _omit, ...changes } = edit;
                  void _omit;
                  const r = await run("google.merchant.product.update", { key: p.key, changes }, { success: "Product updated", successDescription: "Changes are processed again.", surface: "save" });
                  if (r.ok) setEdit(null);
                }}
              >
                Save
              </GButton>
            </>
          }
        >
          <ProductForm value={edit} onChange={setEdit} />
        </GDialog>
      )}
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// Data sources & file upload
// ---------------------------------------------------------------------------------------------

export function DataSourcesPage() {
  const { mc, gate } = useGate();
  const run = useGRun();
  const startAdd = useSearchParams().get("add") === "file";
  const [open, setOpen] = useState(startAdd);
  if (gate) return gate;
  const list = dataSources(mc);
  return (
    <GPage title="Data sources" subtitle="Add and manage your product data" actions={<GButton variant="primary" onClick={() => setOpen(true)}>Add product source</GButton>}>
      <GCard padded={false}>
        <GTable
          rows={list}
          rowKey={(d) => d.id}
          empty={<GEmpty title="No data sources">Add a product source to get your products on Google.</GEmpty>}
          columns={[
            { id: "n", header: "Name", cell: (d) => d.name },
            { id: "t", header: "Type", cell: (d) => (d.type === "PRIMARY" ? "Primary source" : d.type === "SUPPLEMENTAL" ? "Supplemental source" : d.type === "PROMOTIONS" ? "Promotions" : d.type === "LOCAL_INVENTORY" ? "Local inventory" : "Website") },
            { id: "i", header: "Input", cell: (d) => d.input.replace(/_/g, " ").toLowerCase() },
            { id: "f", header: "Feed label", cell: (d) => d.feedLabel },
            { id: "items", header: "Products", align: "right", cell: (d) => num(d.itemsTotal) },
            { id: "w", header: "With issues", align: "right", cell: (d) => num(d.itemsWithIssues) },
            { id: "l", header: "Last update", cell: (d) => (d.lastProcessedAt ? `${gDateTime(d.lastProcessedAt)} · ${d.lastProcessStatus?.toLowerCase() ?? ""}` : "Never") },
            {
              id: "x",
              header: "",
              cell: (d) => (
                <span className="flex gap-1">
                  {(d.input === "SCHEDULED_FETCH" || d.input === "WEBSITE") && (
                    <GButton size="sm" variant="text" onClick={() => void run("google.merchant.dataSource.fetchNow", { dataSourceId: d.id, merchantId: d.merchantId }, { success: "Fetching now", surface: "action" })}>
                      Fetch now
                    </GButton>
                  )}
                  <GButton size="sm" variant="text" onClick={() => window.confirm("Delete this data source and its products?") && void run("google.merchant.dataSource.remove", { dataSourceId: d.id, merchantId: d.merchantId }, { success: "Data source deleted" })}>
                    Delete
                  </GButton>
                </span>
              ),
            },
          ]}
        />
      </GCard>
      {open && <AddDataSourceDialog mc={mc} onClose={() => setOpen(false)} />}
    </GPage>
  );
}

function AddDataSourceDialog({ mc, onClose }: { mc: MC; onClose(): void }) {
  const run = useGRun();
  const [choice, setChoice] = useState<number>(1);
  const [name, setName] = useState("");
  const [file, setFile] = useState<{ name: string; text: string; result: FeedParseResult } | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const opt = DATA_SOURCE_TYPES[choice]!;
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const text = await f.text();
    setFile({ name: f.name, text, result: parseFeed(text) });
    if (!name) setName(f.name.replace(/\.[^.]+$/, ""));
  };
  const save = async () => {
    setErr(null);
    if (opt.input === "FILE_UPLOAD" && opt.type === "PRIMARY" && !file) return setErr("Upload a file");
    if (opt.input === "SCHEDULED_FETCH" && !/^https?:\/\//.test(url)) return setErr("Enter the file URL");
    setBusy(true);
    const r = await run<{ dataSourceId: string }>(
      "google.merchant.dataSource.create",
      { merchantId: mc.merchant!.id, name: name.trim() || opt.label, type: opt.type, input: opt.input, feedLabel: "US", contentLanguage: "en", countries: ["US"], ...(opt.input === "SCHEDULED_FETCH" ? { fetchSchedule: { frequency: "DAILY", hour: 2 }, fileUrl: url } : {}), ...(file ? { fileName: file.name } : {}) },
      { quietErrors: true, surface: "save" },
    );
    if (!r.ok) {
      setBusy(false);
      return setErr(r.error?.message ?? "Couldn't create the data source");
    }
    const dsId = r.data?.dataSourceId;
    if (opt.input === "WEBSITE" && dsId) await run("google.merchant.product.importFromBrand", { merchantId: mc.merchant!.id, dataSourceId: dsId, ...(mc.brand ? { brandId: mc.brand.id } : {}) }, { quietErrors: true });
    if (file && dsId && (opt.type === "PRIMARY" || opt.type === "SUPPLEMENTAL")) {
      const up = await run("google.merchant.dataSource.uploadFile", { dataSourceId: dsId, fileName: file.name, content: file.text }, { quietErrors: true });
      if (!up.ok) {
        setBusy(false);
        return setErr(up.error?.message ?? "Couldn't process the file");
      }
    }
    setBusy(false);
    (await import("@/components/ui/toast")).toast({ title: "Data source added", description: file ? `${file.result.products.length} products are processing.${file.result.errors.length ? ` ${file.result.errors.length} rows had errors and were skipped.` : ""}` : "Your products will be processed.", variant: "success" });
    onClose();
  };
  const downloadTemplate = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([FEED_TEMPLATE], { type: "text/csv" }));
    a.download = "products-template.csv";
    a.click();
  };
  return (
    <GDialog
      open
      onClose={onClose}
      size="lg"
      title="Add product source"
      footer={
        <>
          <GButton variant="text" onClick={onClose}>
            Cancel
          </GButton>
          <GButton variant="primary" loading={busy} onClick={() => void save()}>
            Continue
          </GButton>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          {DATA_SOURCE_TYPES.map((t, i) => (
            <GRadio key={t.label} name="dst" value={String(i)} checked={choice === i} onChange={() => setChoice(i)} label={t.label} />
          ))}
        </div>
        <GTextField label="Source name" value={name} onChange={setName} double={false} />
        {opt.input === "FILE_UPLOAD" && (
          <div className="space-y-2">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-(--g-border) py-6 text-sm text-(--g-primary) hover:bg-(--g-hover)">
              <FileUp className="size-5" /> {file ? file.name : "Choose a CSV, TSV or TXT file"}
              <input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
            <button type="button" className="inline-flex items-center gap-1 text-xs text-(--g-primary)" onClick={downloadTemplate}>
              <Download className="size-3.5" /> Download a template
            </button>
            {file && (
              <div className="rounded-lg border border-(--g-border) p-3 text-sm">
                <p>
                  {num(file.result.products.length)} valid products · {file.result.errors.length} errors · {file.result.warnings.length} warnings ({file.result.delimiter === "," ? "comma" : "tab"} separated)
                </p>
                {file.result.errors.slice(0, 6).map((e) => (
                  <p key={`${e.row}-${e.attribute}`} className="text-xs text-(--g-red)">
                    Row {e.row}: {e.message}
                  </p>
                ))}
                {file.result.warnings.slice(0, 4).map((e) => (
                  <p key={`w${e.row}-${e.attribute}`} className="text-xs text-(--g-yellow)">
                    Row {e.row}: {e.message}
                  </p>
                ))}
                {!file.result.headers.includes("id") && <p className="text-xs text-(--g-red)">The file must have a header row with attribute names (id, title, description, link, image_link, availability, price, brand, condition).</p>}
              </div>
            )}
          </div>
        )}
        {opt.input === "SCHEDULED_FETCH" && <GTextField label="File URL" value={url} onChange={setUrl} placeholder="https://www.example.com/feed.csv" hint="Fetched daily at 2:00 AM" double={false} />}
        {opt.input === "GOOGLE_SHEETS" && <GBanner tone="info">Simulator: Google Sheets sources start empty. Paste rows into a CSV file and upload it instead.</GBanner>}
        {opt.input === "API" && <GBanner tone="info">Use the local Paperbid API (POST /api/v1/commands with google.merchant.product.insert) to send products.</GBanner>}
        {err && <p className="text-sm text-(--g-red)">{err}</p>}
      </div>
    </GDialog>
  );
}

// ---------------------------------------------------------------------------------------------
// Settings pages
// ---------------------------------------------------------------------------------------------

function RequirementRow({ label, done, action, detail }: { label: string; done: boolean; action: () => void; detail: string }) {
  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <div>
        <p className="flex items-center gap-2 text-sm font-medium">
          {done ? <CheckCircle2 className="size-4 text-(--g-green)" /> : <AlertTriangle className="size-4 text-(--g-yellow)" />}
          {label}
        </p>
        <p className="text-xs text-(--g-text-2)">{detail}</p>
      </div>
      {!done && (
        <GButton size="sm" variant="outline" onClick={action}>
          Complete
        </GButton>
      )}
    </li>
  );
}

export function BusinessInfoPage() {
  const { mc, gate } = useGate();
  const run = useGRun();
  if (gate) return gate;
  const m = mc.merchant!;
  return (
    <GPage title="Business info" width="narrow">
      <GCard title="About your business">
        <KeyValue items={[["Business name", m.businessName], ["Account name", m.name], ["Website", m.website], ["Merchant Center ID", m.id], ["Created", gDate(m.createdAt)]]} />
      </GCard>
      <GCard title="Requirements" className="mt-5">
        <ul className="divide-y divide-(--g-surface-3)">
          <RequirementRow label="Website verified" done={m.websiteVerified} detail="Prove you own your website" action={() => void run("google.merchant.website.verifyAndClaim", { merchantId: m.id }, { success: "Website verified and claimed", surface: "action" })} />
          <RequirementRow label="Website claimed" done={m.websiteClaimed} detail="Claiming links the website to this account" action={() => void run("google.merchant.website.verifyAndClaim", { merchantId: m.id }, { success: "Website verified and claimed", surface: "action" })} />
          <RequirementRow label="Phone number verified" done={m.phoneVerified} detail="Verify your business phone number" action={() => void run("google.merchant.businessInfo.update", { merchantId: m.id, phoneVerified: true }, { success: "Phone number verified", surface: "save" })} />
        </ul>
      </GCard>
    </GPage>
  );
}

export function ShippingReturnsPage() {
  const { mc, gate } = useGate();
  const run = useGRun();
  const [rate, setRate] = useState("5.99");
  const [free, setFree] = useState("50");
  const [days, setDays] = useState("30");
  if (gate) return gate;
  const m = mc.merchant!;
  return (
    <GPage title="Shipping and returns" width="narrow">
      <div className="space-y-5">
        <GCard title="Shipping policies" description="Shipping costs and delivery times shown with your products">
          {m.shippingConfigured ? (
            <p className="flex items-center gap-2 text-sm text-(--g-green)">
              <CheckCircle2 className="size-4" /> Standard shipping (US) is set up
            </p>
          ) : (
            <div className="grid max-w-md gap-3 sm:grid-cols-2">
              <GField label="Flat shipping rate">
                <GInput prefix="$" value={rate} onChange={(e) => setRate(e.target.value)} />
              </GField>
              <GField label="Free shipping over">
                <GInput prefix="$" value={free} onChange={(e) => setFree(e.target.value)} />
              </GField>
              <GButton variant="primary" className="sm:col-span-2 sm:w-fit" onClick={() => void run("google.merchant.businessInfo.update", { merchantId: m.id, shippingConfigured: true }, { success: "Shipping policy saved", surface: "save" })}>
                Save shipping policy
              </GButton>
            </div>
          )}
        </GCard>
        <GCard title="Return policies" description="Return windows shown with your products">
          {m.returnPolicyConfigured ? (
            <p className="flex items-center gap-2 text-sm text-(--g-green)">
              <CheckCircle2 className="size-4" /> Return policy (US) is set up
            </p>
          ) : (
            <div className="flex items-end gap-3">
              <GField label="Return window">
                <GInput className="w-32" suffix="days" value={days} onChange={(e) => setDays(e.target.value)} />
              </GField>
              <GButton variant="primary" onClick={() => void run("google.merchant.businessInfo.update", { merchantId: m.id, returnPolicyConfigured: true }, { success: "Return policy saved", surface: "save" })}>
                Save return policy
              </GButton>
            </div>
          )}
        </GCard>
      </div>
    </GPage>
  );
}

export function AppsServicesPage() {
  const { mc, gate } = useGate();
  const run = useGRun();
  const [cid, setCid] = useState("");
  if (gate) return gate;
  const m = mc.merchant!;
  const accounts = mc.googleAccounts;
  const target = cid || mc.accountId || accounts[0]?.id || "";
  return (
    <GPage title="Apps and services" subtitle="Link Merchant Center to other Google services" width="narrow">
      <GCard title="Google Ads" description="Link a Google Ads account to use your products in Shopping and Performance Max campaigns">
        <ul className="mb-4 space-y-2 text-sm">
          {m.linkedCustomerIds.map((id) => (
            <li key={id} className="flex items-center justify-between">
              <StatusDot tone="green" label={`Linked: ${id}`} />
              <GButton size="sm" variant="text" onClick={() => void run("google.merchant.link.remove", { merchantId: m.id, customerId: id }, { success: "Link removed" })}>
                Unlink
              </GButton>
            </li>
          ))}
          {m.pendingLinkCustomerIds.map((id) => (
            <li key={id}>
              <StatusDot tone="yellow" label={`Pending: ${id} (accept in Google Ads > Admin > Linked accounts)`} />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-2">
          <GField label="Google Ads customer ID">
            <GSelect className="w-64" value={target} onChange={(e) => setCid(e.target.value)} options={accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.id})` }))} />
          </GField>
          <GButton variant="primary" disabled={!target || m.linkedCustomerIds.includes(target) || m.pendingLinkCustomerIds.includes(target)} onClick={() => void run("google.merchant.link.request", { merchantId: m.id, customerId: target }, { success: "Link request sent", successDescription: "Accept it in Google Ads > Admin > Linked accounts.", surface: "action" })}>
            Link account
          </GButton>
        </div>
      </GCard>
    </GPage>
  );
}

export function PromotionsPage() {
  const { mc, gate } = useGate();
  if (gate) return gate;
  const promos = dataSources(mc).filter((d) => d.type === "PROMOTIONS");
  return (
    <GPage title="Promotions" subtitle="Show special offers with your products on Google">
      <GCard>
        {promos.length === 0 ? (
          <GEmpty title="No promotions yet" icon={<ShoppingBag className="size-10" />}>
            Add a promotions source in Settings &gt; Data sources, or use promotion assets in your Google Ads campaigns.
          </GEmpty>
        ) : (
          <ul className="space-y-2">
            {promos.map((p) => (
              <li key={p.id} className="text-sm">
                {p.name} · {num(p.itemsTotal)} promotions
              </li>
            ))}
          </ul>
        )}
      </GCard>
    </GPage>
  );
}

export function PerformancePage() {
  const { mc, gate } = useGate();
  const [range, setRange] = useState(28);
  const rows = useMemo(() => {
    if (!mc.state || !mc.merchant) return [];
    const from = new Date(new Date(mc.today + "T00:00:00Z").getTime() - range * 86_400_000).toISOString().slice(0, 10);
    const agg = new Map<string, { clicks: number; impressions: number; cost: number; conversions: number }>();
    const merchantId = mc.merchant.id;
    // Product rows across every linked Google Ads account; rollups are spread over the days in range.
    for (const r of selectStats(mc.state, { customerId: null, range: { from, to: mc.today }, grain: "product", where: (x) => !x.keys?.merchantId || x.keys.merchantId === merchantId })) {
      const k = r.keys?.offerId ?? "";
      const a = agg.get(k) ?? { clicks: 0, impressions: 0, cost: 0, conversions: 0 };
      a.clicks += r.metrics.clicks ?? 0;
      a.impressions += r.metrics.impressions ?? 0;
      a.cost += r.metrics.spend ?? 0;
      a.conversions += r.metrics.conversions ?? 0;
      agg.set(k, a);
    }
    return [...agg.entries()].map(([offerId, m]) => ({ offerId, title: Object.values(mc.g.merchant.products).find((p) => p.offerId === offerId && p.merchantId === mc.merchant!.id)?.title ?? offerId, ...m })).sort((a, b) => b.clicks - a.clicks);
  }, [mc.state, mc.merchant, mc.today, mc.g, range]);
  if (gate) return gate;
  const t = rows.reduce((a, r) => ({ clicks: a.clicks + r.clicks, impressions: a.impressions + r.impressions }), { clicks: 0, impressions: 0 });
  return (
    <GPage title="Performance" subtitle="Clicks and impressions for your products from ads on Google" actions={<GSelect className="w-40" value={String(range)} onChange={(e) => setRange(Number(e.target.value))} options={[{ value: "7", label: "Last 7 days" }, { value: "28", label: "Last 28 days" }, { value: "90", label: "Last 90 days" }]} />}>
      <div className="mb-4 grid grid-cols-3 gap-3">
        <div className="rounded-lg border border-(--g-border) bg-(--g-surface) px-4 py-3">
          <p className="text-xs text-(--g-text-2)">Clicks</p>
          <p className="text-2xl">{num(t.clicks)}</p>
        </div>
        <div className="rounded-lg border border-(--g-border) bg-(--g-surface) px-4 py-3">
          <p className="text-xs text-(--g-text-2)">Impressions</p>
          <p className="text-2xl">{num(t.impressions)}</p>
        </div>
        <div className="rounded-lg border border-(--g-border) bg-(--g-surface) px-4 py-3">
          <p className="text-xs text-(--g-text-2)">CTR</p>
          <p className="text-2xl">{pct(t.impressions ? t.clicks / t.impressions : 0)}</p>
        </div>
      </div>
      <GCard padded={false}>
        <GTable
          rows={rows}
          rowKey={(r) => r.offerId}
          empty={<GEmpty title="No performance data yet">Run a Shopping or Performance Max campaign with your products to see clicks here.</GEmpty>}
          columns={[
            { id: "t", header: "Product", cell: (r) => r.title },
            { id: "c", header: "Clicks", align: "right", cell: (r) => num(r.clicks) },
            { id: "i", header: "Impressions", align: "right", cell: (r) => num(r.impressions) },
            { id: "ctr", header: "CTR", align: "right", cell: (r) => pct(r.impressions ? r.clicks / r.impressions : 0) },
            { id: "cost", header: "Ad cost", align: "right", cell: (r) => money(r.cost) },
          ]}
        />
      </GCard>
    </GPage>
  );
}
