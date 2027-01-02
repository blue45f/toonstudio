import {
  createPrivateKey,
  createPublicKey,
  createSign,
  randomUUID,
  timingSafeEqual,
  verify as verifySignature,
} from "node:crypto";

import { isPublicHttpsUrl } from "./education-lti.policy";
import { readBoundedResponseJson } from "../../platform/http/bounded-response";

/**
 * 교육 LTI 1.3 Tool Provider용 JWT 처리(순수 함수 + 주입 가능한 fetch).
 * 조직 SSO의 OIDC 모듈과 같은 검사 골격(서명·iss·aud·exp·iat·nonce)을
 * 쓰되, LTI 1.3 클레임(deployment_id·message_type·version·context·
 * resource_link·roles·AGS·deep linking settings)을 추가로 확인한다.
 * 외부 라이브러리를 새로 들이지 않고 node:crypto만 쓴다 — 저장소에
 * JWT/JOSE 라이브러리가 없고, OIDC 모듈도 같은 방식으로 손으로 검증한다.
 * id_token 원문은 검증 뒤 저장하지 않는다.
 */

export class EducationLtiLaunchError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "EducationLtiLaunchError";
    this.code = code;
  }
}

export type LtiMessageType = "LtiResourceLinkRequest" | "LtiDeepLinkingRequest";

export interface LtiLaunchClaims {
  /** 플랫폼이 발급한 subject. 계정 연결의 정체성으로만 쓴다. */
  readonly sub: string;
  /** 플랫폼이 단언한 이메일(소문자). 계정 연결·반 구성원 식별에 쓴다. */
  readonly email: string;
  readonly name: string | null;
  readonly picture: string | null;
  readonly deploymentId: string;
  readonly messageType: LtiMessageType;
  readonly version: string;
  readonly targetLinkUri: string | null;
  readonly context: { readonly id: string; readonly title: string | null } | null;
  readonly resourceLink: { readonly id: string; readonly title: string | null } | null;
  readonly roles: readonly string[];
  readonly custom: Readonly<Record<string, string>>;
  readonly ags: {
    readonly scope: readonly string[];
    readonly lineitems: string | null;
    readonly lineitem: string | null;
  } | null;
  readonly deepLinkingSettings: {
    readonly deepLinkReturnUrl: string;
    readonly data: string | null;
    readonly acceptTypes: readonly string[];
    readonly acceptMultiple: boolean;
    readonly acceptMediaTypes: string | null;
  } | null;
}

export interface LtiToolKey {
  /** base64로 인코딩한 PEM 개인키 원문. 로그·문서·테스트에 넣지 않는다. */
  readonly privateKeyPem: string;
  readonly keyId: string;
}

type FetchImpl = typeof fetch;
const FETCH_TIMEOUT_MS = 10_000;
const ID_TOKEN_MAX_LENGTH = 16_384;
const LTI_VERSION = "1.3.0";
const LTI_MESSAGE_TYPE_CLAIM = "https://purl.imsglobal.org/spec/lti/claim/message_type";
const LTI_VERSION_CLAIM = "https://purl.imsglobal.org/spec/lti/claim/version";
const LTI_DEPLOYMENT_ID_CLAIM = "https://purl.imsglobal.org/spec/lti/claim/deployment_id";
const LTI_TARGET_LINK_URI_CLAIM = "https://purl.imsglobal.org/spec/lti/claim/target_link_uri";
const LTI_CONTEXT_CLAIM = "https://purl.imsglobal.org/spec/lti/claim/context";
const LTI_RESOURCE_LINK_CLAIM = "https://purl.imsglobal.org/spec/lti/claim/resource_link";
const LTI_ROLES_CLAIM = "https://purl.imsglobal.org/spec/lti/claim/roles";
const LTI_CUSTOM_CLAIM = "https://purl.imsglobal.org/spec/lti/claim/custom";
const LTI_AGS_ENDPOINT_CLAIM = "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint";
const LTI_DEEP_LINKING_SETTINGS_CLAIM =
  "https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings";
const LTI_DEEP_LINKING_RESPONSE_TYPE = "LtiDeepLinkingResponse";

interface Jwk {
  readonly kid?: string;
  readonly kty?: string;
  readonly alg?: string;
  readonly use?: string;
  readonly n?: string;
  readonly e?: string;
}

