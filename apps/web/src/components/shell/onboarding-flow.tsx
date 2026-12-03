"use client";
// /onboarding: pick a brand (fictional or your own), choose paper money, create a brand plus
// one Meta ad account and one Google Ads account via engine commands.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Building2, Check, ChevronRight, KeyRound } from "lucide-react";
import type { Brand, SimState } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { cn } from "@/components/ui/cn";
import { fictionalBrands, type FictionalBrandTemplate } from "./engine-compat";
import { usePaperbidKeys } from "./keys";
import { fmtMoney0 } from "./format";
import { PLATFORM_HOME } from "./deep-link";
import { CHAOS_LEVELS } from "./chaos";

const FUND_PRESETS = [
  { amount: 1_000, note: "A tight small-business test budget" },
  { amount: 5_000, note: "Room for a few weeks of testing" },
  { amount: 10_000, note: "A typical first-quarter budget" },
  { amount: 50_000, note: "Scale up and see what breaks" },
];

export const VERTICALS = [
  { value: "apparel", label: "Apparel and accessories" },
  { value: "beauty", label: "Beauty and personal care" },
  { value: "home", label: "Home and garden" },
  { value: "food_beverage", label: "Food and beverage" },
  { value: "health_wellness", label: "Health and wellness" },
  { value: "pets", label: "Pets" },
  { value: "fitness", label: "Sports and fitness" },
  { value: "local_services", label: "Local services" },
  { value: "b2b_saas", label: "B2B software" },
  { value: "education", label: "Education and courses" },
  { value: "finance", label: "Finance and insurance" },
  { value: "travel", label: "Travel and hospitality" },
  { value: "other", label: "Something else" },
];

const LOCATIONS = [
  { value: "2840", label: "United States" },
  { value: "2124", label: "Canada" },
  { value: "2826", label: "United Kingdom" },
  { value: "2036", label: "Australia" },
];

type Choice = { kind: "fictional"; template: FictionalBrandTemplate } | { kind: "byo"; brand: Brand };

interface ByoForm {
  name: string;
  website: string;
  description: string;
  vertical: string;
  aov: string;
  seedKeywords: string;
  locationCode: string;
  /** null = not edited yet, use the saved key. */
  login: string | null;
  password: string | null;
  remember: boolean;
}

/** Find a brand id from a command result, falling back to a before/after diff. */
function newBrandId(before: SimState, after: SimState, data: unknown): string | null {
  const d = data as { id?: unknown; brandId?: unknown; brand?: { id?: unknown } } | undefined;
  const id = d?.id ?? d?.brandId ?? d?.brand?.id;
  if (typeof id === "string" && after.brands[id]) return id;
  const added = Object.keys(after.brands).filter((k) => !before.brands[k]);
  return added.at(-1) ?? null;
}

