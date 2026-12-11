import { z } from "zod";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { STUDIO_AI_IMAGE_REFERENCE_LIMITS as fields, STUDIO_AI_IMAGE_REFERENCE_ROLES } from "../ai/studio-ai-image-reference-roles";
import { inspectStudioAiReferenceImageDataUrl, prepareStudioAiRoleReferences, STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS as limits } from "../ai/studio-ai-reference-images";
import type { CreativeImageReference, CreativeImageResult } from "./creative-image-engine";
import type { CreativeImageScope } from "./creative-image-history";

const t = (ko: string, en: string) => translateBilingualPair("CreativeReferenceBundle", ko, en);
export const REFERENCE_BUNDLE_BYTES = 128 * 1024;
export interface WorkspaceReference extends CreativeImageReference {
  readonly saved?: Pick<CreativeImageResult, "id" | "createdAt">;
}

const entrySchema = z.object({
  id: z.string().uuid(), createdAt: z.number().int().nonnegative().safe(),
  role: z.enum(STUDIO_AI_IMAGE_REFERENCE_ROLES),
  label: z.string().max(fields.maxLabelLength).refine((text) => !/[\r\n]|data:image\//iu.test(text)),
  guidance: z.string().max(fields.maxGuidanceLength).refine((text) => !/data:image\//iu.test(text)),
}).strict();
const bundleSchema = z.object({
  version: z.literal(1),
  scope: z.string().length(64),
  references: z.array(entrySchema).min(1).max(limits.maxImages),
}).strict();

/** 파일의 범위 값은 작품을 바꿔 여는 실수를 막는다. 실제 원본은 반드시 현재 보관함에서만 찾는다. */
function scopeKey({ ownerId, projectId }: CreativeImageScope) {
  return sha256HexPortable(new TextEncoder().encode(JSON.stringify([ownerId, projectId])));
}
function invalidBundle() {
  return new Error(t("128KiB 이하의 올바른 참고 묶음 JSON 파일을 선택해 주세요.", "Select a valid reference bundle JSON file of up to 128 KiB."));
}
function checkSize(raw: string) {
  if (raw.length > REFERENCE_BUNDLE_BYTES || new TextEncoder().encode(raw).byteLength > REFERENCE_BUNDLE_BYTES) throw invalidBundle();
}
function missingImage() {
  return new Error(t("이 작품의 보관함에서 참고 원본을 찾을 수 없어요. 저장한 결과를 다시 선택해 주세요.", "A reference is missing from this project’s library. Select the saved results again."));
}

export function referenceBytes(references: readonly CreativeImageReference[]) {
  return references.reduce((total, reference) => {
    const inspected = inspectStudioAiReferenceImageDataUrl(reference.dataUrl);
    if (!inspected.ok) throw new Error(inspected.error);
    return total + inspected.data.decodedBytes;
  }, 0);
}

/** 공급자 어댑터가 같은 역할의 중복 이미지를 조용히 합치기 전에 편집 단계에서 알려 준다. */
export function validateWorkspaceReferences(references: readonly CreativeImageReference[]) {
  if (!references.length) return;
  const prepared = prepareStudioAiRoleReferences(references.map(({ id, role, dataUrl, label, guidance }) => ({
    referenceId: id, role, dataUrl, label, guidance,
  })));
  if (!prepared.ok) throw new Error(prepared.error);
  if (prepared.data.length !== references.length) {
    throw new Error(t("같은 역할에 이미 추가한 이미지예요. 기존 참고 이미지의 지시를 수정해 주세요.", "This image already has that role. Edit its existing guidance."));
  }
  if (referenceBytes(references) > limits.maxTotalDecodedBytes) {
    throw new Error(t("참고 이미지의 전체 파일 크기는 50MiB 이하로 선택해 주세요.", "Keep the combined reference image files within 50 MiB."));
  }
}

export function savedReference(image: CreativeImageResult, role: CreativeImageReference["role"], label: string, guidance = ""): WorkspaceReference {
  return {
    id: crypto.randomUUID(), role, label, guidance, dataUrl: image.dataUrl,
    saved: { id: image.id, createdAt: image.createdAt },
  };
}

export function exportReferenceBundle(scope: CreativeImageScope, references: readonly WorkspaceReference[], images: readonly CreativeImageResult[]): string {
  validateWorkspaceReferences(references);
  const parsed = bundleSchema.safeParse({
    version: 1, scope: scopeKey(scope),
    references: references.map(({ saved, dataUrl, role, label, guidance }) => {
      if (!saved || !images.some((image) => image.id === saved.id && image.createdAt === saved.createdAt && image.dataUrl === dataUrl)) throw missingImage();
      return { id: saved.id, createdAt: saved.createdAt, role, label, guidance };
    }),
  });
  if (!parsed.success) throw invalidBundle();
  const raw = JSON.stringify(parsed.data);
  checkSize(raw);
  return raw;
}

export function importReferenceBundle(raw: string, scope: CreativeImageScope, images: readonly CreativeImageResult[]): WorkspaceReference[] {
  checkSize(raw);
  let bundle: z.infer<typeof bundleSchema>;
  try { bundle = bundleSchema.parse(JSON.parse(raw)); } catch { throw invalidBundle(); }
  if (bundle.scope !== scopeKey(scope)) {
    throw new Error(t("이 계정과 작품에서 내보낸 참고 묶음을 선택해 주세요.", "Choose a reference bundle exported from this account and project."));
  }
  const references = bundle.references.map(({ id, createdAt, role, label, guidance }) => {
    const image = images.find((item) => item.id === id && item.createdAt === createdAt);
    if (!image) throw missingImage();
    return savedReference(image, role, label, guidance);
  });
  validateWorkspaceReferences(references);
  return references;
}
