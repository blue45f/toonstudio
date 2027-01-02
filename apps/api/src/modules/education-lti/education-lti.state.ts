import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { isUpstashRestConfigured, upstashSetNxPx } from "../../server/upstash-rest-cache";

/**
 * 교육 LTI 1.3 로그인 흐름의 state.
 * 조직 SSO와 달리 state·nonce를 쿠키에 두지 않는다. LTI 런치는 LMS에서
 * 보내는 크로스 사이트 form_post라 `SameSite=Lax` 쿠키가 따라오지 않기
 * 때문이다. 대신 state 안에 플랫폼 id·nonce·발급 시각을 담아 HMAC으로
 * 서명하고, 플랫폼이 런치 POST로 그대로 돌려주는 state에서 nonce를 꺼내
 * id_token의 nonce와 비교한다. state는 AUTH_STATE_SECRET으로 서명한다.
 */

export const EDUCATION_LTI_STATE_MAX_LENGTH = 512;
const STATE_TTL_MS = 10 * 60_000;
const LTI_STATE_SECRET_MIN_BYTES = 32;
let developmentStateSecret: string | undefined;

function stateSecret(): string {
  const raw = process.env.AUTH_STATE_SECRET;
  const configured = raw?.trim();
  if (configured) {
    if (
      process.env.NODE_ENV === "production"
      && (configured !== raw || Buffer.byteLength(configured, "utf8") < LTI_STATE_SECRET_MIN_BYTES)
    ) {
      throw new Error("AUTH_STATE_SECRET must be an unpadded secret of at least 32 UTF-8 bytes in production");
    }
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_STATE_SECRET must be set for education LTI state in production");
  }
  developmentStateSecret ??= randomBytes(32).toString("hex");
  return developmentStateSecret;
}

function sign(payload: string): string {
  return createHmac("sha256", stateSecret()).update(payload).digest("base64url");
}

export interface LtiLoginState {
  readonly state: string;
  readonly nonce: string;
}

/** 로그인 개시용 state를 만든다. nonce도 함께 돌려준다. */
export function issueLtiState(platformId: string): LtiLoginState {
  const nonce = randomBytes(16).toString("hex");
  const payload = JSON.stringify({ p: platformId, n: nonce, t: Date.now() });
  return { state: `${Buffer.from(payload).toString("base64url")}.${sign(payload)}`, nonce };
}

/** 서명·플랫폼·TTL을 검증해 state의 플랫폼 id와 nonce를 돌려준다. 틀리면 null이다. */
export function readLtiState(
  state: unknown,
  now = Date.now(),
): { readonly platformId: string; readonly nonce: string } | null {
  if (typeof state !== "string" || state.length === 0 || state.length > EDUCATION_LTI_STATE_MAX_LENGTH) {
    return null;
  }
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
  return { platformId: parsed.p, nonce: String(parsed.n) };
}

const consumedNonces = new Map<string, number>();

/**
 * 런치 nonce를 1회용으로 소비한다. 같은 state+id_token 쌍의 재전송을 막는다.
 * 공유 저장소(Upstash)가 설정된 운영에서는 원격 NX 클레임이 기준이고,
 * 원격 오류 시 로컬로 폴백하지 않고 거부한다(fail-closed).
 */
export async function consumeLtiNonce(nonce: string, now = Date.now()): Promise<boolean> {
  if (!/^[a-f0-9]{32}$/u.test(nonce)) return false;
  for (const [key, expiresAt] of consumedNonces) {
    if (expiresAt <= now) consumedNonces.delete(key);
  }
  if (isUpstashRestConfigured()) {
    const claimed = await upstashSetNxPx(`toonstudio:lti:nonce:${nonce}`, "1", STATE_TTL_MS);
    if (claimed !== true) return false;
    consumedNonces.set(nonce, now + STATE_TTL_MS);
    return true;
  }
  if (consumedNonces.has(nonce)) return false;
  while (consumedNonces.size >= 10_000) {
    const oldest = consumedNonces.keys().next().value;
    if (oldest === undefined) break;
    consumedNonces.delete(oldest);
  }
  consumedNonces.set(nonce, now + STATE_TTL_MS);
  return true;
}

/** 테스트에서 소비 기록을 비울 때만 쓴다. */
export function clearConsumedLtiNoncesForTest(): void {
  consumedNonces.clear();
}
