import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export type FreshIdeasActionAuthority = () => boolean;
export type FreshIdeasAuthoritySource = () => FreshIdeasActionAuthority | null;
export interface FreshIdeasAccountScope { readonly ownerId: string; readonly revision: number }

export function freshIdeasActionErrorMessage(cause: unknown): string {
  if (cause && typeof cause === "object") {
    try {
      const message: unknown = Reflect.get(cause, "message");
      if (typeof message === "string" && message.trim()) return message;
    } catch { /* 읽을 수 없는 오류도 실패 안내로 남긴다. */ }
  }
  return translateBilingualPair("StudioFreshIdeas.action", "초안 생성에 실패했어요. 기존 응답은 유지했어요. 다시 시도해 주세요.", "Draft generation failed. The existing response was retained. Please retry.");
}

function subscribeAccount(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 같은 계정으로 돌아와도 이전 세션에서 시작한 응답은 다시 허용하지 않는다. */
export function useFreshIdeasAccountScope(): FreshIdeasAccountScope {
  const revision = useSyncExternalStore(subscribeAccount, getAuthSessionRevision, getAuthSessionRevision);
  const ownerId = getAuthUserId() ?? "local";
  return useMemo(() => ({ ownerId, revision }), [ownerId, revision]);
}

export function isFreshIdeasAccountCurrent(scope: FreshIdeasAccountScope): boolean {
  return (getAuthUserId() ?? "local") === scope.ownerId && getAuthSessionRevision() === scope.revision;
}

/** 중첩된 콘티·모션 인계도 같은 프로젝트 원고의 읽기 세대를 확인한다. */
export const FreshIdeasActionAuthorityContext = createContext<FreshIdeasAuthoritySource | undefined>(undefined);

export function useFreshIdeasActionAuthority({
  projectId, disabled = false, captureSourceAuthority,
}: { readonly projectId?: string; readonly disabled?: boolean; readonly captureSourceAuthority?: FreshIdeasAuthoritySource }): FreshIdeasAuthoritySource {
  const inherited = useContext(FreshIdeasActionAuthorityContext);
  const source = captureSourceAuthority ?? inherited;
  const account = useFreshIdeasAccountScope();
  const scope = useMemo(() => ({ projectId, disabled, source, account }), [projectId, disabled, source, account]);
  const active = useRef(scope); active.current = scope;
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  return useCallback(() => {
    if (!mounted.current || active.current !== scope || scope.disabled || !isFreshIdeasAccountCurrent(scope.account)) return null;
    const allowed = scope.source?.();
    if (scope.source && (!allowed || !allowed())) return null;
    return () => mounted.current && active.current === scope && !scope.disabled && isFreshIdeasAccountCurrent(scope.account) && (allowed?.() ?? true);
  }, [scope]);
}
