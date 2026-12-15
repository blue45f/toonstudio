import { STORY_CONTINUATION_GUIDANCE, storyContinuationSource } from "./story-image-continuation";
import { describeStoryStyle } from "./story-style-recipe";
import type { StoryInferenceItem, StoryInferenceReference, StoryInferenceRequest } from "../../ai/personal-story-inference-contract";
import { storyInferenceRequestSchema } from "../../ai/personal-story-inference-contract";
import type { PlotrDocumentState } from "./story-beat-types";
import { storyAssetImage, storyImageFingerprint } from "./story-image-generation";
import { isStoryRasterDataUrl } from "./story-image-model";
import { storyDocumentContentKey, validateStoryDocument } from "./story-document-validation";

export interface StoryDurableTarget { id: string; targetId: string; kind: "asset" | "cut" }
export interface StoryDurablePlan { inputKey: string; targets: StoryDurableTarget[]; uploads: { key: string; file: File }[]; request: StoryInferenceRequest }
export function storyDurableInputKey(document: PlotrDocumentState): string { return storyImageFingerprint(storyDocumentContentKey(document)); }
function dimensions(format: PlotrDocumentState["format"]): { width: number; height: number } {
  if (format === "cuttoon") return { width: 1024, height: 1024 };
  if (format === "video-storyboard") return { width: 1344, height: 768 };
  if (format === "ai-drama") return { width: 1536, height: 640 };
  if (format === "print-manga") return { width: 896, height: 1280 };
  return { width: 768, height: 1344 };
}
function fileFromData(dataUrl: string, name: string): File {
  if (!isStoryRasterDataUrl(dataUrl)) throw new Error("손상된 참조 이미지예요. 원본을 다시 올려 주세요.");
  const comma = dataUrl.indexOf(","); const mime = dataUrl.slice(5, dataUrl.indexOf(";"));
  const decoded = atob(dataUrl.slice(comma + 1));
  if (decoded.length > 8 * 1024 * 1024) throw new Error("백그라운드 생성의 참조 이미지는 한 장당 8MiB 이하여야 해요.");
  const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
  return new File([bytes], `${name}.${mime.split("/")[1]}`, { type: mime });
}
/** Empty panels only. All referenced assets are prepared before dependent panels, with no hidden reference truncation. */
export function buildStoryDurablePlan(input: PlotrDocumentState, seed = Date.now() % (2 ** 31 - 49)): StoryDurablePlan {
  const document = validateStoryDocument(input);
  const cuts = document.cuts.filter((cut) => !cut.generatedImage).slice(0, 24);
  if (!cuts.length) throw new Error("이미지가 없는 컷이 없어요.");
  const uploadMap = new Map<string, { key: string; file: File }>();
  function uploaded(data: string, role: StoryInferenceReference["role"]): StoryInferenceReference {
    let upload = uploadMap.get(data);
    if (!upload) {
      upload = { key: storyImageFingerprint(data).slice(0, 32), file: fileFromData(data, `reference-${uploadMap.size + 1}`) };
      uploadMap.set(data, upload);
      if (uploadMap.size > 32) throw new Error("한 작업에 참조 이미지 32장까지 전달해요. 컷이나 소재 참조를 나눠 주세요.");
    }
    return { source: "upload", id: upload.key, role };
  }
  const styles = (document.artStyle.referenceImages ?? []).map((data) => uploaded(data, "style"));
  const style = describeStoryStyle(document.artStyle);
  const targets: StoryDurableTarget[] = []; const items: StoryInferenceItem[] = [];
  const assetRefs = new Map<string, StoryInferenceReference>();
  for (const id of new Set(cuts.flatMap((cut) => cut.referencedAssetIds))) {
    const asset = document.assets.find((entry) => entry.id === id);
    if (!asset) throw new Error("컷에서 참조하는 소재가 삭제되었어요. 참조를 다시 선택해 주세요.");
    const image = storyAssetImage(asset);
    if (image) { assetRefs.set(id, uploaded(image, asset.category)); continue; }
    const itemId = `asset-${targets.length + 1}`;
    targets.push({ id: itemId, targetId: asset.id, kind: "asset" });
    items.push({ id: itemId, kind: "asset", width: 1024, height: 1024, references: [...styles], prompt: [
      `Create one ${asset.category} reference illustration. Name: ${asset.name}.`,
      `Appearance: ${asset.visualNote}. Costume/material: ${asset.costumeOrMaterial}.`,
      asset.characterBible ? `Identity: ${JSON.stringify(asset.characterBible)}.` : "",
      `${style}. No lettering, captions or speech bubbles.`,
    ].filter(Boolean).join("\n") });
    assetRefs.set(id, { source: "generated", id: itemId, role: asset.category });
  }
  for (const cut of cuts) {
    const itemId = `cut-${items.filter((entry) => entry.kind === "cut").length + 1}`;
    const references = cut.referencedAssetIds.map((id) => assetRefs.get(id)!);
    const continuation = cut.continuationCutId ? storyContinuationSource(document, cut.id, cut.continuationCutId) : undefined;
    if (continuation) references.push(uploaded(continuation.generatedImage.dataUrl, "method"));
    const sourceIds = cut.referenceCutIds ?? [];
    if (new Set(sourceIds).size !== sourceIds.length || sourceIds.includes(cut.id) || Boolean(continuation && sourceIds.includes(continuation.id))) throw new Error("중복되거나 자기 자신인 합성 참조를 정리해 주세요.");
    for (const id of sourceIds) {
      const source = document.cuts.find((entry) => entry.id === id)?.generatedImage;
      if (!source) throw new Error("합성 참조 컷에 실제 이미지가 필요해요.");
      references.push(uploaded(source.dataUrl, "method"));
    }
    references.push(...styles);
    targets.push({ id: itemId, targetId: cut.id, kind: "cut" });
    items.push({ id: itemId, kind: "cut", ...dimensions(document.format), references, prompt: [
      "Draw one finished storyboard panel, preserving the appearance of the supplied character, prop and location references.",
      `Scene: ${cut.sceneTitle}. Action: ${cut.actionSummary}. Location: ${cut.locationName}. Emotion: ${cut.emotionBeat}.`,
      `Camera: ${cut.cameraShot}; side: ${cut.cameraSide}; framing: ${cut.framingPreset ?? "scene appropriate"}; lighting: ${cut.lightingMood ?? "scene appropriate"}.`,
      continuation ? STORY_CONTINUATION_GUIDANCE : "",
      `Composition: ${cut.compositionBrief}.`, cut.blocking3d ? `Blocking: ${JSON.stringify(cut.blocking3d)}.` : "",
      `${style}. No lettering, speech bubbles, panel borders or watermark.`,
    ].filter(Boolean).join("\n") });
  }
  const parsed = storyInferenceRequestSchema.safeParse({ mode: "storyboard-images", assets: [...uploadMap.values()].map((entry) => entry.key), items, seed, steps: 30, negativePrompt: "lettering, speech bubbles, watermark, malformed hands, extra limbs" });
  if (!parsed.success) throw new Error("한 작업은 소재·컷 각각 24개, 이미지당 참조 8장과 지시문 2,000자까지 지원해요. 참조나 긴 메모를 나눠 주세요.");
  return { inputKey: storyDurableInputKey(document), targets, uploads: [...uploadMap.values()], request: parsed.data };
}
