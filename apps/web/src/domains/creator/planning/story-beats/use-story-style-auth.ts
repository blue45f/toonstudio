import { useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";

const subscribe = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify); }; };
/** 같은 계정 재로그인도 다른 인증 세대로 구분한다. actorId만 구독하면 A→B→A를 놓칠 수 있다. */
export function useStoryStyleAuth() {
  const authRevision = useSyncExternalStore(subscribe, getAuthSessionRevision, getAuthSessionRevision);
  return { actorId: getAuthUserId(), authRevision };
}
