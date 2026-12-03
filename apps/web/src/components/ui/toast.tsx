"use client";
// Global toasts. Contract (fixed): import { toast } from "@/components/ui/toast";
//   toast({ title, description?, variant?: "default" | "success" | "error" | "warning", durationMs? })
// <Toaster /> is mounted once by the shell (src/app/(sim)/layout.tsx and the landing page).
// OWNER: shell team may restyle, must keep this API.
// Additive extras: `action: {label, onClick}` renders a button; durationMs: 0 keeps it until dismissed.

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export interface ToastInput {
  title: string;
  description?: string;
  variant?: "default" | "success" | "error" | "warning";
  durationMs?: number;
  action?: { label: string; onClick: () => void };
}
interface ToastItem extends ToastInput {
  id: number;
}

let nextId = 1;
const listeners = new Set<(t: ToastItem[]) => void>();
let items: ToastItem[] = [];
const emit = () => listeners.forEach((l) => l(items));
const MAX_VISIBLE = 5;

export function toast(input: ToastInput) {
  const item = { ...input, id: nextId++ };
  items = [...items, item].slice(-MAX_VISIBLE);
  emit();
  const ms = input.durationMs ?? (input.variant === "error" ? 8000 : 5000);
  if (ms > 0) setTimeout(() => dismiss(item.id), ms);
  return item.id;
}

export function dismiss(id: number) {
  items = items.filter((t) => t.id !== id);
  emit();
}

const tone: Record<NonNullable<ToastInput["variant"]>, { bar: string; icon: typeof Info; iconCls: string }> = {
  default: { bar: "bg-ps-ink-3", icon: Info, iconCls: "text-ps-ink-2" },
  success: { bar: "bg-ps-money", icon: CheckCircle2, iconCls: "text-ps-money" },
  error: { bar: "bg-ps-alert", icon: XCircle, iconCls: "text-ps-alert" },
  warning: { bar: "bg-ps-warn", icon: AlertTriangle, iconCls: "text-ps-warn" },
};

export function Toaster() {
  const [list, setList] = useState<ToastItem[]>(items);
  useEffect(() => {
    listeners.add(setList);
    return () => {
      listeners.delete(setList);
    };
  }, []);
  return (
    <div
      className="ps-surface pointer-events-none fixed bottom-4 left-4 z-[1000] flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2 bg-transparent"
      aria-live="polite"
      aria-relevant="additions"
    >
      {list.map((t) => {
        const v = tone[t.variant ?? "default"];
        const Icon = v.icon;
        return (
          <div
            key={t.id}
            role={t.variant === "error" ? "alert" : "status"}
            className="pointer-events-auto relative flex overflow-hidden rounded-lg border border-ps-rule bg-ps-card text-sm text-ps-ink shadow-ps"
          >
            <div className="flex flex-1 items-start gap-2.5 px-3 py-3">
              <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${v.iconCls}`} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold leading-snug">{t.title}</p>
                {t.description && <p className="mt-0.5 leading-snug text-ps-ink-2">{t.description}</p>}
                {t.action && (
                  <button
                    type="button"
                    className="ps-focus mt-1.5 rounded text-sm font-semibold text-ps-focus hover:underline"
                    onClick={() => {
                      t.action?.onClick();
                      dismiss(t.id);
                    }}
                  >
                    {t.action.label}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="ps-focus -mr-1 rounded p-0.5 text-ps-ink-3 hover:text-ps-ink"
                aria-label="Dismiss notification"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
