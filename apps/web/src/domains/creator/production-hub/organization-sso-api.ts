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
    displayName: string; issuer: string; clientId: string; clientSecret: string;
    allowedDomains: readonly string[]; autoProvision: boolean; requireSso: boolean; enabled: boolean;
  },
): Promise<OrganizationSsoProviderSummary> {
  return api.post(`${root(organizationId)}/providers`, input);
}
export function updateSsoProvider(
  organizationId: string,
  providerId: string,
  input: {
    displayName: string; clientId?: string; clientSecret?: string;
    allowedDomains: readonly string[]; autoProvision: boolean; requireSso: boolean; enabled: boolean;
  },
): Promise<OrganizationSsoProviderSummary> {
  return api.patch(`${root(organizationId)}/providers/${encodeURIComponent(providerId)}`, input);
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
