/**
 * 서버 쓰기 오류 → 사유 코드. 서버의 한글 문구는 판정에만 쓰고 화면에 그대로 옮기지 않는다.
 * timeout 은 요청 자체가 시간 초과(쓰기 75초)로 끝난 경우뿐이다. 12초 '늦음'은 오류가 아니다.
 */

import { httpStatus, isAppApiError } from "@/platform/api";

import type { PlazaWriteError } from "./plaza-types";

/** 쓰기 실패를 담아 던지는 오류. 화면은 `code`로 문구를 고른다. */
export class PlazaWriteFailure extends Error {
  readonly code: PlazaWriteError;

  constructor(code: PlazaWriteError, cause?: unknown) {
    super(`plaza write failed: ${code}`, cause === undefined ? undefined : { cause });
    this.name = "PlazaWriteFailure";
    this.code = code;
  }
}

export function isPlazaWriteFailure(error: unknown): error is PlazaWriteFailure {
  return error instanceof PlazaWriteFailure;
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((v) => typeof v === "string").join(" ");
  return "";
}

/** 오류와 그 원인(ky HTTPError의 본문 포함)에서 서버 문구를 모은다. */
function serverTexts(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current && typeof current === "object"; depth += 1) {
    const node = current as { message?: unknown; data?: unknown; cause?: unknown };
    parts.push(textOf(node.message));
    if (node.data && typeof node.data === "object") {
      const data = node.data as Record<string, unknown>;
      parts.push(textOf(data.message), textOf(data.error));
    }
    current = node.cause;
  }
  return parts.join(" ");
}

function isTimeout(error: unknown): boolean {
  if (isAppApiError(error)) return error.kind === "timeout";
  return error instanceof Error && error.name === "TimeoutError";
}

function isOffline(error: unknown): boolean {
  if (isAppApiError(error) && error.kind === "offline") return true;
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * 400 본문에 "정원"/"마감" → slot-full · "존재하지 않는" → not-found · 그 밖 4xx → rejected ·
 * 5xx·연결 실패 → server · 오프라인 → offline · 요청 자체 시간 초과 → timeout.
 */
export function classifyPlazaWriteError(error: unknown): PlazaWriteError {
  if (isPlazaWriteFailure(error)) return error.code;
  if (isTimeout(error)) return "timeout";
  if (isOffline(error)) return "offline";
  const status = httpStatus(error);
  if (status !== null && status >= 400 && status < 500) {
    const text = serverTexts(error);
    if (status === 400 && /정원|마감/u.test(text)) return "slot-full";
    if (status === 404 || /존재하지 않는/u.test(text)) return "not-found";
    return "rejected";
  }
  return "server";
}

/** 그대로 던질 수 있게 PlazaWriteFailure 로 감싼다. */
export function toPlazaWriteFailure(error: unknown): PlazaWriteFailure {
  return isPlazaWriteFailure(error) ? error : new PlazaWriteFailure(classifyPlazaWriteError(error), error);
}
