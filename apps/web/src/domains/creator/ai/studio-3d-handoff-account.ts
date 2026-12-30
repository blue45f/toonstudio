import { getAuthSessionRevision, getAuthUserId, subscribeAuthSession } from "@/platform/auth-session-bridge";
import { useApp } from "@/shared/lib/store";
import { useMemo, useSyncExternalStore } from "react";

/** 원고의 사용자와 보관함의 로그인 상태가 모두 일치하는 동안만 파일을 넘긴다. */
export function captureStudio3dHandoffAccount(
  { userId, authGeneration }: Pick<ReturnType<typeof useApp.getState>, "userId" | "authGeneration"> = useApp.getState(),
  revision = getAuthSessionRevision(),
) {
  function isCurrent() {
    const editor = useApp.getState();
    return editor.userId === userId && editor.authGeneration === authGeneration
      && getAuthUserId() === userId && getAuthSessionRevision() === revision;
  }
  function onChange(discard: () => void) {
    const check = () => { if (!isCurrent()) discard(); };
    const stopEditor = useApp.subscribe(check);
    const stopSession = subscribeAuthSession(check);
    check();
    return () => { stopEditor(); stopSession(); };
  }
  return { userId, revision, isCurrent, onChange };
}

export function useStudio3dHandoffAccount() {
  const userId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const revision = useSyncExternalStore(subscribeAuthSession, getAuthSessionRevision, getAuthSessionRevision);
  return useMemo(() => captureStudio3dHandoffAccount({ userId, authGeneration }, revision), [userId, authGeneration, revision]);
}
