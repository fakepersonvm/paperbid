"use client";
// OWNER: meta ui-create. Draft autosave for the edit panel (docs/platforms/meta.md 6.4):
// every change dispatches meta.<level>.update with asDraft: true, debounced ~500 ms, and the form shows
// the local pending value immediately (optimistic overlay on top of model.withDraft()). Errors returned
// by the command are kept per entity and shown inline next to the field (SimError.field).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SimState } from "@paperbid/engine";
import { useSim, useSimState } from "@/lib/sim/provider";
import { addError, clearErrors, type FieldErrorMap } from "@/lib/meta/create/errors";
import { sanitizeChanges } from "@/lib/meta/create/payloads";
import { withDraft, type MetaAd, type MetaAdSet, type MetaCampaign, type MetaLevel } from "@/lib/meta/create/engine";

type Pending = { level: MetaLevel; changes: Record<string, unknown>; version: number };

interface StoreValue {
  pending: Record<string, Pending>;
  errors: Record<string, FieldErrorMap>;
  saving: boolean;
  lastSavedAt: number | null;
  lastError: string | null;
  update: (level: MetaLevel, id: string, changes: Record<string, unknown>) => void;
  flush: () => Promise<boolean>;
  setErrors: (id: string, map: FieldErrorMap) => void;
}

const Ctx = createContext<StoreValue | null>(null);

/** Publish-validation errors per entity id (from meta.drafts.validate or the local mirror), merged
 * into each form's inline errors so problems show next to the field before Publish. */
export const ValidationErrorsCtx = createContext<Record<string, FieldErrorMap>>({});

const CMD: Record<MetaLevel, { type: string; idKey: string }> = {
  campaign: { type: "meta.campaign.update", idKey: "campaignId" },
  adset: { type: "meta.adset.update", idKey: "adSetId" },
  ad: { type: "meta.ad.update", idKey: "adId" },
};

const DEBOUNCE_MS = 500;


export function EditorStoreProvider({ children }: { children: ReactNode }) {
  const { client } = useSim();
  const pendingRef = useRef<Record<string, Pending>>({});
  const [pending, setPending] = useState<Record<string, Pending>>({});
  const [errors, setErrorsState] = useState<Record<string, FieldErrorMap>>({});
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<boolean> | null>(null);
  const flushRef = useRef<(() => Promise<boolean>) | null>(null);

  const publishPending = () => setPending({ ...pendingRef.current });

  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (inflight.current) await inflight.current;
    const batch = Object.entries(pendingRef.current);
    if (batch.length === 0) return true;
    const job = (async () => {
      setSaving(true);
      let allOk = true;
      for (const [id, p] of batch) {
        const sentVersion = p.version;
        const sent = { ...p.changes };
        const { type, idKey } = CMD[p.level];
        let ok = false;
        try {
          const r = await client.dispatch({ type, payload: { [idKey]: id, changes: sanitizeChanges(p.level, sent), asDraft: true } });
          ok = r.ok;
          if (!r.ok) {
            allOk = false;
            const err = r.error;
            setLastError(err?.code === "unknown_command" ? `Saving drafts isn't available in this build yet (${type}).` : err?.message ?? "Couldn't save your edits.");
            if (err) setErrorsState((m) => ({ ...m, [id]: addError(m[id] ?? {}, err) }));
          }
        } catch (e) {
          allOk = false;
          setLastError((e as Error).message);
        }
        const cur = pendingRef.current[id];
        if (ok && cur && cur.version === sentVersion) delete pendingRef.current[id];
        else if (ok && cur) {
          // Newer edits arrived while saving: drop keys that didn't change since.
          for (const k of Object.keys(sent)) if (cur.changes[k] === sent[k]) delete cur.changes[k];
          if (Object.keys(cur.changes).length === 0) delete pendingRef.current[id];
        }
      }
      publishPending();
      setSaving(false);
      if (allOk) {
        setLastError(null);
        setLastSavedAt(Date.now());
      }
      return allOk;
    })();
    inflight.current = job;
    const res = await job;
    inflight.current = null;
    if (!timer.current && Object.keys(pendingRef.current).some((id) => !batch.some(([b]) => b === id))) timer.current = setTimeout(() => void flushRef.current?.(), DEBOUNCE_MS);
    return res;
  }, [client]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const flushLater = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current?.(), DEBOUNCE_MS);
  }, []);

  const update = useCallback(
    (level: MetaLevel, id: string, changes: Record<string, unknown>) => {
      const cur = pendingRef.current[id];
      pendingRef.current[id] = { level, changes: { ...(cur?.changes ?? {}), ...changes }, version: (cur?.version ?? 0) + 1 };
      publishPending();
      setErrorsState((m) => (m[id] ? { ...m, [id]: clearErrors(m[id]!, Object.keys(changes)) } : m));
      flushLater();
    },
    [flushLater],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Flush on tab hide so drafts aren't lost.
  useEffect(() => {
    const h = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    document.addEventListener("visibilitychange", h);
    return () => document.removeEventListener("visibilitychange", h);
  }, [flush]);

  const setErrors = useCallback((id: string, map: FieldErrorMap) => setErrorsState((m) => ({ ...m, [id]: map })), []);

  const value = useMemo<StoreValue>(() => ({ pending, errors, saving, lastSavedAt, lastError, update, flush, setErrors }), [pending, errors, saving, lastSavedAt, lastError, update, flush, setErrors]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useEditorStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useEditorStore must be used inside <EditorStoreProvider>");
  return v;
}

type EntityOf<L extends MetaLevel> = L extends "campaign" ? MetaCampaign : L extends "adset" ? MetaAdSet : MetaAd;

export function rawEntity<L extends MetaLevel>(state: SimState | null, level: L, id: string): EntityOf<L> | null {
  if (!state) return null;
  const m = state.meta;
  const e = level === "campaign" ? m.campaigns[id] : level === "adset" ? m.adSets[id] : m.ads[id];
  return (e as EntityOf<L>) ?? null;
}

/** Effective entity = published fields + draft changes + local pending edits. */
export function useEntity<L extends MetaLevel>(level: L, id: string | null): { entity: EntityOf<L> | null; set: (changes: Partial<EntityOf<L>>) => void; errors: FieldErrorMap } {
  const state = useSimState();
  const store = useEditorStore();
  const validation = useContext(ValidationErrorsCtx);
  const p = id ? store.pending[id] : undefined;
  const raw = id ? rawEntity(state, level, id) : null;
  const entity = useMemo(() => {
    if (!raw) return null;
    const base = withDraft(raw as EntityOf<L> & { draft: { changes: object } | null });
    return (p ? { ...base, ...p.changes } : base) as EntityOf<L>;
  }, [raw, p]);
  const { update } = store;
  const set = useCallback((changes: Partial<EntityOf<L>>) => id && update(level, id, changes as Record<string, unknown>), [id, level, update]);
  const errors = useMemo(() => (id ? { ...(validation[id] ?? {}), ...(store.errors[id] ?? {}) } : {}), [id, validation, store.errors]);
  return { entity, set, errors };
}

/** Effective entity for read-only use (tree, previews) including pending edits. */
export function useEffective(state: SimState | null, level: MetaLevel, id: string, pending: Record<string, Pending>) {
  const raw = rawEntity(state, level, id);
  if (!raw) return null;
  const base = withDraft(raw as MetaCampaign);
  const p = pending[id];
  return p ? { ...base, ...p.changes } : base;
}
