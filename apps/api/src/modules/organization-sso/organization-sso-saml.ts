import {
  isUpstashRestConfigured,
  upstashDel,
  upstashGet,
  upstashGetDel,
  upstashSetEx,
  upstashSetNxPx,
} from "../../server/upstash-rest-cache";
import { createPrivateKey, createPublicKey, X509Certificate } from "node:crypto";
import { SAML, ValidateInResponseTo, type CacheProvider, type Profile } from "@node-saml/node-saml";
import {
  normalizeSamlCertificate,
  normalizeSamlEntityId,
  normalizeSamlPrivateKey,
  normalizeSamlSignatureAlgorithm,
  normalizeSamlSsoUrl,
  type SamlSignatureAlgorithm,
} from "@toonstudio/contracts/organization-sso";
import { XMLParser } from "fast-xml-parser";

/**
 * 조직 SSO용 SAML 2.0 클라이언트(순수 함수 + node-saml).
 * XML 서명 검증·Assertion 파싱은 직접 만들지 않고 @node-saml/node-saml
 * 5.2.0에 맡긴다. 이 모듈은 클라이언트 생성·메타데이터 파싱·프로필 매핑만
 * 담당한다. Okta·OneLogin·ADFS 같은 기업 IdP에서 SP-initiated 로그인을 쓴다.
 *
 * 보안 결정:
 * - wantAssertionsSigned=true(필수), wantAuthnResponseSigned=false.
 *   Response 전체 서명은 IdP마다 선택 사항이라 Assertion 서명만 강제한다.
 * - validateInResponseTo="always" + rejectReplayedAssertions=true.
 *   요청 ID는 제공자별 공유 캐시에서 검증·소모한다.
 * - IdP 인증서는 X.509 PEM만 받고, 지문은 서버에서 계산해 보여 준다.
 * - SP AuthnRequest 서명은 기본적으로 끈다. 서명을 요구하는 IdP에서만
 *   관리자가 켠다(개인키는 암호화 저장, 서명 인증서는 SP 메타데이터에
 *   노출). 켜지 않은 제공자는 기존 미서명 동작을 그대로 유지한다.
 */

export class OrganizationSsoSamlError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "OrganizationSsoSamlError";
    this.code = code;
  }
}

export interface SamlProviderConfig {
  readonly id: string;
  /** IdP 엔티티 ID. SAML 응답의 Issuer와 정확히 일치해야 한다. */
  readonly issuer: string;
  /** IdP SSO 엔드포인트(AuthnRequest 전송처). */
  readonly samlSsoUrl: string;
  /** IdP 서명 인증서(PEM). */
  readonly samlCertificate: string;
  /** SP AuthnRequest 서명 여부. 기본 false(미서명 유지). */
  readonly signAuthnRequest?: boolean;
  /** 서명 알고리즘. 기본 rsa-sha256. */
  readonly signatureAlgorithm?: SamlSignatureAlgorithm;
  /** SP 서명 개인키(PEM, 복호화한 원문). 서명을 켤 때만 쓴다. */
  readonly signingPrivateKey?: string;
  /** SP 서명 인증서(PEM). 서명을 켤 때만 SP 메타데이터에 노출한다. */
  readonly signingCertificate?: string;
}

export interface VerifiedSamlIdentity {
  /** IdP가 단언한 NameID. 계정 연결의 정체성으로만 쓴다. */
  readonly nameId: string;
  /** IdP가 단언한 이메일(소문자). 도메인 허용 목록 검사의 입력이다. */
  readonly email: string;
  readonly name: string | null;
}

/** SP 엔티티 ID. OIDC 콜백과 같은 OAUTH_REDIRECT_BASE_URL에서 파생한다. */
export function samlServiceProviderEntityId(baseUrl: string): string {
  return `${baseUrl}/api/auth/sso/saml`;
}

/**
 * 콜백 URL에서 SP 기준 URL을 꺼낸다. 컨트롤러가 ssoCallbackUrl(제공자 id)로
 * 만든 `${base}/api/auth/sso/<id>/callback` 형태만 받는다.
 */
export function samlBaseUrlFromCallbackUrl(callbackUrl: string): string | null {
  const match = /^(.+)\/api\/auth\/sso\/[^/]+\/callback$/u.exec(callbackUrl);
  return match ? match[1] : null;
}

