// 공유 HTTP 클라이언트 — ky 인스턴스 1개로 통일한다(이전엔 각 모듈이 fetch를 직접 호출).
// 인증 진실원천은 same-origin HttpOnly 쿠키다. 브라우저 저장소의 bearer를 읽거나
// x-user-id로 자동 전송하지 않는다.
import ky, { HTTPError, type ResponsePromise, type Options } from "ky";

import {
  getAuthSessionRevision,
  handleUnauthorizedSession,
} from "@/domains/auth/public/session/auth-session-state";
import {
  AppApiError,
  apiErrorMessage,
  isAbortError,
  isAppApiError,
  notifyApiOriginSuccess,
  observeApiResponse,
  toAppApiError,
} from "@/platform/api-error";
import { getRuntimeApiBase } from "@/platform/runtime-api-base";
import {
  TOONSPECTRUM_CSRF_HEADER,
  TOONSPECTRUM_CSRF_HEADER_VALUE,
  isCsrfProtectedMethod,
} from "@/shared/lib/csrf";

function apiBase() {
  const env = import.meta.env.VITE_API_BASE?.trim().replace(/\/+$/, "");
  return env || getRuntimeApiBase();
}

// `/foo` → `/api/foo`, 이미 `/api/...` 이면 그대로. VITE_API_BASE 가 있으면 앞에 붙인다.
export function apiPath(path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  const rooted = clean.startsWith("/api/") || clean === "/api" ? clean : `/api${clean}`;
  return `${apiBase()}${rooted}`;
}

// ky 는 요청 전 input 으로 Request 를 만든다 — 상대경로(/api/...)는 base 가 있어야 절대 URL 로 풀린다.
// 브라우저는 location.origin 으로, (테스트 등) 비브라우저 환경은 localhost 폴백으로 해석한다.
// apiPath() 가 이미 절대 URL(VITE_API_BASE 가 절대값일 때)을 만들면 그 값이 baseUrl 보다 우선한다.
function resolveBaseUrl(): string {
  if (typeof window !== "undefined" && globalThis.location?.origin) return globalThis.location.origin;
  return "http://localhost";
}

function isCredentialAttemptPath(pathname: string): boolean {
  return (
    pathname.endsWith("/api/auth/login")
    || pathname.endsWith("/api/auth/oauth/google/id-token")
    || pathname.endsWith("/api/auth/oauth/exchange")
    || /\/api\/auth\/oauth\/[^/]+\/demo$/u.test(pathname)
  );
}

// Ky는 응답 처리 전에 Request를 복제한다. 요청마다 분리된 context를 키로 쓰면
// 요청 교체·재시도에도 시작 당시 인증 세대를 유지하고 완료된 요청은 GC에 맡길 수 있다.
const requestAuthRevisions = new WeakMap<object, number>();

// 공유 ky 클라이언트. URL 은 호출부에서 apiPath() 로 만들고, 인증 헤더만 beforeRequest 훅에서 일괄 주입한다.
const client = ky.create({
  baseUrl: resolveBaseUrl(),
  // 기존 fetch 호출은 모두 cache:"no-store" 였다 — 동작 보존을 위해 기본값으로 둔다(호출부에서 덮어쓰기 가능).
  cache: "no-store",
  // HttpOnly auth cookie is the browser session credential. The API base is
  // fixed by deployment configuration, and credentialed cross-origin access
  // is still constrained by the server's exact CORS/CSRF Origin allowlist.
  credentials: "include",
  // 기본 인스턴스는 재생을 금지한다. GET만 아래 readOptions에서 제한된 타임아웃·재시도를 적용한다.
  timeout: false,
  // 쓰기 요청의 중복 실행을 막기 위해 인스턴스 기본 재시도는 항상 끈다.
  retry: 0,
  hooks: {
    beforeRequest: [
      ({ request, options }) => {
        requestAuthRevisions.set(options.context, getAuthSessionRevision());
        if (isCsrfProtectedMethod(request.method)) {
          request.headers.set(
            TOONSPECTRUM_CSRF_HEADER,
            TOONSPECTRUM_CSRF_HEADER_VALUE,
          );
        }
      },
    ],
    afterResponse: [
      ({ request, response, options }) => {
        const pathname = new URL(request.url).pathname;
        if (
          response.status === 401
          && !isCredentialAttemptPath(pathname)
          && requestAuthRevisions.get(options.context) === getAuthSessionRevision()
        ) {
          handleUnauthorizedSession();
        } else if (response.ok) {
          notifyApiOriginSuccess(pathname, response);
        }
      },
    ],
  },
});

