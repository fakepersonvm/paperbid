"use client";
// Switch between Paperbid Home, the simulated platforms and Learn.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, GraduationCap, Home, Megaphone, Search } from "lucide-react";
import { Popover } from "@/components/ui/popover";
import { cn } from "@/components/ui/cn";
import { PLATFORM_HOME } from "./deep-link";

export const NAV = [
  { href: "/home", match: "/home", label: "Home", long: "Paperbid home", icon: Home },
  { href: PLATFORM_HOME.meta, match: "/meta", label: "Meta Ads", long: "Meta Ads (simulated)", icon: Megaphone },
  { href: PLATFORM_HOME.google, match: "/google", label: "Google Ads", long: "Google Ads (simulated)", icon: Search },
  { href: "/learn", match: "/learn", label: "Learn", long: "Guided scenarios", icon: GraduationCap },
] as const;

export function PlatformSwitcher() {
  const pathname = usePathname() ?? "";
  const current = NAV.find((n) => pathname === n.match || pathname.startsWith(n.match + "/"));
  return (
    <>
      <nav aria-label="Simulator" className="hidden items-center gap-0.5 md:flex">
        {NAV.map((n) => {
          const active = current?.href === n.href;
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "ps-focus inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-[13px] font-medium transition-colors",
                active ? "bg-ps-bar-2 text-ps-bar-ink" : "text-ps-bar-ink-2 hover:text-ps-bar-ink",
              )}
            >
              {n.label}
            </Link>
          );
        })}
      </nav>
      <Popover
        label="Switch surface"
        align="start"
        className="md:hidden"
        panelClassName="w-60"
        trigger={(p) => (
          <button type="button" {...p} aria-label={`Switch surface (current: ${current?.label ?? "none"})`} className="ps-focus inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[13px] font-medium text-ps-bar-ink hover:bg-ps-bar-2">
            {current ? <current.icon className="size-4 sm:hidden" aria-hidden="true" /> : null}
            <span className={current ? "max-sm:hidden" : undefined}>{current?.label ?? "Go to"}</span>
            <ChevronDown className="size-3.5" aria-hidden="true" />
          </button>
        )}
      >
        {(close) => (
          <nav aria-label="Simulator" className="flex flex-col p-1">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                onClick={close}
                aria-current={current?.href === n.href ? "page" : undefined}
                className="ps-focus flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-ps-paper-2 aria-[current=page]:font-semibold"
              >
                <n.icon className="size-4 text-ps-ink-3" aria-hidden="true" />
                {n.long}
              </Link>
            ))}
          </nav>
        )}
      </Popover>
    </>
  );
}
