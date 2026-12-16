import { registerAuthSessionBridge } from "@/platform/auth-session-bridge";
import { invalidateOfflinePreviewScope } from "./offline-preview-scope";
import {
  clientTokenExpiresAt,
  clearLegacyLocalSessionStorage,
  normalizeClientSession,
  persistClientSession,
  readClientSession,
  type Session,
} from "./auth-session-storage";

export { SESSION_KEY } from "./auth-session-storage";
export type { Session } from "./auth-session-storage";

let currentSession: Session = readClientSession();
let sessionRevision = 0;
/**
 * 가장 최근의 401 세션 폐기가 실제 로그인 세션을 떨어뜨린 것인지 기록한다.
 * API 오류 문구가 "로그인 만료"(세션이 있었다)와 "로그인 필요"(애초에 게스트)를
 * 구분하는 근거로만 쓴다 — 인증 판단 자체는 여전히 서버 쿠키가 정본이다.
 */
let lastUnauthorizedDropHadSession = false;
export const listeners = new Set<(session: Session) => void>();
export type SessionSyncReason = "startup" | "focus" | "unauthorized" | "manual";
const sessionSyncListeners = new Set<(reason: SessionSyncReason) => void>();
let sessionExpiryTimer: ReturnType<typeof setTimeout> | undefined;
const SESSION_LOGOUT_CHANNEL_NAME = "toonstudio-auth-session-v1";
const SESSION_LOGOUT_SIGNAL_KEY = "toonstudio-auth-session-logout-v1";
let sessionLogoutChannel: BroadcastChannel | null = null;

function clearSessionExpiryTimer(): void {
  if (sessionExpiryTimer !== undefined) {
    globalThis.clearTimeout(sessionExpiryTimer);
    sessionExpiryTimer = undefined;
  }
}

function expireSessionIfNeeded(now: number = Date.now()): boolean {
  const expiresAt = clientTokenExpiresAt(currentSession?.token);
  if (expiresAt === null || expiresAt > now) return false;
  transitionSession(null, true, true);
  return true;
}

function scheduleSessionExpiry(): void {
  clearSessionExpiryTimer();
  if (typeof window === "undefined") return;
  const expiresAt = clientTokenExpiresAt(currentSession?.token);
  if (expiresAt === null) return;
  const delay = expiresAt - Date.now();
  if (delay <= 0) {
    expireSessionIfNeeded();
    return;
  }
  // Browsers clamp long timers. Recheck after each bounded interval so a
  // 30-day server JWT cannot silently outlive its local expiry timer.
  sessionExpiryTimer = globalThis.setTimeout(
    () => {
      if (!expireSessionIfNeeded()) scheduleSessionExpiry();
    },
    Math.min(delay, 2_147_000_000),
  );
}

function publishSessionLogout(): void {
  let published = false;
  try {
    sessionLogoutChannel?.postMessage({ type: "logout", version: 1 });
    published = sessionLogoutChannel !== null;
  } catch {
    // Fall through to the non-secret localStorage event marker.
  }
  if (published || typeof window === "undefined") return;
  try {
    const nonce = globalThis.crypto?.randomUUID?.() ?? String(Date.now());
    globalThis.localStorage.setItem(SESSION_LOGOUT_SIGNAL_KEY, nonce);
    globalThis.localStorage.removeItem(SESSION_LOGOUT_SIGNAL_KEY);
  } catch {
    // Browser privacy settings may block storage. The initiating tab has
    // already cleared its in-memory state, so logout still succeeds locally.
  }
}

function transitionSession(
  session: Session,
  persist: boolean,
  coordinateLogout: boolean,
): Session {
  const previousSession = currentSession;
  const normalized = persist ? persistClientSession(session) : normalizeClientSession(session);
  if (persist && (!normalized || previousSession?.user.id !== normalized.user.id)) invalidateOfflinePreviewScope();
  currentSession = normalized;
  if (normalized !== null) lastUnauthorizedDropHadSession = false;
  sessionRevision += 1;
  scheduleSessionExpiry();
  listeners.forEach((listener) => listener(currentSession)); // NOSONAR S4158
  if (coordinateLogout && previousSession !== null && currentSession === null) {
    publishSessionLogout();
  }
  return currentSession;
}

function applyRemoteLogout(): void {
  if (currentSession === null) return;
  transitionSession(null, true, false);
}

export function handleSessionCoordinationMessage(message: unknown): void {
  if (
    typeof message === "object"
    && message !== null
    && (message as { type?: unknown }).type === "logout"
    && (message as { version?: unknown }).version === 1
  ) {
    applyRemoteLogout();
  }
}

