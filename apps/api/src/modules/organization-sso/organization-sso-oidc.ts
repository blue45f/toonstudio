import { createPublicKey, timingSafeEqual, verify as verifySignature } from "node:crypto";

import { isPublicHttpsUrl } from "@toonstudio/contracts/public-https-url";
import { readBoundedResponseJson } from "../../platform/http/bounded-response";
import { pinnedPublicFetchJson } from "../../platform/adapters/network/pinned-fetch";

/**
 * 조직 SSO용 OIDC 클라이언트(순수 함수 + 주입 가능한 fetch).
 * 구글 워크스페이스·Entra ID는 둘 다 표준 OIDC 제공자라 discovery·JWKS·
 * id_token 검증 한 벌로 처리한다. Apple ID 토큰 검증(server/oauth.ts의
 * verifyAppleIdentityToken)과 같은 검사 골격(서명·iss·aud·exp·iat·nonce)을
 * 쓴다. id_token은 검증 뒤 원문을 저장하지 않는다.
 */

export class OrganizationSsoOidcError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "OrganizationSsoOidcError";
    this.code = code;
  }
}

export interface OidcDiscovery {
  readonly issuer: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly jwksUri: string;
}

/**
 * 이메일 신뢰 등급. verified-assertion은 IdP가 검증 단언(email_verified
 * 또는 xms_edov)을 보낸 경우, idp-asserted는 단언 없이 이메일만 주장한
 * 경우, saml-asserted는 관리자가 등록한 서명 인증서로 검증된 SAML
 * 단언이다. 초대 수락·자동 가입·신규 계정·기존 계정 연결은
 * idp-asserted로 할 수 없고, 이미 연결된 구성원 로그인만 허용한다.
 */
export type SsoEmailTrust =
  | "verified-assertion"
  | "idp-asserted"
  | "saml-asserted";

export interface VerifiedSsoIdentity {
  /** IdP가 발급한 subject. 계정 연결의 정체성으로만 쓴다. */
  readonly sub: string;
  /** IdP가 단언한 이메일(소문자). 도메인 허용 목록 검사의 입력이다. */
  readonly email: string;
  readonly name: string | null;
  readonly picture: string | null;
  readonly emailTrust: SsoEmailTrust;
}

type FetchImpl = typeof fetch;
const FETCH_TIMEOUT_MS = 10_000;
const ID_TOKEN_MAX_LENGTH = 16_384;

interface Jwk {
  readonly kid?: string;
  readonly kty?: string;
  readonly alg?: string;
  readonly use?: string;
  readonly n?: string;
  readonly e?: string;
}

let jwksCache: { uri: string; expiresAt: number; keys: Jwk[] } | null = null;

function isHttpsUrl(value: unknown): value is string {
  // discovery가 준 엔드포인트도 서버가 직접 호출하므로 공개 https만 받는다.
  return isPublicHttpsUrl(value);
}

function decodeJwtObject(value: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new OrganizationSsoOidcError("invalid_id_token", "ID 토큰 형식이 올바르지 않아요.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new OrganizationSsoOidcError("invalid_id_token", "ID 토큰 형식이 올바르지 않아요.");
  }
  return parsed as Record<string, unknown>;
}

