"use client";
// /settings: workspaces, simulation (chaos, reporting delay, coaching), appearance,
// API keys (browser only), export/import/reset, and how to connect tools.

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Download, KeyRound, Pencil, Plus, RotateCcw, Trash2, Upload } from "lucide-react";
import { deriveWorkspaceId, importedName, makeExport, readWorkspaceExport, SimFailure, type SimState } from "@paperbid/engine";
import type { WorkspaceInfo } from "@/lib/sim/client";
import { isLocalMode } from "@/lib/sim/client";
import { useSim } from "@/lib/sim/provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { cn } from "@/components/ui/cn";
import { CHAOS_LEVELS } from "./chaos";
import { usePaperbidKeys } from "./keys";
import { fmtSimDateTime } from "./format";
import { useStorageAssessment } from "./storage-warning";
import { formatStorageBytes, pruneSuggestions } from "@/lib/sim/storage-budget";

const REPO = "https://github.com/fakepersonvm/paperbid";
const NAV = [
  ["workspaces", "Workspaces"],
  ["simulation", "Simulation"],
  ["appearance", "Appearance"],
  ["keys", "API keys"],
  ["data", "Export and import"],
  ["storage", "Storage"],
  ["connect", "Connect tools"],
] as const;

function Section({ id, title, description, children }: { id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-16 border-t border-ps-rule py-8 first:border-t-0 first:pt-0">
      <h2 id={`${id}-h`} className="text-xl font-semibold">
        {title}
      </h2>
      {description && <p className="mt-1 max-w-2xl text-sm text-ps-ink-2">{description}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function SettingsPanel() {
  const { state } = useSim();
  return (
    <main className="ps-surface flex-1">
      <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 pb-20 pt-8 sm:px-6 md:grid-cols-[180px_1fr] [&>*]:min-w-0">
        <div>
          <h1 className="ps-display text-2xl">Settings</h1>
          <nav aria-label="Settings sections" className="sticky top-14 mt-6 hidden flex-col gap-1 md:flex">
            {NAV.map(([id, label]) => (
              <a key={id} href={`#${id}`} className="ps-focus rounded px-2 py-1 text-sm text-ps-ink-2 hover:bg-ps-paper-2 hover:text-ps-ink">
                {label}
              </a>
            ))}
          </nav>
        </div>
        {!state ? (
          <div className="flex justify-center py-20">
            <Spinner label="Loading settings" />
          </div>
        ) : (
          <div>
            <WorkspacesSection state={state} />
            <SimulationSection state={state} />
            <AppearanceSection />
            <KeysSection />
            <DataSection state={state} />
            <StorageSection state={state} />
            <ConnectSection />
          </div>
        )}
      </div>
    </main>
  );
}

// ---- Workspaces ------------------------------------------------------------------------

function WorkspacesSection({ state }: { state: SimState }) {
  const { client, dispatch } = useSim();
  const router = useRouter();
  const [list, setList] = useState<WorkspaceInfo[] | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(state.name);
  const [confirmDelete, setConfirmDelete] = useState<WorkspaceInfo | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => client.listWorkspaces().then(setList, () => setList([]));
  useEffect(() => {
    let live = true;
    client.listWorkspaces().then(
      (l) => live && setList(l),
      () => live && setList([]),
    );
    return () => {
      live = false;
    };
  }, [client, state.id, state.name]);

  const rename = async () => {
    const r = await dispatch({ type: "workspace.rename", payload: { name: name.trim() } });
    if (!r.ok) return toast({ title: "Couldn't rename", description: r.error?.message, variant: "error" });
    setRenaming(false);
    toast({ title: "Workspace renamed", variant: "success" });
  };

  const remove = async (w: WorkspaceInfo) => {
    setBusy(true);
    try {
      await client.deleteWorkspace(w.id);
      const rest = (await client.listWorkspaces()).filter((x) => x.id !== w.id);
      if (w.id === state.id) {
        if (rest.length) await client.switchWorkspace(rest[0].id);
        else await client.createWorkspace({ name: "My workspace" });
      }
      toast({ title: `Deleted ${w.name}` });
      setConfirmDelete(null);
      await refresh();
      if (w.id === state.id) router.push(rest.length ? "/home" : "/onboarding");
    } catch (e) {
      toast({ title: "Couldn't delete workspace", description: (e as Error).message, variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section id="workspaces" title="Workspaces" description="A workspace is one simulated world: its own clock, brands, ad accounts and paper money. Use separate workspaces for separate brands or experiments.">
      <div className="rounded-lg border border-ps-rule bg-ps-card">
        <div className="flex flex-wrap items-center gap-3 border-b border-ps-rule px-4 py-3">
          {renaming ? (
            <form
              className="flex flex-1 flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) void rename();
              }}
            >
              <Field label="Workspace name" className="min-w-48 flex-1">
                {(p) => <Input {...p} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus />}
              </Field>
              <Button type="submit" variant="primary" disabled={!name.trim()}>
                Save
              </Button>
              <Button onClick={() => setRenaming(false)}>Cancel</Button>
            </form>
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{state.name}</p>
                <p className="text-xs text-ps-ink-3">
                  Current · sim time {fmtSimDateTime(state.now)} · {Object.keys(state.accounts).length} ad accounts
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                icon={<Pencil className="size-4" aria-hidden="true" />}
                onClick={() => {
                  setName(state.name);
                  setRenaming(true);
                }}
              >
                Rename
              </Button>
            </>
          )}
        </div>
        {!list ? (
          <div className="flex justify-center py-4">
            <Spinner />
          </div>
        ) : (
          <ul className="divide-y divide-ps-rule">
            {list
              .filter((w) => w.id !== state.id)
              .map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{w.name}</p>
                    <p className="text-xs text-ps-ink-3">Sim time {fmtSimDateTime(w.now)}</p>
                  </div>
                  <Button
                    size="sm"
                    onClick={async () => {
                      const s = await client.switchWorkspace(w.id);
                      toast({ title: `Switched to ${s.name}` });
                    }}
                  >
                    Switch
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={`Delete ${w.name}`} icon={<Trash2 className="size-4" aria-hidden="true" />} onClick={() => setConfirmDelete(w)} />
                </li>
              ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2 border-t border-ps-rule px-4 py-3">
          <Button size="sm" variant="primary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => router.push("/onboarding")}>
            New workspace
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-ps-alert"
            icon={<Trash2 className="size-4" aria-hidden="true" />}
            onClick={() => setConfirmDelete({ id: state.id, name: state.name, now: state.now })}
          >
            Delete this workspace
          </Button>
        </div>
      </div>
      <Dialog
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        size="sm"
        title={`Delete ${confirmDelete?.name ?? "workspace"}?`}
        description="Its brands, ad accounts, campaigns and history are removed from this device. Export it first if you might want it back."
        footer={
          <>
            <Button onClick={() => setConfirmDelete(null)}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={() => confirmDelete && void remove(confirmDelete)}>
              Delete workspace
            </Button>
          </>
        }
      />
    </Section>
  );
}

// ---- Simulation ------------------------------------------------------------------------

function SimulationSection({ state }: { state: SimState }) {
  const { dispatch } = useSim();
  const update = async (payload: Partial<SimState["settings"]>, msg: string) => {
    const r = await dispatch({ type: "settings.update", payload });
    toast(r.ok ? { title: msg, variant: "success" } : { title: "Couldn't save setting", description: r.error?.message, variant: "error" });
  };
  return (
    <Section id="simulation" title="Simulation" description="How rough the simulated platforms are. Realistic is the default and the honest choice for learning.">
      <fieldset>
        <legend className="text-sm font-medium">Chaos level</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Chaos level">
          {CHAOS_LEVELS.map((c) => {
            const on = state.settings.chaosLevel === c.level;
            return (
              <button
                key={c.level}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => !on && void update({ chaosLevel: c.level }, `Chaos set to ${c.name}`)}
                className={cn(
                  "ps-focus rounded-lg border bg-ps-card px-4 py-3 text-left transition-colors",
                  on ? "border-ps-ink ring-2 ring-ps-ink/15" : "border-ps-rule hover:border-ps-rule-strong",
                )}
              >
                <span className="flex items-center gap-2 font-semibold">
                  {c.name}
                  {c.level === 1 && <Badge tone="money">Default</Badge>}
                  {on && <Check className="ml-auto size-4 text-ps-money" aria-hidden="true" />}
                </span>
                <span className="mt-1 block text-sm text-ps-ink-2">{c.blurb}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-6 flex flex-col gap-5 rounded-lg border border-ps-rule bg-ps-card p-4">
        <Switch
          checked={state.settings.reportingDelay}
          onChange={(v) => void update({ reportingDelay: v }, v ? "Reporting delay on" : "Reporting delay off")}
          label="Reporting delay and attribution lag"
          description="Results arrive hours late and conversions keep trickling in for days, as on the real platforms. Turning this off shows final numbers instantly."
        />
        <Switch
          checked={state.settings.coaching}
          onChange={(v) => void update({ coaching: v }, v ? "Coaching on" : "Coaching off")}
          label="Coaching hints"
          description="Beginner tips and a 'what to try next' card. Hints never make the simulation easier."
        />
      </div>
    </Section>
  );
}

// ---- Appearance ------------------------------------------------------------------------

type ThemePref = "system" | "light" | "dark";
function readTheme(): ThemePref {
  try {
    const t = localStorage.getItem("paperbid:theme");
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

function AppearanceSection() {
  // Settings sections mount only in the browser (after the workspace loads), so localStorage is available.
  const [theme, setTheme] = useState<ThemePref>(readTheme);
  const apply = (t: ThemePref) => {
    setTheme(t);
    const el = document.documentElement;
    el.classList.remove("light", "dark");
    try {
      if (t === "system") localStorage.removeItem("paperbid:theme");
      else {
        localStorage.setItem("paperbid:theme", t);
        el.classList.add(t);
      }
    } catch {
      if (t !== "system") el.classList.add(t);
    }
  };
  return (
    <Section id="appearance" title="Appearance" description="Applies to Paperbid's own pages and the sim bar. The simulated Meta and Google screens follow your system setting, like the real ones.">
      <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-md border border-ps-rule bg-ps-card p-0.5">
        {(["system", "light", "dark"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={theme === t}
            onClick={() => apply(t)}
            className={cn("ps-focus rounded px-3 py-1.5 text-sm font-medium capitalize", theme === t ? "bg-ps-ink text-ps-paper" : "text-ps-ink-2 hover:text-ps-ink")}
          >
            {t === "system" ? "Match system" : t}
          </button>
        ))}
      </div>
    </Section>
  );
}

// ---- API keys --------------------------------------------------------------------------

function KeysSection() {
  const [keys, setKeys] = usePaperbidKeys();
  const [login, setLogin] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const saved = keys.dataforseo;
  const l = login ?? saved?.login ?? "";
  const pw = password ?? saved?.password ?? "";
  return (
    <Section
      id="keys"
      title="API keys"
      description="Used only when you bring your own business, to model its real search demand with DataForSEO keyword data."
    >
      <div className="rounded-lg border border-ps-rule bg-ps-card p-4">
        <div className="flex items-center gap-2">
          <KeyRound className="size-4 text-ps-ink-3" aria-hidden="true" />
          <p className="font-semibold">DataForSEO</p>
          {saved ? <Badge tone="money">Saved on this device</Badge> : <Badge tone="outline">Not set</Badge>}
        </div>
        <form
          className="mt-4 grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!l || !pw) return toast({ title: "Enter both login and password", variant: "warning" });
            if (!setKeys({ ...keys, dataforseo: { login: l, password: pw } }))
              return toast({ title: "Couldn't save keys", description: "This browser blocks local storage for this site.", variant: "error" });
            setLogin(null);
            setPassword(null);
            toast({ title: "Keys saved on this device", variant: "success" });
          }}
        >
          <Field label="API login">{(p) => <Input {...p} value={l} onChange={(e) => setLogin(e.target.value)} autoComplete="off" spellCheck={false} />}</Field>
          <Field label="API password">{(p) => <Input {...p} type="password" value={pw} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />}</Field>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" size="sm">
              Save keys
            </Button>
            {saved && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setKeys({});
                  setLogin(null);
                  setPassword(null);
                  toast({ title: "Keys removed from this device" });
                }}
              >
                Remove keys
              </Button>
            )}
          </div>
        </form>
        <p className="mt-4 rounded-md bg-ps-paper-2 px-3 py-2 text-sm text-ps-ink-2">
          <span className="font-semibold text-ps-ink">Privacy:</span> keys are stored only in this browser&apos;s local storage (<code className="font-ps-mono text-xs">paperbid:keys</code>).
          They are never written into your workspace, never included in exports, and never logged. Requests go to DataForSEO directly or through a stateless pass-through
          route that does not store them. Anyone with access to this browser profile can read them; remove them when you&apos;re done.
        </p>
      </div>
    </Section>
  );
}

// ---- Data ------------------------------------------------------------------------------

function DataSection({ state }: { state: SimState }) {
  const { client } = useSim();
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);

  const exportJson = () => {
    // The same envelope as `paperbid export`, GET /api/v1/workspaces/{id} and the MCP export tool,
    // so a file moves freely between the hosted site and local mode.
    const blob = new Blob([JSON.stringify(makeExport(state, new Date().toISOString()), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = state.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace";
    a.href = url;
    a.download = `paperbid-${slug}-${state.now.slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({ title: "Workspace exported", description: a.download, variant: "success" });
  };

  const importJson = async (f: File) => {
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await f.text());
      } catch {
        throw new Error("This file isn't a Paperbid workspace export (it isn't valid JSON).");
      }
      // Envelope or bare state; validated, log sanitized, third-party media URLs removed (engine rules).
      const incoming = readWorkspaceExport(parsed);
      const existing = await client.listWorkspaces();
      // Never overwrite an existing workspace on import: give a clashing id a fresh one (max 80 chars).
      const taken = new Set(existing.map((w) => w.id));
      let next = incoming;
      if (taken.has(incoming.id)) {
        let id = incoming.id;
        while (taken.has(id)) id = deriveWorkspaceId(incoming.id, Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, "0"));
        next = { ...incoming, id, name: importedName(incoming.name) };
      }
      const s = await client.load(next);
      toast({ title: `Imported ${s.name}`, description: "It's now your current workspace.", variant: "success" });
      router.push("/home");
    } catch (e) {
      const message = e instanceof SimFailure ? e.error.message : (e as Error).message;
      toast({ title: "Import failed", description: message, variant: "error" });
    }
  };

  const reset = async () => {
    setBusy(true);
    try {
      const old = state.id;
      await client.createWorkspace({ name: state.name });
      await client.deleteWorkspace(old);
      setConfirmReset(false);
      toast({ title: "Workspace reset", description: "Fresh clock, no brands or accounts. Set it up again." });
      router.push("/onboarding");
    } catch (e) {
      toast({ title: "Reset failed", description: (e as Error).message, variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section id="data" title="Export and import" description="Workspaces are plain JSON. Export to back up, share a setup with a classmate, or move between the hosted site and local mode.">
      <div className="flex flex-wrap gap-2">
        <Button icon={<Download className="size-4" aria-hidden="true" />} onClick={exportJson}>
          Export workspace
        </Button>
        <Button icon={<Upload className="size-4" aria-hidden="true" />} onClick={() => file.current?.click()}>
          Import workspace
        </Button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void importJson(f);
          }}
        />
        <Button variant="ghost" className="text-ps-alert" icon={<RotateCcw className="size-4" aria-hidden="true" />} onClick={() => setConfirmReset(true)}>
          Reset workspace
        </Button>
      </div>
      <p className="mt-3 text-sm text-ps-ink-3">Exports contain your simulated world only. API keys are never included.</p>
      <Dialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        size="sm"
        title={`Reset ${state.name}?`}
        description="This replaces it with an empty workspace of the same name: the clock restarts and all brands, accounts, campaigns and history are removed."
        footer={
          <>
            <Button onClick={() => setConfirmReset(false)}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={() => void reset()}>
              Reset workspace
            </Button>
          </>
        }
      />
    </Section>
  );
}

// ---- Storage ---------------------------------------------------------------------------

function StorageSection({ state }: { state: SimState }) {
  const { client } = useSim();
  const { assessment, refresh } = useStorageAssessment();
  const [confirm, setConfirm] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (isLocalMode()) {
    return (
      <Section id="storage" title="Storage" description="Local mode keeps workspaces as files in ~/.paperbid on this computer, so browser storage limits don't apply.">
        <p className="text-sm text-ps-ink-3">Manage them with <code className="font-ps-mono text-xs">npx paperbid workspaces</code>.</p>
      </Section>
    );
  }
  const suggest = assessment ? new Set(pruneSuggestions(assessment, state.id).map((w) => w.id)) : new Set<string>();
  const remove = async (w: { id: string; name: string }) => {
    setBusy(true);
    try {
      await client.deleteWorkspace(w.id);
      toast({ title: `Deleted ${w.name}` });
      setConfirm(null);
      refresh();
    } catch (e) {
      toast({ title: "Couldn't delete workspace", description: (e as Error).message, variant: "error" });
    } finally {
      setBusy(false);
    }
  };
  const quotaPct = assessment?.quotaBytes ? Math.min(100, (Math.max(assessment.usageBytes ?? 0, assessment.totalBytes) / assessment.quotaBytes) * 100) : null;
  return (
    <Section
      id="storage"
      title="Storage"
      description="Workspaces are saved in this browser (IndexedDB). Browsers limit how much a site can keep and may clear data from sites you haven't visited in a while, so export anything you want to keep."
    >
      {!assessment ? (
        <div className="flex justify-center py-4">
          <Spinner label="Measuring storage" />
        </div>
      ) : (
        <div className="rounded-lg border border-ps-rule bg-ps-card">
          <div className="border-b border-ps-rule px-4 py-3">
            <p className="ps-tnum font-semibold">
              {formatStorageBytes(assessment.totalBytes)} in {assessment.workspaces.length} workspace{assessment.workspaces.length === 1 ? "" : "s"}
            </p>
            {quotaPct !== null && assessment.quotaBytes && (
              <>
                <div
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-ps-paper-2"
                  role="progressbar"
                  aria-label="Browser storage used"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(quotaPct)}
                >
                  <div className={cn("h-full", assessment.level === "critical" ? "bg-ps-alert" : assessment.level === "warn" ? "bg-ps-marker" : "bg-ps-money")} style={{ width: `${Math.max(1, quotaPct)}%` }} />
                </div>
                <p className="ps-tnum mt-1 text-xs text-ps-ink-3">
                  {quotaPct < 1 ? "Under 1%" : `${Math.round(quotaPct)}%`} of the {formatStorageBytes(assessment.quotaBytes)} this browser allows this site
                </p>
              </>
            )}
            {assessment.messages.map((m) => (
              <p key={m} className={cn("mt-2 text-sm", assessment.level === "critical" ? "text-ps-alert" : "text-ps-ink-2")}>
                {m}
              </p>
            ))}
          </div>
          <ul className="divide-y divide-ps-rule">
            {assessment.workspaces.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {w.name} {w.id === state.id && <Badge tone="outline">Current</Badge>} {suggest.has(w.id) && <Badge tone="outline">Suggested to remove</Badge>}
                  </p>
                  <p className="ps-tnum text-xs text-ps-ink-3">
                    {formatStorageBytes(w.bytes)} · sim time {fmtSimDateTime(w.now)}
                  </p>
                </div>
                {w.id !== state.id && (
                  <Button size="sm" variant="ghost" aria-label={`Delete ${w.name}`} icon={<Trash2 className="size-4" aria-hidden="true" />} onClick={() => setConfirm(w)} />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        size="sm"
        title={`Delete ${confirm?.name ?? "workspace"}?`}
        description="It's removed from this browser. Switch to it and export it first if you might want it back."
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={() => confirm && void remove(confirm)}>
              Delete workspace
            </Button>
          </>
        }
      />
    </Section>
  );
}

// ---- Connect tools ---------------------------------------------------------------------

function CodeBlock({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre aria-label={label} className="font-ps-mono overflow-x-auto rounded-md bg-ps-bar px-4 py-3 pr-12 text-[13px] leading-relaxed text-ps-bar-ink">
        <code>{code}</code>
      </pre>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        onClick={() => {
          navigator.clipboard?.writeText(code).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => toast({ title: "Couldn't copy", variant: "error" }),
          );
        }}
        className="ps-focus absolute right-2 top-2 rounded p-1.5 text-ps-bar-ink-2 hover:bg-ps-bar-2 hover:text-ps-bar-ink"
      >
        {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

/** Base URL of the local API: this page's origin in local mode, else `paperbid serve`'s default port. */
const noSubscribe = () => () => {};
function useLocalOrigin(local: boolean): string {
  const browserOrigin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => null);
  return local && browserOrigin ? browserOrigin : "http://localhost:4100";
}

const EXPORT_LINKS = [
  { label: "Meta campaigns, last 30 days (CSV)", query: "platform=meta&level=campaign&format=csv" },
  { label: "Meta ads (CSV)", query: "platform=meta&level=ad&format=csv" },
  { label: "Google campaigns, last 30 days (CSV)", query: "platform=google&level=campaign&format=csv" },
  { label: "Google keywords (CSV)", query: "platform=google&level=keyword&format=csv" },
  { label: "Google campaigns (JSON)", query: "platform=google&level=campaign&format=json" },
] as const;

/** Compat base URLs (Marketing API and Google Ads API shapes), daily export links and OAuth discovery. */
function CompatBlock({ local }: { local: boolean }) {
  const origin = useLocalOrigin(local);
  const rows: Array<[string, string]> = [
    ["Meta Marketing API (Graph v27.0)", `${origin}/api/compat/meta/v27.0/`],
    ["Google Ads API (v26)", `${origin}/api/compat/google/v26/`],
    ["Daily export", `${origin}/api/compat/export`],
    ["OAuth discovery", `${origin}/.well-known/oauth-authorization-server`],
    ["MCP over HTTP", `${origin}/api/mcp`],
  ];
  return (
    <div>
      <h3 className="font-semibold">5. Compatible APIs and daily exports</h3>
      <p className="mt-1 text-sm text-ps-ink-2">
        Point tools written for the Meta Marketing API or the Google Ads API (SDK samples, Windsor-style connectors, Composio) at these base URLs instead of graph.facebook.com and
        googleads.googleapis.com. {local ? "They answer while local mode runs." : "They work in local mode only (start it with the commands in step 1)."}
      </p>
      <dl className="mt-2 grid gap-1.5 text-sm">
        {rows.map(([label, url]) => (
          <div key={label} className="flex min-w-0 flex-wrap gap-x-2">
            <dt className="text-ps-ink-2">{label}:</dt>
            <dd className="min-w-0">
              <code className="font-ps-mono break-all text-xs">{url}</code>
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm font-medium">Download the current workspace&apos;s reporting</p>
      <ul className="mt-1 grid gap-1 text-sm">
        {EXPORT_LINKS.map((l) => (
          <li key={l.query}>
            {local ? (
              <a href={`/api/compat/export?${l.query}`} className="text-ps-focus hover:underline">
                {l.label}
              </a>
            ) : (
              <span className="text-ps-ink-2">
                {l.label}: <code className="font-ps-mono break-all text-xs">{`${origin}/api/compat/export?${l.query}`}</code>
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm">
        <a href={`${REPO}/blob/main/docs/compat.md`} target="_blank" rel="noreferrer" className="text-ps-focus hover:underline">
          Compat endpoints, export columns and limits (docs/compat.md)
        </a>
      </p>
    </div>
  );
}

function ConnectSection() {
  const local = isLocalMode();
  return (
    <Section
      id="connect"
      title="Connect tools"
      description="Drive your simulated accounts from scripts, the terminal, or AI assistants like Claude. Every action in the UI is also an engine command, so the API, CLI and MCP server can do everything you can."
    >
      <div className={cn("rounded-lg border px-4 py-3 text-sm", local ? "border-ps-money/40 bg-ps-money-soft" : "border-ps-rule bg-ps-card")}>
        {local ? (
          <p>
            <span className="font-semibold">Local mode is on.</span> This workspace lives in <code className="font-ps-mono text-xs">~/.paperbid</code> and is shared with the REST API, CLI and MCP server
            right now.
          </p>
        ) : (
          <p>
            <span className="font-semibold">You&apos;re in browser mode.</span> Your workspace lives in this browser only, so outside tools can&apos;t see it. To connect tools, run Paperbid
            locally and import an export of this workspace there.
          </p>
        )}
      </div>

      <div className="mt-6 grid gap-6 [&>*]:min-w-0">
        <div>
          <h3 className="font-semibold">1. Run Paperbid locally</h3>
          <p className="mt-1 text-sm text-ps-ink-2">Local mode stores state in ~/.paperbid so the web app, API, CLI and MCP server all see the same world.</p>
          <div className="mt-2">
            <CodeBlock label="local setup commands" code={`git clone ${REPO}.git\ncd paperbid\nnpm install\nnpm run local`} />
          </div>
        </div>
        <div>
          <h3 className="font-semibold">2. REST API</h3>
          <p className="mt-1 text-sm text-ps-ink-2">
            Available at <code className="font-ps-mono text-xs">/api/v1</code> while local mode is running. Send any engine command and read state back.
          </p>
          <div className="mt-2">
            <CodeBlock
              label="REST API example"
              code={`curl -s localhost:3000/api/v1/state\n\ncurl -s -X POST localhost:3000/api/v1/commands \\\n  -H 'content-type: application/json' \\\n  -d '{"type":"account.addFunds","payload":{"accountId":"act_...","amount":500}}'\n\ncurl -s -X POST localhost:3000/api/v1/advance -d '{"hours":24}'`}
            />
          </div>
        </div>
        <div>
          <h3 className="font-semibold">3. CLI</h3>
          <div className="mt-2">
            <CodeBlock label="CLI examples" code={`npx paperbid status\nnpx paperbid catalog --search campaign\nnpx paperbid advance 1d\nnpx paperbid query workspace.activity limit=5`} />
          </div>
        </div>
        <div>
          <h3 className="font-semibold">4. MCP server (Claude Code, Claude Desktop, other MCP clients)</h3>
          <p className="mt-1 text-sm text-ps-ink-2">Gives an assistant tools for every engine command and query, so it can plan, launch and optimize simulated campaigns with you.</p>
          <div className="mt-2 grid gap-2 [&>*]:min-w-0">
            <CodeBlock label="Claude Code MCP setup" code={`claude mcp add paperbid -- npx paperbid mcp`} />
            <CodeBlock label="MCP client JSON config" code={`{\n  "mcpServers": {\n    "paperbid": { "command": "npx", "args": ["paperbid", "mcp"] }\n  }\n}`} />
          </div>
        </div>
        <CompatBlock local={local} />
        <p className="text-sm">
          <a href={`${REPO}/blob/main/docs/integrations.md`} target="_blank" rel="noreferrer" className="font-semibold text-ps-focus hover:underline">
            Full integration guide (docs/integrations.md)
          </a>
        </p>
      </div>
    </Section>
  );
}
