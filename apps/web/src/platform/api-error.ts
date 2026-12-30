import { HTTPError, TimeoutError } from "@/platform/http-client";
import { getLang, FALLBACK_CHAIN, resolveTranslationForDisplay } from "@/shared/lib/i18n-core";
import { defineStaticSourceText, resolveUiLocale, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  extractUserFacingServerMessage,
  isUnlocalizedMachineOrJsError,
} from "@/shared/lib/server-error-message";

export const SERVICE_CAPABILITY_ERROR_EVENT =
  "toonspectrum:service-capability-error";
export const SERVICE_CAPABILITY_RECOVERY_EVENT =
  "toonspectrum:service-capability-recovery";

/**
 * 401 문구를 세션 유무로 가르는 판정. 플랫폼 오류 모듈은 도메인 인증 상태를 import하지 않고, 앱 진입점이
 * registerUnauthorizedSessionProbe로 등록한다. 등록 전에는 게스트로 본다.
 */
export type UnauthorizedSessionProbe = () => boolean;
let unauthorizedSessionProbe: UnauthorizedSessionProbe = () => false;

export function registerUnauthorizedSessionProbe(probe: UnauthorizedSessionProbe): () => void {
  unauthorizedSessionProbe = probe;
  return () => {
    if (unauthorizedSessionProbe === probe) unauthorizedSessionProbe = () => false;
  };
}

export type AppApiErrorKind =
  | "offline"
  | "timeout"
  | "unreachable"
  | "capability_unavailable"
  | "rate_limited"
  | "unauthorized"
  | "forbidden"
  | "validation"
  | "conflict"
  | "not_found"
  | "server"
  | "unknown";

export interface AppApiErrorInit {
  readonly kind: AppApiErrorKind;
  readonly status?: number | null;
  readonly code?: string | null;
  readonly capability?: string | null;
  readonly retryable?: boolean;
  readonly retryAfterSeconds?: number | null;
  readonly requestId?: string | null;
  readonly incidentId?: string | null;
  /** 오류 응답에 실린 정산 영수증 원본. 소비자가 계약으로 검증해 쓴다. */
  readonly billing?: unknown;
  readonly cause?: unknown;
}

export class AppApiError extends Error {
  readonly kind: AppApiErrorKind;
  readonly status: number | null;
  readonly code: string | null;
  readonly capability: string | null;
  readonly retryable: boolean;
  readonly retryAfterSeconds: number | null;
  readonly requestId: string | null;
  readonly incidentId: string | null;
  readonly billing: unknown;

  constructor(message: string, init: AppApiErrorInit) {
    super(message, { cause: init.cause });
    this.name = "AppApiError";
    this.kind = init.kind;
    this.status = init.status ?? null;
    this.code = init.code ?? null;
    this.capability = init.capability ?? null;
    this.retryable = init.retryable ?? false;
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
    this.requestId = init.requestId ?? null;
    this.incidentId = init.incidentId ?? null;
    this.billing = init.billing;
  }
}

interface PublicErrorEnvelope {
  readonly code?: unknown;
  readonly capability?: unknown;
  readonly retryable?: unknown;
  readonly retryAfterSeconds?: unknown;
  readonly requestId?: unknown;
  readonly incidentId?: unknown;
  readonly message?: unknown;
  readonly error?: unknown;
  readonly billing?: unknown;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : null;
}

function boundedSeconds(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(3_600, Math.max(1, Math.trunc(value)));
}

function retryAfterSeconds(
  response: Response,
  payload: PublicErrorEnvelope,
): number | null {
  const fromPayload = boundedSeconds(payload.retryAfterSeconds);
  if (fromPayload !== null) return fromPayload;
  const header = response.headers.get("Retry-After")?.trim();
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return boundedSeconds(seconds);
  const timestamp = Date.parse(header);
  if (!Number.isFinite(timestamp)) return null;
  return boundedSeconds(Math.ceil((timestamp - Date.now()) / 1_000));
}

function browserOffline(): boolean {
  try {
    return typeof navigator !== "undefined" && navigator.onLine === false;
  } catch {
    return false;
  }
}

function kindForStatus(
  status: number,
  code: string | null,
): AppApiErrorKind {
  if (
    code === "CAPABILITY_UNAVAILABLE"
    || code === "DATABASE_UNAVAILABLE"
    || code === "SCHEMA_NOT_READY"
    || code === "SERVICE_NOT_READY"
  ) return "capability_unavailable";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status === 400 || status === 422) return "validation";
  if ([502, 503, 504].includes(status)) return "capability_unavailable";
  if (status >= 500) return "server";
  return "unknown";
}

