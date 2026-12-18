import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { STORY_CONTINUATION_GUIDANCE, storyContinuationSource } from "./story-image-continuation";
import type { StudioAiResolvedImageReference } from "../../ai/studio-ai-reference-images";
import { STORY_CUT_PANEL_TYPE_LABELS, type PlotrConsistencyAsset, type PlotrCutCard, type PlotrDocumentState, type StoryCutImage } from "./story-beat-types";
import { isStoryRasterDataUrl } from "./story-image-model";
import { describeStoryStyle } from "./story-style-recipe";
import { storyImageText as t } from "./story-image-copy";

export type StoryImageMode = "generate" | "edit" | "restyle";
export interface StoryCutImageOptions {
  readonly mode?: StoryImageMode;
  readonly instruction?: string;
  readonly referenceCutIds?: readonly string[];
  readonly continuationCutId?: string;
}
export interface StoryImageRequest {
  readonly kind: "cut" | "asset";
  readonly targetId: string;
  readonly projectId: string;
  readonly prompt: string;
  readonly references: readonly StudioAiResolvedImageReference[];
  readonly inputFingerprint: string;
  readonly options?: StoryCutImageOptions;
}
export interface StoryImageGenerator {
  configurationKey(): string;
  generate(request: StoryImageRequest, signal: AbortSignal): Promise<StoryCutImage>;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}
