import { decryptSessionCookieToken, encryptSessionCookieToken, SESSION_TOKEN_TTL_MS } from "./server/session";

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
    return decryptSessionCookieToken(trimmed.slice(separator + 1)) ?? "";
  }
  return null;
}

/** 서명된 세션을 인증 암호화해 HttpOnly 쿠키로 발급한다. */
export function applyAuthSessionCookie(response: Response, token: string): void {
  response.cookie(
    resolveSessionCookieName(),
    encryptSessionCookieToken(token),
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
