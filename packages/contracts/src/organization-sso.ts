/**
 * 조직 SSO(사내 계정 로그인) 서버 계약의 정본.
 *
 * OIDC와 SAML 2.0을 지원한다. 구글 워크스페이스와 Entra ID는 둘 다 OIDC 제공자라
 * 같은 흐름으로 로그인하고, SAML은 Okta·OneLogin·ADFS 같은 기업 IdP에서 쓴다.
 * SAML 제공자는 client_id/client_secret 대신 IdP 메타데이터(엔티티 ID·SSO URL·
 * 서명 인증서)로 등록한다.
 *
 * 조직 SSO는 "직원만 들어오는 로그인"을 만든다. 조직 관리자가 IdP를 등록하면
 * 구성원은 사내 계정으로 로그인할 수 있고, 허용 도메인 밖 이메일은 들어오지
 * 못한다. SSO 설정 변경은 대표·운영 관리자(owner/admin)만 할 수 있다.
 * 구성원 관리(초대·역할 변경·제거·대표 이전)는 기존 조직 계약
 * (production-organization.ts)이 정본이며, SSO는 그 위에 얹힌다.
 *
 * 안전장치: requireSso가 켜진 조직에서도 대표는 비밀번호 로그인이 가능하다.
 * IdP 설정이 잘못돼 구성원이 SSO로 못 들어올 때 대표가 설정을 고칠 수 있는
 * 유일한 통로라서, 대표 면제는 잠금(lockout) 방지용으로 둔다.
 */
import {
  isOrganizationManager,
  type OrganizationRole,
} from "./production-organization";
import { isPublicHttpsUrl } from "./public-https-url";

export type OrganizationSsoProviderKind = "oidc" | "saml";

/** SAML SP AuthnRequest 서명 알고리즘. 기본값은 RSA-SHA256이다. RSA-SHA1은 서명을 요구하면서 SHA-256을 받지 않는 구형 IdP용으로만 둔다. */
export type SamlSignatureAlgorithm = "rsa-sha256" | "rsa-sha1";

export function normalizeSamlSignatureAlgorithm(input: unknown): SamlSignatureAlgorithm {
  if (input === "rsa-sha1") return "rsa-sha1";
  return "rsa-sha256";
}

/** 무료 조직 SSO 정책 v1. 한도는 서버가 강제하고, 운영 정책 확장은 별도 항목으로 분리한다. */
export const ORGANIZATION_SSO_FREE_POLICY = Object.freeze({
  version: "free-organization-sso-v1",
  providersPerOrganization: 3,
  domainsPerProvider: 10,
});
export type OrganizationSsoFreePolicy = { readonly [K in keyof typeof ORGANIZATION_SSO_FREE_POLICY]: K extends "version" ? string : number };

export interface OrganizationSsoProviderSummary {
  readonly id: string;
  readonly organizationId: string;
  readonly kind: OrganizationSsoProviderKind;
  readonly displayName: string;
  /**
   * IdP 식별자. OIDC는 issuer URL, SAML은 IdP 엔티티 ID다.
   * 끝 슬래시는 OIDC에서만 정규화해 제거한다.
   */
  readonly issuer: string;
  /** issuer의 호스트 부분만. SAML 엔티티 ID가 URN이면 원문을 그대로 둔다. */
  readonly issuerHost: string;
  /**
   * client_id는 앞 4자리만 노출하고 나머지는 가린다. client_secret은 절대 내보내지 않는다.
   * SAML 제공자는 client_id가 없어 null이다.
   */
  readonly clientIdMasked: string | null;
  /** SAML IdP SSO 엔드포인트. OIDC 제공자는 null이다. */
  readonly samlSsoUrl: string | null;
  /** SAML IdP 서명 인증서 지문(SHA-256, 콜론 구분 대문자 16진수). OIDC 제공자는 null이다. */
  readonly samlCertificateFingerprint: string | null;
  /** SP가 AuthnRequest에 서명하는지. 기본값은 false(미서명 유지)다. */
  readonly samlSignAuthnRequest: boolean;
  /** AuthnRequest 서명 알고리즘. 서명을 끄면 null이다. */
  readonly samlSignatureAlgorithm: SamlSignatureAlgorithm | null;
  /** SP 서명 인증서 지문(SHA-256). 서명을 끄거나 인증서가 없으면 null이다. 개인키는 절대 내보내지 않는다. */
  readonly samlSigningCertificateFingerprint: string | null;
  readonly allowedDomains: readonly string[];
  readonly autoProvision: boolean;
  readonly requireSso: boolean;
  readonly enabled: boolean;
  readonly linkedMemberCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OrganizationSsoMemberLink {
  readonly userId: string;
  readonly displayName: string;
  readonly email: string | null;
}

export interface OrganizationSsoProviderDetail {
  readonly provider: OrganizationSsoProviderSummary;
  readonly members: readonly OrganizationSsoMemberLink[];
}

export interface OrganizationSsoDiscoverResult {
  readonly providerId: string;
  readonly organizationId: string;
  readonly displayName: string;
  readonly issuerHost: string;
}

/** SSO 설정(제공자 등록·수정·삭제·구성원 SSO 연결 해제)을 할 수 있는 역할. */
export function canManageOrganizationSso(role: OrganizationRole): boolean {
  return isOrganizationManager(role);
}

const DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/u;

/** 도메인을 소문자·공백 제거 형태로 정규화한다. 잘못된 형태면 null이다. */
export function normalizeSsoDomain(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (!DOMAIN_PATTERN.test(normalized)) return null;
  return normalized;
}

export function normalizeSsoAllowedDomains(values: readonly unknown[]): string[] | null {
  if (values.length === 0 || values.length > ORGANIZATION_SSO_FREE_POLICY.domainsPerProvider) return null;
  const normalized: string[] = [];
  for (const value of values) {
    const domain = normalizeSsoDomain(value);
    if (!domain || normalized.includes(domain)) return null;
    normalized.push(domain);
  }
  return normalized;
}

/** 이메일에서 도메인을 뽑는다. 형식이 아니면 null이다. */
export function ssoDomainOfEmail(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at < 1 || at !== email.indexOf("@")) return null;
  return normalizeSsoDomain(email.slice(at + 1));
}

