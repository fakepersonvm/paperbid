// The e2e servers' ports. E2E_PORT_BASE moves all three when another app holds 3100-3102.
const base = Number(process.env.E2E_PORT_BASE ?? 3100);
export const PORTS = { hosted: base, local: base + 1, ui: base + 2 } as const;
export const HOSTED_URL = `http://localhost:${PORTS.hosted}`;
export const LOCAL_URL = `http://localhost:${PORTS.local}`;
export const UI_URL = `http://localhost:${PORTS.ui}`;
