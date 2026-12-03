"use client";
// Workspace name + quick switcher in the sim bar.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Plus, Settings as SettingsIcon } from "lucide-react";
import type { WorkspaceInfo } from "@/lib/sim/client";
import { useSim } from "@/lib/sim/provider";
import { Popover } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";

export function WorkspaceMenu() {
  const { state, client } = useSim();
  const router = useRouter();
  const [list, setList] = useState<WorkspaceInfo[] | null>(null);
  if (!state) return <span className="h-4 w-24 animate-pulse rounded bg-ps-bar-2" aria-hidden="true" />;

  const load = () => {
    setList(null);
    client.listWorkspaces().then(setList, () => setList([]));
  };

  return (
    <Popover
      label="Workspaces"
      align="start"
      panelClassName="w-72"
      trigger={(p) => (
        <button
          type="button"
          {...p}
          onClick={() => {
            if (!p["aria-expanded"]) load();
            p.onClick();
          }}
          className="ps-focus inline-flex h-7 max-w-44 items-center gap-1 rounded-md px-1.5 text-[13px] font-medium text-ps-bar-ink-2 hover:bg-ps-bar-2 hover:text-ps-bar-ink"
        >
          <span className="sr-only">Workspace:</span>
          <span className="truncate">{state.name}</span>
          <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
        </button>
      )}
    >
      {(close) => (
        <div className="flex flex-col p-1">
          <p className="px-3 pb-1 pt-2 text-xs font-medium text-ps-ink-3">Workspaces</p>
          {!list ? (
            <div className="flex justify-center py-3">
              <Spinner />
            </div>
          ) : (
            <ul>
              {list.map((w) => (
                <li key={w.id}>
                  <button
                    type="button"
                    className="ps-focus flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-ps-paper-2"
                    onClick={async () => {
                      close();
                      if (w.id === state.id) return;
                      try {
                        const s = await client.switchWorkspace(w.id);
                        toast({ title: `Switched to ${s.name}` });
                        router.push(Object.keys(s.accounts).length ? "/home" : "/onboarding");
                      } catch (e) {
                        toast({ title: "Couldn't switch workspace", description: (e as Error).message, variant: "error" });
                      }
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{w.name}</span>
                    {w.id === state.id && <Check className="size-4 text-ps-money" aria-label="Current" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-1 border-t border-ps-rule pt-1">
            <Link href="/onboarding" onClick={close} className="ps-focus flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-ps-paper-2">
              <Plus className="size-4 text-ps-ink-3" aria-hidden="true" /> New workspace
            </Link>
            <Link href="/settings" onClick={close} className="ps-focus flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-ps-paper-2">
              <SettingsIcon className="size-4 text-ps-ink-3" aria-hidden="true" /> Settings
            </Link>
          </div>
        </div>
      )}
    </Popover>
  );
}
