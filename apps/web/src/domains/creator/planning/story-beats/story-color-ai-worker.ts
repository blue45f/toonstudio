import { STORY_COLOR_ERROR_KEYS } from "./story-color-errors";
import { studioMediaProvenanceSchema, type StudioMediaProvenance } from "../../media-provenance/studio-media-provenance";
import { resampleStudioShadingImage } from "../../shading/studio-shading-depth-geometry";
import { STORY_COLOR_LIMITS, validateStoryColorInput, type StoryColorLayer, type StoryColorResult } from "./story-color-model";
import { storyColorAiOutput, storyColorNeedsDepth } from "./story-color-output";
import { assertStoryColorDepthSource, storyColorRasterWorkingBytes } from "./story-color-budget";
import { decodeStoryColorBitmap } from "./story-color-source";
import { storyColorCanvas, storyColorPng, storyColorSourceRgba } from "./story-color-raster";
import { buildStoryColorAiLayers } from "./story-color-ai-layers";
import { compositeStoryColorLayers } from "./story-color-composite";
import type { StoryColorWorkerTask } from "./story-color-worker-protocol";

type AiTask = Extract<StoryColorWorkerTask, { type: "ai-result" | "ai-depth-input" }>;
async function alignedColor(task: AiTask) {
  const { snapshot, artifact, prepared } = task, { source } = snapshot;
  validateStoryColorInput(snapshot); assertStoryColorDepthSource(snapshot);
  if (task.retainedBytes + storyColorRasterWorkingBytes(snapshot) + artifact.blob.size > STORY_COLOR_LIMITS.maxWorkingBytes) throw new RangeError(STORY_COLOR_ERROR_KEYS.pixelBudget);
  if (artifact.receipt.requestId !== prepared.body.requestId || prepared.body.requestId !== snapshot.id || prepared.body.projectId !== snapshot.scope.projectId) throw new Error("채색 원본·요청·응답 연결이 달라요.");
  if (Math.abs(artifact.width / artifact.height - prepared.referenceWidth / prepared.referenceHeight) > .005) throw new Error("AI 출력 비율이 전송 참조와 달라 자동 정합하지 않았어요. 보관된 AI 원본을 확인해 주세요.");
  const mime = artifact.blob.type === "image/png" ? "image/png" : artifact.blob.type === "image/jpeg" ? "image/jpeg" : "image/webp";
  const bitmap = await decodeStoryColorBitmap({ ...artifact, mime }), canvas = storyColorCanvas(source.width, source.height);
  try {
    const rect = prepared.sourceRect, scaleX = bitmap.width / prepared.referenceWidth, scaleY = bitmap.height / prepared.referenceHeight;
    if (rect.x + rect.width > prepared.referenceWidth || rect.y + rect.height > prepared.referenceHeight) throw new Error("원본 정합 영역이 전송 캔버스 밖이에요.");
    canvas.context.drawImage(bitmap, rect.x * scaleX, rect.y * scaleY, rect.width * scaleX, rect.height * scaleY, 0, 0, source.width, source.height);
    return { width: source.width, height: source.height, data: canvas.context.getImageData(0, 0, source.width, source.height).data };
  } finally { bitmap.close(); canvas.element.width = 0; canvas.element.height = 0; }
}
export async function createStoryColorDepthInput(task: Extract<StoryColorWorkerTask, { type: "ai-depth-input" }>): Promise<Uint8ClampedArray> {
  if (!storyColorNeedsDepth(storyColorAiOutput(task.snapshot.settings))) throw new Error(STORY_COLOR_ERROR_KEYS.unneededDepth);
  return resampleStudioShadingImage(await alignedColor(task), 392, 392).data;
}
export async function createStoryColorAiResult(task: Extract<StoryColorWorkerTask, { type: "ai-result" }>): Promise<Omit<StoryColorResult, "bytes">> {
  const { snapshot, artifact, depth } = task, { source } = snapshot;
  if (depth && depth.receipt.artifactSha256 !== artifact.sha256) throw new Error(STORY_COLOR_ERROR_KEYS.depthSource);
  const color = await alignedColor(task), original = await storyColorSourceRgba(source);
  const pixels = buildStoryColorAiLayers(original, color, snapshot, depth), layers: StoryColorLayer[] = [];
  for (const layer of pixels) layers.push({ role: layer.role, name: layer.name, blendMode: layer.blendMode, opacity: layer.opacity, locked: layer.locked, clipping: layer.clipping, png: await storyColorPng(layer.imageData) });
  const rich = studioMediaProvenanceSchema.safeParse({ schemaVersion: 1, origin: "ai-generated", sourceSha256: artifact.sha256, provider: artifact.receipt.provider, model: artifact.receipt.model, providerRequestId: artifact.receipt.requestId, generatedAtIso: snapshot.createdAtIso });
  const provenance: StudioMediaProvenance = rich.success ? rich.data : { schemaVersion: 1, origin: "ai-generated", sourceSha256: artifact.sha256 };
  const aiOutput = storyColorAiOutput(snapshot.settings);
  return { sourceSha256: source.sha256, width: source.width, height: source.height, mode: "ai", provenance,
    composite: await storyColorPng(compositeStoryColorLayers(source.width, source.height, pixels)), layers,
    statistics: null, alignment: "provider-reference-crop-to-source", ...(aiOutput !== "composite" ? { aiOutput } : {}), ...(depth ? { depth: depth.receipt } : {}) };
}
