import { isHTTPError } from "@/platform/http-client";
import { useEffect, useState } from "react";

import { api, httpStatus, publicCatalog, READ_RETRY, toAppApiError } from "@/platform/api";
import type { ApiReadRetryOptions, AppApiError } from "@/platform/api";
import { isAbortError } from "@/platform/api-error";

// Rust Core API가 쿠키·세션·개인화 없이 비개인화 공개 응답을 돌려주는 읽기 경로만 허용한다.
// 작품 상세(/api/titles/:slug), 리뷰·커뮤니티(/api/community/boards), 성장 마일스톤(/api/membership/growth-milestones)은
// 로그인 시 viewer_id/auth_user에 의존하므로 여기 넣지 않는다.
// 멤버십 정책 카탈로그는 인증 요청에서 운영 정책 오버라이드를 읽으므로 기본 공개 카탈로그로 대체하지 않는다.
const PUBLIC_CATALOG_EXACT_PATHS = new Set([
  "/api/home",
  "/api/explore",
  "/api/tags",
  "/api/authors",
  "/api/calendar",
  "/api/insights",
  "/api/ranking",
  "/api/titles",
  "/api/search",
  "/api/fortune/characters",
  "/api/membership/decorations/catalog",
  "/api/commerce/config",
  "/api/creator-resources/providers",
  "/api/kmas/book-webtoons",
  "/api/kmas/references",
  "/api/studio/ai/modes",
  "/api/integrations/developer-manifest",
]);

