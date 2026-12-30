import { getAuthSessionRevision, getAuthUserId } from "@/platform/auth-session-bridge";

/** 파일은 같은 계정에서 다시 열 수 있지만 로그아웃 전 작업은 재로그인 후에도 이어지지 않는다. */
export function captureStudioBg3dLibraryAccount() {
  const userId = getAuthUserId();
  const revision = getAuthSessionRevision();
  function isCurrent() {
    return getAuthUserId() === userId && getAuthSessionRevision() === revision;
  }
  function check() {
    if (!isCurrent()) throw new DOMException("계정이 바뀌어 3D 보관함 작업을 중단했어요.", "AbortError");
  }
  return { userId, isCurrent, check };
}
