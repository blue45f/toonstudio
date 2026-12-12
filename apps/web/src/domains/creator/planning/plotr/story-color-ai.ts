import { STORY_COLOR_ERROR_KEYS } from "./story-color-errors";
import { layeredStageGenerationResponseSchema, layeredStageImageReferenceSchema, regionGenerationRequestSchema, type LayeredStageGenerationResponse, type LayeredStageImageReference, type LayeredStageStatus } from "@toonstudio/contracts/layered-stage-pipeline";
import { assertStoryColorActive, validateStoryColorInput, STORY_COLOR_LIMITS, type StoryColorSnapshot, type StoryColorAiPrepared, type StoryColorAiArtifact } from "./story-color-model";
import { decodeStoryColorBitmap, readStoryColorSource, storyColorBlobBase64 } from "./story-color-source";
import { storyColorPreparedSchema, storyColorArtifactSchema } from "./story-color-worker-protocol";
import { storyImageText as t } from "./story-image-copy";
import { storyColorAiOutput, storyColorAiReferenceCount } from "./story-color-output";

export { storyColorAiReferenceCount } from "./story-color-output";
export function assertStoryColorAiStatus(status: LayeredStageStatus, requiredReferences = 3): void {
  if (!status.configured || !status.references.configured || status.references.maxReferences < requiredReferences || status.references.maxEdge < 64) throw new Error(STORY_COLOR_ERROR_KEYS.referenceCapacity);
  if (status.billing.mode !== "free-pool" || status.billing.externalPaidFallback !== false) throw new Error(t("채색 서비스의 현재 요금 계약을 확인하지 못했어요.", "The coloring service's current billing contract could not be verified."));
}
function canvas(width: number, height: number) {
  const element = document.createElement("canvas"); element.width = width; element.height = height;
  const context = element.getContext("2d"); if (!context) throw new Error(t("AI 전송용 참조 사본을 만들지 못했어요.", "Could not prepare AI reference copies."));
  context.fillStyle = "#ffffff"; context.fillRect(0, 0, width, height); return { element, context };
}
function fit(width: number, height: number, targetWidth: number, targetHeight: number) {
  const scale = Math.min(targetWidth / width, targetHeight / height); const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  return { x: Math.floor((targetWidth - w) / 2), y: Math.floor((targetHeight - h) / 2), width: w, height: h };
}
async function reference(element: HTMLCanvasElement, signal: AbortSignal): Promise<LayeredStageImageReference> {
  assertStoryColorActive(signal);
  const blob = await new Promise<Blob>((resolve, reject) => element.toBlob(value => value?.type === "image/jpeg" ? resolve(value) : reject(new Error(t("JPEG 전송 사본을 만들지 못했어요.", "Could not encode the JPEG transmission copy."))), "image/jpeg", .85));
  return layeredStageImageReferenceSchema.parse({ contentType: "image/jpeg", base64: await storyColorBlobBase64(blob, signal) });
}
/** 원본과 마킹 사본은 동일한 여백/비율을 사용한다. A–F 전체는 세 번째 한 장에 실제로 합성한다. */
export async function prepareStoryColorAi(snapshot: StoryColorSnapshot, status: LayeredStageStatus, signal: AbortSignal): Promise<StoryColorAiPrepared> {
  validateStoryColorInput(snapshot); assertStoryColorAiStatus(status, storyColorAiReferenceCount(snapshot)); assertStoryColorActive(signal);
  if (snapshot.firstAiJobId && !snapshot.firstAiReference) throw new Error(t("첫 AI 완성 이미지가 아직 준비되지 않아 후속 요청을 보내지 않았어요.", "The first completed AI image is not ready; the following request was not submitted."));
  if (snapshot.firstAiReference && status.references.maxReferences < storyColorAiReferenceCount(snapshot)) throw new Error(STORY_COLOR_ERROR_KEYS.referenceCapacity);
  if (!snapshot.scope.ownerId) throw new Error(t("AI 채색은 로그인한 계정에서 요청해 주세요.", "Sign in before requesting AI coloring."));
  const edge = Math.min(512, status.references.maxEdge); const scale = Math.min(edge / status.width, edge / status.height);
  const width = Math.max(1, Math.round(status.width * scale)), height = Math.max(1, Math.round(status.height * scale));
  const original = canvas(width, height), marked = snapshot.marks.length ? canvas(width, height) : null, sheet = canvas(edge, edge), first = snapshot.firstAiReference ? canvas(edge, edge) : null;
  const sourceRect = fit(snapshot.source.width, snapshot.source.height, width, height);
  try {
    const bitmap = await decodeStoryColorBitmap(snapshot.source, signal);
    try { for (const target of [original, ...(marked ? [marked] : [])]) target.context.drawImage(bitmap, sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height); }
    finally { bitmap.close(); }
    if (marked) for (const mark of snapshot.marks) {
      const x = sourceRect.x + mark.x * Math.max(0, sourceRect.width - 1), y = sourceRect.y + mark.y * Math.max(0, sourceRect.height - 1);
      marked.context.beginPath(); marked.context.arc(x, y, 11, 0, Math.PI * 2); marked.context.fillStyle = "#ffffff"; marked.context.fill(); marked.context.lineWidth = 2; marked.context.strokeStyle = "#101522"; marked.context.stroke();
      marked.context.fillStyle = "#101522"; marked.context.font = "bold 16px sans-serif"; marked.context.textAlign = "center"; marked.context.textBaseline = "middle"; marked.context.fillText(mark.label, x, y);
    }
    const cellWidth = Math.floor(edge / 3), cellHeight = Math.floor(edge / 2);
    const gap = Math.max(2, Math.round(edge / 85)), heading = Math.max(14, Math.round(edge * .059)), swatch = Math.max(5, Math.round(edge * .031));
    for (const [index, palette] of snapshot.palettes.entries()) {
      assertStoryColorActive(signal); const x = index % 3 * cellWidth, y = Math.floor(index / 3) * cellHeight;
      sheet.context.strokeStyle = "#101522"; sheet.context.strokeRect(x + 1, y + 1, cellWidth - 2, cellHeight - 2); sheet.context.fillStyle = "#101522"; sheet.context.font = `bold ${Math.max(10, Math.round(edge * .035))}px sans-serif`; sheet.context.textAlign = "left"; sheet.context.textBaseline = "top"; sheet.context.fillText(palette.label, x + gap, y + gap);
      if (palette.reference) {
        const image = await decodeStoryColorBitmap(palette.reference, signal);
        try { const rect = fit(image.width, image.height, cellWidth - gap * 2, Math.max(1, cellHeight - heading - swatch - gap * 2)); sheet.context.drawImage(image, x + gap + rect.x, y + heading + rect.y, rect.width, rect.height); } finally { image.close(); }
      }
      for (const [colorIndex, color] of [palette.baseRgb, palette.shadowRgb, palette.highlightRgb].entries()) { sheet.context.fillStyle = `rgb(${color.join(",")})`; sheet.context.fillRect(x + gap + colorIndex * (cellWidth - gap * 2) / 3, y + cellHeight - swatch - gap, (cellWidth - gap * 2) / 3, swatch); }
    }
    const references: LayeredStageImageReference[] = [];
    for (const target of [original, ...(marked ? [marked] : []), sheet]) references.push(await reference(target.element, signal));
    if (first && snapshot.firstAiReference) {
      const bitmap = await decodeStoryColorBitmap(snapshot.firstAiReference, signal);
      try { const rect = fit(bitmap.width, bitmap.height, edge, edge); first.context.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height); }
      finally { bitmap.close(); }
      references.push(await reference(first.element, signal));
    }
    const sceneInstruction = [
      "Color reference 1 without changing outlines or framing. Keep its canvas aspect and white letterbox margins.",
      marked ? "Reference 2 marks A–F positions; remove the letters. Reference 3 contains actual A–F references and color swatches; apply each cell to its marked character." : "Reference 2 is an actual color/reference sheet. There are no position marks; follow the text instruction and use the sheet as general color guidance.",
      storyColorAiOutput(snapshot.settings) === "composite" ? "Return one completed color image." : "Return flat base colors only: no shadows, gradients, shading, highlights or lighting effects. The application will calculate separate shadow/light layers on the device.",
      snapshot.firstAiReference ? `Reference ${marked ? 4 : 3} is the actual first AI color result. Keep its character colors; follow this source composition and do not copy its framing.` : "",
      snapshot.settings.instruction.trim(),
    ].filter(Boolean).join("\n");
    const body = regionGenerationRequestSchema.parse({ requestId: snapshot.id, projectId: snapshot.scope.projectId, targetStages: ["coloring"], regionMask: { kind: "rect", x: 0, y: 0, width: snapshot.source.width, height: snapshot.source.height }, characterId: null, sceneInstruction, backgroundReferenceRef: null, references });
    if (new TextEncoder().encode(JSON.stringify(body)).byteLength > STORY_COLOR_LIMITS.maxRequestBytes) throw new Error(t("실제 참조 이미지 요청이 3MiB를 넘어요.", "The actual reference-image request exceeds 3 MiB."));
    assertStoryColorActive(signal); return storyColorPreparedSchema.parse({ body, sourceRect, referenceWidth: width, referenceHeight: height, firstAiReferenceSha256: snapshot.firstAiReference?.sha256 });
  } finally { for (const target of [original, ...(marked ? [marked] : []), sheet, ...(first ? [first] : [])]) { target.element.width = 0; target.element.height = 0; } }
}
export function validateStoryColorAiResponse(value: unknown, prepared: StoryColorAiPrepared, remoteJobId: string | null): LayeredStageGenerationResponse {
  const response = layeredStageGenerationResponseSchema.parse(value);
  if (response.requestId !== prepared.body.requestId || remoteJobId !== null && response.jobId !== remoteJobId) throw new Error(t("다른 AI 채색 요청의 결과를 받았어요. 기존 원본과 요청을 보존했어요.", "A result for another AI coloring request was received. The original and request were retained."));
  return response;
}
export async function storyColorAiArtifact(response: LayeredStageGenerationResponse, prepared: StoryColorAiPrepared, signal: AbortSignal): Promise<StoryColorAiArtifact> {
  validateStoryColorAiResponse(response, prepared, response.jobId);
  if (response.status !== "complete" || response.assets.length !== 1 || response.assets[0]?.stage !== "coloring" || response.failures.length) throw new Error(t("AI 채색이 완전한 이미지 한 장으로 완료되지 않았어요.", "AI coloring did not complete with one verified image."));
  const asset = response.assets[0];
  if (asset.base64.length > STORY_COLOR_LIMITS.maxSourceBytes * 4 / 3 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(asset.base64)) throw new Error(t("AI 색상 원본의 형식이나 용량이 올바르지 않아요.", "The AI color original has an invalid format or size."));
  const binary = atob(asset.base64); const blob = new Blob([Uint8Array.from(binary, character => character.charCodeAt(0)).buffer], { type: asset.contentType });
  const source = await readStoryColorSource(blob, "ai-color-original", signal);
  if (source.width !== asset.width || source.height !== asset.height) throw new Error(t("AI 색상 원본의 실제 크기가 응답 정보와 달라요.", "The actual AI color dimensions differ from the response."));
  return storyColorArtifactSchema.parse({ blob, sha256: source.sha256, width: source.width, height: source.height, receipt: { requestId: response.requestId, jobId: response.jobId, assetId: asset.id, provider: asset.provider, model: asset.model, commercialRights: response.commercialRights, settlement: response.settlement, quality: response.quality } });
}