async function fetchJson(url: string, init: RequestInit, fetchImpl?: FetchImpl): Promise<unknown> {
  if (!fetchImpl) {
    // 기본 경로는 DNS 고정 fetch다. 관리자 설정 URL의 재바인딩을 막는다.
    try {
      const result = await pinnedPublicFetchJson(url, {
        headers: { Accept: "application/json" },
        timeoutMs: FETCH_TIMEOUT_MS,
        maxBodyBytes: 256 * 1024,
      });
      if (!result.ok) {
        throw new OrganizationSsoOidcError("provider_error", "회사 계정 제공자가 요청을 거절했어요.");
      }
      return result.json;
    } catch (error) {
      if (error instanceof OrganizationSsoOidcError) throw error;
      throw new OrganizationSsoOidcError("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요.");
    }
  }
  let response: Response;
  try {
    response = await fetchImpl(url, { ...init, redirect: "error", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch {
    throw new OrganizationSsoOidcError("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요.");
  }
  if (!response.ok) {
    throw new OrganizationSsoOidcError("provider_error", "회사 계정 제공자가 요청을 거절했어요.");
  }
  try {
    return await readBoundedResponseJson(response, 256 * 1024);
  } catch {
    throw new OrganizationSsoOidcError("provider_error", "회사 계정 제공자의 응답을 읽지 못했어요.");
  }
}

/** OIDC discovery 문서(.well-known/openid-configuration)를 읽어 검증한다. */
export async function discoverOidcConfiguration(
  issuer: string,
  fetchImpl?: FetchImpl,
): Promise<OidcDiscovery> {
  if (!isHttpsUrl(issuer)) {
    throw new OrganizationSsoOidcError("invalid_issuer", "회사 계정 제공자 주소가 올바르지 않아요.");
  }
  const document = (await fetchJson(
    `${issuer.replace(/\/+$/u, "")}/.well-known/openid-configuration`,
    { headers: { Accept: "application/json" } },
    fetchImpl,
  )) as Record<string, unknown>;
  if (document.issuer !== issuer) {
    throw new OrganizationSsoOidcError("issuer_mismatch", "회사 계정 제공자 정보가 일치하지 않아요.");
  }
  const authorizationEndpoint = document.authorization_endpoint;
  const tokenEndpoint = document.token_endpoint;
  const jwksUri = document.jwks_uri;
  if (!isHttpsUrl(authorizationEndpoint) || !isHttpsUrl(tokenEndpoint) || !isHttpsUrl(jwksUri)) {
    throw new OrganizationSsoOidcError("invalid_discovery", "회사 계정 제공자 정보가 올바르지 않아요.");
  }
  return { issuer, authorizationEndpoint, tokenEndpoint, jwksUri };
}

async function oidcJwks(jwksUri: string, fetchImpl: FetchImpl | undefined, now = Date.now()): Promise<Jwk[]> {
  if (jwksCache && jwksCache.uri === jwksUri && jwksCache.expiresAt > now) return jwksCache.keys;
  const document = (await fetchJson(jwksUri, { headers: { Accept: "application/json" } }, fetchImpl)) as Record<string, unknown>;
  const keys = document.keys;
  if (!Array.isArray(keys)) {
    throw new OrganizationSsoOidcError("invalid_jwks", "회사 계정 제공자의 서명 키를 읽지 못했어요.");
  }
  const parsed = keys.filter((key): key is Jwk => Boolean(key) && typeof key === "object") as Jwk[];
  jwksCache = { uri: jwksUri, expiresAt: now + 60 * 60_000, keys: parsed };
  return parsed;
}

function normalizedEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > 320) return null;
  const at = email.indexOf("@");
  if (at < 1 || at !== email.lastIndexOf("@")) return null;
  return email;
}

/**
 * IdP id_token을 검증한다. RS256 서명(JWKS)·iss·aud·exp·iat·nonce를 모두 확인한다.
 * 이메일은 서명된 IdP 단언으로 신뢰한다. 다만 `preferred_username`은
 * 사용자가 바꿀 수 있는 표시 이름인 IdP가 있어, `email`이 없을 때의
 * 대체 사용은 `email_verified` 또는 Entra의 `xms_edov`(도메인 소유
 * 검증) 단언이 있을 때만 허용한다. 검증 없는 대체 이메일로 기존
 * 계정 연결·초대 수락·자동 가입이 이뤄지면 안 된다.
 */
export async function verifyOidcIdToken(
  idToken: string,
  options: {
    readonly issuer: string;
    readonly audience: string;
    readonly nonce?: string;
    readonly jwksUri?: string;
    readonly fetchImpl?: FetchImpl;
    readonly now?: number;
  },
): Promise<VerifiedSsoIdentity> {
  const { issuer, audience, nonce, fetchImpl, now = Date.now() } = options;
  const token = typeof idToken === "string" ? idToken.trim() : "";
  if (!token || token.length > ID_TOKEN_MAX_LENGTH) {
    throw new OrganizationSsoOidcError("invalid_id_token", "ID 토큰 형식이 올바르지 않아요.");
  }
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new OrganizationSsoOidcError("invalid_id_token", "ID 토큰 형식이 올바르지 않아요.");
  }
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeJwtObject(headerPart);
  const payload = decodeJwtObject(payloadPart);
  if (header.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length === 0) {
    throw new OrganizationSsoOidcError("unsupported_id_token", "지원하지 않는 ID 토큰 서명이에요.");
  }
  const discovery = options.jwksUri
    ? { jwksUri: options.jwksUri }
    : await discoverOidcConfiguration(issuer, fetchImpl).catch((error: unknown) => {
      if (error instanceof OrganizationSsoOidcError) throw error;
      throw new OrganizationSsoOidcError("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요.");
    });
  const keys = await oidcJwks(discovery.jwksUri, fetchImpl, now);
  const jwk = keys.find((candidate) =>
    candidate.kid === header.kid
    && candidate.kty === "RSA"
    && (candidate.alg === undefined || candidate.alg === "RS256")
    && (candidate.use === undefined || candidate.use === "sig")
    && typeof candidate.n === "string"
    && typeof candidate.e === "string");
  if (!jwk) {
    throw new OrganizationSsoOidcError("unknown_signing_key", "ID 토큰 서명 키를 찾지 못했어요.");
  }
  let publicKey;
  try {
    publicKey = createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: "jwk" });
  } catch {
    throw new OrganizationSsoOidcError("unknown_signing_key", "ID 토큰 서명 키를 읽지 못했어요.");
  }
  let signature: Buffer;
  try {
    signature = Buffer.from(signaturePart, "base64url");
  } catch {
    throw new OrganizationSsoOidcError("invalid_id_token", "ID 토큰 서명이 올바르지 않아요.");
  }
  const verified = verifySignature(
    "RSA-SHA256",
    Buffer.from(`${headerPart}.${payloadPart}`, "ascii"),
    publicKey,
    signature,
  );
  if (!verified) {
    throw new OrganizationSsoOidcError("invalid_signature", "ID 토큰 서명이 올바르지 않아요.");
  }
  const nowSeconds = Math.floor(now / 1000);
  const audienceMatches = payload.aud === audience
    || (Array.isArray(payload.aud) && payload.aud.includes(audience));
  if (payload.iss !== issuer || !audienceMatches) {
    throw new OrganizationSsoOidcError("invalid_issuer_audience", "ID 토큰 발급자나 대상이 올바르지 않아요.");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) {
    throw new OrganizationSsoOidcError("expired_id_token", "회사 계정 인증이 만료되었어요. 다시 로그인해 주세요.");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSeconds + 60) {
    throw new OrganizationSsoOidcError("invalid_id_token", "ID 토큰 발급 시간이 올바르지 않아요.");
  }
  if (nonce !== undefined) {
    const tokenNonce = payload.nonce;
    if (typeof tokenNonce !== "string" || tokenNonce.length === 0) {
      throw new OrganizationSsoOidcError("invalid_nonce", "ID 토큰 검증 값이 올바르지 않아요.");
    }
    const expected = Buffer.from(nonce, "utf8");
    const actual = Buffer.from(tokenNonce, "utf8");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new OrganizationSsoOidcError("invalid_nonce", "ID 토큰 검증 값이 올바르지 않아요.");
    }
  }
  const sub = typeof payload.sub === "string" && payload.sub.length > 0 ? payload.sub : null;
  if (!sub) {
    throw new OrganizationSsoOidcError("invalid_id_token", "ID 토큰에 사용자 정보가 없어요.");
  }
  const emailClaim = normalizedEmail(payload.email);
  const usernameEmail = emailClaim ? null : normalizedEmail(payload.preferred_username);
  const email = emailClaim ?? usernameEmail;
  if (!email) {
    throw new OrganizationSsoOidcError("email_required", "회사 계정 이메일을 확인하지 못했어요.");
  }
  if (
    payload.email_verified === false
    || (typeof payload.email_verified === "string"
      && payload.email_verified.trim().toLowerCase() === "false")
  ) {
    throw new OrganizationSsoOidcError("email_required", "인증되지 않은 회사 계정 이메일이에요.");
  }
  if (
    usernameEmail
    && payload.email_verified !== true
    && payload.xms_edov !== true
  ) {
    throw new OrganizationSsoOidcError(
      "email_required",
      "검증된 회사 계정 이메일을 확인하지 못했어요.",
    );
  }
  const name = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : null;
  const picture = typeof payload.picture === "string" && isHttpsUrl(payload.picture) ? payload.picture : null;
  const emailTrust: SsoEmailTrust =
    payload.email_verified === true || payload.xms_edov === true
      ? "verified-assertion"
      : "idp-asserted";
  return { sub, email, name, picture, emailTrust };
}

