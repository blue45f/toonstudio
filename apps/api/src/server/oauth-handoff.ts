import { randomBytes } from "node:crypto";

import { OAuth2Client } from "google-auth-library";

import type { OAuthUser } from "./oauth";

export interface VerifiedGoogleProfile {
  providerAccountId: string;
  email: string;
  emailVerified: true;
  name: string | null;
  image: string | null;
}

export class GoogleAuthConfigurationError extends Error {
  constructor() {
    super("google client id not configured");
    this.name = "GoogleAuthConfigurationError";
  }
}

export class GoogleAuthCredentialError extends Error {
  constructor(message = "invalid google credential") {
    super(message);
    this.name = "GoogleAuthCredentialError";
  }
}

export const GOOGLE_ID_TOKEN_MAX_LENGTH = 16_384;

// google-auth-library OAuth2Client 는 JWK(구글 공개키)를 내부 캐시한다 — 모듈 수명 동안 재사용.
let googleVerifier: OAuth2Client | null = null;
function getGoogleVerifier(): OAuth2Client {
  googleVerifier ??= new OAuth2Client();
  return googleVerifier;
}

// ID 토큰 → 정규화 프로필. 서명·만료·aud(우리 client id)·iss(accounts.google.com) 를 모두 검증한다.
export async function verifyGoogleIdTokenWithAudience(
  idToken: string,
  audience: string | undefined,
): Promise<VerifiedGoogleProfile> {
  if (!audience) throw new GoogleAuthConfigurationError();
  const token = typeof idToken === "string" ? idToken.trim() : "";
  if (
    !token
    || token.length > GOOGLE_ID_TOKEN_MAX_LENGTH
    || token.split(".").length !== 3
  ) {
    throw new GoogleAuthCredentialError("invalid id_token format");
  }

  let ticket;
  try {
    ticket = await getGoogleVerifier().verifyIdToken({ idToken: token, audience });
  } catch {
    throw new GoogleAuthCredentialError("google id_token verification failed");
  }
  const payload = ticket.getPayload();
  if (!payload?.sub) throw new GoogleAuthCredentialError("invalid id_token payload");
  // iss 는 google-auth-library 가 검증하지만 방어적으로 한 번 더 확인.
  if (payload.iss !== "accounts.google.com" && payload.iss !== "https://accounts.google.com") {
    throw new GoogleAuthCredentialError("invalid issuer");
  }
  if (!payload.email || payload.email_verified !== true) {
    throw new GoogleAuthCredentialError("google email is missing or unverified");
  }
  return {
    providerAccountId: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: true,
    name: payload.name ?? payload.given_name ?? null,
    image: payload.picture ?? null,
  };
}

// ── 핸드오프: 콜백이 발급한 1회용 토큰으로 프론트가 사용자 객체를 교환(URL에 PII 미노출) ──
const handoffStore = new Map<string, { user: OAuthUser; exp: number }>();
export function issueHandoff(user: OAuthUser): string {
  const token = randomBytes(24).toString("base64url");
  handoffStore.set(token, { user, exp: Date.now() + 120_000 });
  if (handoffStore.size > 5000) {
    const now = Date.now();
    for (const [k, v] of handoffStore) if (v.exp < now) handoffStore.delete(k);
  }
  return token;
}

export function consumeHandoff(token: string | undefined): OAuthUser | null {
  if (!token) return null;
  const entry = handoffStore.get(token);
  if (!entry) return null;
  handoffStore.delete(token); // 1회용
  if (entry.exp < Date.now()) return null;
  return entry.user;
}