function isKoreanUi(): boolean {
  return resolveUiLocale(getLang()).split("-")[0] === "ko";
}

const HANGUL = /[가-힣]/u;

/** 오류 안내 문구 한 쌍. 한국어가 아닌 화면에서는 영어(또는 그 로케일 번역)로 나간다. */
function bi(ko: string, en: string): string {
  return translateBilingualPair("platform.apiError", ko, en);
}

/**
 * 호출부·서버가 준 한국어 문구. 한국어 화면에서는 그대로 쓰고, 다른 로케일에서는 번역이 있으면 쓴다.
 * 번역이 없어 한글이 남으면 같은 종류의 영어 기본 문구로 바꾼다(영어 화면에 한글을 남기지 않는다).
 */
function localizeAuthoredMessage(source: string, generic: readonly [ko: string, en: string]): string {
  if (isKoreanUi()) return resolveJosa(source);
  const locale = resolveUiLocale(getLang());
  const key = defineStaticSourceText("platform.apiError", "ko", source);
  const translated = resolveTranslationForDisplay(locale, key, FALLBACK_CHAIN, source);
  return HANGUL.test(translated) ? bi(generic[0], generic[1]) : translated;
}

/**
 * 요청 종류. "입력한 내용은 그대로 유지돼요"는 쓰기(POST·PUT·PATCH·DELETE)가 실패했을 때만 맞는 말이라
 * 읽기·종류를 모르는 요청에는 붙이지 않는다.
 */
type RequestIntent = "write" | "read" | "unknown";

function requestIntent(method: string | null | undefined): RequestIntent {
  if (!method) return "unknown";
  const upper = method.toUpperCase();
  return upper === "GET" || upper === "HEAD" || upper === "OPTIONS" ? "read" : "write";
}

export const keptInputNotice = (): string => bi("입력한 내용은 그대로 유지돼요.", "What you entered is still here.");

function withKeptInput(intent: RequestIntent, ko: string, en: string): string {
  return intent === "write" ? `${bi(ko, en)} ${keptInputNotice()}` : bi(ko, en);
}

const GENERIC_FAILURE = ["요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.", "Something went wrong. Please try again in a moment."] as const;

/**
 * 401 문구는 세션 유무로 가른다. 로그인한 적 없는 게스트에게 "만료"는 거짓말이고,
 * 실제로 세션이 떨어진 사용자에게 "로그인 필요"만으로는 상태가 안 읽힌다.
 * ky 경로는 후크가 세션을 먼저 폐기하므로, 폐기 직전 세션 존재 기록까지 함께 본다.
 */
function unauthorizedMessage(intent: RequestIntent): string {
  const hadSession = unauthorizedSessionProbe();
  const [ko, en] = hadSession
    ? ["로그인이 만료됐어요.", "Your sign-in has expired."]
    : ["로그인이 필요해요.", "Please sign in."];
  return intent === "write"
    ? bi(`${ko} 작성 중인 내용은 유지돼요.`, `${en} What you were writing is still here.`)
    : bi(ko, en);
}

function messageFor(
  kind: AppApiErrorKind,
  fallback: string,
  retrySeconds: number | null,
  serverMessage: string | null,
  intent: RequestIntent = "unknown",
): string {
  const safeServerMessage =
    serverMessage && !(isKoreanUi() && isUnlocalizedMachineOrJsError(serverMessage))
      ? serverMessage
      : null;
  if (kind === "offline") return withKeptInput(intent, "인터넷 연결이 끊겼어요. 연결되면 다시 시도해 주세요.", "You're offline. Try again once you're connected.");
  if (kind === "timeout") return withKeptInput(intent, "서버 응답이 늦어지고 있어요. 잠시 후 다시 시도해 주세요.", "The server is taking too long. Please try again shortly.");
  if (kind === "unreachable") return withKeptInput(intent, "서버에 연결할 수 없어요. 같은 화면에서 다시 시도해 주세요.", "Can't reach the server. Please try again on this screen.");
  if (kind === "capability_unavailable") return withKeptInput(intent, "일부 온라인 기능을 일시적으로 사용할 수 없어요. 잠시 뒤 다시 시도해 주세요. 탐색과 로컬 편집은 계속할 수 있어요.", "Some online features are temporarily unavailable. Please try again shortly — browsing and local editing still work.");
  if (kind === "rate_limited") {
    return retrySeconds
      ? bi(`요청이 많아 잠시 제한됐어요. 약 ${retrySeconds}초 후 다시 시도해 주세요.`, `Too many requests right now. Try again in about ${retrySeconds} seconds.`)
      : bi("요청이 많아 잠시 제한됐어요. 잠시 후 다시 시도해 주세요.", "Too many requests right now. Please try again shortly.");
  }
  if (kind === "unauthorized") return unauthorizedMessage(intent);
  // 서버가 사유(예: "로그인이 필요해요.")를 직접 주면 그 문구가 해법까지 알려주므로
  // 일반 권한 문구로 뭉개지 않는다. 사유가 없을 때만 일반 문구를 쓴다.
  const noPermission = ["이 작업을 할 권한이 없어요.", "You don't have permission to do this."] as const;
  if (kind === "forbidden") return safeServerMessage ? localizeAuthoredMessage(safeServerMessage, noPermission) : bi(...noPermission);
  if (kind === "conflict") return withKeptInput(intent, "다른 곳에서 내용이 변경됐어요. 최신 상태를 확인해 주세요.", "This was changed somewhere else. Check the latest version.");
  const notFound = ["요청한 항목을 찾을 수 없어요.", "We couldn't find what you asked for."] as const;
  if (kind === "not_found") return safeServerMessage ? localizeAuthoredMessage(safeServerMessage, notFound) : bi(...notFound);
  const invalid = ["입력한 내용을 확인해 주세요.", "Please check what you entered."] as const;
  if (kind === "validation") return localizeAuthoredMessage(safeServerMessage ?? fallback, invalid);
  return localizeAuthoredMessage(fallback, GENERIC_FAILURE);
}