const jwksCache = new Map<string, { expiresAt: number; keys: Jwk[] }>();

function isHttpsUrl(value: unknown): value is string {
  return isPublicHttpsUrl(value);
}

function publicHttpsClaim(record: Record<string, unknown>, key: string): string | null {
  const value = stringClaim(record, key);
  return value && isPublicHttpsUrl(value) ? value : null;
}

function decodeJwtObject(value: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new EducationLtiLaunchError("invalid_id_token", "LTI 토큰 형식이 올바르지 않아요.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new EducationLtiLaunchError("invalid_id_token", "LTI 토큰 형식이 올바르지 않아요.");
  }
  return parsed as Record<string, unknown>;
}

function normalizedEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > 320) return null;
  const at = email.indexOf("@");
  if (at < 1 || at !== email.lastIndexOf("@")) return null;
  return email;
}

function stringClaim(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function stringArrayClaim(payload: Record<string, unknown>, key: string): readonly string[] {
  const value = payload[key];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
}

async function fetchPlatformJwks(
  keySetUrl: string,
  fetchImpl: FetchImpl,
  now = Date.now(),
): Promise<Jwk[]> {
  const cached = jwksCache.get(keySetUrl);
  if (cached && cached.expiresAt > now) return cached.keys;
  let response: Response;
  try {
    response = await fetchImpl(keySetUrl, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new EducationLtiLaunchError("provider_unreachable", "LMS 플랫폼에 연결하지 못했어요.");
  }
  if (!response.ok) {
    throw new EducationLtiLaunchError("provider_error", "LMS 플랫폼이 요청을 거절했어요.");
  }
  let document: Record<string, unknown>;
  try {
    document = (await readBoundedResponseJson(response, 256 * 1024)) as Record<string, unknown>;
  } catch {
    throw new EducationLtiLaunchError("provider_error", "LMS 플랫폼의 응답을 읽지 못했어요.");
  }
  const keys = document.keys;
  if (!Array.isArray(keys)) {
    throw new EducationLtiLaunchError("invalid_jwks", "LMS 플랫폼의 서명 키를 읽지 못했어요.");
  }
  const parsed = (keys.filter((key): key is Jwk => Boolean(key) && typeof key === "object") as Jwk[]).slice(0, 32);
  if (jwksCache.size >= 100 && !jwksCache.has(keySetUrl)) {
    const oldest = jwksCache.keys().next().value;
    if (oldest !== undefined) jwksCache.delete(oldest);
  }
  jwksCache.set(keySetUrl, { expiresAt: now + 60 * 60_000, keys: parsed });
  return parsed;
}

/**
 * 플랫폼 id_token을 검증하고 LTI 런치 클레임을 돌려준다.
 * RS256 서명(플랫폼 JWKS)·iss·aud·exp·iat·nonce·deployment_id·
 * message_type·version을 모두 확인한다.
 */
export async function verifyLtiIdToken(
  idToken: string,
  options: {
    readonly issuer: string;
    readonly audience: string;
    readonly deploymentId: string;
    readonly nonce: string;
    readonly keySetUrl: string;
    readonly fetchImpl?: FetchImpl;
    readonly now?: number;
  },
): Promise<LtiLaunchClaims> {
  const { issuer, audience, deploymentId, nonce, keySetUrl, fetchImpl = fetch, now = Date.now() } = options;
  if (!isHttpsUrl(issuer) || !isHttpsUrl(keySetUrl)) {
    throw new EducationLtiLaunchError("invalid_platform", "LMS 플랫폼 주소가 올바르지 않아요.");
  }
  const token = typeof idToken === "string" ? idToken.trim() : "";
  if (!token || token.length > ID_TOKEN_MAX_LENGTH) {
    throw new EducationLtiLaunchError("invalid_id_token", "LTI 토큰 형식이 올바르지 않아요.");
  }
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new EducationLtiLaunchError("invalid_id_token", "LTI 토큰 형식이 올바르지 않아요.");
  }
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeJwtObject(headerPart);
  const payload = decodeJwtObject(payloadPart);
  if (header.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length === 0) {
    throw new EducationLtiLaunchError("unsupported_id_token", "지원하지 않는 LTI 토큰 서명이에요.");
  }
  const keys = await fetchPlatformJwks(keySetUrl, fetchImpl, now);
  const jwk = keys.find(
    (candidate) =>
      candidate.kid === header.kid
      && candidate.kty === "RSA"
      && (candidate.alg === undefined || candidate.alg === "RS256")
      && (candidate.use === undefined || candidate.use === "sig")
      && typeof candidate.n === "string"
      && typeof candidate.e === "string",
  );
  if (!jwk) {
    throw new EducationLtiLaunchError("unknown_signing_key", "LTI 토큰 서명 키를 찾지 못했어요.");
  }
  let publicKey;
  try {
    publicKey = createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: "jwk" });
  } catch {
    throw new EducationLtiLaunchError("unknown_signing_key", "LTI 토큰 서명 키를 읽지 못했어요.");
  }
  let signature: Buffer;
  try {
    signature = Buffer.from(signaturePart, "base64url");
  } catch {
    throw new EducationLtiLaunchError("invalid_id_token", "LTI 토큰 서명이 올바르지 않아요.");
  }
  const verified = verifySignature(
    "RSA-SHA256",
    Buffer.from(`${headerPart}.${payloadPart}`, "ascii"),
    publicKey,
    signature,
  );
  if (!verified) {
    throw new EducationLtiLaunchError("invalid_signature", "LTI 토큰 서명이 올바르지 않아요.");
  }
  const nowSeconds = Math.floor(now / 1000);
  const audienceMatches =
    payload.aud === audience || (Array.isArray(payload.aud) && payload.aud.includes(audience));
  if (payload.iss !== issuer || !audienceMatches) {
    throw new EducationLtiLaunchError("invalid_issuer_audience", "LTI 토큰 발급자나 대상이 올바르지 않아요.");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) {
    throw new EducationLtiLaunchError("expired_id_token", "LMS 인증이 만료되었어요. LMS에서 다시 열어 주세요.");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSeconds + 60) {
    throw new EducationLtiLaunchError("invalid_id_token", "LTI 토큰 발급 시간이 올바르지 않아요.");
  }
  const tokenNonce = payload.nonce;
  if (typeof tokenNonce !== "string" || tokenNonce.length === 0) {
    throw new EducationLtiLaunchError("invalid_nonce", "LTI 토큰 검증 값이 올바르지 않아요.");
  }
  const expectedNonce = Buffer.from(nonce, "utf8");
  const actualNonce = Buffer.from(tokenNonce, "utf8");
  if (expectedNonce.length !== actualNonce.length || !timingSafeEqual(expectedNonce, actualNonce)) {
    throw new EducationLtiLaunchError("invalid_nonce", "LTI 토큰 검증 값이 올바르지 않아요.");
  }
  if (payload[LTI_DEPLOYMENT_ID_CLAIM] !== deploymentId) {
    throw new EducationLtiLaunchError("invalid_deployment", "등록되지 않은 LMS 배포예요.");
  }
  if (payload[LTI_VERSION_CLAIM] !== LTI_VERSION) {
    throw new EducationLtiLaunchError("unsupported_version", "지원하지 않는 LTI 버전이에요.");
  }
  const messageType = payload[LTI_MESSAGE_TYPE_CLAIM];
  if (messageType !== "LtiResourceLinkRequest" && messageType !== "LtiDeepLinkingRequest") {
    throw new EducationLtiLaunchError("unsupported_message_type", "지원하지 않는 LTI 메시지예요.");
  }
  const sub = stringClaim(payload, "sub");
  if (!sub) {
    throw new EducationLtiLaunchError("invalid_id_token", "LTI 토큰에 사용자 정보가 없어요.");
  }
  // LTI 런치는 이메일이 없을 수 있지만, ToonStudio 계정 연결과 반 구성원
  // 식별에는 이메일이 필요하다. 이메일이 없는 런치는 거절한다(제한 사항).
  const email = normalizedEmail(payload.email);
  if (!email) {
    throw new EducationLtiLaunchError("email_required", "LMS에서 이메일이 없는 계정은 열 수 없어요.");
  }
  const name = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : null;
  const picture = typeof payload.picture === "string" && isHttpsUrl(payload.picture) ? payload.picture : null;
  const contextRaw = payload[LTI_CONTEXT_CLAIM];
  const context =
    contextRaw && typeof contextRaw === "object" && !Array.isArray(contextRaw)
      ? {
          id: typeof (contextRaw as Record<string, unknown>).id === "string"
            ? String((contextRaw as Record<string, unknown>).id)
            : "",
          title:
            typeof (contextRaw as Record<string, unknown>).title === "string"
              ? String((contextRaw as Record<string, unknown>).title)
              : null,
        }
      : null;
  const contextValue = context && context.id ? context : null;
  const resourceLinkRaw = payload[LTI_RESOURCE_LINK_CLAIM];
  const resourceLink =
    resourceLinkRaw && typeof resourceLinkRaw === "object" && !Array.isArray(resourceLinkRaw)
      ? {
          id: typeof (resourceLinkRaw as Record<string, unknown>).id === "string"
            ? String((resourceLinkRaw as Record<string, unknown>).id)
            : "",
          title:
            typeof (resourceLinkRaw as Record<string, unknown>).title === "string"
              ? String((resourceLinkRaw as Record<string, unknown>).title)
              : null,
        }
      : null;
  const resourceLinkValue = resourceLink && resourceLink.id ? resourceLink : null;
  const customRaw = payload[LTI_CUSTOM_CLAIM];
  const custom: Record<string, string> = {};
  if (customRaw && typeof customRaw === "object" && !Array.isArray(customRaw)) {
    for (const [key, value] of Object.entries(customRaw as Record<string, unknown>)) {
      if (typeof value === "string") custom[key] = value;
    }
  }
  const agsRaw = payload[LTI_AGS_ENDPOINT_CLAIM];
  const ags =
    agsRaw && typeof agsRaw === "object" && !Array.isArray(agsRaw)
      ? {
          scope: stringArrayClaim(agsRaw as Record<string, unknown>, "scope"),
          // lineitem 주소는 나중에 Bearer 토큰을 붙여 서버가 호출하므로,
          // 공개 https가 아니면 버려 내부 주소 호출(SSRF)을 막는다.
          lineitems: publicHttpsClaim(agsRaw as Record<string, unknown>, "lineitems"),
          lineitem: publicHttpsClaim(agsRaw as Record<string, unknown>, "lineitem"),
        }
      : null;
  const deepLinkingRaw = payload[LTI_DEEP_LINKING_SETTINGS_CLAIM];
  let deepLinkingSettings: LtiLaunchClaims["deepLinkingSettings"] = null;
  if (deepLinkingRaw && typeof deepLinkingRaw === "object" && !Array.isArray(deepLinkingRaw)) {
    const settings = deepLinkingRaw as Record<string, unknown>;
    const deepLinkReturnUrl = stringClaim(settings, "deep_link_return_url");
    if (!deepLinkReturnUrl || !isHttpsUrl(deepLinkReturnUrl)) {
      throw new EducationLtiLaunchError("invalid_deep_linking", "딥 링킹 반환 주소가 올바르지 않아요.");
    }
    deepLinkingSettings = {
      deepLinkReturnUrl,
      data: stringClaim(settings, "data"),
      acceptTypes: stringArrayClaim(settings, "accept_types"),
      acceptMultiple: settings.accept_multiple === true,
      acceptMediaTypes: stringClaim(settings, "accept_media_types"),
    };
  }
  if (messageType === "LtiDeepLinkingRequest" && !deepLinkingSettings) {
    throw new EducationLtiLaunchError("invalid_deep_linking", "딥 링킹 설정이 없는 요청이에요.");
  }
  return {
    sub,
    email,
    name,
    picture,
    deploymentId,
    messageType,
    version: LTI_VERSION,
    targetLinkUri: stringClaim(payload, LTI_TARGET_LINK_URI_CLAIM),
    context: contextValue,
    resourceLink: resourceLinkValue,
    roles: stringArrayClaim(payload, LTI_ROLES_CLAIM),
    custom,
    ags,
    deepLinkingSettings,
  };
}

