import { isAppApiError } from "@/platform/api-error";
import { isUnlocalizedMachineOrJsError } from "@/shared/lib/server-error-message";

const HANGUL = /[가-힣]/u;

/**
 * 런타임·브라우저가 던지는 내장 오류 종류. 메시지가 영어 원문이라
 * 사용자에게 그대로 보여주지 않는다. 도메인 오류 클래스
 * (ProductionCommandRevisionChangedError 등)와 평범한 Error로 던진
 * 큐레이션 문구는 이름이 여기 없으므로 그대로 통과한다.
 */
const BUILTIN_ERROR_NAMES: ReadonlySet<string> = new Set([
  "TypeError",
  "ReferenceError",
  "SyntaxError",
  "RangeError",
  "URIError",
  "EvalError",
  "AggregateError",
  "DOMException",
  "AbortError",
  "TimeoutError",
  "QuotaExceededError",
  "SecurityError",
  "NotAllowedError",
  "InvalidStateError",
  "DataCloneError",
  "EncodingError",
  "NetworkError",
  "HTTPError",
  "ZodError",
]);

/**
 * production-hub 화면에 보여줄 오류 문구를 고른다.
 *
 * - API 계층 AppApiError는 이미 큐레이션된 사유(한국어 화면에서는 한국어)라 유지한다.
 * - 로컬에서 bt()/t() 문구로 던진 평범한 Error·도메인 오류도 유지한다.
 * - 예상 밖 JS 오류(내장 오류 종류, 기계 토큰, 원시 런타임 문구)는
 *   영어 원문이 새지 않게 호출부의 fallback으로 바꾼다.
 * - 한국어 fallback인데 메시지에 한글이 없으면, 영어 화면용 큐레이션 문구가
 *   한국어 화면에 섞인 경우까지 막기 위해 fallback을 쓴다. 반대로 영어
 *   fallback(영어 화면)에서는 큐레이션된 영어 문구를 유지한다.
 */
export function productionErrorMessage(cause: unknown, fallback: string): string {
  if (isAppApiError(cause)) {
    return cause.message.trim() ? cause.message : fallback;
  }
  if (!(cause instanceof Error)) return fallback;
  const message = cause.message.trim();
  if (!message) return fallback;
  if (BUILTIN_ERROR_NAMES.has(cause.name)) return fallback;
  if (isUnlocalizedMachineOrJsError(message)) return fallback;
  if (HANGUL.test(fallback) && !HANGUL.test(message)) return fallback;
  return message;
}