export function storyImageFingerprint(value: unknown): string {
  return sha256HexPortable(new TextEncoder().encode(JSON.stringify(canonical(value))));
}
export function storyAssetImage(asset: PlotrConsistencyAsset): string | undefined {
  return asset.referenceImageDataUrl || asset.generatedImage?.dataUrl;
}
function reference(referenceId: string, role: StudioAiResolvedImageReference["role"], dataUrl: string, label: string, guidance?: string): StudioAiResolvedImageReference {
  if (!isStoryRasterDataUrl(dataUrl)) throw new Error(t("참조 이미지가 손상되었거나 지원하지 않는 형식이에요. 원본을 다시 첨부해 주세요.", "A reference image is damaged or unsupported. Attach its original file again."));
  return { referenceId, role, dataUrl, label, ...(guidance ? { guidance } : {}) };
}
function styles(document: PlotrDocumentState): StudioAiResolvedImageReference[] {
  const sources = document.artStyle.referenceImages ?? [];
  if (sources.length > 3) throw new Error(t("화풍 참조는 최대 3장까지 사용할 수 있어요.", "Use at most three style references."));
  return sources.map((src, i) => reference(`style-${i}`, "style", src, `Style ${i + 1}`));
}
function stylePrompt(document: PlotrDocumentState): string {
  return `${describeStoryStyle(document.artStyle)}. Use style references only for line work, rendering and color treatment.`;
}
function assetDescription(asset: PlotrConsistencyAsset) {
  return { id: asset.id, category: asset.category, name: asset.name, visualNote: asset.visualNote, costumeOrMaterial: asset.costumeOrMaterial, characterBible: asset.characterBible, swatchOklch: asset.swatchOklch, image: storyAssetImage(asset), generatedImage: asset.generatedImage };
}
function cutDescription(cut: PlotrCutCard) {
  const { generatedImage: _image, sourceImages: _history, renderReady: _ready, ...description } = cut;
  return { ...description, originalImage: cut.generatedImage };
}
export function buildStoryAssetImageRequest(document: PlotrDocumentState, assetId: string): StoryImageRequest {
  const asset = document.assets.find((item) => item.id === assetId);
  if (!asset) throw new Error(t("소재가 삭제되어 생성을 중지했어요.", "The asset was deleted. Generation stopped."));
  const references = styles(document);
  const prompt = [`Create one ${asset.category} reference illustration for a sequential story.`, `Name: ${asset.name}. Visual details: ${asset.visualNote}. Costume/material: ${asset.costumeOrMaterial}.`, asset.characterBible ? `Character identity: ${JSON.stringify(asset.characterBible)}.` : "", stylePrompt(document), "No captions, speech bubbles, labels, watermarks or additional panels."].filter(Boolean).join("\n");
  return { kind: "asset", targetId: assetId, projectId: document.projectId, prompt, references,
    inputFingerprint: storyImageFingerprint({ projectId: document.projectId, asset: assetDescription(asset), style: document.artStyle }) };
}
export function buildStoryCutImageRequest(document: PlotrDocumentState, cutId: string, options: StoryCutImageOptions = {}): StoryImageRequest {
  const cut = document.cuts.find((item) => item.id === cutId);
  if (!cut) throw new Error(t("컷이 삭제되어 생성을 중지했어요.", "The panel was deleted. Generation stopped."));
  const mode = options.mode ?? "generate";
  if (mode !== "generate" && !cut.generatedImage) throw new Error(t("편집·화풍 변경은 실제 원본 이미지가 있는 컷에서 사용할 수 있어요.", "Editing and restyling require an existing generated image."));
  if (mode === "edit" && !options.instruction?.trim()) throw new Error(t("이미지 수정 지시를 입력해 주세요.", "Enter an image editing instruction."));
  const references: StudioAiResolvedImageReference[] = [];
  const continuationId = mode === "generate" ? options.continuationCutId ?? cut.continuationCutId : undefined;
  const continuation = continuationId ? storyContinuationSource(document, cutId, continuationId) : undefined;
  if (continuation) references.push(reference(`previous-${continuation.id}`, "method", continuation.generatedImage.dataUrl, continuation.sceneTitle, STORY_CONTINUATION_GUIDANCE));
  if (mode === "generate" && cut.contiSketchDataUrl && !continuation) {
    references.push(reference(`conti-sketch-${cut.id}`, "method", cut.contiSketchDataUrl, "Storyboard rough sketch", "Follow this rough storyboard sketch framing, pose placement and layout while rendering cleanly in the target art style."));
  }
  if (mode !== "generate" && cut.generatedImage) references.push(reference("original-composition", "method", cut.generatedImage.dataUrl, "Original image", mode === "restyle" ? "Preserve this exact composition, characters, poses, objects, geometry and framing. Change only the art style." : "Original image to edit; preserve everything not requested to change."));
  const assets = cut.referencedAssetIds.map((id) => {
    const asset = document.assets.find((entry) => entry.id === id);
    if (!asset) throw new Error(t("연결된 소재가 없어 참조를 완성하지 못했어요.", "A linked asset is missing."));
    const image = storyAssetImage(asset);
    if (!image) throw new Error(t(`소재 “${asset.name}”의 이미지가 필요해요.`, `Asset “${asset.name}” needs an image.`));
    references.push(reference(`asset-${id}`, asset.category, image, asset.name, `${asset.visualNote} ${asset.costumeOrMaterial}`));
    return assetDescription(asset);
  });
  const referenceCutIds = options.referenceCutIds ?? cut.referenceCutIds ?? [];
  if (new Set(referenceCutIds).size !== referenceCutIds.length || referenceCutIds.includes(cutId) || Boolean(continuationId && referenceCutIds.includes(continuationId))) throw new Error(t("합성 참조 컷이 중복되었거나 자기 자신을 참조하고 있어요.", "Composite references must be distinct and cannot reference the target panel."));
  const sourceCuts = referenceCutIds.map((id) => {
    const source = document.cuts.find((item) => item.id === id);
    if (!source?.generatedImage) throw new Error(t("합성에 사용할 모든 참조 컷에 실제 이미지가 있어야 해요.", "Every source panel for a composite needs an actual image."));
    references.push(reference(`source-${id}`, "method", source.generatedImage.dataUrl, source.sceneTitle, "Combine the visible content of this source with the other source panels according to the requested scene."));
    return { id, image: source.generatedImage.dataUrl };
  });
  references.push(...styles(document));
  const instruction = options.instruction?.trim() ?? "";
  const panelTypeLine = mode !== "restyle" && cut.panelType && cut.panelType !== "normal"
    ? `Panel type: ${STORY_CUT_PANEL_TYPE_LABELS[cut.panelType]} (${cut.panelType}).`
    : "";
  const envLine = mode !== "restyle" && cut.sceneEnvironment?.trim()
    ? `Shared scene environment (keep time-of-day, weather and light color strictly consistent): ${cut.sceneEnvironment.trim()}.`
    : "";
  const visualPromptLine = mode !== "restyle" && cut.scenePrompt?.trim()
    ? `Visual beat description: ${cut.scenePrompt.trim()}`
    : "";
  const flashbackLine = mode !== "restyle" && cut.isFlashback
    ? "Flashback memory treatment: slightly desaturated palette with subtle soft edge vignette."
    : "";
  const prompt = [mode === "restyle" ? "Restyle the original image only. Keep all identity, layout, poses, object positions, framing and composition unchanged." : mode === "edit" ? `Edit the original image: ${instruction}. Preserve all unmentioned content.` : "Draw one finished storyboard panel, using every supplied reference in its designated role.",
    mode === "restyle" ? "" : `Scene: ${cut.sceneTitle}. Action: ${cut.actionSummary}. Location: ${cut.locationName}. Emotion: ${cut.emotionBeat}.`,
    visualPromptLine,
    envLine,
    panelTypeLine,
    flashbackLine,
    mode === "restyle" ? "" : `Camera: ${cut.cameraShot}, ${cut.cameraSide}, ${cut.framingPreset ?? "specified framing"}. Lighting: ${cut.lightingMood ?? "scene appropriate"}. Composition: ${cut.compositionBrief}.`,
    mode !== "restyle" && cut.blocking3d ? `3D blocking (positions/camera): ${JSON.stringify(cut.blocking3d)}.` : "", stylePrompt(document),
    continuation ? STORY_CONTINUATION_GUIDANCE : "",
    referenceCutIds.length ? "Synthesize all source panels into this single new illustration. Do not create a contact sheet." : "", mode === "generate" ? instruction : "", "Do not draw dialogue, captions, lettering, panel borders or sound-effect text; those are applied separately."].filter(Boolean).join("\n");
  return { kind: "cut", targetId: cutId, projectId: document.projectId, prompt, references, options: { ...options, mode, referenceCutIds, ...(continuationId ? { continuationCutId: continuationId } : {}) },
    inputFingerprint: storyImageFingerprint({ projectId: document.projectId, format: document.format, cut: cutDescription(cut), style: document.artStyle, assets, sourceCuts, continuation: continuation ? { id: continuation.id, image: continuation.generatedImage, action: continuation.actionSummary, location: continuation.locationName } : undefined, mode, instruction }) };
}
