"use client";
// Last-resort recovery screen. Without it, a render error inside the simulator layout (for example
// from a damaged or hostile imported workspace) shows Next's blank error page on every route, and
// on every reload, because the broken workspace is the current one. The only screens that switch
// workspaces are inside that layout, so the user would have to clear site data and lose every
// workspace. This boundary sits under the root layout (inside SimProvider) and can switch to
// another workspace, or remove the current one, without rendering any simulator UI.

import { useEffect, useState } from "react";
import { useSimClient } from "@/lib/sim/provider";
import type { WorkspaceInfo } from "@/lib/sim/client";

const BUTTON = "ps-focus rounded-md border border-ps-rule bg-ps-card px-3 py-1.5 text-sm text-ps-ink hover:bg-ps-paper-2 disabled:opacity-50";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const client = useSimClient();
  // Read only the id and name: anything else in a damaged state may be the thing that crashed.
  const [current] = useState<{ id: string; name: string } | null>(() => {
    const s = client.getState();
    const id = typeof s?.id === "string" ? s.id : null;
    return id ? { id, name: typeof s?.name === "string" ? s.name : id } : null;
  });
  const [others, setOthers] = useState<WorkspaceInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    client
      .listWorkspaces()
      .then((all) => setOthers(all.filter((w) => w.id !== current?.id)))
      .catch(() => setOthers([]));
  }, [client, current]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setFailed(null);
    try {
      await fn();
      // A full load on purpose (not router.push): it re-initializes the client and every page from storage.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/home");
    } catch (e) {
      setFailed((e as Error).message || "That didn't work.");
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-4 px-6 py-16 text-ps-ink">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="text-sm text-ps-ink-2">
        This page hit an error it couldn&apos;t recover from. If it keeps happening, the current workspace
        {current ? <> (&ldquo;{current.name}&rdquo;)</> : null} may be damaged, for example by an imported file. You can switch to another
        workspace or remove this one. Your other workspaces are not affected.
      </p>
      {error.digest ? <p className="font-mono text-xs text-ps-ink-3">Error id: {error.digest}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={busy} onClick={() => reset()}>
          Try again
        </button>
        {current ? (
          <button
            type="button"
            className={BUTTON}
            disabled={busy}
            onClick={() => act(() => client.deleteWorkspace(current.id))}
          >
            Remove this workspace
          </button>
        ) : null}
      </div>
      {others.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Switch to another workspace</h2>
          <ul className="flex flex-col gap-1">
            {others.map((w) => (
              <li key={w.id}>
                <button type="button" className={`${BUTTON} w-full text-left`} disabled={busy} onClick={() => act(() => client.switchWorkspace(w.id))}>
                  {w.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {failed ? <p className="text-sm text-red-700 dark:text-red-400">{failed}</p> : null}
    </main>
  );
}
