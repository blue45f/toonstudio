import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { CookieOptions } from "express";

/**
 * 조직 SSO 로그인 흐름의 state·nonce·PKCE verifier 쿠키.
 * OAuth(state는 AUTH_STATE_SECRET으로 HMAC 서명, 서버 저장 없음)와 같은 골격이다.
 * state에는 제공자 id와 발급 시각만 담고, nonce/verifier는 HttpOnly 쿠키에만 둔다.
 * URL fragment나 로그에 state·nonce·verifier·코드를 남기지 않는다.
 */

export const ORGANIZATION_SSO_STATE_MAX_LENGTH = 512;
const STATE_TTL_MS = 10 * 60_000;
const SSO_STATE_SECRET_MIN_BYTES = 32;
let developmentStateSecret: string | undefined;

function stateSecret(): string {
  const raw = process.env.AUTH_STATE_SECRET;
  const configured = raw?.trim();
  if (configured) {
    if (
      process.env.NODE_ENV === "production"
      && (configured !== raw || Buffer.byteLength(configured, "utf8") < SSO_STATE_SECRET_MIN_BYTES)
    ) {
      throw new Error("AUTH_STATE_SECRET must be an unpadded secret of at least 32 UTF-8 bytes in production");
    }
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_STATE_SECRET must be set for organization SSO state in production");
  }
  developmentStateSecret ??= randomBytes(32).toString("hex");
  return developmentStateSecret;
}

function sign(payload: string): string {
  return createHmac("sha256", stateSecret()).update(payload).digest("base64url");
}

export function issueSsoState(providerId: string, options: { ageConfirmed?: boolean } = {}): string {
  const payload = JSON.stringify({
    p: providerId,
    n: randomBytes(16).toString("hex"),
    t: Date.now(),
    ...(options.ageConfirmed ? { a: 1 } : {}),
  });
  return `${Buffer.from(payload).toString("base64url")}.${sign(payload)}`;
}

export interface SsoStateContext {
  readonly providerId: string;
  readonly ageConfirmed: boolean;
}

/** 서명·제공자·TTL을 검증해 state 문맥을 돌려준다. 틀리면 null이다. */
export function readSsoStateContext(state: unknown, now = Date.now()): SsoStateContext | null {
  if (typeof state !== "string" || state.length === 0 || state.length > ORGANIZATION_SSO_STATE_MAX_LENGTH) return null;
  const dot = state.lastIndexOf(".");
  if (dot < 0) return null;
  const payloadB64 = state.slice(0, dot);
  const signature = state.slice(dot + 1);
  let payload: string;
  try {
    payload = Buffer.from(payloadB64, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(payload) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof parsed.p !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(parsed.p)) return null;
  if (!/^[a-f0-9]{32}$/u.test(String(parsed.n ?? ""))) return null;
  const issued = Number(parsed.t);
  const ageMs = now - issued;
  if (!Number.isFinite(issued) || ageMs < -60_000 || ageMs >= STATE_TTL_MS) return null;
  return { providerId: parsed.p, ageConfirmed: parsed.a === 1 };
}

/** 서명·제공자·TTL을 검증해 state의 제공자 id를 돌려준다. 틀리면 null이다. */
export function readSsoStateProvider(state: unknown, now = Date.now()): string | null {
  return readSsoStateContext(state, now)?.providerId ?? null;
}

export function issueSsoNonce(): string {
  return randomBytes(16).toString("hex");
}

export function verifyBrowserBoundSsoState(state: unknown, cookieState: unknown): boolean {
  if (typeof state !== "string" || typeof cookieState !== "string") return false;
  if (state.length !== cookieState.length || readSsoStateProvider(state) === null) return false;
  const stateBytes = Buffer.from(state, "utf8");
  const cookieBytes = Buffer.from(cookieState, "utf8");
  return stateBytes.length === cookieBytes.length && timingSafeEqual(stateBytes, cookieBytes);
}

function ssoCookieName(name: string): string {
  return process.env.NODE_ENV === "production" ? `__Host-${name}` : name;
}

export function ssoStateCookieName(): string {
  return ssoCookieName("toonstudio-sso-state");
}
export function ssoNonceCookieName(): string {
  return ssoCookieName("toonstudio-sso-nonce");
}
export function ssoVerifierCookieName(): string {
  return ssoCookieName("toonstudio-sso-verifier");
}

function ssoCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: process.env.NODE_ENV === "production" ? "/" : "/api/auth/sso",
    maxAge: STATE_TTL_MS,
  };
}

export function resolveSsoStateCookieOptions(): CookieOptions {
  return ssoCookieOptions();
}
export function resolveSsoNonceCookieOptions(): CookieOptions {
  return ssoCookieOptions();
}
export function resolveSsoVerifierCookieOptions(): CookieOptions {
  return ssoCookieOptions();
}

export function resolveSsoCookieClearOptions(): CookieOptions {
  return { ...ssoCookieOptions(), maxAge: 0 };
}
