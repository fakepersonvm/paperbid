"use client";
// OWNER: meta ui-create. Fixed contract (docs/platforms/meta.md 6.3).
// Mirrors Ads Manager's "Create new campaign" flow (verified 2026-11):
//   1. Buying type (Auction / Reservation) + "Choose a campaign objective" (the 6 ODAX objectives with
//      "Good for" examples). https://www.facebook.com/business/help/1438417719786914
//   2. For Sales, App promotion and Leads: "Choose a campaign setup" with the Advantage+ (automation-first)
//      setup preselected and Manual as the alternative. The 2025-2026 Advantage+ campaign experience
//      replaced ASC/AAC and made Advantage+ the default for these objectives.
//      https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns.md
//   "Continue" creates the campaign, an ad set and an ad as drafts (meta.campaign.createWithChildren)
//   and the host opens the edit view.

import { useState } from "react";
import { ArrowLeft, Check, Filter, Megaphone, MessageCircle, MousePointerClick, ShoppingBag, Smartphone, Sparkles, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useMetaRun } from "@/lib/meta/create/hooks";
import { META_OBJECTIVES, OBJECTIVES, type MetaObjective } from "@/lib/meta/create/engine";
import { MBanner, MButton, MDialog, MSelect, InfoTip } from "./ui/primitives";

export interface CreateCampaignDialogProps {
  accountId: string;
  open: boolean;
  onClose(): void;
  /** Called after meta.campaign.createWithChildren succeeds; host opens the edit view/panel. */
  onCreated(ids: { campaignId: string; adSetId: string; adId: string }): void;
}

const ICONS: Record<string, LucideIcon> = {
  megaphone: Megaphone,
  "mouse-pointer-click": MousePointerClick,
  "message-circle": MessageCircle,
  filter: Filter,
  smartphone: Smartphone,
  "shopping-bag": ShoppingBag,
};

/** Default daily budget Ads Manager pre-fills for new campaigns (sim choice, USD). */
const DEFAULT_DAILY_BUDGET = 20;