function isPublicCatalogReadPath(url: string): boolean {
  const pathname = url.split(/[?#]/u, 1)[0] ?? "";
  if (PUBLIC_CATALOG_EXACT_PATHS.has(pathname)) return true;
  if (pathname.startsWith("/api/authors/")) {
    const rest = pathname.slice("/api/authors/".length);
    return rest.length > 0 && !rest.includes("/");
  }
  return false;
}

// 404 를 흐름 제어(notFound)로 다루기 위한 센티넬 에러. 일반 에러와 구분한다.
export class NotFoundError extends Error {
  constructor() {
    super("not-found");
    this.name = "NotFoundError";
  }
}

export type RemoteDataPhase =
  | "idle"
  | "loading"
  | "success"
  | "empty"
  | "stale"
  | "error"
  | "not-found";

export type ResourceState<T> = {
  url: string | null;
  phase: RemoteDataPhase;
  data: T | null;
  loading: boolean;
  error: string | null;
  appError: AppApiError | null;
  notFound: boolean;
  fetchedAt: number | null;
  staleSavedAt: number | null;
};

type ScopedResourceState<T> = ResourceState<T> & { identityKey: string };

function initialState<T>(url: string | null, identityKey = ""): ScopedResourceState<T> {
  return {
    identityKey,
    url,
    phase: url ? "loading" : "idle",
    data: null,
    loading: Boolean(url),
    error: null,
    appError: null,
    notFound: false,
    fetchedAt: null,
    staleSavedAt: null,
  };
}

/** 공개 읽기 화면이 서버의 대기 지시를 기다려 주는 한도. 이보다 길면 기다리지 않고 오류 상태로 넘긴다. */
const RESOURCE_RETRY_WAIT_LIMIT_MS = 2_000;
/** reset 계열 헤더 값이 이 초 이상이면 남은 시간이 아니라 시각(epoch 초)이다. ky의 판정과 같다. */
const RESET_EPOCH_SECONDS_FLOOR = 1_000_000_000;

function retryTimingToMs(value: string, allowEpoch: boolean, now: number): number | null {
  if (/^\d+$/u.test(value)) {
    const seconds = Number(value);
    const ms = allowEpoch && seconds >= RESET_EPOCH_SECONDS_FLOOR ? seconds * 1_000 - now : seconds * 1_000;
    return Math.max(0, ms);
  }
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

/**
 * 서버가 응답 헤더로 알린 "다시 물어도 되는 때"까지 남은 시간(ms).
 * ky가 재시도 대기에 쓰는 헤더와 같은 순서로 읽는다. 헤더가 없거나 읽을 수 없으면 null.
 */
export function serverRetryWaitMs(headers: Headers, now: number = Date.now()): number | null {
  const retryAfter = headers.get("retry-after");
  if (retryAfter !== null) return retryTimingToMs(retryAfter, false, now);
  const reset = headers.get("ratelimit-reset");
  if (reset !== null) return retryTimingToMs(reset, true, now);
  const retryAfterAlias = headers.get("x-ratelimit-retry-after");
  if (retryAfterAlias !== null) return retryTimingToMs(retryAfterAlias, false, now);
  const resetAlias = headers.get("x-ratelimit-reset") ?? headers.get("x-rate-limit-reset");
  return resetAlias === null ? null : retryTimingToMs(resetAlias, true, now);
}

/**
 * 공개 읽기 화면의 재시도 정책.
 * 기본 읽기 재시도는 503 Retry-After(로컬 API가 꺼져 있으면 30초)를 그대로 기다려서
 * 작품 상세 같은 화면이 30초 넘게 스켈레톤에 멈췄다. 그래서 서버가 2초 안에 다시 물으라고 한 경우에만
 * 짧게 두 번 다시 묻는다. 2초보다 오래 기다리라고 했으면(요청 제한 429, 절전 해제 503) 그 안에 다시 물어도
 * 또 거절되므로 바로 오류 상태(다시 시도 버튼)로 넘긴다. ky의 maxRetryAfter는 대기를 줄일 뿐 재시도를 막지 않아서
 * shouldRetry로 따로 막는다. 성공·404·그 밖의 오류 흐름은 그대로다.
 */
export const RESOURCE_READ_RETRY: Readonly<ApiReadRetryOptions> = {
  ...READ_RETRY,
  maxRetryAfter: RESOURCE_RETRY_WAIT_LIMIT_MS,
  shouldRetry: ({ error }) => {
    if (!isHTTPError(error)) return undefined;
    const wait = serverRetryWaitMs(error.response.headers);
    return wait !== null && wait > RESOURCE_RETRY_WAIT_LIMIT_MS ? false : undefined;
  },
};

export async function fetchApiResource<T>(
  url: string,
  errorMessage: string,
  signal?: AbortSignal,
): Promise<T> {
  if (!url.startsWith("/data/")) {
    try {
      const read = isPublicCatalogReadPath(url) ? publicCatalog.get : api.get;
      return await read<T>(url, { signal, errorMessage, retry: RESOURCE_READ_RETRY });
    } catch (error) {
      if (httpStatus(error) === 404) throw new NotFoundError();
      throw error;
    }
  }

  // Public build-time snapshots belong to the web origin and do not use the API prefix.
  const response = await api.raw(url, {
    cache: "no-store",
    signal,
    throwHttpErrors: false,
  });
  if (response.status === 404) throw new NotFoundError();
  if (!response.ok) throw new Error(errorMessage);
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(errorMessage);
  }
}

function emptyPayload(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  if (!value || typeof value !== "object") return false;
  const items = (value as { readonly items?: unknown }).items;
  return Array.isArray(items) && items.length === 0;
}

/**
 * 클라이언트 데이터 페칭 훅. 호출부 계약({ data, loading, error, notFound, reload })은
 * 기존 수동 fetch 구현과 동일하게 유지한다.
 *
 * 동작 보존:
 * - url 이 null 이면 쿼리를 비활성화(enabled:false)하고 data:null, loading:false 를 돌려준다(기존과 동일).
 * - loading 은 "요청 진행 중" — 기존 useApiResource 가 매 fetch 마다 setLoading(true) 한 것과 동일.
 *   탐색/캘린더/프로필/리뷰의 갱신 버튼 스피너가 reload 중에도 도는 동작을 보존한다.
 * - 404 는 notFound:true + data:null(기존: 404 응답을 null 로 처리하고 notFound 플래그 설정).
 * - 그 외 비-OK 응답/네트워크 오류는 error(문자열 메시지)로 처리. 메시지는 errorMessage 로 통일(기존과 동일).
 * - reload() 는 강제 refetch(기존: reloadKey 증가로 effect 재실행).
 * - 자동 refetch(창 포커스/재연결/주기)는 없다.
 */
export function useApiResource<T>(url: string | null, errorMessage: string, identityKey = "", externalReloadKey = 0) {
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState<ScopedResourceState<T>>(() => initialState<T>(url, identityKey));

  useEffect(() => {
    if (!url) {
      setState(initialState<T>(null, identityKey));
      return;
    }

    const requestUrl = url;
    const controller = new AbortController();

    setState((previous) => {
      const sameResource = previous.url === requestUrl && previous.identityKey === identityKey;
      return {
        identityKey,
        url: requestUrl,
        phase: "loading",
        data: sameResource ? previous.data : null,
        loading: true,
        error: null,
        appError: null,
        notFound: false,
        fetchedAt: sameResource ? previous.fetchedAt : null,
        staleSavedAt: null,
      };
    });

    fetchApiResource<T>(requestUrl, errorMessage, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({
          identityKey,
          url: requestUrl,
          phase: emptyPayload(data) ? "empty" : "success",
          data,
          loading: false,
          error: null,
          appError: null,
          notFound: false,
          fetchedAt: Date.now(),
          staleSavedAt: null,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        if (error instanceof NotFoundError) {
          setState({
            identityKey,
            url: requestUrl,
            phase: "not-found",
            data: null,
            loading: false,
            error: null,
            appError: null,
            notFound: true,
            fetchedAt: null,
            staleSavedAt: null,
          });
          return;
        }
        const appError = toAppApiError(error, errorMessage);
        setState((previous) => {
          const hasStaleData = previous.url === requestUrl && previous.identityKey === identityKey && previous.data !== null;
          return {
            identityKey,
            url: requestUrl,
            phase: hasStaleData ? "stale" : "error",
            data: hasStaleData ? previous.data : null,
            loading: false,
            error: hasStaleData ? null : appError.message,
            appError,
            notFound: false,
            fetchedAt: hasStaleData ? previous.fetchedAt : null,
            staleSavedAt: hasStaleData ? previous.fetchedAt ?? Date.now() : null,
          };
        });
      });

    return () => {
      controller.abort();
    };
  }, [errorMessage, externalReloadKey, identityKey, reloadToken, url]);

  const visible = state.url === url && state.identityKey === identityKey ? state : initialState<T>(url, identityKey);
  return {
    data: visible.data,
    state: visible.phase,
    loading: visible.loading,
    error: visible.error,
    appError: visible.appError,
    notFound: visible.notFound,
    stale: visible.phase === "stale",
    staleSavedAt: visible.staleSavedAt,
    staleError: visible.phase === "stale" ? visible.appError?.message ?? null : null,
    reload: () => {
      setReloadToken((value) => value + 1);
    },
  };
}
