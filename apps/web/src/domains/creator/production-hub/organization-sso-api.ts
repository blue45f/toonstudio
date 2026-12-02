import type {
  OrganizationSsoDiscoverResult, OrganizationSsoProviderDetail, OrganizationSsoProviderSummary,
} from "@toonstudio/contracts/organization-sso";
import { api } from "@/platform/api";

const root = (organizationId: string): string =>
  `/production/organizations/${encodeURIComponent(organizationId)}/sso`;

export function listSsoProviders(organizationId: string): Promise<{ providers: readonly OrganizationSsoProviderSummary[] }> {
  return api.get(`${root(organizationId)}/providers`);
}
export function getSsoProvider(organizationId: string, providerId: string): Promise<OrganizationSsoProviderDetail> {
  return api.get(`${root(organizationId)}/providers/${encodeURIComponent(providerId)}`);
}
export function createSsoProvider(
  organizationId: string,
  input: {
    kind: "oidc" | "saml"; displayName: string; issuer: string; clientId?: string; clientSecret?: string;
    samlSsoUrl?: string; samlCertificate?: string;
    samlSignAuthnRequest?: boolean; samlSignatureAlgorithm?: "rsa-sha256" | "rsa-sha1";
    samlSigningPrivateKey?: string; samlSigningCertificate?: string;
    allowedDomains: readonly string[]; autoProvision: boolean; requireSso: boolean; enabled: boolean;
  },
): Promise<OrganizationSsoProviderSummary> {
  return api.post(`${root(organizationId)}/providers`, input);
}
export function updateSsoProvider(
  organizationId: string,
  providerId: string,
  input: {
    kind: "oidc" | "saml"; displayName: string; clientId?: string; clientSecret?: string;
    samlSsoUrl?: string; samlCertificate?: string;
    samlSignAuthnRequest?: boolean; samlSignatureAlgorithm?: "rsa-sha256" | "rsa-sha1";
    samlSigningPrivateKey?: string; samlSigningCertificate?: string;
    allowedDomains: readonly string[]; autoProvision: boolean; requireSso: boolean; enabled: boolean;
  },
): Promise<OrganizationSsoProviderSummary> {
  return api.patch(`${root(organizationId)}/providers/${encodeURIComponent(providerId)}`, input);
}
/** SAML 제공자의 SP 메타데이터 XML. IdP에 SP를 등록할 때 관리자가 복사해 쓴다. */
export function getSamlServiceProviderMetadata(
  organizationId: string,
  providerId: string,
): Promise<{ metadataXml: string }> {
  return api.get(`${root(organizationId)}/providers/${encodeURIComponent(providerId)}/saml-metadata`);
}
/** IdP 메타데이터 붙여넣기를 파싱해 등록 폼을 채운다. */
export function parseSamlIdpMetadata(
  organizationId: string,
  metadataXml: string,
): Promise<{ ok: true; entityId: string; ssoUrl: string; certificate: string } | { ok: false; reason: string }> {
  return api.post(`${root(organizationId)}/saml-metadata/parse`, { metadataXml });
}
export function deleteSsoProvider(organizationId: string, providerId: string): Promise<{ deleted: boolean }> {
  return api.delete(`${root(organizationId)}/providers/${encodeURIComponent(providerId)}`);
}
export function revokeSsoMember(organizationId: string, userId: string): Promise<{ revokedCount: number }> {
  return api.post(`${root(organizationId)}/revoke-member`, { userId });
}
/** 이메일 도메인으로 로그인할 수 있는 회사 계정 제공자를 찾는다. */
export function discoverSsoProviders(email: string): Promise<{ providers: readonly OrganizationSsoDiscoverResult[] }> {
  return api.get(`/auth/sso/discover?email=${encodeURIComponent(email)}`);
}