const READ_TIMEOUT_MS = 12_000;
const READ_TOTAL_TIMEOUT_MS = 30_000;
/**
 * 쓰기 요청의 기본 상한. 무료 Core API의 절전 해제는 첫 응답까지 약 1분이 걸릴 수 있어
 * 읽기의 12초보다 길게 잡되, 무한 대기로 화면이 멈추지 않도록 반드시 유한하게 둔다.
 * 호출부가 options.timeout을 주면 그 값이 우선한다(예: 협업 클라이언트 20초).
 */
export const WRITE_TIMEOUT_MS = 75_000;
const WRITE_TOTAL_TIMEOUT_MS = 90_000;
/** 읽기 요청 기본 재시도. 무료 Core API 절전 해제를 Retry-After 만큼(최대 30초) 기다린다. 화면별 변형은 이 값을 펼쳐 쓴다. */
export type ApiReadRetryOptions = Exclude<NonNullable<Options["retry"]>, number>;
export const READ_RETRY: Readonly<ApiReadRetryOptions> = {
  limit: 2,
  methods: ["get"],
  statusCodes: [408, 425, 429, 502, 503, 504],
  afterStatusCodes: [429, 503],
  maxRetryAfter: 30_000,
  backoffLimit: 2_000,
  jitter: true,
  retryOnTimeout: true,
};

export type ApiOptions = Omit<Options, "method" | "json" | "body"> & {
  params?: Record<string, string | number | boolean | null | undefined>;
  errorMessage?: string;
};

function toOptions(opts?: ApiOptions): Options {
  if (!opts) return {};
  const { params, errorMessage: _errorMessage, ...rest } = opts;
  if (!params) return rest;
  const searchParams = Object.fromEntries(
    Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([key, value]) => [key, String(value)]),
  );
  return { ...rest, searchParams };
}

function errorFallback(options: ApiOptions | undefined, fallback: string): string {
  return options?.errorMessage?.trim() || fallback;
}

