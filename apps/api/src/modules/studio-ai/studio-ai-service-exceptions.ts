/**
 * 서버 AI 서비스가 던지는 HTTP 예외 모음.
 * 서비스 본체가 커져 책임을 나눴다. 문구와 상태 코드는 옮기기 전과 같다.
 */
import {
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from "@nestjs/common";

import type { StudioAiIdempotencyConflictReason } from "./studio-ai-admission";

export const CLIENT_CLOSED_REQUEST_STATUS = 499;

export type RequestAbortSource = "client" | "timeout";

export function clientClosedRequestException(): HttpException {
  return new HttpException("AI 요청 연결이 종료됐어요.", CLIENT_CLOSED_REQUEST_STATUS);
}

export function timeoutException(): GatewayTimeoutException {
  return new GatewayTimeoutException("AI 응답 시간이 초과됐어요. 잠시 후 다시 시도해 주세요.");
}

export function usageLedgerUnavailableException(): ServiceUnavailableException {
  return new ServiceUnavailableException("서버 AI 사용량 확인을 완료하지 못했어요. 잠시 후 다시 시도해 주세요.");
}

export function dailyQuotaExceededException(): HttpException {
  return new HttpException(
    {
      code: "FREE_AI_POOL_EXHAUSTED",
      message: "오늘의 자동 무료 AI 사용량이 모두 소진됐어요. 개인 무료 API 키를 입력하거나 UTC 자정 이후 다시 시도하세요.",
      settingsHref: "/settings/ai",
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

export function admissionUnavailableException(): ServiceUnavailableException {
  return new ServiceUnavailableException(
    "서버 AI 요청 보호 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요."
  );
}

export function admissionRateLimitException(): HttpException {
  return new HttpException(
    "AI 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
    HttpStatus.TOO_MANY_REQUESTS
  );
}

export function admissionBusyException(): HttpException {
  return new HttpException(
    "이미 처리 중인 서버 AI 요청이 있어요. 완료된 뒤 다시 시도해 주세요.",
    HttpStatus.TOO_MANY_REQUESTS
  );
}

export function invalidIdempotencyKeyException(): BadRequestException {
  return new BadRequestException(
    "AI 작업 식별자가 없거나 올바르지 않아요. 페이지를 새로고침한 뒤 다시 시도해 주세요."
  );
}

export function idempotencyConflictException(reason: StudioAiIdempotencyConflictReason): HttpException {
  if (reason === "request_admitted" || reason === "request_sent") {
    return new HttpException(
      "같은 AI 작업이 이미 처리 중이에요. 완료 상태를 확인한 뒤 다시 시도해 주세요.",
      425
    );
  }
  if (reason === "key_reused_with_different_request") {
    return new HttpException(
      "같은 AI 작업 식별자를 다른 요청에 재사용할 수 없어요.",
      HttpStatus.CONFLICT
    );
  }
  if (reason === "request_ambiguous") {
    return new HttpException(
      "이 AI 작업은 공급자 처리 여부를 확인 중이라 재전송하지 않았어요. 새 과금 방지를 위해 잠시 후 작업 기록을 확인해 주세요.",
      HttpStatus.CONFLICT
    );
  }
  return new HttpException(
    "이 AI 작업은 이미 공급자에서 완료되어 재전송하지 않았어요.",
    HttpStatus.CONFLICT
  );
}