function emitCapabilityFailure(error: AppApiError): void {
  if (error.kind !== "capability_unavailable") return;
  if (
    typeof globalThis.dispatchEvent !== "function"
    || typeof CustomEvent === "undefined"
  ) return;
  globalThis.dispatchEvent(new CustomEvent(SERVICE_CAPABILITY_ERROR_EVENT, {
    detail: {
      capability: error.capability,
      retryAfterSeconds: error.retryAfterSeconds,
      requestId: error.requestId,
      incidentId: error.incidentId,
      detectedAt: new Date().toISOString(),
    },
  }));
}

function isEdgeOnlySyntheticPath(pathname: string): boolean {
  return (
    pathname === "/api/health"
    || pathname === "/api/health/live"
    || pathname.startsWith("/api/legal/policies/")
  );
}

function isSilentBackgroundCapabilityUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const pathname = new URL(rawUrl, "http://localhost").pathname;
    return (
      pathname === "/api/analytics"
      || pathname.startsWith("/api/analytics/")
      || pathname === "/api/studio-ai/status"
      || pathname === "/api/studio-realtime/tickets"
      || pathname.startsWith("/api/studio-realtime/")
    );
  } catch {
    return false;
  }
}

/**
 * 엣지 정적/캐시 응답이 아닌 실제 Core API 원점 응답이 2xx로 성공했을 때
 * 서비스 상태 런타임에 회복 신호를 알린다(일시 503 뒤 배너 자동 해제용).
 */
export function notifyApiOriginSuccess(pathname: string, response?: Response): void {
  if (!pathname.startsWith("/api/") || isEdgeOnlySyntheticPath(pathname)) return;
  if (response) {
    if (!response.ok) return;
    const edgeCache = response.headers?.get("x-toonstudio-edge-cache")?.toUpperCase();
    if (edgeCache === "HIT" || edgeCache === "STALE") return;
    if (response.headers?.get("x-toonstudio-health-source") === "cloudflare-edge") return;
    if (response.headers?.get("x-toonstudio-cover-source") === "cloudflare-edge-fallback") return;
  }
  if (
    typeof globalThis.dispatchEvent !== "function"
    || typeof CustomEvent === "undefined"
  ) return;
  globalThis.dispatchEvent(new CustomEvent(SERVICE_CAPABILITY_RECOVERY_EVENT, {
    detail: {
      pathname,
      isReadyEndpoint: pathname === "/api/health/ready",
      observedAt: Date.now(),
    },
  }));
}

function payloadOf(error: HTTPError): PublicErrorEnvelope {
  return error.data && typeof error.data === "object"
    ? error.data as PublicErrorEnvelope
    : {};
}

async function payloadFromResponse(
  response: Response,
): Promise<PublicErrorEnvelope> {
  try {
    const value = await response.json() as unknown;
    return value && typeof value === "object"
      ? value as PublicErrorEnvelope
      : {};
  } catch {
    return {};
  }
}

