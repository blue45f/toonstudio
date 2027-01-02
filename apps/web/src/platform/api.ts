// 공유 HTTP 클라이언트. HttpOnly 쿠키로 인증하며 저장소 bearer를 자동 전송하지 않는다.
import {
  createHttpClient,
  HTTPError,
  type HttpClientOptions,
  type HttpResponsePromise,
  type HttpRetryOptions,
} from "@/platform/http-client";

import {
  getAuthSessionRevision,
  handleUnauthorizedSession,
} from "@/platform/auth-session-bridge";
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
  const rooted =
    clean === "/api"
    || clean.startsWith("/api/")
    || clean.startsWith("/api?")
    || clean.startsWith("/api#")
      ? clean
      : `/api${clean}`;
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

function reconcileApiSession(response: Response, pathname: string, revision: number | undefined): void {
  if (response.status === 401 && !isCredentialAttemptPath(pathname) && revision === getAuthSessionRevision()) {
    handleUnauthorizedSession();
  } else if (response.ok && (revision === undefined || revision === getAuthSessionRevision())) {
    notifyApiOriginSuccess(pathname, response);
  }
}

// Ky는 응답 처리 전에 Request를 복제한다. 요청마다 분리된 context를 키로 쓰면
// 요청 교체·재시도에도 시작 당시 인증 세대를 유지하고 완료된 요청은 GC에 맡길 수 있다.
const requestAuthRevisions = new WeakMap<object, number>();

// URL은 apiPath(), 쓰기 CSRF 증명은 beforeRequest에서 설정한다.
const client = createHttpClient({
  baseUrl: resolveBaseUrl(),
  // 기존 fetch 호출은 모두 cache:"no-store" 였다 — 동작 보존을 위해 기본값으로 둔다(호출부에서 덮어쓰기 가능).
  cache: "no-store",
  // 쿠키 전송 대상은 배포 API 설정과 서버의 CORS·CSRF Origin 허용 목록으로 제한한다.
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
        reconcileApiSession(response, pathname, requestAuthRevisions.get(options.context));
      },
    ],
  },
});

// 비개인화 공개 카탈로그 읽기 클라이언트(쿠키 제외·HTTP/엣지 캐시 허용).
const publicCatalogClient = createHttpClient({
  baseUrl: resolveBaseUrl(),
  cache: "default",
  credentials: "omit",
  timeout: false,
  retry: 0,
  hooks: {
    afterResponse: [({ request, response }) => {
      if (response.ok) notifyApiOriginSuccess(new URL(request.url).pathname, response);
    }],
  },
});

const READ_TIMEOUT_MS = 12_000;
// 재시도 대기(Retry-After 최대 20초)와 재시도 시도(12초)가 총 상한 안에
// 들어가야 한다. 총 상한이 대기와 같으면 기다린 뒤 재시도가 시작도 못 한다.
const READ_TOTAL_TIMEOUT_MS = 60_000;
/**
 * 쓰기 요청의 기본 상한. 무료 Core API의 절전 해제는 첫 응답까지 약 1분이 걸릴 수 있어
 * 읽기의 12초보다 길게 잡되, 무한 대기로 화면이 멈추지 않도록 반드시 유한하게 둔다.
 * 호출부가 options.timeout을 주면 그 값이 우선한다(예: 협업 클라이언트 20초).
 */
export const WRITE_TIMEOUT_MS = 75_000;
const WRITE_TOTAL_TIMEOUT_MS = 90_000;
/** 읽기 요청 기본 재시도. 무료 Core API 절전 해제를 Retry-After 만큼(최대 20초) 기다린다. 화면별 변형은 이 값을 펼쳐 쓴다. */
export type ApiReadRetryOptions = HttpRetryOptions;
export const READ_RETRY: Readonly<ApiReadRetryOptions> = {
  limit: 2,
  methods: ["get"],
  statusCodes: [408, 425, 429, 502, 503, 504],
  afterStatusCodes: [429, 503],
  maxRetryAfter: 20_000,
  backoffLimit: 2_000,
  jitter: true,
  retryOnTimeout: true,
};

