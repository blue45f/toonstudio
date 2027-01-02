import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type { OAuthProviderId } from "./oauth";

/**
 * 서명된 OAuth state. 로그인·연결·재인증 목적과 사용자 바인딩,
 * 재인증 복귀 경로 허용 목록을 서명 안에 넣어 CSRF와 오픈
 * 리다이렉트를 막는다. 브라우저 쿠키 대조는 호출자가 맡는다.
 */

// ── 서명된 state (서버 저장 없이 CSRF 방지·TTL) ──
const OAUTH_STATE_SECRET_MIN_BYTES = 32;
let DEVELOPMENT_STATE_SECRET: string | undefined;
function stateSecret(): string {
  const raw = process.env.AUTH_STATE_SECRET;
  const configured = raw?.trim();
  if (configured) {
    if (
      process.env.NODE_ENV === "production" &&
      (configured !== raw ||
        Buffer.byteLength(configured, "utf8") <
          OAUTH_STATE_SECRET_MIN_BYTES)
    ) {
      throw new Error(
        `AUTH_STATE_SECRET must be an unpadded secret of at least ${OAUTH_STATE_SECRET_MIN_BYTES} UTF-8 bytes in production`,
      );
    }
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_STATE_SECRET must be set for OAuth state in production");
  }
  DEVELOPMENT_STATE_SECRET ??= randomBytes(32).toString("hex");
  return DEVELOPMENT_STATE_SECRET;
}
function sign(payload: string): string {
  return createHmac("sha256", stateSecret()).update(payload).digest("base64url");
}
export const OAUTH_STATE_MAX_LENGTH = 512;

export type OAuthStatePurpose = "login" | "link" | "reauth";

export interface OAuthStateContext {
  readonly purpose: OAuthStatePurpose;
  readonly userId: string | null;
  readonly ageConfirmed: boolean;
  /** 재인증 완료 후 복귀 경로(허용 목록 안의 값만). 그 외 목적은 null. */
  readonly returnPath: string | null;
}

/**
 * 재인증 복귀 경로 허용 목록. 설정 계정 화면으로만 돌려보내
 * 오픈 리다이렉트를 차단한다. 목록 밖 값은 기본 경로로 대체한다.
 */
export const OAUTH_REAUTH_RETURN_PATHS = [
  "/settings",
  "/settings#account-security",
  "/settings?view=account",
  "/settings?view=account#account-security",
  "/settings?view=account#settings-account-delete",
] as const;

export const OAUTH_REAUTH_DEFAULT_RETURN_PATH =
  "/settings?view=account#account-security";

export function resolveOAuthReauthReturnPath(
  value: unknown,
): string {
  return typeof value === "string"
    && (OAUTH_REAUTH_RETURN_PATHS as readonly string[]).includes(value)
    ? value
    : OAUTH_REAUTH_DEFAULT_RETURN_PATH;
}

export function issueState(
  id: OAuthProviderId,
  options: {
    purpose?: OAuthStatePurpose;
    userId?: string;
    ageConfirmed?: boolean;
    returnPath?: string;
  } = {},
): string {
  const purpose = options.purpose ?? "login";
  const userId = options.userId?.trim() || null;
  if (
    (purpose === "link" || purpose === "reauth")
    && (!userId || userId.length > 128 || /\s/u.test(userId))
  ) {
    throw new Error("a bounded user id is required for OAuth account linking");
  }
  const payload = JSON.stringify({
    p: id,
    n: randomBytes(16).toString("hex"),
    t: Date.now(),
    m: purpose,
    ...(userId ? { u: userId } : {}),
    ...(options.ageConfirmed ? { a: 1 } : {}),
    // 복귀 경로는 발급 시점에 허용 목록으로 정규화해 서명 안에 넣는다.
    ...(purpose === "reauth"
      ? { r: resolveOAuthReauthReturnPath(options.returnPath) }
      : {}),
  });
  return `${Buffer.from(payload).toString("base64url")}.${sign(payload)}`;
}

export function readOAuthStateContext(
  id: OAuthProviderId,
  state: unknown,
  maxAgeMs = 10 * 60_000,
): OAuthStateContext | null {
  if (
    typeof state !== "string"
    || state.length === 0
    || state.length > OAUTH_STATE_MAX_LENGTH
  ) return null;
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
  const expected = sign(payload);
  const actualBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (
    actualBytes.length !== expectedBytes.length
    || !timingSafeEqual(actualBytes, expectedBytes)
  ) return null;

  let provider: unknown;
  let nonce: unknown;
  let issuedAt: unknown;
  let purpose: unknown = "login";
  let userId: unknown = null;
  let ageConfirmed = false;
  let returnPath: unknown = null;
  try {
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    provider = parsed.p;
    nonce = parsed.n;
    issuedAt = parsed.t;
    purpose = parsed.m ?? "login";
    userId = parsed.u ?? null;
    ageConfirmed = parsed.a === 1;
    returnPath = parsed.r ?? null;
  } catch {
    const legacy = payload.split(".");
    [provider, nonce, issuedAt] = legacy;
  }
  if (provider !== id || !/^[a-f0-9]{32}$/u.test(String(nonce ?? ""))) {
    return null;
  }
  const issued = Number(issuedAt);
  const ageMs = Date.now() - issued;
  if (!Number.isFinite(issued) || ageMs < -60_000 || ageMs >= maxAgeMs) {
    return null;
  }
  if (purpose !== "login" && purpose !== "link" && purpose !== "reauth") {
    return null;
  }
  if (purpose === "link" || purpose === "reauth") {
    if (typeof userId !== "string" || !userId || userId.length > 128 || /\s/u.test(userId)) {
      return null;
    }
    return {
      purpose,
      userId,
      ageConfirmed,
      // 서명됐더라도 허용 목록 밖 복귀 경로는 기본 경로로 되돌린다.
      returnPath: purpose === "reauth"
        ? resolveOAuthReauthReturnPath(returnPath)
        : null,
    };
  }
  return { purpose: "login", userId: null, ageConfirmed, returnPath: null };
}

export function verifyState(
  id: OAuthProviderId,
  state: unknown,
  maxAgeMs = 10 * 60_000,
): boolean {
  return readOAuthStateContext(id, state, maxAgeMs) !== null;
}

export function verifyBrowserBoundState(
  id: OAuthProviderId,
  state: unknown,
  cookieState: unknown,
  maxAgeMs = 10 * 60_000,
): boolean {
  if (
    typeof state !== "string"
    || typeof cookieState !== "string"
    || cookieState.length !== state.length
    || !verifyState(id, state, maxAgeMs)
  ) return false;
  const stateBytes = Buffer.from(state, "utf8");
  const cookieBytes = Buffer.from(cookieState, "utf8");
  return (
    stateBytes.length === cookieBytes.length
    && timingSafeEqual(stateBytes, cookieBytes)
  );
}