export async function observeApiResponse(
  response: Response,
  fallback = "요청을 처리하지 못했어요.",
  request?: { readonly method?: string | null },
): Promise<AppApiError | null> {
  if (response.ok) return null;
  const payload = await payloadFromResponse(response);
  const code = text(payload.code);
  const kind = kindForStatus(response.status, code);
  const retrySeconds = retryAfterSeconds(response, payload);
  const error = new AppApiError(
    messageFor(
      kind,
      fallback,
      retrySeconds,
      extractUserFacingServerMessage(payload),
      requestIntent(request?.method),
    ),
    {
      kind,
      status: response.status,
      code,
      capability: text(payload.capability),
      retryable: typeof payload.retryable === "boolean"
        ? payload.retryable
        : kind === "capability_unavailable" || kind === "rate_limited",
      retryAfterSeconds: retrySeconds,
      requestId: text(payload.requestId)
        ?? response.headers.get("X-Request-Id"),
      incidentId: text(payload.incidentId)
        ?? response.headers.get("X-Incident-Id"),
      billing: payload.billing,
    },
  );
  if (!isSilentBackgroundCapabilityUrl(response.url)) {
    emitCapabilityFailure(error);
  }
  return error;
}

export function isAppApiError(error: unknown): error is AppApiError {
  return error instanceof AppApiError;
}

/**
 * 존재하지 않는 리소스(id)로 인한 404 오류인지 판정한다.
 * 목록 상세가 아닌 상세 라우트에서 "없는 id"와 일시 오류를 구분할 때 사용한다.
 */
export function isNotFoundError(error: unknown): boolean {
  return (
    isAppApiError(error) && (error.kind === "not_found" || error.status === 404)
  );
}

export function toAppApiError(
  error: unknown,
  fallback: string,
): AppApiError {
  if (error instanceof AppApiError) return error;
  if (error instanceof HTTPError) {
    const payload = payloadOf(error);
    const code = text(payload.code);
    const kind = kindForStatus(error.response.status, code);
    const retrySeconds = retryAfterSeconds(error.response, payload);
    const appError = new AppApiError(
      messageFor(
        kind,
        fallback,
        retrySeconds,
        extractUserFacingServerMessage(payload),
        requestIntent(error.request?.method),
      ),
      {
        kind,
        status: error.response.status,
        code,
        capability: text(payload.capability),
        retryable: typeof payload.retryable === "boolean"
          ? payload.retryable
          : kind === "capability_unavailable" || kind === "rate_limited",
        retryAfterSeconds: retrySeconds,
        requestId: text(payload.requestId)
          ?? error.response.headers.get("X-Request-Id"),
        incidentId: text(payload.incidentId)
          ?? error.response.headers.get("X-Incident-Id"),
        billing: payload.billing,
        cause: error,
      },
    );
    if (!isSilentBackgroundCapabilityUrl(error.request?.url ?? error.response.url)) {
      emitCapabilityFailure(appError);
    }
    return appError;
  }
  if (
    error instanceof TimeoutError
    || (error instanceof Error && error.name === "TimeoutError")
  ) {
    const timeoutRequest = (error as { readonly request?: { readonly method?: string } }).request;
    return new AppApiError(messageFor("timeout", fallback, null, null, requestIntent(timeoutRequest?.method)), {
      kind: "timeout",
      retryable: true,
      cause: error,
    });
  }
  if (browserOffline()) {
    return new AppApiError(messageFor("offline", fallback, null, null), {
      kind: "offline",
      retryable: true,
      cause: error,
    });
  }
  if (
    error instanceof TypeError
    || (
      error instanceof Error
      && /failed to fetch|network\s+error|networkerror|load failed|fetch failed/iu
        .test(error.message)
    )
  ) {
    return new AppApiError(messageFor("unreachable", fallback, null, null), {
      kind: "unreachable",
      retryable: true,
      cause: error,
    });
  }
  const rawUnknownMessage = error instanceof Error ? text(error.message) : null;
  const unknownMessage =
    rawUnknownMessage && !(isKoreanUi() && isUnlocalizedMachineOrJsError(rawUnknownMessage))
      ? localizeAuthoredMessage(rawUnknownMessage, GENERIC_FAILURE)
      : localizeAuthoredMessage(fallback, GENERIC_FAILURE);
  return new AppApiError(unknownMessage, { kind: "unknown", cause: error });
}

export function apiErrorMessage(error: unknown, fallback: string): string {
  return toAppApiError(error, fallback).message;
}

export function isAbortError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    if ("name" in current && (current as { readonly name?: unknown }).name === "AbortError") {
      return true;
    }
    if (!("cause" in current)) break;
    current = (current as { readonly cause?: unknown }).cause;
  }
  return false;
}
