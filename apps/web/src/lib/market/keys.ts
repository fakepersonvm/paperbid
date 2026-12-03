// OWNER: market team. Browser-only storage for third-party API keys (localStorage["paperbid:keys"]).
// Keys never enter SimState, are never sent to Paperbid servers for storage, and are never logged.
// Shape is fixed by docs/ARCHITECTURE.md: { dataforseo?: { login, password } }.

export const KEYS_STORAGE_KEY = "paperbid:keys";

export interface StoredKeys {
  dataforseo?: { login: string; password: string };
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function getKeys(): StoredKeys {
  const s = storage();
  if (!s) return {};
  try {
    const raw = s.getItem(KEYS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: StoredKeys = {};
    const d = (parsed as StoredKeys).dataforseo;
    if (d && typeof d.login === "string" && typeof d.password === "string" && d.login && d.password) out.dataforseo = { login: d.login, password: d.password };
    return out;
  } catch {
    return {};
  }
}

function save(keys: StoredKeys): boolean {
  const s = storage();
  if (!s) return false;
  try {
    if (!keys.dataforseo) s.removeItem(KEYS_STORAGE_KEY);
    else s.setItem(KEYS_STORAGE_KEY, JSON.stringify(keys));
    window.dispatchEvent(new CustomEvent("paperbid:keys-changed"));
    return true;
  } catch {
    return false;
  }
}

export function getDataForSeoKeys(): StoredKeys["dataforseo"] | undefined {
  return getKeys().dataforseo;
}

export function hasDataForSeoKeys(): boolean {
  return !!getKeys().dataforseo;
}

/** Save DataForSEO credentials in this browser. Returns false if storage is unavailable. */
export function setDataForSeoKeys(login: string, password: string): boolean {
  const l = login.trim();
  const p = password.trim();
  if (!l || !p) return false;
  return save({ ...getKeys(), dataforseo: { login: l, password: p } });
}

export function clearDataForSeoKeys(): boolean {
  const { dataforseo: _removed, ...rest } = getKeys();
  void _removed;
  return save(rest);
}

/** Mask a login for display ("br***@gmail.com"). */
export function maskLogin(login: string): string {
  const [user, domain] = login.split("@");
  if (!user) return "***";
  const head = user.slice(0, 2);
  return domain ? `${head}***@${domain}` : `${head}***`;
}

// ---- useSyncExternalStore support (see ./use-keys.ts). Snapshots are cached by the raw stored
// string so React gets a stable object between changes.
const EMPTY: StoredKeys = Object.freeze({}) as StoredKeys;
let snapshotRaw: string | null | undefined;
let snapshot: StoredKeys = EMPTY;

/** Stable snapshot of the stored keys (same object until the stored value changes). */
export function getKeysSnapshot(): StoredKeys {
  const s = storage();
  let raw: string | null = null;
  try {
    raw = s ? s.getItem(KEYS_STORAGE_KEY) : null;
  } catch {
    raw = null;
  }
  if (raw !== snapshotRaw) {
    snapshotRaw = raw;
    const next = raw ? getKeys() : EMPTY;
    snapshot = next.dataforseo ? next : EMPTY;
  }
  return snapshot;
}

/** Server / pre-hydration snapshot: never any keys (they only exist in the browser). */
export const getServerKeysSnapshot = (): StoredKeys => EMPTY;

/** Subscribe to key changes (this tab and other tabs). Returns an unsubscribe function. */
export function onKeysChanged(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const storageListener = (e: StorageEvent) => {
    if (e.key === KEYS_STORAGE_KEY) cb();
  };
  window.addEventListener("paperbid:keys-changed", cb);
  window.addEventListener("storage", storageListener);
  return () => {
    window.removeEventListener("paperbid:keys-changed", cb);
    window.removeEventListener("storage", storageListener);
  };
}