export function CreateCampaignDialog({ accountId, open, onClose, onCreated }: CreateCampaignDialogProps) {
  const run = useMetaRun();
  const [step, setStep] = useState<"objective" | "setup">("objective");
  const [objective, setObjective] = useState<MetaObjective | null>(null);
  const [buyingType, setBuyingType] = useState<"AUCTION" | "RESERVED">("AUCTION");
  const [setup, setSetup] = useState<"advantage" | "manual">("advantage");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setStep("objective");
    setObjective(null);
    setBuyingType("AUCTION");
    setSetup("advantage");
    setError(null);
  };
  const close = () => {
    reset();
    onClose();
  };

  const info = objective ? OBJECTIVES[objective] : null;
  const reservationAllowed = objective === "OUTCOME_AWARENESS" || objective === "OUTCOME_ENGAGEMENT";

  const create = async () => {
    if (!objective || !info) return;
    setBusy(true);
    setError(null);
    const advantagePlusSetup = info.advantagePlusEligible && setup === "advantage";
    const label = info.label;
    const cbo = advantagePlusSetup;
    const r = await run<{ campaignId: string; adSetId: string; adId: string }>(
      {
        type: "meta.campaign.createWithChildren",
        payload: {
          accountId,
          asDraft: true,
          campaign: {
            name: `New ${label} Campaign`,
            objective,
            buyingType: reservationAllowed ? buyingType : "AUCTION",
            specialAdCategories: [],
            specialAdCategoryCountries: [],
            advantagePlusSetup,
            advantageCampaignBudget: cbo,
            ...(cbo ? { budget: { type: "DAILY", amount: DEFAULT_DAILY_BUDGET }, bidStrategy: "LOWEST_COST_WITHOUT_CAP" } : {}),
            status: "ACTIVE",
          },
          adSet: { name: `New ${label} Ad Set`, ...(cbo ? {} : { budget: { type: "DAILY", amount: DEFAULT_DAILY_BUDGET } }) },
          ad: { name: `New ${label} Ad` },
        },
      },
      { quiet: true },
    );
    setBusy(false);
    if (!r.ok || !r.data) {
      setError(r.error?.code === "unknown_command" ? "Campaign creation isn't available in this build yet (meta.campaign.createWithChildren)." : r.error?.message ?? "Something went wrong.");
      return;
    }
    const ids = r.data;
    reset();
    onCreated(ids);
  };

  const next = () => {
    if (!info) return;
    if (info.advantagePlusEligible && step === "objective") setStep("setup");
    else void create();
  };

  return (
    <MDialog
      open={open}
      onClose={close}
      width="max-w-3xl"
      title={step === "objective" ? "Create new campaign" : "Choose a campaign setup"}
      subtitle={step === "setup" && info ? `${info.label} objective` : undefined}
      footer={
        <>
          {step === "setup" && (
            <MButton variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => setStep("objective")} className="mr-auto">
              Back
            </MButton>
          )}
          <MButton variant="secondary" onClick={close}>
            Cancel
          </MButton>
          <MButton variant="primary" disabled={!objective} loading={busy} onClick={next}>
            Continue
          </MButton>
        </>
      }
    >
      {error && (
        <MBanner tone="error" title="Couldn't create campaign" className="mb-3">
          {error}
        </MBanner>
      )}
      {step === "objective" ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <label htmlFor="buying-type" className="flex items-center gap-1.5 text-[13px] font-semibold">
              Buying type <InfoTip text="Auction buying gives you more choice and efficiency. Reservation lets you plan and buy campaigns in advance with predictable reach and frequency (Awareness and Engagement only)." />
            </label>
            <MSelect
              id="buying-type"
              className="w-56"
              value={buyingType}
              onChange={(e) => setBuyingType(e.target.value as "AUCTION" | "RESERVED")}
              options={[
                { value: "AUCTION", label: "Auction" },
                { value: "RESERVED", label: "Reservation", disabled: !!objective && !reservationAllowed },
              ]}
            />
          </div>
          <div className="grid gap-4 md:grid-cols-[1fr_1.1fr]">
            <div>
              <p className="mb-2 text-[13px] font-semibold">Choose a campaign objective</p>
              <div className="space-y-1" role="radiogroup" aria-label="Campaign objective">
                {META_OBJECTIVES.map((id) => {
                  const o = OBJECTIVES[id];
                  const Icon = ICONS[o.icon] ?? Megaphone;
                  const sel = objective === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={sel}
                      onClick={() => {
                        setObjective(id);
                        if (!(id === "OUTCOME_AWARENESS" || id === "OUTCOME_ENGAGEMENT")) setBuyingType("AUCTION");
                      }}
                      onDoubleClick={() => {
                        setObjective(id);
                        if (!OBJECTIVES[id].advantagePlusEligible) void create();
                        else setStep("setup");
                      }}
                      className={cn("flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors", sel ? "border-(--m-blue) bg-(--m-sel)" : "border-transparent hover:bg-(--m-hover)")}
                    >
                      <span className={cn("flex size-5 items-center justify-center rounded-full border-2", sel ? "border-(--m-blue)" : "border-(--m-gray-dot)")}>{sel && <span className="size-2.5 rounded-full bg-(--m-blue)" />}</span>
                      <span className={cn("flex size-8 items-center justify-center rounded-lg", sel ? "bg-(--m-blue) text-(--m-on-blue)" : "bg-(--m-rule-2) text-(--m-ink-2)")}>
                        <Icon className="size-4" aria-hidden />
                      </span>
                      <span className="text-sm font-semibold">{o.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="rounded-lg bg-(--m-card-2) p-4">
              {info ? (
                <div>
                  <div className="mb-3 flex aspect-[16/7] items-center justify-center rounded-lg bg-gradient-to-br from-(--m-blue-soft) to-(--m-sel)">
                    {(() => {
                      const Icon = ICONS[info.icon] ?? Megaphone;
                      return <Icon className="size-12 text-(--m-blue)" aria-hidden />;
                    })()}
                  </div>
                  <p className="text-[15px] font-bold">{info.label}</p>
                  <p className="mt-1 text-[13px] leading-5 text-(--m-ink-2)">{info.description}</p>
                  <p className="mt-3 text-[13px] font-semibold">Good for:</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {info.goodFor.map((g) => (
                      <span key={g} className="rounded-full bg-(--m-card) px-2.5 py-1 text-[12px] text-(--m-ink-2) ring-1 ring-(--m-rule)">
                        {g}
                      </span>
                    ))}
                  </div>
                  {info.advantagePlusEligible && (
                    <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-4 text-(--m-ink-2)">
                      <Sparkles className="mt-0.5 size-3.5 shrink-0 text-(--m-blue)" aria-hidden />
                      Advantage+ campaign setup is available for this objective.
                    </p>
                  )}
                </div>
              ) : (
                <p className="py-16 text-center text-[13px] text-(--m-ink-3)">Select an objective to see what it&apos;s good for.</p>
              )}
            </div>
          </div>
        </div>
      ) : (
        info && (
          <div className="space-y-3">
            <p className="text-[13px] leading-5 text-(--m-ink-2)">Choose how much of your campaign setup you want automated. You can change most settings later.</p>
            {(
              [
                {
                  id: "advantage" as const,
                  title: `Advantage+ ${info.label.toLowerCase()} campaign`,
                  badge: "Recommended",
                  icon: Sparkles,
                  body: "Use automation to find the best audiences, placements and budget allocation for your goal. Fewer settings to manage up front.",
                  levers: ["Advantage+ campaign budget", "Advantage+ audience", "Advantage+ placements"],
                },
                {
                  id: "manual" as const,
                  title: `Manual ${info.label.toLowerCase()} campaign`,
                  badge: null,
                  icon: SlidersHorizontal,
                  body: "Set up your campaign yourself, including your budget level, audience and placements. You can turn on automation options individually.",
                  levers: [],
                },
              ]
            ).map((o) => {
              const sel = setup === o.id;
              return (
                <button key={o.id} type="button" onClick={() => setSetup(o.id)} aria-pressed={sel} className={cn("flex w-full items-start gap-3 rounded-lg border p-4 text-left transition-colors", sel ? "border-(--m-blue) bg-(--m-sel) ring-1 ring-(--m-blue)" : "border-(--m-rule) hover:bg-(--m-card-2)")}>
                  <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2", sel ? "border-(--m-blue)" : "border-(--m-gray-dot)")}>{sel && <span className="size-2.5 rounded-full bg-(--m-blue)" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm font-bold">
                      <o.icon className="size-4 text-(--m-blue)" aria-hidden />
                      {o.title}
                      {o.badge && <span className="rounded bg-(--m-green-soft) px-1.5 py-0.5 text-[11px] font-semibold text-(--m-green)">{o.badge}</span>}
                    </span>
                    <span className="mt-1 block text-[13px] leading-5 text-(--m-ink-2)">{o.body}</span>
                    {o.levers.length > 0 && (
                      <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                        {o.levers.map((l) => (
                          <span key={l} className="flex items-center gap-1 text-[12px] text-(--m-ink)">
                            <Check className="size-3.5 text-(--m-green)" aria-hidden />
                            {l}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
            <p className="text-[12px] leading-4 text-(--m-ink-3)">
              With Advantage+ on, your campaign shows the &quot;Advantage+ on&quot; status when all three automation levers stay on. Turning any of them off switches the campaign to a manual setup.
            </p>
          </div>
        )
      )}
    </MDialog>
  );
}
