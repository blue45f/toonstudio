import { BadRequestException, HttpException } from "@nestjs/common";

import { isDatabaseAvailabilityError } from "../../platform/http/database-availability";

const POSTGRES_SQLSTATE = /^[0-9A-Z]{5}$/u;
const DRIVER_ERROR_NAMES: ReadonlySet<string> = new Set([
  "DrizzleQueryError",
  "DatabaseError",
  "PostgresError",
]);
const MAXIMUM_CAUSE_DEPTH = 4;

function hasPersistenceDriverFingerprint(error: unknown, depth = 0): boolean {
  if (depth > MAXIMUM_CAUSE_DEPTH || typeof error !== "object" || error === null) {
    return false;
  }
  const candidate = error as {
    readonly name?: unknown;
    readonly message?: unknown;
    readonly code?: unknown;
    readonly severity?: unknown;
    readonly routine?: unknown;
    readonly cause?: unknown;
  };
  if (typeof candidate.name === "string" && DRIVER_ERROR_NAMES.has(candidate.name)) {
    return true;
  }
  // Drizzle 은 실패한 쿼리의 SQL 본문과 바인딩 값을 메시지에 그대로 담는다.
  if (typeof candidate.message === "string" && candidate.message.startsWith("Failed query:")) {
    return true;
  }
  if (
    typeof candidate.code === "string"
    && POSTGRES_SQLSTATE.test(candidate.code)
    && (typeof candidate.severity === "string" || typeof candidate.routine === "string")
  ) {
    return true;
  }
  return hasPersistenceDriverFingerprint(candidate.cause, depth + 1);
}

/**
 * DB 드라이버·연결 계층에서 올라온 내부 오류인지 판별한다. 이런 오류의 메시지에는 SQL 본문,
 * 바인딩 값, 제약조건 이름, 호스트 주소가 들어 있어 사용자에게 보여 줄 문구가 아니다.
 */
export function isPersistenceInternalError(error: unknown): boolean {
  return isDatabaseAvailabilityError(error) || hasPersistenceDriverFingerprint(error);
}

const BUILT_IN_ERROR_NAMES: ReadonlySet<string> = new Set([
  "AggregateError",
  "EvalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
]);
const MAXIMUM_USER_FACING_MESSAGE_LENGTH = 200;
// 한글 안내 문장이라도 주소·경로·자격증명·환경변수 이름·긴 불투명 토큰이 섞이면
// 도메인 문구가 아니라 내부 오류 원문이 끼어든 것으로 본다.
const UNSAFE_MESSAGE_PATTERN =
  /\p{Cc}|:\/\/|(?:^|[\s('"`])\/[A-Za-z0-9._-]+\/|[A-Za-z]:\\|[^\s@]+@[^\s@]+|\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b|\b(?:token|secret|password|api[_-]?key|signature|authorization)\s*[:=]|[A-Za-z0-9_-]{32,}/iu;

function isUserFacingDomainMessage(error: Error): boolean {
  const message = error.message.trim();
  return (
    !BUILT_IN_ERROR_NAMES.has(error.name)
    && message.length > 0
    && message.length <= MAXIMUM_USER_FACING_MESSAGE_LENGTH
    && /[가-힣]/u.test(message)
    && !UNSAFE_MESSAGE_PATTERN.test(message)
  );
}

/**
 * 도메인 서비스가 `catch (error)` 에서 4xx 예외로 바꿀 때 쓰는 경계 함수.
 *
 * - 도메인 검증 오류(한글 안내 문장)는 기존처럼 메시지를 그대로 쓴다.
 * - 그 밖의 내부 오류(DB 드라이버·연결 오류뿐 아니라 TypeError, 외부 호출·파일시스템
 *   실패처럼 비-DB 오류 포함)는 메시지를 4xx 응답으로 승격하지 않고 원래 예외를 그대로
 *   던져, 전역 예외 필터가 5xx 는 정화된 본문으로, DB 가용성 오류는 503 으로 변환하게 한다.
 * - 이미 HTTP 예외인 경우는 호출자가 고른 상태(예: 존재 여부를 숨기는 404)를 유지해야
 *   하므로, 안전하지 않은 메시지는 기본 문구로 바꿔 같은 종류의 예외로 다시 만든다.
 */
export function userFacingException(
  error: unknown,
  fallback: string,
  create: (message: string) => HttpException = (message) => new BadRequestException(message),
): HttpException | Error {
  if (!(error instanceof Error)) return create(fallback);
  if (isPersistenceInternalError(error)) return error;
  if (isUserFacingDomainMessage(error)) return create(error.message);
  if (error instanceof HttpException) return create(fallback);
  return error;
}
