import { useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import type { GeneratedVideoProjectScope } from "./generated-video-project";

export type GeneratedVideoWorkRef = RefObject<AbortController | null>;

/** 렌더를 기다리지 않고 이전 계정의 작업을 멈추며 A→B→A 재로그인도 구분한다. */
export function useGeneratedVideoWorkAuthority(
  scope: GeneratedVideoProjectScope | undefined, workRef: GeneratedVideoWorkRef, onCancel: (controller: AbortController) => void,
) {
  const ownerId = scope?.ownerId ?? null; const projectId = scope?.projectId ?? null;
  const selection = useMemo(() => ({ ownerId, projectId }), [ownerId, projectId]);
  const latest = useRef(selection); latest.current = selection;
  const cancel = useRef(onCancel); cancel.current = onCancel;
  useLayoutEffect(() => {
    const invalidate = () => {
      const controller = workRef.current;
      if (!controller) return;
      // ref를 소유한 컴포넌트가 같은 controller의 상태만 비우도록 알린다.
      controller.abort(); cancel.current(controller);
    };
    listeners.add(invalidate);
    return () => { listeners.delete(invalidate); invalidate(); };
  }, [selection, workRef]);

  return useCallback((controller: AbortController): (() => boolean) => {
    const selected = latest.current; const revision = getAuthSessionRevision();
    const owner = getAuthUserId() ?? "local";
    return () => latest.current === selected && workRef.current === controller && !controller.signal.aborted
      && (getAuthUserId() ?? "local") === owner && getAuthSessionRevision() === revision
      && (selected.ownerId === null || selected.ownerId === owner);
  }, [workRef]);
}