export type ApiOptions = Omit<HttpClientOptions, "method" | "json" | "body"> & {
  params?: Record<string, string | number | boolean | null | undefined>;
  errorMessage?: string;
};

function toOptions(opts?: ApiOptions): HttpClientOptions {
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
  request: HttpResponsePromise,
  fallback: string,
): Promise<T> {
  try {
    return await request.json<T>();
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw toAppApiError(error, fallback);
  }
}

function readOptions(options?: ApiOptions): HttpClientOptions {
  return {
    timeout: READ_TIMEOUT_MS,
    totalTimeout: READ_TOTAL_TIMEOUT_MS,
    retry: READ_RETRY,
    ...toOptions(options),
    parseJson: options?.parseJson ?? parseApiJson,
  };
}

function writeOptions(options?: ApiOptions): HttpClientOptions {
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

async function runApiFetch(path: string, init: RequestInit, publicOnly: boolean): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  if (publicOnly && method !== "GET" && method !== "HEAD") {
    throw new TypeError("publicCatalogFetch only supports GET and HEAD requests.");
  }
  const rev = getAuthSessionRevision();
  const headers = new Headers(init.headers);
  if (!publicOnly && isCsrfProtectedMethod(method)) headers.set(TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE);
  const url = /^https?:\/\//iu.test(path) ? path : apiPath(path);
  const ac = init.signal ? null : new AbortController();
  const ms = publicOnly || method === "GET" || method === "HEAD" ? API_FETCH_READ_DEFAULT_TIMEOUT_MS : API_FETCH_DEFAULT_TIMEOUT_MS;
  const tid = ac ? globalThis.setTimeout(() => ac.abort(apiFetchTimeoutError()), ms) : null;
  try {
    const res = await fetch(url, { cache: publicOnly ? "default" : "no-store", credentials: publicOnly ? "omit" : "include", ...init, headers, ...(ac ? { signal: ac.signal } : {}) });
    const pathname = new URL(url, resolveBaseUrl()).pathname;
    if (publicOnly) { if (res.ok) notifyApiOriginSuccess(pathname, res); }
    else reconcileApiSession(res, pathname, rev);
    if (!res.ok && typeof res.clone === "function") {
      const cloned = res.clone();
      try { await observeApiResponse(cloned, undefined, { method }); }
      catch { await cloned.body?.cancel().catch(() => {}); }
    }
    return res;
  } finally {
    if (tid !== null) globalThis.clearTimeout(tid);
  }
}

export const apiFetch = (path: string, init: RequestInit = {}): Promise<Response> => runApiFetch(path, init, false);
export const publicCatalogFetch = (path: string, init: RequestInit = {}): Promise<Response> => runApiFetch(path, init, true);

const jsonWriter = (
  method: "post" | "patch" | "put",
  fallback = "변경 내용을 저장하지 못했어요.",
) => <T>(path: string, body?: unknown, options?: ApiOptions): Promise<T> =>
  requestJson<T>(
    client[method](apiPath(path), { ...writeOptions(options), json: body }),
    errorFallback(options, fallback),
  );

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
  post: jsonWriter("post", "요청을 처리하지 못했어요."),
  patch: jsonWriter("patch"),
  put: jsonWriter("put"),
  delete: <T = void>(
    path: string,
    options?: ApiOptions & { readonly json?: unknown },
  ): Promise<T> =>
    requestJson<T>(
      client.delete(apiPath(path), {
        ...writeOptions(options),
        ...(options?.json !== undefined ? { json: options.json } : {}),
      }),
      errorFallback(options, "삭제 요청을 처리하지 못했어요."),
    ),
};

export const publicCatalog = {
  get: <T>(path: string, options?: ApiOptions): Promise<T> =>
    requestJson<T>(
      publicCatalogClient.get(apiPath(path), readOptions(options)),
      errorFallback(options, "데이터를 불러오지 못했어요."),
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