const SAML_REQUEST_TTL_MS = 15 * 60 * 1000;
const SAML_CLOCK_SKEW_MS = 120_000;

/**
 * 제공자별 요청 ID 캐시. InResponseTo 검증과 재전송 거부는 이 캐시가
 * AuthnRequest 생성과 Response 검증 사이에서 공유돼야 한다.
 * 모듈 수준 Map이라 다중 인스턴스에서는 공유되지 않는다 — OIDC의
 * 로컬 전용 속도 제한과 같은 한계다. 다중 인스턴스 운영 시 공유 저장소로
 * 교체해야 한다.
 */
interface SamlCacheEntry {
  readonly value: string;
  readonly expiresAtMs: number;
}

class SamlRequestCache implements CacheProvider {
  private readonly entries = new Map<string, SamlCacheEntry>();

  constructor(private readonly providerId: string) {}

  private redisKey(key: string): string {
    return `toonstudio:saml:req:${this.providerId}:${key}`;
  }

  private prune(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.expiresAtMs <= now) this.entries.delete(key);
    }
    // 만료 전 요청이 무한히 쌓이지 않게 가장 오래된 항목부터 비운다.
    while (this.entries.size >= 1_000) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  async saveAsync(key: string, value: string): Promise<{ value: string; createdAt: number } | null> {
    const now = Date.now();
    this.prune(now);
    this.entries.set(key, { value, expiresAtMs: now + SAML_REQUEST_TTL_MS });
    if (isUpstashRestConfigured()) {
      await upstashSetEx(this.redisKey(key), value, SAML_REQUEST_TTL_MS);
    }
    return { value, createdAt: now };
  }

  async getAsync(key: string): Promise<string | null> {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAtMs > Date.now()) {
      return entry.value;
    }
    if (entry && entry.expiresAtMs <= Date.now()) {
      this.entries.delete(key);
    }
    if (isUpstashRestConfigured()) {
      const remote = await upstashGet(this.redisKey(key));
      if (remote.ok && remote.value !== null) return remote.value;
    }
    return null;
  }

  async removeAsync(key: string | null): Promise<string | null> {
    if (key === null) return null;
    const localEntry = this.entries.get(key);
    this.entries.delete(key);
    const localValue = localEntry && localEntry.expiresAtMs > Date.now() ? localEntry.value : null;
    if (isUpstashRestConfigured()) {
      const remote = await upstashGetDel(this.redisKey(key));
      if (remote.ok) return remote.value ?? localValue;
      await upstashDel(this.redisKey(key));
    }
    return localValue;
  }

  async consumeAsync(key: string): Promise<string | null> {
    return this.removeAsync(key);
  }

  async saveIfAbsentAsync(key: string, value: string, expiresAtMs: number): Promise<boolean> {
    const now = Date.now();
    this.prune(now);
    const ttlMs = Math.max(1_000, expiresAtMs - now);
    if (isUpstashRestConfigured()) {
      const remoteClaimed = await upstashSetNxPx(this.redisKey(key), value, ttlMs);
      if (remoteClaimed === false) return false;
      if (remoteClaimed === true) {
        this.entries.set(key, { value, expiresAtMs });
        return true;
      }
      // 공유 저장소가 설정된 운영에서 원격 오류(null) 시 로컬로 폴백하면
      // 인스턴스 간 assertion 재전송이 가능해진다. 거부 쪽으로 닫는다.
      return false;
    }
    const existing = this.entries.get(key);
    if (existing && existing.expiresAtMs > now) return false;
    this.entries.set(key, { value, expiresAtMs });
    return true;
  }
}

const samlRequestCaches = new Map<string, SamlRequestCache>();

function samlRequestCache(providerId: string): SamlRequestCache {
  let cache = samlRequestCaches.get(providerId);
  if (!cache) {
    cache = new SamlRequestCache(providerId);
    samlRequestCaches.set(providerId, cache);
  }
  return cache;
}

/** 테스트에서 캐시를 비울 때만 쓴다. 운영 코드에서 호출하지 않는다. */
export function clearSamlRequestCachesForTest(): void {
  samlRequestCaches.clear();
}

