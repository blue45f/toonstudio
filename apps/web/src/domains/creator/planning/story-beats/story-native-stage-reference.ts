import "./story-native-stage-i18n";
import { translateNow as t } from "@/shared/lib/i18n";
import { z } from "zod";

/** 콘티에는 작은 영수증만 넣고, 장면과 원본 PNG는 기존 기기 저장소에 둔다. */
export const storyNativeStageReferenceSchema = z.object({
  kind: z.literal("toonstudio.story-native-stage-reference"),
  version: z.literal(1),
  captureId: z.string().uuid(),
  cutId: z.string().min(1).max(256),
  recordHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  compositeHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  width: z.number().int().positive().max(8192),
  height: z.number().int().positive().max(8192),
}).strict();

export type StoryNativeStageReference = z.infer<typeof storyNativeStageReferenceSchema>;
const referenceCarrierSchema = z.object({
  id: z.string(), nativeStage: storyNativeStageReferenceSchema.optional(),
  generatedImage: z.object({ model: z.string(), inputFingerprint: z.string(), width: z.number(), height: z.number() }).optional(),
});

export function storyNativeStageReferenceOfCut(cut: unknown): StoryNativeStageReference | undefined {
  const value = referenceCarrierSchema.parse(cut), reference = value.nativeStage, image = value.generatedImage;
  // 새 생성·가져오기·컷 복제로 바뀐 이미지를 오래된 3D 원본으로 재해석하지 않는다.
  return reference && image && value.id === reference.cutId && image.model === "studio-native-stage"
    && image.inputFingerprint === reference.recordHash && image.width === reference.width && image.height === reference.height
    ? reference : undefined;
}
export interface StoryNativeStageScope {
  readonly owner: string;
  readonly projectId: string;
  readonly cutId: string;
}

export interface StoryNativeStageAccess {
  readonly signal: AbortSignal;
  /** 계정·프로젝트·컷·편집 권한이 비동기 작업을 시작한 때와 같은지 검사한다. */
  readonly current: () => boolean;
}

export function assertStoryNativeStageAccess(access: StoryNativeStageAccess): void {
  access.signal.throwIfAborted();
  if (!access.current()) throw new Error(t("storyNativeStage.error.accessChanged"));
}
