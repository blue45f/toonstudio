import { createZodDto } from "nestjs-zod";
import { z } from "zod";

const identity = z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);
const domain = z.string().trim().min(1).max(253);
const issuer = z.string().trim().min(1).max(320);
const commonProviderInput = {
  /** OIDC·SAML 공용. 생략하면 OIDC로 취급한다. */
  kind: z.enum(["oidc", "saml"]).default("oidc"),
  displayName: z.string().trim().min(1).max(80),
  /** OIDC는 issuer URL, SAML은 IdP 엔티티 ID다. 형식 검증은 리포지토리가 한다. */
  issuer,
  /** OIDC 전용. 비우면 종류별 필수 검사가 리포지토리에서 실패한다. */
  clientId: z.string().trim().min(1).max(320).optional(),
  /** OIDC 전용. 비우면 종류별 필수 검사가 리포지토리에서 실패한다. */
  clientSecret: z.string().min(1).max(500).optional(),
  /** SAML 전용 IdP SSO 엔드포인트. 형식 검증은 리포지토리가 한다. */
  samlSsoUrl: z.string().trim().min(1).max(2048).optional(),
  /** SAML 전용 IdP 서명 인증서(PEM). 형식 검증은 리포지토리가 한다. */
  samlCertificate: z.string().trim().min(1).max(8192).optional(),
  /** SAML 전용 SP AuthnRequest 서명 여부. 기본 false(미서명 유지). */
  samlSignAuthnRequest: z.boolean().optional(),
  /** SAML 전용 서명 알고리즘. 기본 rsa-sha256. */
  samlSignatureAlgorithm: z.enum(["rsa-sha256", "rsa-sha1"]).optional(),
  /** SAML 전용 SP 서명 개인키(PEM). 서명을 켤 때만 저장한다. 형식 검증은 리포지토리가 한다. */
  samlSigningPrivateKey: z.string().min(1).max(8192).optional(),
  /** SAML 전용 SP 서명 인증서(PEM). 형식 검증은 리포지토리가 한다. */
  samlSigningCertificate: z.string().trim().min(1).max(8192).optional(),
  allowedDomains: z.array(domain).min(1).max(10),
  autoProvision: z.boolean(),
  requireSso: z.boolean(),
  enabled: z.boolean(),
};
export const OrganizationSsoCreateSchema = z.object({ ...commonProviderInput }).strict();
export const OrganizationSsoUpdateSchema = z.object({
  kind: commonProviderInput.kind,
  displayName: commonProviderInput.displayName,
  /** OIDC: 비우면 기존 client_id를 유지한다. */
  clientId: commonProviderInput.clientId,
  /** OIDC: 비우면 기존 시크릿을 유지한다. */
  clientSecret: commonProviderInput.clientSecret,
  /** SAML: 비우면 기존 SSO URL을 유지한다. */
  samlSsoUrl: commonProviderInput.samlSsoUrl,
  /** SAML: 비우면 기존 인증서를 유지한다. */
  samlCertificate: commonProviderInput.samlCertificate,
  /** SAML: 서명 여부. 비우면 기존 설정을 유지한다. */
  samlSignAuthnRequest: commonProviderInput.samlSignAuthnRequest,
  /** SAML: 서명 알고리즘. 비우면 기존 설정을 유지한다. */
  samlSignatureAlgorithm: commonProviderInput.samlSignatureAlgorithm,
  /** SAML: 비우면 기존 서명 개인키를 유지한다. */
  samlSigningPrivateKey: commonProviderInput.samlSigningPrivateKey,
  /** SAML: 비우면 기존 서명 인증서를 유지한다. */
  samlSigningCertificate: commonProviderInput.samlSigningCertificate,
  allowedDomains: commonProviderInput.allowedDomains,
  autoProvision: commonProviderInput.autoProvision,
  requireSso: commonProviderInput.requireSso,
  enabled: commonProviderInput.enabled,
}).strict();
export const OrganizationSsoParamsSchema = z.object({ organizationId: identity, providerId: identity }).strict();
export const OrganizationSsoOrganizationParamsSchema = z.object({ organizationId: identity }).strict();
export const OrganizationSsoDiscoverSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
}).strict();
export const OrganizationSsoRevokeMemberSchema = z.object({ userId: identity }).strict();
/** IdP 메타데이터 붙여넣기(관리자 패널). XML 원문을 그대로 받는다. */
export const OrganizationSsoSamlMetadataSchema = z.object({
  metadataXml: z.string().min(1).max(65536),
}).strict();
export class CreateOrganizationSsoProviderDto extends createZodDto(OrganizationSsoCreateSchema) {}
export class UpdateOrganizationSsoProviderDto extends createZodDto(OrganizationSsoUpdateSchema) {}
export class OrganizationSsoParamsDto extends createZodDto(OrganizationSsoParamsSchema) {}
export class OrganizationSsoOrganizationParamsDto extends createZodDto(OrganizationSsoOrganizationParamsSchema) {}
export class DiscoverOrganizationSsoDto extends createZodDto(OrganizationSsoDiscoverSchema) {}
export class RevokeOrganizationSsoMemberDto extends createZodDto(OrganizationSsoRevokeMemberSchema) {}
export class OrganizationSsoSamlMetadataDto extends createZodDto(OrganizationSsoSamlMetadataSchema) {}
export type CreateOrganizationSsoProviderInput = z.infer<typeof OrganizationSsoCreateSchema>;
export type UpdateOrganizationSsoProviderInput = z.infer<typeof OrganizationSsoUpdateSchema>;
export type OrganizationSsoSamlMetadataInput = z.infer<typeof OrganizationSsoSamlMetadataSchema>;
