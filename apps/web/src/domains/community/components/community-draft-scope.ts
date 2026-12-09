import { useSyncExternalStore } from "react";

import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";

/** 프로필·상태 저장소의 동기화는 네이티브 인증 변경보다 늦게 반영될 수 있다. */
export function getCommunityActorKey(): string {
  const userId = getAuthUserId();
  return JSON.stringify([userId, getAuthSessionRevision()]);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useCommunityActorKey(): string {
  return useSyncExternalStore(subscribe, getCommunityActorKey, getCommunityActorKey);
}
