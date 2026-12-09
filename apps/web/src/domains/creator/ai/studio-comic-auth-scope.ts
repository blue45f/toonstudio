import { useApp } from "@/shared/lib/store";

/** 비동기 작업에만 보관한다. 인증 토큰은 초안·인계 metadata·로그에 저장하지 않는다. */
export function captureStudioComicAuthScope() {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return { userId, authGeneration, sessionToken };
}

export function studioComicAuthScopeIsCurrent(scope: ReturnType<typeof captureStudioComicAuthScope>): boolean {
  const current = useApp.getState();
  return current.userId === scope.userId && current.authGeneration === scope.authGeneration && current.sessionToken === scope.sessionToken;
}
