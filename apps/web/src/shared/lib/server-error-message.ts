import { resolveJosa } from "./resolve-josa";

const HANGUL = /[가-힣]/u;

const GENERIC_HTTP_STATUS_PHRASES = new Set([
  "bad request",
  "unauthorized",
  "forbidden",
  "not found",
  "conflict",
  "unprocessable entity",
  "too many requests",
  "internal server error",
  "service unavailable",
  "bad gateway",
  "gateway timeout",
  "request could not be completed",
]);

const LOWER_MACHINE_TOKEN_PATTERN = /^[a-z0-9_.:-]+$/u;
const UPPER_MACHINE_TOKEN_PATTERN = /^[A-Z][A-Z0-9_]+$/u;
const CAMEL_IDENTIFIER_PATTERN = /^[a-z]+(?:[A-Z][a-z0-9]*)+$/u;
const RAW_JS_ERROR_PATTERN =
  /^(?:(?:Type|Reference|Syntax|Range|URI|Eval|Aggregate|HTTP)?Error|DOMException|AbortError|TimeoutError)\s*:|\b(?:Cannot (?:read|set|destructure|find|access|invoke)|Unexpected (?:token|end|character|identifier)|is not (?:a function|defined|iterable|a constructor|valid JSON)|of (?:undefined|null)|Maximum call stack|Network request failed|Validation failed|ECONNREFUSED|ETIMEDOUT|ECONNRESET|ENOTFOUND|ERR_[A-Z0-9_]+|SQLITE_|PG_)\b/iu;

function isMachineOrGenericStatusToken(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (GENERIC_HTTP_STATUS_PHRASES.has(trimmed.toLowerCase())) return true;
  return (
    LOWER_MACHINE_TOKEN_PATTERN.test(trimmed)
    || UPPER_MACHINE_TOKEN_PATTERN.test(trimmed)
    || CAMEL_IDENTIFIER_PATTERN.test(trimmed)
  );
}

function pickUserFacingCandidate(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return isMachineOrGenericStatusToken(trimmed) ? null : trimmed;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (!isMachineOrGenericStatusToken(trimmed)) return trimmed;
    }
  }
  return null;
}

/**
 * NestJS / Zod / Core API 오류 응답에서 사용자에게 그대로 보여줄 수 있는 문구를 추출한다.
 * 기본 HTTP 상태 문구("Bad Request", "Forbidden", "Not Found")와 기계 식별자 토큰을 걸러내며,
 * 의미 있는 `payload.message`(문자열 또는 문자열 배열의 첫 유효 항목)를 `payload.error`보다 우선한다.
 * 서버가 이름 뒤에 «을(를)»처럼 두 벌로 적어 보낸 조사는 앞말에 맞는 하나로 바꾼다.
 */
export function extractUserFacingServerMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as { readonly message?: unknown; readonly error?: unknown };
  const message = pickUserFacingCandidate(record.message) ?? pickUserFacingCandidate(record.error);
  return message === null ? null : resolveJosa(message);
}

/** 한국어 UI에서 한글 없이 노출된 기계 토큰·원시 JS/HTTP 런타임 오류인지 판별한다. */
export function isUnlocalizedMachineOrJsError(message: string): boolean {
  if (HANGUL.test(message)) return false;
  const trimmed = message.trim();
  if (isMachineOrGenericStatusToken(trimmed)) return true;
  return RAW_JS_ERROR_PATTERN.test(trimmed);
}
