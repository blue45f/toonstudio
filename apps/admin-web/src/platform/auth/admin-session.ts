import { useEffect, useSyncExternalStore } from "react";

export type Session = {
  user: {
    id?: string;
    name?: string | null;
    email?: string | null;
    image?: string | null;
    role?: string | null;
  };
  token?: string | null;
} | null;

export type SessionContextValue =
  | {
      data: NonNullable<Session>;
      ready: boolean;
      status: "authenticated";
      update: () => Promise<Session>;
    }
  | {
      data: null;
      ready: boolean;
      status: "unauthenticated";
      update: () => Promise<Session>;
    };

export const SESSION_KEY = "toonstudio-auth-session";

let currentSession: Session = readStoredSession();
let sessionReady = typeof window === "undefined";
let sessionRevision = 0;
const sessionListeners = new Set<() => void>();

function readStoredSession(): Session {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage?.getItem(SESSION_KEY) ?? window.localStorage?.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    return parsed?.user?.id ? { user: parsed.user, token: null } : null;
  } catch {
    return null;
  }
}

function writeStoredSession(session: Session): void {
  if (typeof window === "undefined") return;
  try {
    if (session?.user?.id) {
      window.sessionStorage?.setItem(SESSION_KEY, JSON.stringify({ user: session.user, token: null }));
    } else {
      window.sessionStorage?.removeItem(SESSION_KEY);
    }
    window.localStorage?.removeItem(SESSION_KEY);
  } catch {
    // Storage access may be restricted in hardened browser contexts.
  }
}

function notifySessionListeners(): void {
  for (const listener of sessionListeners) listener();
}

export function getAuthSessionRevision(): number {
  return sessionRevision;
}

export function getAuthSession(): Session {
  return currentSession;
}

export function persistSession(session: Session): void {
  sessionRevision += 1;
  currentSession = session?.user?.id ? { user: { ...session.user }, token: null } : null;
  sessionReady = true;
  writeStoredSession(currentSession);
  notifySessionListeners();
}

export async function refreshAdminSession(): Promise<Session> {
  const revisionAtStart = sessionRevision;
  try {
    const response = await fetch("/api/auth/session", { credentials: "include", cache: "no-store" });
    if (!response.ok) {
      if (revisionAtStart === sessionRevision && response.status === 401) persistSession(null);
      return currentSession;
    }
    const payload = (await response.json()) as { authenticated?: boolean; user?: NonNullable<Session>["user"] };
    if (revisionAtStart === sessionRevision) {
      persistSession(payload?.authenticated && payload.user?.id ? { user: payload.user, token: null } : null);
    }
  } catch {
    sessionReady = true;
    notifySessionListeners();
  }
  return currentSession;
}

function subscribeSession(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

let cachedSnapshotSession: Session | undefined;
let cachedSnapshotReady = false;
let cachedSnapshot: SessionContextValue = buildSnapshot(currentSession, sessionReady);

function buildSnapshot(session: Session, ready: boolean): SessionContextValue {
  if (session?.user?.id) {
    return { data: session, ready, status: "authenticated", update: refreshAdminSession };
  }
  return { data: null, ready, status: "unauthenticated", update: refreshAdminSession };
}

function getSessionSnapshot(): SessionContextValue {
  if (cachedSnapshotSession !== currentSession || cachedSnapshotReady !== sessionReady) {
    cachedSnapshotSession = currentSession;
    cachedSnapshotReady = sessionReady;
    cachedSnapshot = buildSnapshot(currentSession, sessionReady);
  }
  return cachedSnapshot;
}

export function useSession(): SessionContextValue {
  useEffect(() => {
    if (!sessionReady) void refreshAdminSession();
  }, []);
  return useSyncExternalStore(subscribeSession, getSessionSnapshot, getSessionSnapshot);
}
