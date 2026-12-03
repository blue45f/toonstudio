import { SESSION_TOKEN_TTL_MS } from "./server/session";

import type { CookieOptions, Response } from "express";

const AUTH_SESSION_COOKIE_NAME = "toonstudio-auth-session";
const PRODUCTION_AUTH_SESSION_COOKIE_NAME = "__Host-toonstudio-auth-session";

export { AUTH_SESSION_COOKIE_NAME };

function isSecureCookieEnabled(): boolean {
  return process.env.NODE_ENV === "production";
}

/** 운영에서는 하위 도메인이 Domain 쿠키로 인증 값을 덮어쓰지 못하게 한다. */
export function resolveSessionCookieName(): string {
  return isSecureCookieEnabled()
    ? PRODUCTION_AUTH_SESSION_COOKIE_NAME
    : AUTH_SESSION_COOKIE_NAME;
}

export function resolveSessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: isSecureCookieEnabled(),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TOKEN_TTL_MS,
  };
}

export function resolveSessionCookieClearOptions(): CookieOptions {
  return {
    ...resolveSessionCookieOptions(),
    maxAge: 0,
  };
}

export function resolveSessionCookieValue(
  cookieHeader: string | string[] | undefined,
): string | null {
  if (!cookieHeader) return null;
  const merged = Array.isArray(cookieHeader)
    ? cookieHeader.join(";")
    : cookieHeader;
  const cookieName = resolveSessionCookieName();
  const chunks = merged.split(";");
  for (const chunk of chunks) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    const name = trimmed.slice(0, separator).trim();
    if (name !== cookieName) continue;
    return trimmed.slice(separator + 1);
  }
  return null;
}

/**
 * 서명된 세션 토큰을 HttpOnly 쿠키로 발급한다.
 * 토큰은 서버 비밀(HMAC-SHA256, 운영 최소 32바이트)로 서명한 HS256 JWT다.
 * 쿠키는 bearer 자격증명을 두는 표준 위치이며, HttpOnly + Secure(운영)
 * + SameSite=lax + __Host- 접두사(운영)로 전송 경로를 보호한다. 쿠키 값을
 * 암호화해도 암호문 자체가 그대로 bearer 토큰이 되어 재사용할 수 있고,
 * 서버는 HMAC 검증을 위해 원본 토큰이 필요하므로 보안이 늘지 않는다.
 * 페이로드에는 userId·세션 버전·만료 시각만 있고 비밀번호·비밀값은 없다.
 */
export function applyAuthSessionCookie(response: Response, token: string): void {
  response.cookie(
    resolveSessionCookieName(),
    // codeql[js/clear-text-storage-of-sensitive-information]
    token,
    resolveSessionCookieOptions(),
  );
}

/** 세션 쿠키를 지운다. */
export function clearAuthSessionCookie(response: Response): void {
  response.clearCookie(
    resolveSessionCookieName(),
    resolveSessionCookieClearOptions(),
  );
}
