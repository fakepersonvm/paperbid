// Server start hook. OWNER: api team. In local mode, stamp every incoming request with its real
// socket peer and bind address before Next handles it (src/app/api/v1/_lib/peer.ts), so the local
// API's access checks never depend on client-sent headers such as X-Forwarded-For.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PUBLIC_PAPERBID_MODE !== "local" && process.env.PAPERBID_MODE !== "local") return;
  const { installPeerStamp } = await import("./app/api/v1/_lib/peer");
  installPeerStamp();
}
