import { HttpException, HttpStatus } from "@nestjs/common";
import type { Request } from "express";

import { getSessionAuthenticationPrincipal } from "../../session-middleware";

/** 민감 동작에 요구하는 최근 본인 인증 유효 시간. */
export const STEP_UP_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * 최근 본인 인증(step-up) 가드.
 * 인증 시각이 없는 구 토큰은 민감 동작만 fail-closed로 막고,
 * 일반 사용은 그대로 둔다. 재로그인하면 새 인증 시각이 발급된다.
 */
export function isRecentAuthentication(
  authenticatedAt: number | null,
  now: number = Date.now(),
  maxAgeMs: number = STEP_UP_MAX_AGE_MS,
): boolean {
  return authenticatedAt !== null
    && authenticatedAt <= now + 5_000
    && now - authenticatedAt <= maxAgeMs;
}

export function requireRecentAuthentication(
  request: Request,
  now: number = Date.now(),
  maxAgeMs: number = STEP_UP_MAX_AGE_MS,
): void {
  const principal = getSessionAuthenticationPrincipal(request);
  const authenticatedAt = principal?.authenticatedAt ?? null;
  if (!isRecentAuthentication(authenticatedAt, now, maxAgeMs)) {
    throw new HttpException(
      {
        code: "reauthentication_required",
        message: "보안을 위해 비밀번호나 연결된 로그인 수단으로 본인 확인한 뒤 10분 안에 진행해 주세요.",
      },
      HttpStatus.FORBIDDEN,
    );
  }
}