/**
 * 도구 개인키를 환경에서 읽는다. 없으면 null — 런치 검증은 도구 키 없이도
 * 되지만 딥 링킹 응답 서명과 AGS는 키가 필요하다.
 * LTI_TOOL_PRIVATE_KEY는 base64로 인코딩한 PEM 개인키다.
 */
export function loadLtiToolKey(env: NodeJS.ProcessEnv = process.env): LtiToolKey | null {
  const raw = env.LTI_TOOL_PRIVATE_KEY?.trim();
  if (!raw) return null;
  let privateKeyPem: string;
  try {
    privateKeyPem = Buffer.from(raw, "base64").toString("utf8");
  } catch {
    throw new EducationLtiLaunchError("tool_key_invalid", "LTI 도구 키 형식이 올바르지 않아요.");
  }
  if (!privateKeyPem.includes("PRIVATE KEY")) {
    throw new EducationLtiLaunchError("tool_key_invalid", "LTI 도구 키 형식이 올바르지 않아요.");
  }
  try {
    createPrivateKey(privateKeyPem);
  } catch {
    throw new EducationLtiLaunchError("tool_key_invalid", "LTI 도구 키를 읽지 못했어요.");
  }
  const keyId = env.LTI_TOOL_KEY_ID?.trim() || "lti-tool-1";
  return { privateKeyPem, keyId };
}

