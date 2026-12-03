"use client";
// The slim "sim bar" above every simulator page (40px): a neutral utility bar (clock, fast-forward,
// paper balance) that sits quietly above the Meta and Google UIs, like a browser's own toolbar.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings as SettingsIcon } from "lucide-react";
import { useSim } from "@/lib/sim/provider";
import { Tooltip } from "@/components/ui/tooltip";
import { PaperbidMark } from "./mark";
import { WorkspaceMenu } from "./workspace-menu";
import { PlatformSwitcher } from "./platform-switcher";
import { ClockControls } from "./clock-controls";
import { Balances } from "./balances";
import { NotificationBell } from "./notification-bell";
import { ChaosIndicator, IncidentBanners } from "./chaos";
import { StorageWarning } from "./storage-warning";
import { ScenarioHud } from "@/components/learn/scenario-hud";

export const SIM_BAR_HEIGHT = 40;

export function SimBar() {
  return (
    <div className="sticky top-0 z-[700]">
      <header
        className="ps-surface flex items-center gap-1 border-b border-ps-rule-strong bg-ps-bar px-2 text-ps-bar-ink sm:gap-2 sm:px-3"
        style={{ height: SIM_BAR_HEIGHT, background: "var(--ps-bar)" }}
      >
        {/* Wrapped: PaperbidMark sets inline-flex itself, which would override a `hidden` class. */}
        <span className="flex shrink-0 lg:hidden">
          <PaperbidMark href="/home" tone="bar" label={false} />
        </span>
        <span className="hidden shrink-0 lg:flex">
          <PaperbidMark href="/home" tone="bar" />
        </span>
        <span aria-hidden="true" className="hidden h-4 w-px bg-ps-bar-2 xl:block" />
        {/* Below 1280px the workspace switcher lives in Settings > Workspaces, so the bar fits tablets and
            small laptops even with wider system fonts (Linux, Windows). */}
        <div className="hidden xl:block">
          <WorkspaceMenu />
        </div>
        <PlatformSwitcher />
        <div className="ml-auto flex min-w-0 items-center gap-0.5 sm:gap-1">
          <ClockControls />
          <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px bg-ps-bar-2 sm:block" />
          <Balances />
          <ChaosIndicator />
          <NotificationBell />
          <Tooltip content="Settings">
            <Link
              href="/settings"
              aria-label="Settings"
              className="ps-focus hidden size-8 items-center justify-center rounded-md text-ps-bar-ink hover:bg-ps-bar-2 sm:inline-flex"
            >
              <SettingsIcon className="size-4" aria-hidden="true" />
            </Link>
          </Tooltip>
        </div>
      </header>
      <IncidentBanners />
      <StorageWarning />
      <SetupNudge />
      {/* Scenario HUD (scenarios team): fixed corner panel while a guided scenario runs. */}
      <ScenarioHud />
    </div>
  );
}

/** Platform pages need ad accounts. Nudge to onboarding when the workspace has none. */
function SetupNudge() {
  const { state } = useSim();
  const pathname = usePathname() ?? "";
  if (!state || Object.keys(state.accounts).length > 0) return null;
  if (pathname.startsWith("/onboarding") || pathname.startsWith("/settings")) return null;
  return (
    <div className="ps-surface flex items-center justify-between gap-3 border-b border-ps-rule bg-ps-card px-3 py-1.5 text-[13px] text-ps-ink-2">
      <p>
        <span className="font-semibold text-ps-ink">This workspace has no ad accounts yet.</span> Pick a brand and some paper money to start.
      </p>
      <Link href="/onboarding" className="ps-focus shrink-0 rounded font-semibold text-ps-primary hover:underline">
        Set up
      </Link>
    </div>
  );
}
