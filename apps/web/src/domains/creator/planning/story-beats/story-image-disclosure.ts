import { isStoryAiGeneratedImage } from "./story-image-origin";
import { createSha256Portable, sha256HexPortable } from "@/shared/lib/sha256-portable";
import { studioMediaProvenanceSchema, type StudioMediaProvenance } from "../../media-provenance/studio-media-provenance";
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { assertStoryExportActive, downloadStoryExportBytes, storyExportFilename, yieldStoryExport } from "./story-export-raster";
import { decodeStoryOriginalRaster } from "./story-source-archive";
import type { StoryImageExportOptions, StoryImageExportResult } from "./story-image-export";

function imageProvenance(image: StoryCutImage): { readonly provenance: StudioMediaProvenance; readonly omittedLegacyFields: readonly string[] } {
  const { bytes } = decodeStoryOriginalRaster(image.dataUrl);
  const sourceSha256 = sha256HexPortable(bytes);
  if (!isStoryAiGeneratedImage(image)) return { provenance: studioMediaProvenanceSchema.parse({ schemaVersion: 1, origin: "unknown", sourceSha256 }), omittedLegacyFields: [] };
  const provider = studioMediaProvenanceSchema.shape.provider.safeParse(image.provider);
  const model = studioMediaProvenanceSchema.shape.model.safeParse(image.model);
  const generatedAtIso = studioMediaProvenanceSchema.shape.generatedAtIso.safeParse(image.createdAtIso);
  const inputFingerprint = studioMediaProvenanceSchema.shape.inputFingerprint.safeParse(image.inputFingerprint);
  return { provenance: studioMediaProvenanceSchema.parse({ schemaVersion: 1, origin: "ai-generated", sourceSha256,
    ...(provider.success ? { provider: provider.data } : {}), ...(model.success ? { model: model.data } : {}),
    ...(generatedAtIso.success ? { generatedAtIso: generatedAtIso.data } : {}), ...(inputFingerprint.success ? { inputFingerprint: inputFingerprint.data } : {}) }),
    omittedLegacyFields: [!provider.success ? "provider" : "", !model.success ? "model" : "", !generatedAtIso.success ? "createdAtIso" : "", !inputFingerprint.success ? "inputFingerprint" : ""].filter(Boolean) };
}

/** 파생 파일의 실제 바이트 해시와 현재 컷의 원본 연결을 기록한다. 원본 ZIP의 전체 기록은 별도로 유지한다. */
export async function createStoryImageDisclosure(document: PlotrDocumentState, options: StoryImageExportOptions, result: StoryImageExportResult) {
  const { signal } = options; assertStoryExportActive(signal);
  const cuts = [];
  for (const cut of document.cuts) {
    const image = cut.generatedImage;
    cuts.push({ cutId: cut.id, title: cut.sceneTitle, content: image ? image.origin === "imported" ? "imported" : image.origin === "rendered" ? "rendered" : "ai-generated" : "composition-preview",
      ...(image ? { ...imageProvenance(image), sourceWidth: image.width, sourceHeight: image.height } : {}),
      mergedSources: (cut.sourceImages ?? []).map((source) => imageProvenance(source)),
      importSource: image?.origin === "imported" ? cut.importSource : undefined,
      edits: { panelHeightWeight: cut.panelHeightWeight, imageCrop: cut.imageCrop, effectLine: cut.effectLine, sfxText: cut.sfxText, panelBorderEnabled: cut.panelBorderEnabled,
        panelBorderWidthPx: cut.panelBorderWidthPx, bubblesApplied: cut.bubblesApplied, dialogues: cut.dialogues } });
    await yieldStoryExport(signal);
  }
  const hash = createSha256Portable();
  for (let offset = 0; offset < result.bytes.byteLength; offset += 1024 * 1024) {
    hash.update(result.bytes.subarray(offset, offset + 1024 * 1024)); await yieldStoryExport(signal);
  }
  const aiGeneratedCutCount = document.cuts.filter((cut) => isStoryAiGeneratedImage(cut.generatedImage)).length;
  return { schemaVersion: 1 as const, recordType: "toonstudio-unsigned-image-disclosure" as const,
    exportedAtIso: new Date().toISOString(), title: document.title,
    output: { filename: result.filename, format: options.format, mimeType: result.mimeType, bytes: result.bytes.byteLength, sha256: hash.finalizeHex(), requestedWidthPx: options.widthPx ?? 640 },
    aiGeneratedCutCount, compositionPreviewCutCount: result.previewCutCount, visibleLabel: aiGeneratedCutCount ? "AI GENERATED" : null,
    verification: { authenticatedSignature: false as const, c2paSignatureStatus: "not-verified" as const, synthIdStatus: "not-verified" as const, derivedWatermarkPreservation: "not-guaranteed" as const },
    cuts, note: "원본 해시는 파일 일치 확인용이며 앱의 생성 기록을 인증하지 않습니다. 출력 너비 확대는 AI 세부 생성이 아닙니다. 프롬프트와 이전 원본의 전체 기록은 원본 출처 ZIP에서 확인할 수 있습니다. 오래된 값이 현재 출처 스키마에 맞지 않으면 omittedLegacyFields에 표시합니다.",
  };
}
export type StoryImageDisclosure = Awaited<ReturnType<typeof createStoryImageDisclosure>>;

export function downloadStoryImageDisclosure(document: PlotrDocumentState, disclosure: StoryImageDisclosure): void {
  const bytes = new TextEncoder().encode(JSON.stringify(disclosure, null, 2));
  downloadStoryExportBytes(bytes, "application/json", `${storyExportFilename(document.title)}-image-disclosure.json`);
}