function initializeSessionCoordination(): void {
  if (typeof window === "undefined") return;
  if (typeof globalThis.BroadcastChannel === "function") {
    try {
      sessionLogoutChannel = new globalThis.BroadcastChannel(
        SESSION_LOGOUT_CHANNEL_NAME,
      );
      sessionLogoutChannel.addEventListener("message", (event: MessageEvent<unknown>) => {
        handleSessionCoordinationMessage(event.data);
      });
    } catch {
      sessionLogoutChannel = null;
    }
  }

  if (!sessionLogoutChannel) {
    globalThis.addEventListener("storage", (event: StorageEvent) => {
      if (
        event.key === SESSION_LOGOUT_SIGNAL_KEY
        && event.newValue !== null
      ) {
        applyRemoteLogout();
      }
    });
  }
}

if (typeof window !== "undefined") {
  const reconcileSessionExpiry = () => {
    if (!expireSessionIfNeeded()) scheduleSessionExpiry();
  };
  globalThis.addEventListener("focus", reconcileSessionExpiry, { passive: true });
  globalThis.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reconcileSessionExpiry();
  });
  initializeSessionCoordination();
  scheduleSessionExpiry();
}

export function getAuthSession() {
  expireSessionIfNeeded();
  return currentSession;
}

/**
 * Monotonic generation for the in-memory authentication identity. Async
 * cookie-session reconciliation captures this value before issuing a request
 * and must not overwrite a newer login, logout, account switch, or cross-tab
 * transition when the older response eventually arrives.
 */
export function getAuthSessionRevision(): number {
  return sessionRevision;
}

export function getAuthUserId() {
  expireSessionIfNeeded();
  return currentSession?.user.id ?? null;
}

/** @deprecated Browser authentication is cookie-only; retained as a null-returning compatibility shim. */
export function getAuthToken() {
  return null;
}

export function readStoredSession(): Session {
  return readClientSession();
}

export function persistSession(session: Session): void {
  transitionSession(session, true, true);
}

export function mergeCurrentSessionProfile(
  profile: Partial<NonNullable<Session>["user"]> & { id: string },
): Session {
  const current = getAuthSession();
  if (!current || profile.id !== current.user.id) return current;

  const user = { ...current.user };
  const profileKeys = ["name", "email", "image", "role"] as const;
  for (const key of profileKeys) {
    const value = profile[key];
    if (typeof value === "string" || value === null) user[key] = value;
  }
  const normalized = normalizeClientSession({ user, token: null });
  // 같은 프로필 재수신은 인증 세대를 바꾸지 않는다. 남은 legacy token은 계속 정리한다.
  if (current.token === null && normalized
    && profileKeys.every((key) => normalized.user[key] === current.user[key])) {
    clearLegacyLocalSessionStorage();
    return current;
  }
  persistSession({ user, token: null });
  return getAuthSession();
}

export function emitSession(session: Session) {
  transitionSession(session, false, false);
  // listeners are registered by src/domains/auth/public/session/auth-session.tsx subscribe logic.
}

export function subscribeSessionSyncRequests(
  listener: (reason: SessionSyncReason) => void,
): () => void {
  sessionSyncListeners.add(listener);
  return () => sessionSyncListeners.delete(listener);
}

export function requestSessionSync(reason: SessionSyncReason): void {
  sessionSyncListeners.forEach((listener) => listener(reason)); // NOSONAR S4158
}

/**
 * A protected API 401 is authoritative enough to drop stale UI immediately,
 * then asks the provider to confirm the current cookie state with /auth/session.
 */
export function handleUnauthorizedSession(): void {
  const hadSession = currentSession !== null;
  transitionSession(null, true, true);
  lastUnauthorizedDropHadSession = hadSession;
  requestSessionSync("unauthorized");
}

/**
 * 가장 최근 401 폐기가 로그인 세션을 떨어뜨린 것인지 반환한다.
 * 게스트(세션 없음)의 401과 실제 만료를 오류 문구에서 구분하기 위한 신호다.
 */
export function getLastUnauthorizedDropHadSession(): boolean {
  return lastUnauthorizedDropHadSession;
}

registerAuthSessionBridge({
  getAuthSession,
  getAuthSessionRevision,
  getAuthUserId,
  persistSession,
  mergeCurrentSessionProfile,
  handleUnauthorizedSession,
  subscribeSessionListeners: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  subscribeSessionSyncRequests,
});
