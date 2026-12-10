import { z } from "zod";
import {
  COMMUNITY_ATTACHMENT_VIDEO_MAX_BYTES, CommunityAttachmentContentTypeSchema,
  communityAttachmentByteLimit, type CommunityAttachmentContentType,
} from "@toonstudio/contracts/community-attachments";

export const COMMUNITY_ATTACHMENT_STORAGE = Symbol("COMMUNITY_ATTACHMENT_STORAGE");
export const COMMUNITY_ATTACHMENT_STORAGE_VERSION = "toonstudio.community-attachment.v1";
export const COMMUNITY_ATTACHMENT_OBJECT_PURPOSE = "community-attachment";
export const COMMUNITY_ATTACHMENT_REQUEST_TIMEOUT_MS = 30_000;

export const CommunityAttachmentObjectSchema = z.object({
  id: z.string().uuid(), providerId: z.literal("cloudflare-r2"),
  purpose: z.literal(COMMUNITY_ATTACHMENT_OBJECT_PURPOSE),
  bucket: z.string().min(3).max(63).regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/u),
  objectPath: z.string().max(160), digest: z.string().regex(/^[a-f0-9]{64}$/u),
  byteLength: z.number().int().min(1).max(COMMUNITY_ATTACHMENT_VIDEO_MAX_BYTES),
  contentType: CommunityAttachmentContentTypeSchema,
}).strict().superRefine((value, context) => {
  if (value.objectPath !== `community-attachments/${value.id}/${value.digest}`
    || value.byteLength > communityAttachmentByteLimit(value.contentType)) {
    context.addIssue({ code: "custom", message: "커뮤니티 전용 객체 주소와 파일 한도가 필요해요." });
  }
});
export type CommunityAttachmentObject = z.infer<typeof CommunityAttachmentObjectSchema>;
export interface CommunityAttachmentStoragePort {
  reference(id: string, digest: string, byteLength: number, type: CommunityAttachmentContentType): CommunityAttachmentObject;
  upload(object: CommunityAttachmentObject, bytes: Uint8Array, leaseExpiresAtEpochMs: number): Promise<void>;
  read(object: CommunityAttachmentObject): Promise<Buffer>;
  delete(object: CommunityAttachmentObject): Promise<void>;
}
export class CommunityAttachmentStorageError extends Error {
  constructor(readonly code: "invalid_object" | "unavailable" | "invalid_response" | "timeout") {
    super(`community_attachment_storage:${code}`);
    this.name = "CommunityAttachmentStorageError";
  }
}