/**
 * 테스트에서 요청 ID를 캐시에 미리 넣어 둘 때만 쓴다. 운영 코드에서
 * 호출하지 않는다. InResponseTo가 고정된 정적 fixture로 운영 기본값
 * (validateInResponseTo "always") 경로를 검증할 때 쓴다. 값은 AuthnRequest
 * 생성 때 저장되는 발급 시각(ISO 문자열)과 같은 형태다.
 */
export async function seedSamlRequestIdForTest(providerId: string, requestId: string): Promise<void> {
  await samlRequestCache(providerId).saveAsync(requestId, new Date().toISOString());
}

/**
 * SAML IdP 인증서(PEM)를 정규화하고 X.509로 파싱한다.
 * 형태만 맞는 가짜 PEM(랜덤 base64)은 여기서 걸러진다.
 */
export function normalizeSamlCertificatePem(value: unknown): string | null {
  const pem = normalizeSamlCertificate(value);
  if (pem === null) return null;
  try {
    new X509Certificate(pem);
  } catch {
    return null;
  }
  return pem;
}

/** 인증서 지문(SHA-256, 콜론 구분 대문자 16진수). 목록 화면에서 IdP를 확인하는 용도다. */
export function samlCertificateFingerprint(pem: string): string | null {
  try {
    const cert = new X509Certificate(pem);
    return cert.fingerprint256;
  } catch {
    return null;
  }
}

/**
 * SP 서명 개인키(PEM)를 파싱한다. 형태만 맞는 가짜 PEM(랜덤 base64)은
 * 여기서 걸러진다. 암호화된 개인키는 계약 단계에서 이미 거부된다.
 */
export function normalizeSpSigningPrivateKeyPem(value: unknown): string | null {
  const pem = normalizeSamlPrivateKey(value);
  if (pem === null) return null;
  try {
    createPrivateKey(pem);
  } catch {
    return null;
  }
  return pem;
}

/** 개인키와 인증서가 같은 키 쌍인지 확인한다. 공개키 DER(SPKI)를 비교한다. */
export function verifySpSigningKeyPair(privateKeyPem: string, certificatePem: string): boolean {
  try {
    const key = createPrivateKey(privateKeyPem);
    const cert = new X509Certificate(certificatePem);
    const keyPublicDer = createPublicKey(key).export({ format: "der", type: "spki" });
    const certPublicDer = cert.publicKey.export({ format: "der", type: "spki" });
    return Buffer.from(keyPublicDer).equals(Buffer.from(certPublicDer));
  } catch {
    return false;
  }
}

/**
 * 서명 옵션을 해석한다. 서명을 끄면 null이다. 서명을 켰는데 키·인증서가
 * 없거나, 파싱이 안 되거나, 짝이 맞지 않으면 로그인 시작을 막는다(실패
 * 닫힘). node-saml의 기본 서명 알고리즘은 SHA-1이라 RSA-SHA256을 명시한다.
 */
function resolveSamlSigningOptions(provider: SamlProviderConfig): {
  privateKey: string;
  algorithm: "sha256" | "sha1";
} | null {
  if (!provider.signAuthnRequest) return null;
  const privateKey = provider.signingPrivateKey ? normalizeSpSigningPrivateKeyPem(provider.signingPrivateKey) : null;
  if (privateKey === null) {
    throw new OrganizationSsoSamlError("invalid_signing_key", "SP 서명 개인키가 올바르지 않습니다.");
  }
  const certificate = provider.signingCertificate ? normalizeSamlCertificatePem(provider.signingCertificate) : null;
  if (certificate === null) {
    throw new OrganizationSsoSamlError("invalid_signing_certificate", "SP 서명 인증서가 올바르지 않습니다.");
  }
  if (!verifySpSigningKeyPair(privateKey, certificate)) {
    throw new OrganizationSsoSamlError("signing_key_mismatch", "SP 서명 개인키와 인증서가 같은 키 쌍이 아닙니다.");
  }
  return {
    privateKey,
    algorithm: normalizeSamlSignatureAlgorithm(provider.signatureAlgorithm) === "rsa-sha1" ? "sha1" : "sha256",
  };
}

