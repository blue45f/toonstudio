import { ConflictException } from "@nestjs/common";
import {
  maskSsoClientId, normalizeSamlSignatureAlgorithm, ssoIssuerHost,
  type OrganizationSsoProviderKind, type OrganizationSsoProviderSummary, type SamlSignatureAlgorithm,
} from "@toonstudio/contracts/organization-sso";
import { encryptSpSigningPrivateKey } from "./organization-sso-crypto";
import {
  normalizeSamlCertificatePem, normalizeSpSigningPrivateKeyPem, samlCertificateFingerprint,
  verifySpSigningKeyPair, type SamlProviderConfig,
} from "./organization-sso-saml";

/** organization_sso_provider 테이블 행. */
export interface SsoProviderRow {
  id: string; organization_id: string; kind: string; display_name: string; issuer: string; client_id: string | null;
  client_secret_ciphertext: string | null; saml_sso_url: string | null; saml_certificate: string | null;
  saml_sign_authn_request: boolean; saml_signature_algorithm: string;
  saml_signing_private_key_ciphertext: string | null; saml_signing_certificate: string | null;
  allowed_domains: string[]; auto_provision: boolean;
  require_sso: boolean; enabled: boolean; created_at: Date; updated_at: Date;
}

/** SSO 계정에 연결된 구성원 조회 행. */
export interface SsoMemberLinkRow { user_id: string; display_name: string; email: string | null }

/** SP 서명 설정의 저장 형태(개인키는 암호문). */
export interface SamlSigningState {
  signAuthnRequest: boolean; signatureAlgorithm: SamlSignatureAlgorithm;
  signingPrivateKeyCiphertext: string | null; signingCertificate: string | null;
}

const AVATAR_COLORS = ["#ff5a36", "#9b7bff", "#5a8cff", "#22b8a6", "#ff6b9d", "#f4a52a"];

/** 시드 문자열에서 고정된 아바타 색을 고른다. */
export function avatarFor(seed: string): string {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

/** DB의 kind 값을 계약 타입으로 좁힌다. 알 수 없는 값은 oidc로 본다. */
export function providerKindOf(row: Pick<SsoProviderRow, "kind">): OrganizationSsoProviderKind {
  return row.kind === "saml" ? "saml" : "oidc";
}

/** 제공자 행과 연결 구성원 수로 관리 화면용 요약을 만든다. 시크릿은 담지 않는다. */
export function toProviderSummary(row: SsoProviderRow, linkedMemberCount: number): OrganizationSsoProviderSummary {
  return {
    id: row.id,
    organizationId: row.organization_id,
    kind: providerKindOf(row),
    displayName: row.display_name,
    issuer: row.issuer,
    issuerHost: ssoIssuerHost(row.issuer),
    clientIdMasked: row.client_id ? maskSsoClientId(row.client_id) : null,
    samlSsoUrl: row.saml_sso_url,
    samlCertificateFingerprint: row.saml_certificate ? samlCertificateFingerprint(row.saml_certificate) : null,
    samlSignAuthnRequest: row.saml_sign_authn_request ?? false,
    samlSignatureAlgorithm: row.saml_sign_authn_request
      ? normalizeSamlSignatureAlgorithm(row.saml_signature_algorithm)
      : null,
    samlSigningCertificateFingerprint: row.saml_signing_certificate
      ? samlCertificateFingerprint(row.saml_signing_certificate)
      : null,
    allowedDomains: [...row.allowed_domains],
    autoProvision: row.auto_provision,
    requireSso: row.require_sso,
    enabled: row.enabled,
    linkedMemberCount,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** 구성원 연결 조회 행을 응답 형태로 바꾼다. */
export function toMemberLink(member: SsoMemberLinkRow): { userId: string; displayName: string; email: string | null } {
  return { userId: member.user_id, displayName: member.display_name, email: member.email };
}

/** 제공자 행에서 node-saml 클라이언트 설정을 만든다. 서명 개인키는 복호화한 원문을 넘긴다. */
export function toSamlProviderConfig(
  row: SsoProviderRow & { saml_sso_url: string; saml_certificate: string },
  signingPrivateKey: string | undefined,
): SamlProviderConfig {
  return {
    id: row.id, issuer: row.issuer, samlSsoUrl: row.saml_sso_url, samlCertificate: row.saml_certificate,
    signAuthnRequest: row.saml_sign_authn_request,
    signatureAlgorithm: normalizeSamlSignatureAlgorithm(row.saml_signature_algorithm),
    signingPrivateKey,
    signingCertificate: row.saml_signing_certificate ?? undefined,
  };
}

/**
 * SP 서명 입력 검증. 개인키·인증서는 함께 입력해야 하고, 함께 있으면
 * 짝이 맞아야 한다. 서명을 켜려면 둘 다 필요하다. 개인키는 암호화해
 * 저장한다. 키·인증서 교체는 함께만 가능해 한쪽만 바꾸는 실수를 막는다.
 * 서명을 꺼도 키·인증서는 저장해 두어 나중에 켤 때 다시 붙여넣지 않게 한다.
 * 암호화 키는 새 개인키를 저장할 때만 필요해 `requireEncryptionKey`로 늦게 읽는다.
 */
export function resolveSamlSigning(
  input: {
    samlSignAuthnRequest?: boolean; samlSignatureAlgorithm?: SamlSignatureAlgorithm;
    samlSigningPrivateKey?: string; samlSigningCertificate?: string;
  },
  existing: (Omit<SamlSigningState, "signatureAlgorithm"> & { signatureAlgorithm: string }) | null,
  requireEncryptionKey: () => Buffer,
): SamlSigningState {
  const keyProvided = Boolean(input.samlSigningPrivateKey);
  const certProvided = Boolean(input.samlSigningCertificate);
  if (keyProvided !== certProvided) {
    throw new ConflictException("SP 서명 개인키와 인증서는 함께 입력해 주세요.");
  }
  const signAuthnRequest = input.samlSignAuthnRequest ?? existing?.signAuthnRequest ?? false;
  const signatureAlgorithm = normalizeSamlSignatureAlgorithm(input.samlSignatureAlgorithm ?? existing?.signatureAlgorithm);
  let signingPrivateKeyCiphertext = existing?.signingPrivateKeyCiphertext ?? null;
  let signingCertificate = existing?.signingCertificate ?? null;
  if (keyProvided && certProvided) {
    const privateKey = normalizeSpSigningPrivateKeyPem(input.samlSigningPrivateKey);
    const certificate = normalizeSamlCertificatePem(input.samlSigningCertificate);
    if (!privateKey || !certificate || !verifySpSigningKeyPair(privateKey, certificate)) {
      throw new ConflictException("SP 서명 개인키와 인증서가 올바르지 않거나 같은 키 쌍이 아니에요.");
    }
    signingPrivateKeyCiphertext = encryptSpSigningPrivateKey(privateKey, requireEncryptionKey());
    signingCertificate = certificate;
  }
  if (signAuthnRequest && (!signingPrivateKeyCiphertext || !signingCertificate)) {
    throw new ConflictException("서명을 켜려면 SP 서명 개인키와 인증서가 필요해요.");
  }
  return { signAuthnRequest, signatureAlgorithm, signingPrivateKeyCiphertext, signingCertificate };
}