/** 도구 키로 JWT(RS256)에 서명한다. 딥 링킹 응답·AGS 클라이언트 단언에 쓴다. */
export function signLtiToolJwt(
  key: LtiToolKey,
  payload: Record<string, unknown>,
  now = Date.now(),
): string {
  const nowSeconds = Math.floor(now / 1000);
  const fullPayload: Record<string, unknown> = {
    ...payload,
    iat: payload.iat ?? nowSeconds,
    exp: payload.exp ?? nowSeconds + 300,
  };
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: key.keyId })).toString("base64url");
  const body = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const signingInput = `${header}.${body}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput, "ascii");
  const signature = signer.sign(createPrivateKey(key.privateKeyPem)).toString("base64url");
  return `${signingInput}.${signature}`;
}

/** 도구 공개키(JWK)를 JWKS 문서로 만든다. LMS에 등록하는 공개 키다. */
export function buildLtiToolJwks(key: LtiToolKey): { readonly keys: readonly Record<string, unknown>[] } {
  const publicKey = createPublicKey(createPrivateKey(key.privateKeyPem));
  const jwk = publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  return {
    keys: [
      {
        ...jwk,
        kid: key.keyId,
        alg: "RS256",
        use: "sig",
      },
    ],
  };
}

/** LTI 로그인 개시 URL을 만든다. 플랫폼 인증 엔드포인트로 보내는 값이다. */
export function buildLtiLoginUrl(
  authLoginUrl: string,
  input: {
    readonly clientId: string;
    readonly redirectUri: string;
    readonly state: string;
    readonly nonce: string;
    readonly loginHint: string | null;
  },
): string {
  const url = new URL(authLoginUrl);
  url.searchParams.set("response_type", "id_token");
  url.searchParams.set("response_mode", "form_post");
  url.searchParams.set("scope", "openid");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("nonce", input.nonce);
  url.searchParams.set("prompt", "none");
  if (input.loginHint) url.searchParams.set("login_hint", input.loginHint);
  return url.toString();
}

/** AGS 접근 토큰을 받는다. 도구 키로 서명한 클라이언트 단언(JWT)을 쓴다. */
export async function requestAgsAccessToken(
  input: {
    readonly tokenEndpoint: string;
    readonly clientId: string;
    readonly toolKey: LtiToolKey;
    readonly scope: string;
    readonly fetchImpl?: FetchImpl;
    readonly now?: number;
  },
): Promise<string> {
  const { tokenEndpoint, clientId, toolKey, scope, fetchImpl = fetch, now = Date.now() } = input;
  if (!isHttpsUrl(tokenEndpoint)) {
    throw new EducationLtiLaunchError("invalid_platform", "LMS 토큰 주소가 올바르지 않아요.");
  }
  const assertion = signLtiToolJwt(
    toolKey,
    {
      iss: clientId,
      sub: clientId,
      aud: tokenEndpoint,
      jti: randomUUID(),
    },
    now,
  );
  const params = new URLSearchParams({
    grant_type: "client_credentials",
    client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
    client_assertion: assertion,
    scope,
  });
  let response: Response;
  try {
    response = await fetchImpl(tokenEndpoint, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: params,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new EducationLtiLaunchError("provider_unreachable", "LMS 플랫폼에 연결하지 못했어요.");
  }
  if (!response.ok) {
    throw new EducationLtiLaunchError("ags_token_failed", "LMS 성적 전송 권한을 받지 못했어요.");
  }
  let payload: Record<string, unknown>;
  try {
    payload = (await readBoundedResponseJson(response, 256 * 1024)) as Record<string, unknown>;
  } catch {
    throw new EducationLtiLaunchError("ags_token_failed", "LMS 플랫폼의 응답을 읽지 못했어요.");
  }
  if (typeof payload.access_token !== "string" || payload.access_token.length === 0) {
    throw new EducationLtiLaunchError("ags_token_failed", "LMS 플랫폼이 성적 전송 권한을 주지 않았어요.");
  }
  return payload.access_token;
}

/** AGS lineitem의 scoreMaximum을 읽는다. 못 읽으면 null이다. */
export async function getAgsLineitemScoreMaximum(
  input: {
    readonly lineitemUrl: string;
    readonly accessToken: string;
    readonly fetchImpl?: FetchImpl;
  },
): Promise<number | null> {
  const { lineitemUrl, accessToken, fetchImpl = fetch } = input;
  if (!isPublicHttpsUrl(lineitemUrl)) return null;
  let response: Response;
  try {
    response = await fetchImpl(lineitemUrl, {
      redirect: "error",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.ims.lis.v2.lineitem+json",
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  try {
    const payload = (await readBoundedResponseJson(response, 256 * 1024)) as Record<string, unknown>;
    const scoreMaximum = payload.scoreMaximum;
    return typeof scoreMaximum === "number" && Number.isFinite(scoreMaximum) && scoreMaximum > 0
      ? scoreMaximum
      : null;
  } catch {
    return null;
  }
}

/** AGS 점수를 LMS lineitem에 보낸다. */
export async function postAgsScore(
  input: {
    readonly lineitemUrl: string;
    readonly accessToken: string;
    readonly userId: string;
    readonly scoreGiven: number;
    readonly scoreMaximum: number;
    readonly comment?: string;
    readonly fetchImpl?: FetchImpl;
    readonly now?: number;
  },
): Promise<void> {
  const { lineitemUrl, accessToken, userId, scoreGiven, scoreMaximum, comment, fetchImpl = fetch, now = Date.now() } = input;
  const body: Record<string, unknown> = {
    userId,
    scoreGiven,
    scoreMaximum,
    activityProgress: "Completed",
    gradingProgress: "FullyGraded",
    timestamp: new Date(now).toISOString(),
  };
  if (comment) body.comment = comment;
  if (!isPublicHttpsUrl(lineitemUrl)) {
    throw new EducationLtiLaunchError("ags_post_failed", "LMS 성적 주소가 올바르지 않아요.");
  }
  let response: Response;
  try {
    response = await fetchImpl(lineitemUrl, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/vnd.ims.lis.v2.score+json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new EducationLtiLaunchError("ags_post_failed", "LMS에 점수를 보내지 못했어요.");
  }
  if (!response.ok) {
    throw new EducationLtiLaunchError("ags_post_failed", "LMS가 점수를 거절했어요.");
  }
}

/** 딥 링킹 응답 JWT의 payload를 만든다. 서명은 signLtiToolJwt로 한다. */
export function buildDeepLinkingResponsePayload(
  input: {
    readonly issuer: string;
    readonly audience: string;
    readonly deploymentId: string;
    readonly data: string | null;
    readonly contentItems: readonly { readonly type: "ltiResourceLink"; readonly title: string; readonly url: string }[];
    readonly now?: number;
  },
): Record<string, unknown> {
  const nowSeconds = Math.floor((input.now ?? Date.now()) / 1000);
  return {
    iss: input.issuer,
    aud: input.audience,
    iat: nowSeconds,
    exp: nowSeconds + 300,
    nonce: randomUUID(),
    [LTI_VERSION_CLAIM]: LTI_VERSION,
    [LTI_MESSAGE_TYPE_CLAIM]: LTI_DEEP_LINKING_RESPONSE_TYPE,
    [LTI_DEPLOYMENT_ID_CLAIM]: input.deploymentId,
    ...(input.data ? { "https://purl.imsglobal.org/spec/lti-dl/claim/data": input.data } : {}),
    "https://purl.imsglobal.org/spec/lti-dl/claim/content_items": input.contentItems.map((item) => ({
      type: "ltiResourceLink",
      title: item.title,
      url: item.url,
    })),
  };
}
