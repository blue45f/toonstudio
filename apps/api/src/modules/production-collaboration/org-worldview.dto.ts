import { createZodDto } from "nestjs-zod";
import { z } from "zod";

const identity = z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);
const mutation = { mutationId: z.string().uuid() };
const versioned = { ...mutation, expectedRevision: z.number().int().nonnegative().max(2_147_483_646) };
const permission = z.enum(["read", "edit", "approve"]);
const worldviewProfile = {
  title: z.string().trim().min(1).max(60),
  summary: z.string().trim().max(1000),
};
const characterProfile = {
  name: z.string().trim().min(1).max(60),
  roleTitle: z.string().trim().max(60),
  faction: z.string().trim().max(60),
  description: z.string().trim().max(2000),
};

export const OrgWorldviewCreateSchema = z.object({ ...mutation, ...worldviewProfile }).strict();
export const OrgWorldviewCommandSchema = z.discriminatedUnion("type", [
  z.object({ ...versioned, type: z.literal("update-worldview"), ...worldviewProfile }).strict(),
  z.object({ ...versioned, type: z.literal("add-character"), ...characterProfile }).strict(),
  z.object({ ...versioned, type: z.literal("update-character"), characterId: identity, ...characterProfile }).strict(),
  z.object({ ...versioned, type: z.literal("remove-character"), characterId: identity }).strict(),
  z.object({ ...versioned, type: z.literal("link-work"), workId: identity, permission }).strict(),
  z.object({ ...versioned, type: z.literal("unlink-work"), workId: identity }).strict(),
  z.object({ ...versioned, type: z.literal("set-work-permission"), workId: identity, permission }).strict(),
  z.object({ ...versioned, type: z.literal("approve-change"), changeId: identity }).strict(),
]);
export const OrgWorldviewParamsSchema = z.object({ organizationId: identity, worldviewId: identity }).strict();
export const OrgWorldviewListParamsSchema = z.object({ organizationId: identity }).strict();
export const OrgWorldviewWorkParamsSchema = z.object({ workId: identity }).strict();
export const OrgWorldviewChangesQuerySchema = z.object({ since: z.string().datetime({ offset: true }).optional() }).strict();

const placementScope = z.enum(["personal", "work", "team", "organization", "market"]);
const placement = z.object({
  scope: placementScope,
  workId: z.string().trim().min(1).max(160).nullable(),
  workspaceId: z.string().trim().min(1).max(160).nullable(),
  organizationId: z.string().trim().min(1).max(160).nullable(),
}).strict();
export const SharedLibraryCommandSchema = z.discriminatedUnion("type", [
  // set-scope는 같은 배치로 다시 보내도 같은 결과가 되는 멱등 연산이라 mutationId를 쓰지 않는다.
  z.object({ type: z.literal("set-scope"), itemId: identity, placement }).strict(),
  z.object({ type: z.literal("remove"), itemId: identity }).strict(),
]);
export const SharedLibraryPlacementCreateSchema = z.object({
  kind: z.enum(["asset", "brush", "template"]),
  title: z.string().trim().min(1).max(120),
  placement,
}).strict();
export const SharedLibraryListQuerySchema = z.object({
  workId: z.string().trim().min(1).max(160).optional(),
  workspaceId: z.string().trim().min(1).max(160).optional(),
  organizationId: identity.optional(),
}).strict();

export class OrgWorldviewCreateDto extends createZodDto(OrgWorldviewCreateSchema) {}
export class OrgWorldviewParamsDto extends createZodDto(OrgWorldviewParamsSchema) {}
export class OrgWorldviewListParamsDto extends createZodDto(OrgWorldviewListParamsSchema) {}
export class OrgWorldviewWorkParamsDto extends createZodDto(OrgWorldviewWorkParamsSchema) {}
export class OrgWorldviewChangesQueryDto extends createZodDto(OrgWorldviewChangesQuerySchema) {}
export class SharedLibraryListQueryDto extends createZodDto(SharedLibraryListQuerySchema) {}
export type OrgWorldviewCommand = z.infer<typeof OrgWorldviewCommandSchema>;
export type SharedLibraryCommand = z.infer<typeof SharedLibraryCommandSchema>;
export type SharedLibraryPlacementCreate = z.infer<typeof SharedLibraryPlacementCreateSchema>;
