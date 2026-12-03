"use client";
// The simulated Ads Manager chrome: top bar, left rail, account banners, page body, footer.
// Rendered by app/(sim)/meta/layout.tsx around every /meta/** page. OWNER: meta ui-manage.

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useSim } from "@/lib/sim/provider";
import { useMetaAccountId } from "@/lib/meta/manage/account";
import { MetaThemeStyles } from "../ui/theme";
import { MButton, MSpinner } from "../ui";
import { NavRail, NavStrip } from "./nav-rail";
import { TopBar } from "./top-bar";
import { useDisplayZone } from "@/lib/sim/display-zone-hook";
import { AccountBanners } from "./account-banners";

/** Routes that render without the left rail (full-screen edit view, public Ad Library). */
const NO_RAIL = ["/meta/adsmanager/manage/edit", "/meta/ads_library"];
/** Routes that work without a Meta ad account. */
const NO_ACCOUNT_OK = ["/meta/ads_library", "/meta/business_settings"];

export function MetaShell({ children }: { children: ReactNode }) {
  const { ready } = useSim();
  const accountId = useMetaAccountId();
  useDisplayZone(accountId); // timestamps render in the ad account's time zone
  const pathname = usePathname() ?? "";
  const rail = !NO_RAIL.some((p) => pathname.startsWith(p));
  const needsAccount = !NO_ACCOUNT_OK.some((p) => pathname.startsWith(p));

  let body: ReactNode = children;
  if (!ready) {
    body = (
      <div className="grid flex-1 place-items-center py-24">
        <MSpinner size={28} label="Loading Ads Manager" />
      </div>
    );
  } else if (!accountId && needsAccount) {
    body = <NoAccount />;
  }

  return (
    <div className="meta-ui flex min-h-0 flex-1 flex-col bg-(--m-bg) text-(--m-ink)">
      <MetaThemeStyles />
      <TopBar accountId={accountId} />
      {rail && <NavStrip accountId={accountId} />}
      <div className="relative flex min-h-0 flex-1">
        {rail && <NavRail accountId={accountId} />}
        <main className={rail ? "flex min-w-0 flex-1 flex-col md:pl-[60px]" : "flex min-w-0 flex-1 flex-col"}>
          {ready && accountId && <AccountBanners accountId={accountId} />}
          <div className="flex min-h-0 flex-1 flex-col">{body}</div>
          <footer className="px-4 py-3 text-[11px] text-(--m-ink-3)">
            Meta Ads (simulated) by Paperbid. Paper money only. Not affiliated with Meta or Google.
          </footer>
        </main>
      </div>
    </div>
  );
}

function NoAccount() {
  return (
    <div className="mx-auto my-16 max-w-md rounded-xl border border-(--m-rule) bg-(--m-card) p-8 text-center">
      <h1 className="text-[20px] font-bold">Create an ad account</h1>
      <p className="mt-2 text-[14px] text-(--m-ink-2)">
        You don&apos;t have a Meta ad account in this workspace yet. Pick a brand and some paper money to get a simulated ad account, Facebook Page and Instagram account.
      </p>
      <Link href="/onboarding" className="mt-5 inline-block">
        <MButton variant="create" tabIndex={-1}>
          Create ad account
        </MButton>
      </Link>
    </div>
  );
}
