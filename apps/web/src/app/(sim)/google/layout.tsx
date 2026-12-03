// Thin wrapper for every simulated Google surface (Google Ads under /google/aw, Merchant Center under /google/merchant).
// No navigation here: each product renders its own shell. OWNER: google ui-manage.
import type { Metadata } from "next";

export const metadata: Metadata = { title: { template: "%s | Google Ads (simulated) | Paperbid", default: "Google Ads (simulated) | Paperbid" } };

export default function GoogleLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-platform="google">
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      <footer className="border-t border-black/10 bg-[#f7f8f9] px-4 py-2 text-center text-xs text-[#5b6168] dark:border-white/10 dark:bg-[#1b1c1f] dark:text-[#979ca2]">
        Google Ads (simulated) and Merchant Center (simulated) are Paperbid training simulators. No real ads run and no real money is spent. Not affiliated with Meta or Google.
      </footer>
    </div>
  );
}