/**
 * OIDC issuer는 https URL이어야 하고, 사용자 정보·쿼리·해시가 없어야 한다.
 * Entra ID처럼 경로가 있는 issuer(`https://login.microsoftonline.com/<tenant>/v2.0`)는
 * 허용한다. 끝 슬래시는 정규화해 제거한다. 잘못된 형태면 null이다.
 */
export function normalizeSsoIssuer(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 320) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
  // 서버가 discovery·JWKS를 직접 호출하므로 사설·루프백 issuer는 받지 않는다.
  if (!isPublicHttpsUrl(trimmed)) return null;
  if (!url.hostname || url.port) return null;
  const path = url.pathname.replace(/\/+$/u, "");
  return `https://${url.hostname}${path}`;
}

export function ssoIssuerHost(issuer: string): string {
  try {
    return new URL(issuer).hostname;
  } catch {
    return issuer;
  }
}

export function maskSsoClientId(clientId: string): string {
  const visible = clientId.slice(0, 4);
  return `${visible}…`;
}

/** SSO 로그인에 쓰는 account 행의 provider 값. 조직 SSO 제공자마다 구분한다. */
export function ssoAccountProvider(providerId: string): string {
  return `sso:${providerId}`;
}

/**
 * SAML IdP 엔티티 ID. SAML 명세상 엔티티 ID는 URI지만, IdP마다 https URL·
 * http URL·URN 형태가 섞여 있어 형식은 공백 없는 1~320자 문자열로만 검증한다.
 * 서명 검증 때 IdP 응답의 Issuer와 정확히 일치하는지를 따로 확인한다.
 */
export function normalizeSamlEntityId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 320) return null;
  for (const ch of trimmed) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x20 || code === 0x7f) return null;
  }
  return trimmed;
}

/**
 * SAML IdP SSO 엔드포인트. https URL이어야 하고, 사용자 정보·해시가 없어야 한다.
 * 일부 IdP가 SSO URL에 쿼리를 붙이므로 쿼리는 허용한다.
 */
export function normalizeSamlSsoUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) return null;
  if (!url.hostname || url.port) return null;
  return trimmed;
}

const SAML_CERTIFICATE_PEM_PATTERN =
  /^-----BEGIN CERTIFICATE-----\s+([A-Za-z0-9+/=\r\n]+?)\s+-----END CERTIFICATE-----$/u;

const SAML_PRIVATE_KEY_PEM_PATTERN =
  /^-----BEGIN (?:RSA )?PRIVATE KEY-----\s+([A-Za-z0-9+/=\r\n]+?)\s+-----END (?:RSA )?PRIVATE KEY-----$/u;

/**
 * SP 서명 개인키(PEM, PKCS#8 `PRIVATE KEY` 또는 PKCS#1 `RSA PRIVATE KEY`).
 * 형태만 검사하고, 실제 파싱·인증서와의 짝 검사는 서버(API)에서 한다.
 * 암호화된 개인키(`ENCRYPTED PRIVATE KEY`)는 받지 않는다.
 */
export function normalizeSamlPrivateKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 8192) return null;
  const match = SAML_PRIVATE_KEY_PEM_PATTERN.exec(trimmed);
  if (!match) return null;
  const body = match[1].replace(/[\r\n]/gu, "");
  if (body.length === 0 || body.length % 4 !== 0 || !/^[A-Za-z0-9+/=]+$/u.test(body)) return null;
  return trimmed;
}


/**
 * SAML IdP 서명 인증서(PEM). 형태만 검사하고, 실제 X.509 파싱·지문 계산은
 * 서버(API)에서 한다. 인증서 본문이 base64가 아니면 null이다.
 */
export function normalizeSamlCertificate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 8192) return null;
  const match = SAML_CERTIFICATE_PEM_PATTERN.exec(trimmed);
  if (!match) return null;
  const body = match[1].replace(/[\r\n]/gu, "");
  if (body.length === 0 || body.length % 4 !== 0 || !/^[A-Za-z0-9+/=]+$/u.test(body)) return null;
  return trimmed;
}