export function buildSamlClient(
  provider: SamlProviderConfig,
  baseUrl: string,
  options: { validateInResponseTo?: ValidateInResponseTo } = {},
): SAML {
  const certificate = normalizeSamlCertificatePem(provider.samlCertificate);
  if (certificate === null) {
    throw new OrganizationSsoSamlError("invalid_certificate", "SAML IdP 서명 인증서가 올바르지 않습니다.");
  }
  const entryPoint = normalizeSamlSsoUrl(provider.samlSsoUrl);
  if (entryPoint === null) {
    throw new OrganizationSsoSamlError("invalid_sso_url", "SAML IdP SSO URL이 올바르지 않습니다.");
  }
  const entityId = normalizeSamlEntityId(provider.issuer);
  if (entityId === null) {
    throw new OrganizationSsoSamlError("invalid_entity_id", "SAML IdP 엔티티 ID가 올바르지 않습니다.");
  }
  const signing = resolveSamlSigningOptions(provider);
  return new SAML({
    idpCert: certificate,
    issuer: samlServiceProviderEntityId(baseUrl),
    callbackUrl: `${baseUrl}/api/auth/sso/${provider.id}/callback`,
    entryPoint,
    identifierFormat: "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress",
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: options.validateInResponseTo ?? ValidateInResponseTo.always,
    rejectReplayedAssertions: true,
    acceptedClockSkewMs: SAML_CLOCK_SKEW_MS,
    cacheProvider: samlRequestCache(provider.id),
    ...(signing ? { privateKey: signing.privateKey, signatureAlgorithm: signing.algorithm } : {}),
  });
}

/** SP-initiated 로그인 시작 URL(AuthnRequest, HTTP-Redirect 바인딩). */
export async function buildSamlLoginUrl(client: SAML, state: string): Promise<string> {
  return client.getAuthorizeUrlAsync(state, undefined);
}

/** SAML Response(POST 바인딩, base64)를 검증하고 IdP가 단언한 정체성을 꺼낸다. */
export async function verifySamlResponse(
  client: SAML,
  samlResponse: string,
  relayState: string,
): Promise<VerifiedSamlIdentity> {
  let profile: Profile | null;
  try {
    ({ profile } = await client.validatePostResponseAsync({ SAMLResponse: samlResponse, RelayState: relayState }));
  } catch (error) {
    throw new OrganizationSsoSamlError(
      "invalid_response",
      `SAML 응답을 검증할 수 없습니다: ${error instanceof Error ? error.message : "알 수 없는 오류"}`,
    );
  }
  if (!profile) {
    throw new OrganizationSsoSamlError("invalid_response", "SAML 응답에 Assertion이 없습니다.");
  }
  const email = extractSamlEmail(profile);
  if (email === null) {
    throw new OrganizationSsoSamlError("missing_email", "SAML 응답에 이메일이 없습니다.");
  }
  const nameId = typeof profile.nameID === "string" && profile.nameID.length > 0 ? profile.nameID : email;
  return { nameId, email, name: extractSamlName(profile) };
}

function firstAttributeValue(profile: Profile, names: readonly string[]): string | null {
  const attributes = profile.attributes as Record<string, unknown> | undefined;
  if (!attributes) return null;
  for (const name of names) {
    const value = attributes[name];
    if (typeof value === "string" && value.length > 0) return value;
    if (Array.isArray(value)) {
      const first = value.find((item): item is string => typeof item === "string" && item.length > 0);
      if (first) return first;
    }
  }
  return null;
}