// 빈 본문(204 포함)은 이전과 같이 undefined로 처리하고, 비 JSON 본문의
// 원시 SyntaxError는 사용자에게 노출하지 않는다. Ky 응답 promise의 .json()은
// 헤더 도착 뒤에도 응답 본문 읽기를 timeout/totalTimeout·AbortSignal 안에 묶는다.
function parseApiJson(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("서버 응답을 해석하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}

async function requestJson<T>(
  request: ResponsePromise,
  fallback: string,
): Promise<T> {
  try {
    return await request.json<T>();
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw toAppApiError(error, fallback);
  }
}

function readOptions(options?: ApiOptions): Options {
  return {
    timeout: READ_TIMEOUT_MS,
    totalTimeout: READ_TOTAL_TIMEOUT_MS,
    retry: READ_RETRY,
    ...toOptions(options),
    parseJson: options?.parseJson ?? parseApiJson,
  };
}

function writeOptions(options?: ApiOptions): Options {
  return {
    timeout: WRITE_TIMEOUT_MS,
    totalTimeout: WRITE_TOTAL_TIMEOUT_MS,
    ...toOptions(options),
    // 쓰기 재시도는 호출부의 멱등성 보장 없이는 절대 켜지 않는다.
    retry: 0,
    parseJson: options?.parseJson ?? parseApiJson,
  };
}


/**
 * 호출부가 signal을 주지 않은 apiFetch 쓰기(비멱등 메서드) 요청의 기본 상한(60초).
 * 무료 Core API가 절전에서 깨어나는 동안에도 댓글 등록·로그인 같은 쓰기가 무한정
 * "등록 중..."으로 멈추지 않게 한다. 절전 해제는 보통 이 안에 끝나므로 성공 경로는
 * 그대로 통과하고, 상한을 넘기면 TimeoutError로 실패를 표면화한다.
 * 호출부가 직접 signal을 준 요청은 손대지 않는다.
 */
export const API_FETCH_DEFAULT_TIMEOUT_MS = 60_000;

/**
 * 호출부가 signal을 주지 않은 apiFetch 읽기(GET·HEAD) 요청의 기본 상한(30초).
 * 타입드 읽기(readOptions)의 총 상한 30초와 정합시킨 값이다. 읽기는 멱등하고
 * 대개 캐시·재시도·오류 UI로 복구할 수 있으므로, 서버 무응답 시 공개 페이지의
 * 스켈레톤이 쓰기용 60초까지 끌려가지 않게 한다.
 */
export const API_FETCH_READ_DEFAULT_TIMEOUT_MS = 30_000;

function apiFetchTimeoutError(): DOMException {
  return new DOMException(
    "서버 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.",
    "TimeoutError",
  );
}

/**
 * Fetch-compatible internal API request for response-oriented legacy callers.
 *
 * This deliberately preserves the native `fetch(url, init)` contract (including AbortSignal and
 * caller-owned response parsing). Typed `api.get/post/...` calls use the bounded read-retry policy;
 * this compatibility path does not silently replay requests. It still centralizes credentials,
 * CSRF proof, auth-session invalidation, and public capability-outage observation.
 */
export async function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const requestAuthRevision = getAuthSessionRevision();
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (isCsrfProtectedMethod(method)) {
    headers.set(TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE);
  }
  const url = /^https?:\/\//iu.test(path) ? path : apiPath(path);
  const timeoutController = init.signal ? null : new AbortController();
  const timeoutId = timeoutController
    ? globalThis.setTimeout(
      () => timeoutController.abort(apiFetchTimeoutError()),
      method === "GET" || method === "HEAD"
        ? API_FETCH_READ_DEFAULT_TIMEOUT_MS
        : API_FETCH_DEFAULT_TIMEOUT_MS,
    )
    : null;
  try {
    const response = await fetch(url, {
      cache: "no-store",
      credentials: "include",
      ...init,
      headers,
      ...(timeoutController ? { signal: timeoutController.signal } : {}),
    });
    const pathname = new URL(url, resolveBaseUrl()).pathname;
    if (
      response.status === 401
      && !isCredentialAttemptPath(pathname)
      && requestAuthRevision === getAuthSessionRevision()
    ) {
      handleUnauthorizedSession();
    } else if (response.ok) {
      notifyApiOriginSuccess(pathname, response);
    }
    // Browser responses always support clone(). Minimal fetch doubles used by tests or embedded
    // hosts may not; preserving the response contract is more important than optional observation.
    if (typeof response.clone === "function") {
      await observeApiResponse(response.clone(), undefined, { method });
    }
    return response;
  } finally {
    if (timeoutId !== null) globalThis.clearTimeout(timeoutId);
  }
}

/**
 * 공유 ky 래퍼. path 는 `/api` 이후 경로(예: "/creator/works") 또는 전체 `/api/...` 둘 다 받는다.
 * apiPath() 로 정규화하므로 호출부는 fetch 시절 URL 을 그대로 넘기면 된다.
 * 4xx/5xx 는 ky HTTPError 로 throw → getApiErrorMessage() 로 메시지를 뽑는다.
 */
export const api = {
  raw: client,
  get: <T>(path: string, options?: ApiOptions): Promise<T> =>
    requestJson<T>(
      client.get(apiPath(path), readOptions(options)),
      errorFallback(options, "데이터를 불러오지 못했어요."),
    ),
  post: <T>(path: string, body?: unknown, options?: ApiOptions): Promise<T> =>
    requestJson<T>(
      client.post(apiPath(path), { ...writeOptions(options), json: body }),
      errorFallback(options, "요청을 처리하지 못했어요."),
    ),
  patch: <T>(path: string, body?: unknown, options?: ApiOptions): Promise<T> =>
    requestJson<T>(
      client.patch(apiPath(path), { ...writeOptions(options), json: body }),
      errorFallback(options, "변경 내용을 저장하지 못했어요."),
    ),
  put: <T>(path: string, body?: unknown, options?: ApiOptions): Promise<T> =>
    requestJson<T>(
      client.put(apiPath(path), { ...writeOptions(options), json: body }),
      errorFallback(options, "변경 내용을 저장하지 못했어요."),
    ),
  delete: <T = void>(path: string, options?: ApiOptions): Promise<T> =>
    requestJson<T>(
      client.delete(apiPath(path), writeOptions(options)),
      errorFallback(options, "삭제 요청을 처리하지 못했어요."),
    ),
};

export { AppApiError, HTTPError, isAppApiError, toAppApiError };

export function isHttpError(error: unknown): error is HTTPError {
  return error instanceof HTTPError;
}

export function httpStatus(error: unknown): number | null {
  if (error instanceof HTTPError) return error.response.status;
  if (isAppApiError(error)) return error.status;
  return null;
}

export async function getApiErrorMessage(
  error: unknown,
  fallback: string,
): Promise<string> {
  return apiErrorMessage(error, fallback);
}

export async function toApiError(error: unknown, fallback: string): Promise<Error> {
  return toAppApiError(error, fallback);
}