/** 인가 코드 흐름의 IdP 로그인 URL을 만든다. PKCE S256을 항상 쓴다. */
export function buildOidcAuthorizeUrl(
  discovery: OidcDiscovery,
  input: {
    readonly clientId: string;
    readonly redirectUri: string;
    readonly state: string;
    readonly nonce: string;
    readonly codeChallenge: string;
  },
): string {
  const url = new URL(discovery.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", input.state);
  url.searchParams.set("nonce", input.nonce);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

/** 인가 코드를 토큰으로 교환한다. id_token만 쓰고 나머지는 저장하지 않는다. */
export async function exchangeOidcCode(
  input: {
    readonly tokenEndpoint: string;
    readonly clientId: string;
    readonly clientSecret: string;
    readonly code: string;
    readonly redirectUri: string;
    readonly codeVerifier: string;
    readonly fetchImpl?: FetchImpl;
  },
): Promise<{ readonly idToken: string }> {
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: input.clientId,
    client_secret: input.clientSecret,
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.codeVerifier,
  });
  if (!input.fetchImpl) {
    let result: Awaited<ReturnType<typeof pinnedPublicFetchJson>>;
    try {
      result = await pinnedPublicFetchJson(input.tokenEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: params.toString(),
        timeoutMs: FETCH_TIMEOUT_MS,
        maxBodyBytes: 256 * 1024,
      });
    } catch {
      throw new OrganizationSsoOidcError("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요.");
    }
    if (!result.ok) {
      throw new OrganizationSsoOidcError("code_exchange_failed", "회사 계정 인증을 마치지 못했어요. 다시 로그인해 주세요.");
    }
    const payload = result.json as Record<string, unknown>;
    if (typeof payload.error === "string") {
      throw new OrganizationSsoOidcError("code_exchange_failed", "회사 계정 제공자가 인증을 거절했어요.");
    }
    if (typeof payload.id_token !== "string" || payload.id_token.length === 0) {
      throw new OrganizationSsoOidcError("provider_error", "회사 계정 제공자의 응답을 읽지 못했어요.");
    }
    return { idToken: payload.id_token };
  }
  let response: Response;
  try {
    response = await input.fetchImpl(input.tokenEndpoint, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: params,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new OrganizationSsoOidcError("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요.");
  }
  if (!response.ok) {
    throw new OrganizationSsoOidcError("code_exchange_failed", "회사 계정 인증을 마치지 못했어요. 다시 로그인해 주세요.");
  }
  let payload: Record<string, unknown>;
  try {
    payload = (await readBoundedResponseJson(response, 256 * 1024)) as Record<string, unknown>;
  } catch {
    throw new OrganizationSsoOidcError("provider_error", "회사 계정 제공자의 응답을 읽지 못했어요.");
  }
  if (typeof payload.error === "string") {
    throw new OrganizationSsoOidcError("code_exchange_failed", "회사 계정 제공자가 인증을 거절했어요.");
  }
  if (typeof payload.id_token !== "string" || payload.id_token.length === 0) {
    throw new OrganizationSsoOidcError("code_exchange_failed", "회사 계정 제공자가 ID 토큰을 주지 않았어요.");
  }
  return { idToken: payload.id_token };
}
