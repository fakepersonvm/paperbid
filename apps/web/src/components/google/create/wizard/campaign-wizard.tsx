"use client";
// /google/aw/campaigns/new — the Google Ads (simulated) new campaign flow for every campaign type.
// Page 1 = objective, conversion goals, campaign type, type-specific choices and name; then the left-rail steps
// from CAMPAIGN_TYPES[type].creationSteps; Review; Publish campaign (one atomic google.campaign.create).
// Unfinished flows autosave in this browser and can be saved as campaign drafts (limit 25).
// OWNER: google ui-create.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Check, ChevronLeft, CircleAlert, PartyPopper, X } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useSim } from "@/lib/sim/provider";
import { GBanner, GButton, GDialog, GEmpty, GLinkButton, GSpinner } from "../ui";
import { safeQuery, useGHref, useGRun, useGoogle, type GoogleContext } from "../hooks";
import { ACCOUNT_LIMITS, BID_STRATEGIES, CAMPAIGN_TYPES, type GoogleAssetData } from "../lib/engine";
import { localServicesCategory, STEP_LABELS, buildCampaignPayload, initialDraft, pendingMediaAssets, railSteps, resolvedBidType, validateDraft, type DraftIssue, type WizardDraft } from "../lib/wizard";
import { gDate } from "../lib/format";
import { SetupStep, BiddingStep, BudgetStep } from "./step-setup";
import { AdGroupStep, AdsStep, AiMaxStep, AssetGroupStep, AssetsStep, KeywordsAndAdsStep, SettingsStep } from "./steps";
import { ReviewStep, reviewInput } from "./step-review";
import { BusinessProfileStep, JobTypesStep, LocalServicesBudgetStep, ServiceAreaStep } from "./steps-local-services";

const SETUP = "__setup";

function storageKey(ctx: GoogleContext) {
  return `paperbid:google:newCampaign:${ctx.state?.id ?? "ws"}:${ctx.accountId ?? "none"}`;
}

/** Saved unfinished wizard (browser-local), read without setState-in-effect. */
function useSavedDraft(key: string): { savedAt: string; draft: WizardDraft } | null {
  const raw = useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      return () => window.removeEventListener("storage", cb);
    },
    () => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  return useMemo(() => {
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as { savedAt: string; draft: WizardDraft };
      return v.draft?.version === 1 ? v : null;
    } catch {
      return null;
    }
  }, [raw]);
}

export function CampaignWizard() {
  const ctx = useGoogle();
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  return <Wizard key={ctx.accountId} ctx={ctx} />;
}

export function NoAccount() {
  const href = useGHref();
  return (
    <div className="bg-(--g-bg) py-10">
      <GEmpty title="You don't have a Google Ads account yet" action={<GLinkButton variant="primary" href={href("/google/aw/onboarding")}>Create a Google Ads account</GLinkButton>}>
        Create a simulated Google Ads account funded with paper money to start building campaigns.
      </GEmpty>
    </div>
  );
}