function extractSamlEmail(profile: Profile): string | null {
  const candidates = [
    typeof profile.email === "string" ? profile.email : null,
    firstAttributeValue(profile, ["email", "mail", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress"]),
    typeof profile.nameID === "string" ? profile.nameID : null,
  ];
  for (const candidate of candidates) {
    if (candidate && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(candidate.trim())) {
      return candidate.trim().toLowerCase();
    }
  }
  return null;
}

function extractSamlName(profile: Profile): string | null {
  const givenName = firstAttributeValue(profile, ["givenName", "given_name", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname"]);
  const surname = firstAttributeValue(profile, ["surname", "familyName", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname"]);
  const displayName = firstAttributeValue(profile, ["displayName", "name", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name"]);
  const combined = [givenName, surname].filter(Boolean).join(" ");
  return combined || displayName;
}

/** SP 메타데이터 XML. IdP에 SP를 등록할 때 관리자가 복사해 쓴다. 클라이언트 생성 때 정한 엔티티 ID·ACS URL·NameID 형식을 그대로 쓴다. 서명 인증서가 있으면 KeyDescriptor로 넣어 IdP가 SP 서명을 검증하게 한다. 개인키는 절대 나가지 않는다. node-saml은 privateKey가 있는 클라이언트에서만 서명 인증서를 넣으므로, 인증서를 노출하려면 클라이언트를 서명 옵션과 함께 만들어야 한다. */
export function buildSamlServiceProviderMetadata(client: SAML, signingCertificate?: string | null): string {
  const certificate = signingCertificate ? normalizeSamlCertificatePem(signingCertificate) : null;
  return client.generateServiceProviderMetadata(null, certificate ? [certificate] : undefined);
}

export type SamlIdpMetadataParseResult =
  | { readonly ok: true; readonly entityId: string; readonly ssoUrl: string; readonly certificate: string }
  | { readonly ok: false; readonly reason: string };

/**
 * IdP 메타데이터 XML에서 엔티티 ID·SSO URL·서명 인증서를 꺼낸다.
 * SingleSignOnService는 HTTP-POST 바인딩을 우선하고, 없으면 HTTP-Redirect를 쓴다.
 * 인증서는 KeyDescriptor use="signing"을 우선하고, 없으면 첫 인증서를 쓴다.
 */
export function parseSamlIdpMetadata(xml: string): SamlIdpMetadataParseResult {
  let parsed: Record<string, unknown>;
  try {
    parsed = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "@_",
      removeNSPrefix: true,
      parseTagValue: false,
      trimValues: true,
    }).parse(xml) as Record<string, unknown>;
  } catch {
    return { ok: false, reason: "IdP 메타데이터 XML을 파싱할 수 없습니다." };
  }
  const descriptor = parsed.EntityDescriptor as Record<string, unknown> | undefined;
  if (!descriptor || typeof descriptor !== "object") {
    return { ok: false, reason: "EntityDescriptor가 없는 IdP 메타데이터입니다." };
  }
  const entityId = normalizeSamlEntityId(descriptor["@_entityID"]);
  if (entityId === null) {
    return { ok: false, reason: "엔티티 ID(entityID)가 없습니다." };
  }
  const idpDescriptor = descriptor.IDPSSODescriptor as Record<string, unknown> | undefined;
  if (!idpDescriptor || typeof idpDescriptor !== "object") {
    return { ok: false, reason: "IDPSSODescriptor가 없는 IdP 메타데이터입니다." };
  }
  const services = toArray(idpDescriptor.SingleSignOnService) as Record<string, unknown>[];
  const service =
    services.find((entry) => entry["@_Binding"] === "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST") ??
    services.find((entry) => entry["@_Binding"] === "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect");
  const ssoUrl = normalizeSamlSsoUrl(service?.["@_Location"]);
  if (ssoUrl === null) {
    return { ok: false, reason: "SingleSignOnService Location이 없습니다." };
  }
  const keyDescriptors = toArray(idpDescriptor.KeyDescriptor) as Record<string, unknown>[];
  const signing = keyDescriptors.find((entry) => entry["@_use"] === "signing") ?? keyDescriptors[0];
  const keyInfo = signing?.KeyInfo as Record<string, unknown> | undefined;
  const x509Data = keyInfo?.X509Data as Record<string, unknown> | undefined;
  const rawCertificate = x509Data?.X509Certificate;
  const certificateText = typeof rawCertificate === "string" ? rawCertificate : null;
  if (certificateText === null) {
    return { ok: false, reason: "서명 인증서(X509Certificate)가 없습니다." };
  }
  const body = certificateText.replace(/\s+/gu, "");
  const pem = `-----BEGIN CERTIFICATE-----\n${body.match(/.{1,64}/gu)?.join("\n") ?? body}\n-----END CERTIFICATE-----`;
  const certificate = normalizeSamlCertificatePem(pem);
  if (certificate === null) {
    return { ok: false, reason: "서명 인증서가 올바른 X.509 인증서가 아닙니다." };
  }
  return { ok: true, entityId, ssoUrl, certificate };
}

function toArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null) return [];
  return [value];
}
