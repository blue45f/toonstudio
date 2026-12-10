import { z } from "zod";

/** 투닝의 제한값이 아닌 ToonStudio 그룹 보드의 독립적인 파일 정책이다. */
export const COMMUNITY_ATTACHMENT_MAX_COUNT = 3;
export const COMMUNITY_ATTACHMENT_VIDEO_MAX_BYTES = 16 * 1024 * 1024;
export const COMMUNITY_ATTACHMENT_PDF_MAX_BYTES = 4 * 1024 * 1024;
export const COMMUNITY_ATTACHMENT_TEXT_MAX_BYTES = 1024 * 1024;
export const COMMUNITY_ATTACHMENT_CONTENT_TYPES = [
  "application/pdf", "text/plain", "text/markdown", "video/mp4", "video/webm",
] as const;
export const CommunityAttachmentContentTypeSchema = z.enum(COMMUNITY_ATTACHMENT_CONTENT_TYPES);
export type CommunityAttachmentContentType = z.infer<typeof CommunityAttachmentContentTypeSchema>;

export function communityAttachmentByteLimit(type: CommunityAttachmentContentType): number {
  if (type.startsWith("video/")) return COMMUNITY_ATTACHMENT_VIDEO_MAX_BYTES;
  return type === "application/pdf" ? COMMUNITY_ATTACHMENT_PDF_MAX_BYTES : COMMUNITY_ATTACHMENT_TEXT_MAX_BYTES;
}

export function communityAttachmentTypeForName(name: string): CommunityAttachmentContentType | null {
  const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  switch (extension) {
    case "pdf": return "application/pdf";
    case "txt": return "text/plain";
    case "md": case "markdown": return "text/markdown";
    case "mp4": return "video/mp4";
    case "webm": return "video/webm";
    default: return null;
  }
}

function containsUnsafeNameCharacter(name: string): boolean {
  return [...name].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || (code >= 127 && code <= 159) || (code >= 0x200b && code <= 0x200f)
      || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)
      || '/\\<>:"|?*'.includes(character);
  });
}
export const CommunityAttachmentFileNameSchema = z.string().min(1).max(120).refine((name) =>
  name === name.trim() && !name.startsWith(".") && name === name.normalize("NFC")
  && !containsUnsafeNameCharacter(name)
  && new TextEncoder().encode(name).byteLength <= 240,
{ message: "경로나 제어 문자가 없는 파일 이름을 사용해 주세요." });

const fileFields = {
  fileName: CommunityAttachmentFileNameSchema,
  contentType: CommunityAttachmentContentTypeSchema,
  byteLength: z.number().int().min(1).max(COMMUNITY_ATTACHMENT_VIDEO_MAX_BYTES),
};
function validateFile(value: { fileName: string; contentType: CommunityAttachmentContentType; byteLength: number }, context: z.RefinementCtx): void {
  if (communityAttachmentTypeForName(value.fileName) !== value.contentType) {
    context.addIssue({ code: "custom", path: ["fileName"], message: "파일 확장자와 형식을 확인해 주세요." });
  }
  if (value.byteLength > communityAttachmentByteLimit(value.contentType)) {
    context.addIssue({ code: "custom", path: ["byteLength"], message: "첨부 가능한 파일 크기를 초과했어요." });
  }
}

export const CommunityAttachmentFileSchema = z.object(fileFields).strict().superRefine(validateFile);
export const CreateCommunityAttachmentIntentSchema = z.object({
  ...fileFields, operationId: z.string().uuid(),
}).strict().superRefine(validateFile);
export type CreateCommunityAttachmentIntent = z.infer<typeof CreateCommunityAttachmentIntentSchema>;
export const CommunityAttachmentIntentSchema = z.object({
  attachmentId: z.string().uuid(), expiresAt: z.string().datetime(),
}).strict();
export const CommunityUploadedAttachmentSchema = z.object({
  ...fileFields, id: z.string().uuid(), expiresAt: z.string().datetime(),
}).strict().superRefine(validateFile);
export type CommunityUploadedAttachment = z.infer<typeof CommunityUploadedAttachmentSchema>;
export const CommunityAttachmentSchema = z.object({
  ...fileFields, id: z.string().uuid(),
  contentUrl: z.string().regex(/^\/api\/community\/posts\/[a-f0-9-]{36}\/attachments\/[a-f0-9-]{36}\/content$/u),
}).strict().superRefine(validateFile);
export type CommunityAttachment = z.infer<typeof CommunityAttachmentSchema>;
export const CommunityAttachmentIdsSchema = z.array(z.string().uuid()).max(COMMUNITY_ATTACHMENT_MAX_COUNT)
  .refine((ids) => new Set(ids).size === ids.length, "같은 첨부를 중복 선택할 수 없어요.");
export const CommunityUploadedAttachmentsSchema = z.array(CommunityUploadedAttachmentSchema).max(COMMUNITY_ATTACHMENT_MAX_COUNT)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length);
