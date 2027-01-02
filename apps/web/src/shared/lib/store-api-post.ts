import { apiFetch } from "@/platform/api";
import { isAbortError } from "@/platform/api-error";

import { getAppStore } from "./store-registry";

const pendingLibraryWrites = new Set<{ userId: string; authGeneration: number; path: string }>();

/** 현재 세션의 쓰기가 끝나기 전에 읽은 서버 스냅샷은 보류한다. */
export function hasPendingLibraryWrites(path?: string): boolean {
  const { userId, authGeneration } = getAppStore().getState();
  return [...pendingLibraryWrites].some((pending) => (
    pending.userId === userId && pending.authGeneration === authGeneration
    && (path === undefined || pending.path === path)
  ));
}

export function hasPendingSubscriptionWrites(): boolean {
  return hasPendingLibraryWrites("/api/me/subscription");
}

/** 로그인 세션으로 서버 스냅샷을 읽는다. 실패·게스트면 null. */
export function apiGetJson(path: string): Promise<unknown> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const headers: Record<string, string> = {};
  const { sessionToken: token } = getAppStore().getState();
  if (!token) return Promise.resolve(null);
  headers["x-user-id"] = token; // 서명 세션 토큰(서버가 검증해 실제 userId로 치환)
  return apiFetch(path, { method: "GET", headers })
    .then(async (response) => (response.ok ? response.json() : null))
    .catch((error: unknown) => {
      if (!isAbortError(error)) {
        console.warn(`[store-api-post] GET ${path} failed:`, error);
      }
      return null;
    });
}

// 로그인 시 변경을 DB API로 write-through (게스트는 localStorage만)
export function apiPost(path: string, body: unknown, method = "POST"): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const { sessionToken: token, userId, authGeneration } = getAppStore().getState();
  if (token) headers["x-user-id"] = token; // 서명 세션 토큰(서버가 검증해 실제 userId로 치환)
  const pending = ["/api/me/subscription", "/api/me/read", "/api/me/rating", "/api/me/review", "/api/me/review-like"].includes(path) && userId
    ? { userId, authGeneration, path }
    : null;
  // 동기 구간에 먼저 등록해야 같은 틱에서 hasPendingLibraryWrites()가 true를 반환한다.
  if (pending) pendingLibraryWrites.add(pending);
  return apiFetch(path, { method, headers, body: JSON.stringify(body) })
    .then((response) => response.ok)
    .catch((error: unknown) => {
      if (!isAbortError(error)) {
        console.warn(`[store-api-post] ${method} ${path} failed:`, error);
      }
      return false;
    })
    .finally(() => {
      if (pending) pendingLibraryWrites.delete(pending);
    });
}

export interface ApiPostJsonResult {
  readonly ok: boolean;
  readonly status: number;
  readonly body: unknown;
}

/** 상태 코드와 본문이 필요한 write-through. 네트워크 실패는 status 0. */
export function apiPostJson(path: string, body: unknown, method = "POST"): Promise<ApiPostJsonResult> {
  if (typeof window === "undefined") return Promise.resolve({ ok: false, status: 0, body: null });
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const { sessionToken: token } = getAppStore().getState();
  if (token) headers["x-user-id"] = token;
  return apiFetch(path, { method, headers, body: JSON.stringify(body) })
    .then(async (response) => ({
      ok: response.ok,
      status: response.status,
      body: await response.json().catch(() => null),
    }))
    .catch((error: unknown) => {
      if (!isAbortError(error)) {
        console.warn(`[store-api-post] ${method} ${path} failed:`, error);
      }
      return { ok: false, status: 0, body: null };
    });
}
