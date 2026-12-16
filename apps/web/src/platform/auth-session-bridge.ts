export type AuthBridgeSession = {
  user: { id?: string; name?: string | null; email?: string | null; image?: string | null; role?: string | null };
  token?: string | null;
} | null;

export type AuthBridgeSyncReason = "startup" | "focus" | "unauthorized" | "manual";

export interface AuthSessionBridgeHandlers {
  readonly getAuthSession: () => AuthBridgeSession;
  readonly getAuthSessionRevision: () => number;
  readonly getAuthUserId: () => string | null;
  readonly persistSession: (session: AuthBridgeSession) => void;
  readonly mergeCurrentSessionProfile: (
    profile: Partial<NonNullable<AuthBridgeSession>["user"]> & { id: string },
  ) => AuthBridgeSession;
  readonly handleUnauthorizedSession: () => void;
  readonly subscribeSessionListeners: (fn: (session: AuthBridgeSession) => void) => () => void;
  readonly subscribeSessionSyncRequests: (fn: (reason: AuthBridgeSyncReason) => void) => () => void;
}

const sessionSubs = new Set<(session: AuthBridgeSession) => void>();
const syncSubs = new Set<(reason: AuthBridgeSyncReason) => void>();
let impl: AuthSessionBridgeHandlers | null = null;
let detach: (() => void) | null = null;
let memSession: AuthBridgeSession = null;
let memRev = 0;

export function registerAuthSessionBridge(handlers: AuthSessionBridgeHandlers): () => void {
  detach?.();
  impl = handlers;
  const u1 = handlers.subscribeSessionListeners((s) => sessionSubs.forEach((fn) => fn(s)));
  const u2 = handlers.subscribeSessionSyncRequests((r) => syncSubs.forEach((fn) => fn(r)));
  return (detach = () => {
    u1();
    u2();
    if (impl === handlers) {
      impl = null;
      detach = null;
    }
  });
}

export const getAuthSession = (): AuthBridgeSession => (impl ? impl.getAuthSession() : memSession);
export const getAuthSessionRevision = (): number => (impl ? impl.getAuthSessionRevision() : memRev);
export const getAuthUserId = (): string | null => (impl ? impl.getAuthUserId() : (memSession?.user.id ?? null));

export function persistSession(session: AuthBridgeSession): void {
  if (impl) return impl.persistSession(session);
  memSession = session && typeof session === "object" && session.user ? { user: { ...session.user }, token: null } : null;
  memRev += 1;
  sessionSubs.forEach((fn) => fn(memSession));
}

export function mergeCurrentSessionProfile(
  profile: Partial<NonNullable<AuthBridgeSession>["user"]> & { id: string },
): AuthBridgeSession {
  if (impl) return impl.mergeCurrentSessionProfile(profile);
  if (!memSession || profile.id !== memSession.user.id) return memSession;
  const user = { ...memSession.user };
  for (const k of ["name", "email", "image", "role"] as const) {
    const v = profile[k];
    if (typeof v === "string" || v === null) user[k] = v;
  }
  persistSession({ user, token: null });
  return memSession;
}

export function handleUnauthorizedSession(): void {
  if (impl) return impl.handleUnauthorizedSession();
  memSession = null;
  memRev += 1;
  sessionSubs.forEach((fn) => fn(null));
  syncSubs.forEach((fn) => fn("unauthorized"));
}

export function subscribeAuthSession(fn: (s: AuthBridgeSession) => void): () => void {
  sessionSubs.add(fn);
  return () => sessionSubs.delete(fn);
}

export function subscribeSessionSyncRequests(fn: (r: AuthBridgeSyncReason) => void): () => void {
  syncSubs.add(fn);
  return () => syncSubs.delete(fn);
}
