import { studioMediaProvenanceSchema } from "../../media-provenance/studio-media-provenance";
import type { LipSyncRaster } from "../../animation/lip-sync-model";
import type { StoryCutImage } from "./story-beat-types";

/** 생성 결과 전용 필드에서만 AI 이력을 전달한다. 실제 원본 해시는 래스터를 읽을 때 확인한다. */
export function storyLipSyncSource(image: StoryCutImage | undefined): LipSyncRaster | null {
  if (!image) return null;
  const provider = studioMediaProvenanceSchema.shape.provider.safeParse(image.provider);
  const model = studioMediaProvenanceSchema.shape.model.safeParse(image.model);
  const generatedAtIso = studioMediaProvenanceSchema.shape.generatedAtIso.safeParse(image.createdAtIso);
  const inputFingerprint = studioMediaProvenanceSchema.shape.inputFingerprint.safeParse(image.inputFingerprint);
  const provenance = studioMediaProvenanceSchema.parse({ schemaVersion: 1, origin: "ai-generated",
    ...(provider.success ? { provider: provider.data } : {}), ...(model.success ? { model: model.data } : {}),
    ...(generatedAtIso.success ? { generatedAtIso: generatedAtIso.data } : {}), ...(inputFingerprint.success ? { inputFingerprint: inputFingerprint.data } : {}) });
  return { dataUrl: image.dataUrl, width: image.width, height: image.height, provenance };
}
