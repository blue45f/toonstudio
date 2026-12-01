import { createZodDto } from "nestjs-zod";
import { z } from "zod";

const identity = z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);
const domain = z.string().trim().min(1).max(253);
const issuer = z.string().trim().min(1).max(320);
const providerInput = {
  displayName: z.string().trim().min(1).max(80),
  issuer,
  clientId: z.string().trim().min(1).max(320),
  clientSecret: z.string().min(1).max(500),
  allowedDomains: z.array(domain).min(1).max(10),
  autoProvision: z.boolean(),
  requireSso: z.boolean(),
  enabled: z.boolean(),
};
export const OrganizationSsoCreateSchema = z.object({ ...providerInput }).strict();
export const OrganizationSsoUpdateSchema = z.object({
  displayName: providerInput.displayName,
  /** 비우면 기존 client_id를 유지한다. */
  clientId: z.string().trim().min(1).max(320).optional(),
  /** 비우면 기존 시크릿을 유지한다. */
  clientSecret: z.string().min(1).max(500).optional(),
  allowedDomains: providerInput.allowedDomains,
  autoProvision: providerInput.autoProvision,
  requireSso: providerInput.requireSso,
  enabled: providerInput.enabled,
}).strict();
export const OrganizationSsoParamsSchema = z.object({ organizationId: identity, providerId: identity }).strict();
export const OrganizationSsoOrganizationParamsSchema = z.object({ organizationId: identity }).strict();
export const OrganizationSsoDiscoverSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
}).strict();
export const OrganizationSsoRevokeMemberSchema = z.object({ userId: identity }).strict();
export class CreateOrganizationSsoProviderDto extends createZodDto(OrganizationSsoCreateSchema) {}
export class UpdateOrganizationSsoProviderDto extends createZodDto(OrganizationSsoUpdateSchema) {}
export class OrganizationSsoParamsDto extends createZodDto(OrganizationSsoParamsSchema) {}
export class OrganizationSsoOrganizationParamsDto extends createZodDto(OrganizationSsoOrganizationParamsSchema) {}
export class DiscoverOrganizationSsoDto extends createZodDto(OrganizationSsoDiscoverSchema) {}
export class RevokeOrganizationSsoMemberDto extends createZodDto(OrganizationSsoRevokeMemberSchema) {}
export type CreateOrganizationSsoProviderInput = z.infer<typeof OrganizationSsoCreateSchema>;
export type UpdateOrganizationSsoProviderInput = z.infer<typeof OrganizationSsoUpdateSchema>;
