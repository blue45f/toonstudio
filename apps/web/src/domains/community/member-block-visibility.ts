import { getAuthSessionRevision, listeners as authListeners } from "@/domains/auth/public/session/auth-session-state";

export interface MemberBlockVisibility {
  readonly authRevision: number;
  readonly revision: number;
  readonly refreshRevision: number;
  readonly hiddenUserIds: ReadonlySet<string>;
}

let snapshot: MemberBlockVisibility = { authRevision: getAuthSessionRevision(), revision: 0, refreshRevision: 0, hiddenUserIds: new Set() };
const listeners = new Set<() => void>();
const mutationQueues = new Map<string, Promise<void>>();

export function setCommunityMemberBlocked(userId: string, blocked: boolean) {
  const revision = getAuthSessionRevision();
  return runMemberBlockMutation<{ readonly blocked: boolean; readonly userId: string }>(userId, blocked, async () => {
    const { messagingClient } = await import("@/platform/messaging-client");
    if (revision !== getAuthSessionRevision()) throw new Error("로그인이 바뀌었어요. 현재 계정에서 다시 시도해 주세요.");
    return blocked ? messagingClient.blockUser(userId) : messagingClient.unblockUser(userId);
  });
}

export function getMemberBlockVisibility(): MemberBlockVisibility {
  const authRevision = getAuthSessionRevision();
  if (snapshot.authRevision !== authRevision) {
    snapshot = { authRevision, revision: 0, refreshRevision: 0, hiddenUserIds: new Set() };
  }
  return snapshot;
}

export function getMemberBlockVisibilityKey(): string {
  const current = getMemberBlockVisibility();
  return `${current.authRevision}:${current.revision}`;
}

export function getMemberBlockRefreshRevision(): number { return getMemberBlockVisibility().refreshRevision; }

function notify(): void { listeners.forEach((listener) => listener()); }
function authChanged(): void { getMemberBlockVisibility(); notify(); }
function refreshOnFocus(): void {
  if (document.visibilityState === "hidden") return;
  const current = getMemberBlockVisibility();
  snapshot = { ...current, revision: current.revision + 1, refreshRevision: current.refreshRevision + 1, hiddenUserIds: new Set() };
  notify();
}

export function subscribeMemberBlockVisibility(listener: () => void): () => void {
  if (listeners.size === 0) {
    authListeners.add(authChanged);
    if (typeof window !== "undefined") window.addEventListener("focus", refreshOnFocus);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      authListeners.delete(authChanged);
      if (typeof window !== "undefined") window.removeEventListener("focus", refreshOnFocus);
    }
  };
}

/** 확인된 서버 변경만 반영한다. 인증 세대가 바뀐 응답은 다른 계정의 목록에 적용하지 않는다. */
export async function runMemberBlockMutation<T extends { readonly blocked: boolean; readonly userId: string }>(
  userId: string,
  blocked: boolean,
  mutate: () => Promise<T>,
): Promise<T> {
  const authRevision = getAuthSessionRevision();
  const key = JSON.stringify([authRevision, userId]);
  const previous = mutationQueues.get(key) ?? Promise.resolve();
  let release: () => void = () => { throw new Error("회원 차단 대기열 초기화 실패"); };
  const queued = new Promise<void>((resolve) => { release = resolve; });
  mutationQueues.set(key, queued);
  await previous;
  try {
    if (getAuthSessionRevision() !== authRevision) throw new Error("로그인이 바뀌었어요. 현재 계정에서 다시 시도해 주세요.");
    const result = await mutate();
    if (result?.userId !== userId || result.blocked !== blocked) throw new Error("회원 차단 응답을 확인하지 못했어요.");
    if (getAuthSessionRevision() === authRevision) {
      const current = getMemberBlockVisibility();
      const hiddenUserIds = new Set(current.hiddenUserIds);
      if (blocked) hiddenUserIds.add(userId);
      else hiddenUserIds.delete(userId);
      snapshot = { ...current, revision: current.revision + 1, hiddenUserIds };
      notify();
    }
    return result;
  } finally {
    release();
    if (mutationQueues.get(key) === queued) mutationQueues.delete(key);
  }
}