function Wizard({ ctx }: { ctx: GoogleContext }) {
  const run = useGRun();
  const href = useGHref();
  const { advance } = useSim();
  const key = storageKey(ctx);
  const saved = useSavedDraft(key);
  const brand = ctx.brand;
  const [d, setD] = useState<WizardDraft>(() =>
    initialDraft({ today: ctx.today, website: brand?.landingPage?.url ?? brand?.website ?? "", businessName: brand?.identity?.businessName ?? brand?.name ?? "", defaultLocationTargetType: ctx.customer?.settings.defaultLocationTargetType }),
  );
  const [dirty, setDirty] = useState(false);
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const [step, setStep] = useState<string>(SETUP);
  // Steps the user has tried to leave (Continue / Next / jumping elsewhere). Errors for a step show only
  // after that, like Google Ads, which never flags a pristine form before you click Continue.
  const [visited, setVisited] = useState<Set<string>>(() => new Set());
  const [showErrors, setShowErrors] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [policyDialog, setPolicyDialog] = useState<{ message: string; topics: string[] } | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [done, setDone] = useState<{ id: string; name: string; draft: boolean } | null>(null);

  // Autosave the unfinished flow (browser-local; the real product keeps drafts server-side).
  useEffect(() => {
    if (!dirty || done) return;
    try {
      window.localStorage.setItem(key, JSON.stringify({ savedAt: ctx.now, draft: d }));
    } catch {
      /* storage full or blocked */
    }
  }, [d, dirty, done, key, ctx.now]);

  const set = (patch: Partial<WizardDraft>) => {
    setD((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  const existingNames = useMemo(() => Object.values(ctx.g.campaigns).filter((c) => c.customerId === ctx.accountId && c.status !== "REMOVED").map((c) => c.name), [ctx.g, ctx.accountId]);
  const vctx = {
    today: ctx.today,
    existingCampaignNames: existingNames,
    pmaxCount: Object.values(ctx.g.campaigns).filter((c) => c.customerId === ctx.accountId && c.type === "PERFORMANCE_MAX" && c.status !== "REMOVED").length,
    primaryConversionActions: Object.values(ctx.g.conversionActions).filter((a) => a.customerId === ctx.accountId && a.status === "ENABLED" && a.primaryForGoal).length,
    merchantLinked: !d.merchant.merchantId || (ctx.customer?.links.merchantCenterIds ?? []).includes(d.merchant.merchantId),
    hasPaymentMethod: !!ctx.customer?.billing.paymentMethod,
    accountBalance: ctx.account?.balance ?? 0,
    businessProfileLinked: !!ctx.customer?.links.businessProfileId,
    localServicesCategory: localServicesCategory(ctx.brand),
  };
  const issues: DraftIssue[] = useMemo(() => validateDraft(d, vctx), [d, ctx.g, ctx.today, ctx.customer, ctx.account]); // eslint-disable-line react-hooks/exhaustive-deps
  const rail = railSteps(d.type);
  const setupIds = ["objective", "type", "goals", "name", "merchant", "subtype", "app"];
  const stepOf = (s: string) => (setupIds.includes(s) ? SETUP : rail.includes(s) ? s : s === "budget" ? (rail.find((r) => r.startsWith("budget")) ?? s) : s === "bidding" ? (rail.find((r) => r === "budgetAndBidding") ?? s) : s === "budgetAndDates" ? (rail.find((r) => r.startsWith("budget")) ?? s) : s);
  const stepIssues = (s: string) => issues.filter((i) => stepOf(i.step) === s && i.severity === "error");
  const shown = (s: string) => (showErrors || visited.has(s) ? issues.filter((i) => stepOf(i.step) === s) : issues.filter((i) => stepOf(i.step) === s && i.severity === "warning"));
  const order = [SETUP, ...rail];
  const idx = order.indexOf(step);
  const go = (s: string) => {
    const target = stepOf(s);
    setVisited((v) => new Set([...v, step]));
    setStep(target);
    if (typeof window !== "undefined") document.getElementById("google-main")?.scrollTo?.({ top: 0 });
  };
  const next = () => {
    // Marking this step as visited is what reveals its errors; the global showErrors flag is reserved
    // for a publish attempt so the next step doesn't open already flagged.
    setVisited((v) => new Set([...v, step]));
    if (stepIssues(step).length) return;
    go(order[idx + 1] ?? "review");
  };

  const publish = async (asDraft: boolean, exempt: string[] = []) => {
    setPublishError(null);
    setShowErrors(true);
    if (!asDraft && issues.some((i) => i.severity === "error")) {
      setPublishError("Fix the errors before publishing your campaign.");
      return;
    }
    if (asDraft && (!d.type || !d.name.trim())) {
      setPublishError("Choose a campaign type and name to save a draft.");
      return;
    }
    const drafts = Object.values(ctx.g.campaigns).filter((c) => c.customerId === ctx.accountId && c.isDraft && c.status !== "REMOVED").length;
    if (asDraft && drafts >= ACCOUNT_LIMITS.campaignDrafts) {
      setPublishError(`You've reached the limit of ${ACCOUNT_LIMITS.campaignDrafts} campaign drafts for this account`);
      return;
    }
    setPublishing(true);
    // 1) Upload new images and videos to the asset library (Google stores media as assets).
    const media = pendingMediaAssets(d);
    const assetIds: Record<string, string> = {};
    for (const im of media.images) {
      const existing = Object.values(ctx.g.assets).find((a) => a.customerId === ctx.accountId && a.data.type === "IMAGE" && (a.data as { image: { dataUrl?: string; width: number } }).image.dataUrl === im.image.dataUrl && !!im.image.dataUrl && (a.data as { image: { width: number } }).image.width === im.image.width);
      if (existing) {
        assetIds[im.key] = existing.id;
        continue;
      }
      const r = await run<{ id: string }>("google.asset.create", { customerId: ctx.accountId, name: im.image.alt || null, data: { type: "IMAGE", image: im.image } satisfies GoogleAssetData }, { quietErrors: true });
      if (!r.ok || !r.data?.id) {
        setPublishing(false);
        setPublishError(r.error ? `Image "${im.image.alt}": ${r.error.message}` : "Couldn't upload an image.");
        return;
      }
      assetIds[im.key] = r.data.id;
    }
    for (const v of media.videos) {
      const existing = Object.values(ctx.g.assets).find((a) => a.customerId === ctx.accountId && a.data.type === "YOUTUBE_VIDEO" && (a.data as { youtubeVideoId: string }).youtubeVideoId === v.youtubeVideoId);
      if (existing) {
        assetIds[`yt:${v.youtubeVideoId}`] = existing.id;
        continue;
      }
      const r = await run<{ id: string }>("google.asset.create", { customerId: ctx.accountId, name: v.title, data: { type: "YOUTUBE_VIDEO", youtubeVideoId: v.youtubeVideoId, title: v.title, durationSeconds: v.durationSeconds, orientation: v.orientation } satisfies GoogleAssetData }, { quietErrors: true });
      if (!r.ok || !r.data?.id) {
        setPublishing(false);
        setPublishError(r.error ? `Video "${v.title}": ${r.error.message}` : "Couldn't add a video.");
        return;
      }
      assetIds[`yt:${v.youtubeVideoId}`] = r.data.id;
    }
    // 2) Publish campaign.
    const payload = buildCampaignPayload(d, { customerId: ctx.accountId!, assetIds, asDraft });
    if (d.type === "SEARCH" && d.reachWays.leadForm) {
      const lf: GoogleAssetData = {
        type: "LEAD_FORM",
        businessName: (d.businessName || brand?.name || "Business").slice(0, 30),
        headline: `Get a quote from ${brand?.name ?? "us"}`.slice(0, 30),
        description: (brand?.description ?? "Tell us what you need and we'll get back to you.").slice(0, 200),
        callToActionType: "GET_QUOTE",
        callToActionDescription: "Get a fast quote".slice(0, 30),
        fields: ["FULL_NAME", "EMAIL", "PHONE_NUMBER"],
        customQuestions: [],
        privacyPolicyUrl: `${(brand?.website ?? d.reachWays.websiteUrl).replace(/\/+$/, "")}/privacy`,
        postSubmitHeadline: null,
        postSubmitDescription: null,
        desiredIntent: "LOW_INTENT",
        deliveryMethod: "DOWNLOAD_ONLY",
      };
      payload.assets = [...((payload.assets as unknown[]) ?? []), { data: lf }];
    }
    if (exempt.length) payload.exemptPolicyTopics = exempt;
    const r = await run<{ id: string }>("google.campaign.create", payload, { surface: "publish", quietErrors: true });
    setPublishing(false);
    if (!r.ok) {
      const e = r.error!;
      if (String(e.platformCode ?? "").startsWith("POLICY_FINDING_ERROR") || e.code === "policy_rejected") {
        const topics = reviewInputTopics(ctx, d);
        setPolicyDialog({ message: e.message, topics });
        return;
      }
      if (e.code === "unknown_command") {
        setPublishError("Publishing isn't available yet in this build of the simulator. Your campaign is saved in this browser; try again after updating.");
        return;
      }
      const where = e.field ? fieldToStep(e.field, d) : null;
      setPublishError(`${e.message}${e.platformCode ? ` (${e.platformCode})` : ""}`);
      if (where) go(where);
      return;
    }
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    setDone({ id: r.data?.id ?? "", name: d.name, draft: asDraft });
  };

  if (done)
    return (
      <div className="min-h-full bg-(--g-bg) px-6 py-12">
        <div className="mx-auto max-w-xl rounded-xl border border-(--g-border) bg-(--g-surface) p-8 text-center">
          <PartyPopper className="mx-auto mb-3 size-10 text-(--g-primary)" aria-hidden="true" />
          <h1 className="text-2xl">{done.draft ? "Draft saved" : "You've published your campaign"}</h1>
          <p className="mt-2 text-sm text-(--g-text-2)">
            {done.draft
              ? `"${done.name}" is saved as a draft. Finish it from the Campaigns page.`
              : `"${done.name}" is now under review. Most ads are reviewed within one business day. Your campaign starts serving on ${gDate(d.startDate)} once ads are approved.`}
          </p>
          {!done.draft && d.type && BID_STRATEGIES[resolvedBidType(d) ?? "MANUAL_CPC"].smartBidding && <p className="mt-2 text-sm text-(--g-text-2)">Your bid strategy will be in a learning period for up to 7 days.</p>}
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <GLinkButton variant="primary" href={href("/google/aw/campaigns", done.id ? { campaignId: null } : {})}>
              Go to campaigns
            </GLinkButton>
            {!done.draft && (
              <GButton variant="outline" onClick={() => void advance(24)}>
                Fast-forward 1 day
              </GButton>
            )}
            <GButton variant="text" onClick={() => window.location.assign(href("/google/aw/campaigns/new"))}>
              Create another campaign
            </GButton>
          </div>
        </div>
      </div>
    );

  const typeLabel = d.type ? CAMPAIGN_TYPES[d.type].label : null;
  const canResume = saved && !dirty && !resumeDismissed;
  const errorsHere = showErrors || visited.has(step) ? stepIssues(step) : [];
  return (
    <div className="flex min-h-full flex-col bg-(--g-bg)">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-(--g-border) bg-(--g-surface) px-4 py-2.5">
        <button type="button" aria-label="Exit campaign creation" className="rounded-full p-1.5 text-(--g-text-2) hover:bg-(--g-hover)" onClick={() => (dirty ? setExitOpen(true) : window.location.assign(href("/google/aw/campaigns")))}>
          <X className="size-5" />
        </button>
        <h1 className="text-lg">New campaign{typeLabel ? ` · ${typeLabel}` : ""}</h1>
        <span className="ml-auto text-xs text-(--g-text-2)">{dirty ? "Changes saved in this browser" : ""}</span>
        {d.type && (
          <GButton size="sm" variant="text" onClick={() => void publish(true)} disabled={publishing}>
            Save draft
          </GButton>
        )}
      </header>
      <div className="flex min-h-0 flex-1">
        {step !== SETUP && (
          <nav aria-label="Campaign creation steps" className="w-60 shrink-0 border-r border-(--g-border) bg-(--g-surface) py-4 max-lg:hidden">
            <button type="button" onClick={() => go(SETUP)} className="mb-2 flex w-full items-center gap-2 px-5 py-2 text-left text-sm text-(--g-text-2) hover:bg-(--g-hover)">
              <ChevronLeft className="size-4" /> {typeLabel} · {d.name || "Untitled"}
            </button>
            <ol>
              {rail.map((s, i) => {
                const errs = stepIssues(s).length > 0 && (visited.has(s) || showErrors);
                const complete = visited.has(s) && stepIssues(s).length === 0 && s !== step;
                return (
                  <li key={s}>
                    <button type="button" onClick={() => go(s)} aria-current={s === step ? "step" : undefined} className={cn("flex w-full items-center gap-3 px-5 py-2.5 text-left text-sm", s === step ? "bg-(--g-primary-soft) font-medium text-(--g-nav-active-text)" : "text-(--g-text) hover:bg-(--g-hover)")}>
                      <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border text-xs", errs ? "border-(--g-red) text-(--g-red)" : complete ? "border-(--g-primary) bg-(--g-primary) text-(--g-on-primary)" : "border-(--g-border-strong) text-(--g-text-2)")}>
                        {errs ? <CircleAlert className="size-4" /> : complete ? <Check className="size-3.5" /> : i + 1}
                      </span>
                      {STEP_LABELS[s] ?? s}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
        )}
        <main className="min-w-0 flex-1">
          <div className={cn("mx-auto px-6 py-6", step === "keywordsAndAds" || step === "assetGroup" || step === "ads" || step === "adGroup" ? "max-w-6xl" : "max-w-4xl")}>
            {canResume && step === SETUP && (
              <div className="mb-4">
                <GBanner
                  tone="info"
                  title="Continue where you left off?"
                  action={
                    <div className="flex gap-2">
                      <GButton
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          setD(saved.draft);
                          setDirty(true);
                          setResumeDismissed(true);
                        }}
                      >
                        Resume
                      </GButton>
                      <GButton
                        size="sm"
                        variant="text"
                        onClick={() => {
                          setResumeDismissed(true);
                          try {
                            window.localStorage.removeItem(key);
                          } catch {
                            /* ignore */
                          }
                        }}
                      >
                        Discard
                      </GButton>
                    </div>
                  }
                >
                  You have an unfinished {saved.draft.type ? CAMPAIGN_TYPES[saved.draft.type].label : ""} campaign{saved.draft.name ? ` "${saved.draft.name}"` : ""}.
                </GBanner>
              </div>
            )}
            {step !== SETUP && <h2 className="mb-4 text-xl">{STEP_LABELS[step]}</h2>}
            {step === SETUP && <SetupStep d={d} set={set} ctx={ctx} issues={shown(SETUP)} existingNames={existingNames} />}
            {step === "bidding" && <BiddingStep d={d} set={set} ctx={ctx} issues={shown("bidding")} />}
            {step === "budgetAndBidding" && d.type !== "LOCAL_SERVICES" && <BiddingStep d={d} set={set} ctx={ctx} issues={shown("budgetAndBidding")} withBudget />}
            {step === "budgetAndBidding" && d.type === "LOCAL_SERVICES" && <LocalServicesBudgetStep d={d} set={set} ctx={ctx} issues={shown("budgetAndBidding")} />}
            {step === "businessProfile" && <BusinessProfileStep d={d} set={set} ctx={ctx} issues={shown("businessProfile")} />}
            {step === "serviceArea" && <ServiceAreaStep d={d} set={set} ctx={ctx} issues={shown("serviceArea")} />}
            {step === "jobTypes" && <JobTypesStep d={d} set={set} ctx={ctx} issues={shown("jobTypes")} />}
            {step === "settings" && <SettingsStep d={d} set={set} ctx={ctx} issues={shown("settings")} />}
            {step === "aiMax" && <AiMaxStep d={d} set={set} ctx={ctx} issues={shown("aiMax")} />}
            {step === "keywordsAndAds" && <KeywordsAndAdsStep d={d} set={set} ctx={ctx} issues={shown("keywordsAndAds")} />}
            {step === "assets" && <AssetsStep d={d} set={set} ctx={ctx} issues={shown("assets")} />}
            {step === "budget" && <BudgetStep d={d} set={set} ctx={ctx} issues={shown("budget")} />}
            {step === "budgetAndDates" && <BudgetStep d={d} set={set} ctx={ctx} issues={shown("budgetAndDates")} withDates />}
            {step === "assetGroup" && <AssetGroupStep d={d} set={set} ctx={ctx} issues={shown("assetGroup")} />}
            {step === "adGroup" && <AdGroupStep d={d} set={set} ctx={ctx} issues={shown("adGroup")} />}
            {step === "ads" && <AdsStep d={d} set={set} ctx={ctx} issues={shown("ads")} />}
            {step === "review" && <ReviewStep d={d} set={set} ctx={ctx} issues={issues} goTo={go} />}

            {errorsHere.length > 0 && step !== "review" && (
              <div className="mt-4">
                <GBanner tone="error" title="Fix these errors to continue">
                  <ul className="list-disc pl-5">
                    {errorsHere.slice(0, 5).map((e) => (
                      <li key={e.field + e.message}>{e.message}</li>
                    ))}
                  </ul>
                </GBanner>
              </div>
            )}
            {publishError && (
              <div className="mt-4">
                <GBanner tone="error" title="Your campaign couldn't be published" onDismiss={() => setPublishError(null)}>
                  {publishError}
                </GBanner>
              </div>
            )}
            <div className="mt-6 flex items-center justify-between border-t border-(--g-border) pt-4">
              <div>
                {idx > 0 && (
                  <GButton variant="text" onClick={() => go(order[idx - 1]!)}>
                    Back
                  </GButton>
                )}
              </div>
              <div className="flex gap-2">
                {step === "review" ? (
                  <GButton variant="primary" loading={publishing} onClick={() => void publish(false)}>
                    Publish campaign
                  </GButton>
                ) : (
                  <GButton variant="primary" onClick={next} disabled={step === SETUP && (!d.objective || !d.type)}>
                    {step === SETUP ? "Continue" : "Next"}
                  </GButton>
                )}
              </div>
            </div>
            {step === SETUP && (
              <p className="mt-6 text-center text-xs text-(--g-text-3)">
                Prefer a guided start? <Link className="text-(--g-primary) hover:underline" href={href("/google/aw/keywordplanner")}>Research keywords in Keyword Planner</Link> first.
              </p>
            )}
          </div>
        </main>
      </div>

      <GDialog
        open={exitOpen}
        onClose={() => setExitOpen(false)}
        title="Exit campaign creation?"
        description="Your progress is saved in this browser. You can also save the campaign as a draft."
        footer={
          <>
            <GButton variant="text" onClick={() => setExitOpen(false)}>
              Keep editing
            </GButton>
            {d.type && (
              <GButton variant="outline" onClick={() => (setExitOpen(false), void publish(true))}>
                Save draft
              </GButton>
            )}
            <GButton variant="primary" onClick={() => window.location.assign(href("/google/aw/campaigns"))}>
              Exit
            </GButton>
          </>
        }
      />
      <GDialog
        open={!!policyDialog}
        onClose={() => setPolicyDialog(null)}
        title="Policy violation"
        description="Your ad may violate Google Ads policies"
        footer={
          <>
            <GButton variant="text" onClick={() => (setPolicyDialog(null), go(d.type === "SEARCH" ? "keywordsAndAds" : d.type === "PERFORMANCE_MAX" ? "assetGroup" : "ads"))}>
              Edit ad
            </GButton>
            {policyDialog && policyDialog.topics.length > 0 && (
              <GButton
                variant="primary"
                onClick={() => {
                  const t = policyDialog.topics;
                  setPolicyDialog(null);
                  void publish(false, t);
                }}
              >
                Submit for review
              </GButton>
            )}
          </>
        }
      >
        <p className="text-sm">{policyDialog?.message}</p>
        {policyDialog && policyDialog.topics.length === 0 && <p className="mt-2 text-sm text-(--g-text-2)">Editorial issues can&apos;t be submitted for an exception. Edit your ad text to fix them.</p>}
        {policyDialog && policyDialog.topics.length > 0 && <p className="mt-2 text-sm text-(--g-text-2)">If you think your ad complies with policy, you can request an exception. A specialist reviews it, which may take longer than usual.</p>}
      </GDialog>
    </div>
  );
}

/** Appealable (exemptible) policy topics the dry run finds; editorial findings are not exemptible. */
function reviewInputTopics(ctx: GoogleContext, d: WizardDraft): string[] {
  if (d.type === "LOCAL_SERVICES") return [];
  const r = safeQuery<{ findings: Array<{ appealable: boolean; topic: string }> }>(ctx.state, "policy.preview", { ad: reviewInput(d, ctx.brand) });
  return [...new Set((r?.findings ?? []).filter((f) => f.appealable).map((f) => f.topic))];
}

/** Map a command error field path to the wizard step that edits it. */
function fieldToStep(field: string, d: WizardDraft): string | null {
  if (d.type === "LOCAL_SERVICES") {
    if (field.startsWith("localServices.jobTypes")) return "jobTypes";
    if (field.startsWith("localServices") || field.startsWith("bidding") || field.startsWith("budget")) return "budgetAndBidding";
    if (/locations|adSchedule/.test(field)) return "serviceArea";
    if (field === "type") return "businessProfile";
  }
  if (field.startsWith("adGroups")) return d.type === "SEARCH" ? "keywordsAndAds" : field.includes(".ads.") ? (d.type === "APP" ? "adGroup" : "ads") : "adGroup";
  if (field.startsWith("assetGroups")) return "assetGroup";
  if (field.startsWith("assets")) return "assets";
  if (field.startsWith("bidding")) return "bidding";
  if (field.startsWith("budget")) return "budget";
  if (field.startsWith("search.aiMax")) return "aiMax";
  if (field === "name" || field === "type" || field === "objective") return "objective";
  if (/locations|languages|adSchedule|networkSettings|startDate|endDate|trackingTemplate/.test(field)) return "settings";
  return null;
}
