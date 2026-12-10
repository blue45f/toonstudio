import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";

export function getEducationConversationActor(): string {
  return JSON.stringify([getAuthUserId(), getAuthSessionRevision()]);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useEducationConversationActor(): string {
  return useSyncExternalStore(subscribe, getEducationConversationActor, getEducationConversationActor);
}

/** 계정·인증 세대·화면 수명 변경 뒤 늦은 응답을 버린다. */
export function useEducationConversationRequestScope(actor: string) {
  const alive = useRef(true);
  const requests = useRef(new Set<AbortController>());
  useEffect(() => {
    alive.current = true;
    const controllers = requests.current;
    return () => {
      alive.current = false;
      for (const controller of controllers) controller.abort();
      controllers.clear();
    };
  }, [actor]);
  const isCurrent = useCallback(() => alive.current && actor === getEducationConversationActor(), [actor]);
  const request = useCallback(() => {
    const controller = new AbortController();
    requests.current.add(controller);
    return { signal: controller.signal, release: () => { requests.current.delete(controller); } };
  }, []);
  return { isCurrent, request };
}