export function OnboardingFlow() {
  const { state, client, dispatch } = useSim();
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [tab, setTab] = useState<"fictional" | "byo">("fictional");
  const [choice, setChoice] = useState<Choice | null>(null);
  const [funds, setFunds] = useState(10_000);
  const [customFunds, setCustomFunds] = useState("");
  const [wsName, setWsName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ meta?: string; google?: string; brand: string } | null>(null);
  const templates = useMemo(() => fictionalBrands(), []);
  const alreadySetUp = !!state && Object.keys(state.accounts).length > 0;
  const brandName = choice ? (choice.kind === "fictional" ? choice.template.name : choice.brand.name) : "";

  const pickTemplate = (t: FictionalBrandTemplate) => {
    setChoice({ kind: "fictional", template: t });
    setWsName(t.name);
    setStep(2);
  };

  const create = async () => {
    if (!choice || !state) return;
    setCreating(true);
    setCreateError(null);
    try {
      // A workspace that already has accounts stays as it is: start a fresh one.
      let base = state;
      if (alreadySetUp) base = await client.createWorkspace({ name: wsName || brandName });
      else if (wsName && wsName !== base.name) {
        const r = await dispatch({ type: "workspace.rename", payload: { name: wsName.slice(0, 100) } });
        if (r.ok) base = r.state;
      }
      const brandCmd =
        choice.kind === "fictional"
          ? { type: "brand.addFictional", payload: { templateId: choice.template.id } }
          : { type: "brand.add", payload: { brand: choice.brand } };
      const br = await dispatch(brandCmd);
      if (!br.ok) {
        throw new Error(
          br.error?.code === "unknown_command"
            ? "Brands aren't available in this build yet (the market system hasn't shipped). Try again after updating Paperbid."
            : (br.error?.message ?? "Couldn't add the brand."),
        );
      }
      const brandId = newBrandId(base, br.state, br.data);
      if (!brandId) throw new Error("The brand was added but its id couldn't be found.");
      const name = br.state.brands[brandId]?.name ?? brandName;
      const ids: { meta?: string; google?: string; brand: string } = { brand: name };
      for (const platform of ["meta", "google"] as const) {
        const r = await dispatch<{ id: string }>({
          type: "account.create",
          payload: { platform, name: platform === "meta" ? `${name} Ad Account` : name, brandId, startingFunds: funds },
        });
        if (!r.ok) throw new Error(r.error?.message ?? `Couldn't create the ${platform === "meta" ? "Meta" : "Google Ads"} account.`);
        ids[platform] = r.data?.id;
      }
      setCreated(ids);
      setStep(3);
      toast({ title: "Workspace ready", description: `${name} has ${fmtMoney0(funds * 2)} in paper money across two ad accounts.`, variant: "success" });
    } catch (e) {
      setCreateError((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const STEPS = [
    { n: 1, label: "Business", hint: "Who you're advertising for" },
    { n: 2, label: "Ad accounts", hint: "Paper money to start with" },
    { n: 3, label: "Finish", hint: "Open the platforms" },
  ] as const;
  const newAccounts = created && state ? [created.meta, created.google].map((id) => (id ? state.accounts[id] : undefined)).filter((a) => !!a) : [];

  return (
    <main className="ps-surface flex-1">
      <div className="mx-auto w-full max-w-[1080px] px-4 pb-16 pt-6 sm:px-6">
        <h1 className="ps-display text-2xl">Set up your business</h1>
        <p className="mt-0.5 text-sm text-ps-ink-3">Paperbid creates one simulated Meta ad account and one Google Ads account for the business you choose.</p>

        <div className="mt-5 grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-lg border border-ps-rule bg-ps-card shadow-[0_1px_2px_rgb(29_33_41/0.06)] lg:grid-cols-[15rem_minmax(0,1fr)]">
          <ol className="flex gap-4 overflow-x-auto border-b border-ps-rule bg-ps-paper/50 px-4 py-3 lg:flex-col lg:gap-1 lg:border-b-0 lg:border-r lg:px-3 lg:py-4" aria-label="Setup steps">
            {STEPS.map(({ n, label, hint }) => {
              const done = step > n;
              const current = step === n;
              return (
                <li key={label} className={cn("flex shrink-0 items-start gap-2.5 rounded-md lg:px-2 lg:py-2", current && "lg:bg-ps-card")} aria-current={current ? "step" : undefined}>
                  <span
                    className={cn(
                      "ps-tnum mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                      current ? "bg-ps-primary text-ps-primary-ink" : done ? "bg-ps-money text-ps-money-ink" : "border border-ps-rule-strong text-ps-ink-3",
                    )}
                  >
                    {done ? <Check className="size-3" aria-label="Done" /> : n}
                  </span>
                  <span>
                    <span className={cn("block text-sm", current ? "font-semibold text-ps-ink" : done ? "text-ps-ink" : "text-ps-ink-3")}>{label}</span>
                    <span className="hidden text-xs text-ps-ink-3 lg:block">{hint}</span>
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="min-w-0">
            {step === 1 && (
              <section aria-labelledby="ob-brand" className="p-5 sm:p-6">
                <h2 id="ob-brand" className="text-lg font-semibold">
                  Who are you advertising for?
                </h2>
                <p className="mt-1 max-w-2xl text-sm text-ps-ink-2">
                  Every campaign needs a business behind it. Pick a fictional business with a ready-made market, or describe your own and Paperbid models its search demand.
                </p>
                {alreadySetUp && (
                  <p className="mt-4 rounded-md border border-ps-rule bg-ps-paper px-3 py-2 text-sm text-ps-ink-2">
                    <span className="font-semibold text-ps-ink">{state?.name}</span> is already set up. Finishing this creates a new workspace; your current one stays as it is.{" "}
                    <Link href="/home" className="font-semibold text-ps-primary hover:underline">
                      Back to Home
                    </Link>
                  </p>
                )}
                <Tabs
                  className="mt-5"
                  label="Brand source"
                  value={tab}
                  onChange={(v) => setTab(v as "fictional" | "byo")}
                  items={[
                    { id: "fictional", label: "Fictional business" },
                    { id: "byo", label: "My own business" },
                  ]}
                />
                <div className="pt-4">
                  {tab === "fictional" ? (
                    <FictionalPicker templates={templates} onPick={pickTemplate} onByo={() => setTab("byo")} />
                  ) : (
                    <ByoBrandForm
                      onFictional={() => setTab("fictional")}
                      onBuilt={(brand) => {
                        setChoice({ kind: "byo", brand });
                        setWsName(brand.name);
                        setStep(2);
                      }}
                    />
                  )}
                </div>
              </section>
            )}

            {step === 2 && choice && (
              <section aria-labelledby="ob-funds">
                <div className="grid gap-8 p-5 sm:p-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
                  <div>
                    <h2 id="ob-funds" className="text-lg font-semibold">
                      How much paper money?
                    </h2>
                    <p className="mt-1 max-w-2xl text-sm text-ps-ink-2">
                      Each ad account starts with this balance. Spend draws it down and ads stop when it runs out, until you add more. None of it is real.
                    </p>
                    <div className="mt-4 divide-y divide-ps-rule rounded-md border border-ps-rule" role="radiogroup" aria-label="Starting paper money per account">
                      {FUND_PRESETS.map((p) => {
                        const selected = funds === p.amount && !customFunds;
                        return (
                          <button
                            key={p.amount}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => {
                              setFunds(p.amount);
                              setCustomFunds("");
                            }}
                            className={cn("ps-focus flex w-full items-center gap-3 px-3 py-2.5 text-left", selected ? "bg-ps-primary/[0.06]" : "hover:bg-ps-paper")}
                          >
                            <span
                              aria-hidden="true"
                              className={cn("inline-flex size-4 shrink-0 items-center justify-center rounded-full border", selected ? "border-ps-primary" : "border-ps-rule-strong")}
                            >
                              {selected && <span className="size-2 rounded-full bg-ps-primary" />}
                            </span>
                            <span className="ps-tnum w-24 shrink-0 text-sm font-semibold">{fmtMoney0(p.amount)}</span>
                            <span className="text-sm text-ps-ink-2">{p.note}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <Field label="Or a custom amount" hint="Up to $10,000,000 per account.">
                        {(p) => (
                          <Input
                            {...p}
                            prefix="$"
                            inputMode="decimal"
                            placeholder="2,500"
                            value={customFunds}
                            onChange={(e) => {
                              setCustomFunds(e.target.value);
                              const v = Number(e.target.value.replace(/[$,\s]/g, ""));
                              if (Number.isFinite(v) && v > 0 && v <= 10_000_000) setFunds(v);
                            }}
                          />
                        )}
                      </Field>
                      <Field label="Workspace name" hint="You can have several workspaces, one per brand or experiment.">
                        {(p) => <Input {...p} value={wsName} maxLength={100} onChange={(e) => setWsName(e.target.value)} />}
                      </Field>
                    </div>
                    {createError && (
                      <p role="alert" className="mt-4 rounded-md border border-ps-alert/40 bg-ps-alert-soft px-3 py-2 text-sm text-ps-ink">
                        {createError}
                      </p>
                    )}
                  </div>
                  <aside aria-label="Accounts to create" className="self-start rounded-md border border-ps-rule">
                    <p className="border-b border-ps-rule px-3 py-2 text-sm font-semibold">Accounts to create</p>
                    <dl className="ps-tnum divide-y divide-ps-rule text-sm">
                      <div className="flex justify-between gap-3 px-3 py-2">
                        <dt className="min-w-0">
                          <span className="block truncate">{brandName} Ad Account</span>
                          <span className="block text-xs text-ps-ink-3">Meta Ads (simulated)</span>
                        </dt>
                        <dd className="font-semibold">{fmtMoney0(funds)}</dd>
                      </div>
                      <div className="flex justify-between gap-3 px-3 py-2">
                        <dt className="min-w-0">
                          <span className="block truncate">{brandName}</span>
                          <span className="block text-xs text-ps-ink-3">Google Ads (simulated)</span>
                        </dt>
                        <dd className="font-semibold">{fmtMoney0(funds)}</dd>
                      </div>
                      <div className="flex justify-between gap-3 bg-ps-paper/60 px-3 py-2">
                        <dt className="text-ps-ink-2">Total paper money</dt>
                        <dd className="font-semibold">{fmtMoney0(funds * 2)}</dd>
                      </div>
                    </dl>
                    <p className="border-t border-ps-rule px-3 py-2 text-xs text-ps-ink-3">Everything stays in this browser. Add more paper money any time from the top bar.</p>
                  </aside>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ps-rule bg-ps-paper/40 px-5 py-3 sm:px-6">
                  <Button variant="secondary" icon={<ArrowLeft className="size-4" aria-hidden="true" />} onClick={() => setStep(1)}>
                    Back
                  </Button>
                  {/* Disabled until the workspace has loaded (local mode fetches it from the server), so an early click is never silently dropped. */}
                  <Button variant="primary" loading={creating} disabled={!state || !choice} onClick={() => void create()}>
                    Create ad accounts
                  </Button>
                </div>
              </section>
            )}

            {step === 3 && created && (
              <section aria-labelledby="ob-done">
                <div className="p-5 sm:p-6">
                  <h2 id="ob-done" className="text-lg font-semibold">
                    {created.brand} is set up
                  </h2>
                  <p className="mt-1 max-w-2xl text-sm text-ps-ink-2">
                    The sim clock is paused until you move it. Build a campaign, then fast-forward from the top bar to watch it deliver: learning phase, auction swings and all.
                  </p>
                  <div className="relative mt-4 overflow-hidden rounded-md border border-ps-rule">
                    <table className="ps-tnum w-full text-sm">
                      <thead>
                        <tr className="border-b border-ps-rule bg-ps-paper/60 text-left text-xs text-ps-ink-3">
                          <th scope="col" className="px-3 py-2 font-medium">Ad account</th>
                          <th scope="col" className="px-3 py-2 text-right font-medium">Paper money</th>
                          <th scope="col" className="px-3 py-2"><span className="sr-only">Open</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ps-rule">
                        {newAccounts.map((a) => (
                          <tr key={a!.id}>
                            <td className="px-3 py-2.5">
                              <span className="block font-semibold">{a!.name}</span>
                              <span className="block text-xs text-ps-ink-3">
                                {a!.platform === "meta" ? "Meta Ads" : "Google Ads"} (simulated) · {a!.id}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold">{fmtMoney0(a!.balance)}</td>
                            <td className="px-3 py-2.5 text-right">
                              <Link href={PLATFORM_HOME[a!.platform]} className="ps-focus rounded text-sm font-semibold text-ps-primary hover:underline">
                                Open {a!.platform === "meta" ? "Ads Manager" : "Google Ads"}
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <ChaosNotice />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ps-rule bg-ps-paper/40 px-5 py-3 sm:px-6">
                  <Link href="/learn" className="ps-focus rounded text-sm font-semibold text-ps-primary hover:underline">
                    Try a guided scenario instead
                  </Link>
                  <Button variant="primary" onClick={() => router.push("/home")}>
                    Go to Home
                  </Button>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

/** New workspaces start with Realistic chaos; say so, and offer a calm first walkthrough. */
function ChaosNotice() {
  const { state, dispatch } = useSim();
  const [busy, setBusy] = useState(false);
  const level = state?.settings.chaosLevel ?? 1;
  const set = async (chaosLevel: 0 | 1) => {
    setBusy(true);
    const r = await dispatch({ type: "settings.update", payload: { chaosLevel } });
    setBusy(false);
    if (r.ok) toast({ title: chaosLevel === 0 ? "Chaos is off" : "Realistic mode is on", description: chaosLevel === 0 ? "Turn it back on any time in Settings > Simulation." : "The platforms will occasionally glitch, like the real ones.", variant: "success" });
    else toast({ title: "Couldn't change the setting", description: r.error?.message, variant: "error" });
  };
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-md border border-ps-rule px-3 py-3 sm:flex-row sm:items-center">
      <div className="flex-1">
        <p className="text-sm font-semibold">Simulated glitches: {CHAOS_LEVELS.find((c) => c.level === level)?.name ?? "Realistic"}</p>
        <p className="text-sm text-ps-ink-2">
          {level === 0
            ? "Nothing will go wrong on purpose. Turn Realistic on in Settings > Simulation once you're comfortable."
            : "Like the real platforms, saves sometimes fail, ad review runs slow and reporting lags. If you see an error, it may be on purpose. You can turn it off for a first walkthrough."}
        </p>
      </div>
      {level === 0 ? (
        <Button size="sm" loading={busy} onClick={() => void set(1)}>
          Turn Realistic on
        </Button>
      ) : (
        <Button size="sm" loading={busy} onClick={() => void set(0)}>
          Turn glitches off for now
        </Button>
      )}
    </div>
  );
}

function FictionalPicker({ templates, onPick, onByo }: { templates: FictionalBrandTemplate[]; onPick: (t: FictionalBrandTemplate) => void; onByo: () => void }) {
  if (!templates.length)
    return (
      <EmptyState
        icon={<Building2 aria-hidden="true" />}
        title="Fictional brands aren't in this build yet"
        description="The market system that ships the fictional brands hasn't landed. You can still bring your own business."
        action={
          <Button variant="primary" onClick={onByo}>
            Use my own business
          </Button>
        }
      />
    );
  return (
    <ul className="divide-y divide-ps-rule rounded-md border border-ps-rule" aria-label="Fictional businesses">
      {templates.map((t) => (
        <li key={t.id}>
          <button type="button" onClick={() => onPick(t)} className="ps-focus group flex w-full items-center gap-4 px-3 py-3 text-left hover:bg-ps-paper">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ps-ink group-hover:text-ps-primary">{t.name}</span>
              <span className="block truncate text-sm text-ps-ink-2">{t.description}</span>
            </span>
            <span className="hidden w-44 shrink-0 text-sm text-ps-ink-2 md:block">{t.vertical ? (VERTICALS.find((v) => v.value === t.vertical)?.label ?? sentenceCase(t.vertical.replace(/_/g, " "))) : ""}</span>
            {typeof t.aov === "number" && <span className="ps-tnum hidden w-36 shrink-0 whitespace-nowrap text-right text-sm text-ps-ink-3 sm:block">Avg. order {fmtMoney0(t.aov)}</span>}
            <ChevronRight className="size-4 shrink-0 text-ps-ink-3" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function ByoBrandForm({ onBuilt, onFictional }: { onBuilt: (b: Brand) => void; onFictional: () => void }) {
  const [keys, setKeys] = usePaperbidKeys();
  const [f, setF] = useState<ByoForm>(() => ({
    name: "",
    website: "",
    description: "",
    vertical: "",
    aov: "",
    seedKeywords: "",
    locationCode: "2840",
    login: null,
    password: null,
    remember: true,
  }));
  const login = f.login ?? keys.dataforseo?.login ?? "";
  const password = f.password ?? keys.dataforseo?.password ?? "";
  const [errors, setErrors] = useState<Partial<Record<keyof ByoForm, string>>>({});
  const [busy, setBusy] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const set = <K extends keyof ByoForm>(k: K, v: ByoForm[K]) => setF((x) => ({ ...x, [k]: v }));

  const submit = async () => {
    const seeds = f.seedKeywords
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const aov = Number(f.aov.replace(/[$,\s]/g, ""));
    const e: typeof errors = {};
    if (!f.name.trim()) e.name = "Enter your business name.";
    if (!/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(f.website.trim()) && !/^[^\s.]+\.[^\s]+$/.test(f.website.trim())) e.website = "Enter a website like example.com.";
    if (f.description.trim().length < 10) e.description = "Describe what you sell in a sentence or two.";
    if (!f.vertical) e.vertical = "Choose the closest category.";
    if (!Number.isFinite(aov) || aov <= 0) e.aov = "Enter your average order or lead value in USD.";
    if (seeds.length === 0) e.seedKeywords = "Add at least one keyword people would search to find you.";
    if (seeds.length > 20) e.seedKeywords = "Use 20 seed keywords or fewer.";
    if (!login || !password) e.login = "DataForSEO login and password are required to model your market.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setFatal(null);
    try {
      if (f.remember) setKeys({ ...keys, dataforseo: { login, password } });
      const website = /^https?:\/\//i.test(f.website.trim()) ? f.website.trim() : `https://${f.website.trim()}`;
      const mod = await loadByo();
      const brand = await mod.buildByoBrand(
        { name: f.name.trim(), website, description: f.description.trim(), vertical: f.vertical, aov, seedKeywords: seeds, locationCode: Number(f.locationCode) },
        { login, password },
      );
      onBuilt(brand);
    } catch (err) {
      setFatal((err as Error).message || "Couldn't build your market from DataForSEO.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="grid gap-x-8 gap-y-5 lg:grid-cols-[1fr_320px]"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      noValidate
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Business name" error={errors.name}>
          {(p) => <Input {...p} value={f.name} onChange={(e) => set("name", e.target.value)} autoComplete="organization" />}
        </Field>
        <Field label="Website" error={errors.website}>
          {(p) => <Input {...p} value={f.website} onChange={(e) => set("website", e.target.value)} placeholder="example.com" inputMode="url" />}
        </Field>
        <Field label="What do you sell?" error={errors.description} className="sm:col-span-2">
          {(p) => (
            <Textarea {...p} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="Small-batch hot sauces shipped nationwide, sold in 3-packs." />
          )}
        </Field>
        <Field label="Category" error={errors.vertical}>
          {(p) => <Select {...p} options={VERTICALS} placeholder="Choose a category" value={f.vertical} onChange={(e) => set("vertical", e.target.value)} />}
        </Field>
        <Field label="Average order or lead value" error={errors.aov} hint="What one sale or lead is worth to you, in USD.">
          {(p) => <Input {...p} prefix="$" inputMode="decimal" value={f.aov} onChange={(e) => set("aov", e.target.value)} placeholder="45" />}
        </Field>
        <Field
          label="Seed keywords"
          error={errors.seedKeywords}
          hint="One per line or comma separated. We pull real search volume and CPCs for these and related terms."
          className="sm:col-span-2"
        >
          {(p) => (
            <Textarea {...p} value={f.seedKeywords} onChange={(e) => set("seedKeywords", e.target.value)} placeholder={"hot sauce gift set\nsmall batch hot sauce"} />
          )}
        </Field>
        <Field label="Market">
          {(p) => <Select {...p} options={LOCATIONS} value={f.locationCode} onChange={(e) => set("locationCode", e.target.value)} />}
        </Field>
      </div>
      <aside className="flex flex-col gap-4 rounded-md border border-ps-rule bg-ps-paper/50 p-4">
        <div className="flex items-center gap-2">
          <KeyRound className="size-4 text-ps-ink-3" aria-hidden="true" />
          <p className="font-semibold">DataForSEO keys</p>
        </div>
        <p className="text-sm text-ps-ink-2">
          Your market is modeled from real keyword data. Paperbid calls DataForSEO with your own API login (pay as you go, usually a few cents for this). Keys stay in this
          browser&apos;s local storage and are never saved in your workspace or sent to Paperbid.
        </p>
        <Field label="API login" error={errors.login}>
          {(p) => <Input {...p} value={login} onChange={(e) => set("login", e.target.value)} autoComplete="off" spellCheck={false} />}
        </Field>
        <Field label="API password">
          {(p) => <Input {...p} type="password" value={password} onChange={(e) => set("password", e.target.value)} autoComplete="off" />}
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.remember} onChange={(e) => set("remember", e.target.checked)} className="size-4 accent-[var(--ps-primary)]" />
          Remember on this device
        </label>
        <a href="https://app.dataforseo.com/api-access" target="_blank" rel="noreferrer" className="text-sm font-medium text-ps-primary hover:underline">
          Find your API login at DataForSEO
        </a>
      </aside>
      <div className="lg:col-span-2">
        {fatal && (
          <p role="alert" className="mb-4 rounded-md border border-ps-alert/40 bg-ps-alert-soft px-3 py-2 text-sm">
            {fatal}
          </p>
        )}
        <Button type="submit" variant="primary" loading={busy}>
          {busy ? "Modeling your market" : "Model my market"}
        </Button>
        <p className="mt-2 text-sm text-ps-ink-3">
          No keys?{" "}
          <button type="button" onClick={onFictional} className="ps-focus rounded font-medium text-ps-primary hover:underline">
            Pick a fictional brand
          </button>{" "}
          instead.
        </p>
      </div>
    </form>
  );
}

const sentenceCase = (v: string) => (v ? v[0].toUpperCase() + v.slice(1) : v);

type ByoModule = {
  buildByoBrand: (
    input: { name: string; website: string; description: string; vertical: string; aov: number; seedKeywords: string[]; locationCode?: number },
    creds: { login: string; password: string },
  ) => Promise<Brand>;
};

/** The market team's helper (src/lib/market/byo.ts, fixed contract in docs/ARCHITECTURE.md). */
async function loadByo(): Promise<ByoModule> {
  try {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore -- resolved once the market team ships src/lib/market/byo.ts
    const mod = (await import("@/lib/market/byo")) as Partial<ByoModule>;
    if (typeof mod.buildByoBrand !== "function") throw new Error("missing");
    return mod as ByoModule;
  } catch {
    throw new Error("Bring-your-own brands aren't available in this build yet. Pick a fictional brand for now.");
  }
}
