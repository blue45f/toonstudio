import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";
import type { UnderpaintingImageLike } from "../../fill/studio-underpainting-three-layer-engine";
import { paintStudioAiDisclosure, studioMediaProvenanceSchema, withStudioMediaSourceHash, type StudioMediaProvenance } from "../../media-provenance/studio-media-provenance";
import { createStoryColorDepthInput } from "./story-color-ai-worker";
import { compositeStoryColorLayers, type StoryColorPixelLayer } from "./story-color-composite";
import { colorStoryRgba } from "./story-color-local";
import { validateStoryColorLayerViews } from "./story-color-output";
import { assertStoryColorSize, STORY_COLOR_LIMITS, type StoryColorLayer, type StoryColorResult, type StoryColorSource } from "./story-color-model";
import { decodeStoryColorBitmap } from "./story-color-source";
import { encodeStoryColorPsd } from "./story-color-psd";
import type { StoryColorWorkerRequest, StoryColorWorkerReply } from "./story-color-worker-protocol";
import { extractStoryColorLineart } from "./story-color-lineart";

function memory(bytes: number, retained: number): void { if (bytes + retained > STORY_COLOR_LIMITS.maxWorkingBytes) throw new RangeError("작업 예상 메모리가 512MiB를 넘어요. 다른 결과를 내보내고 작업 수를 줄여 주세요."); }
function canvas(width: number, height: number) {
  assertStoryColorSize(width, height);
  if (typeof OffscreenCanvas !== "function") throw new Error("이 브라우저는 채색 Worker의 OffscreenCanvas를 지원하지 않아요.");
  const element = new OffscreenCanvas(width, height); const context = element.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("채색 Worker의 2D 캔버스를 열지 못했어요."); return { element, context };
}
async function sourceRgba(source: StoryColorSource): Promise<UnderpaintingImageLike> {
  const bitmap = await decodeStoryColorBitmap(source); const target = canvas(source.width, source.height);
  try { target.context.drawImage(bitmap, 0, 0); return { width: source.width, height: source.height, data: target.context.getImageData(0, 0, source.width, source.height).data }; }
  finally { bitmap.close(); target.element.width = 0; target.element.height = 0; }
}
async function png(image: UnderpaintingImageLike): Promise<Blob> {
  const target = canvas(image.width, image.height);
  try { target.context.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0); const blob = await target.element.convertToBlob({ type: "image/png" }); if (blob.type !== "image/png" || !blob.size || blob.size > STORY_COLOR_LIMITS.maxResultBytes) throw new Error("PNG 채색 결과를 만들지 못했어요."); return blob; }
  finally { target.element.width = 0; target.element.height = 0; }
}
async function decodeLayer(blob: Blob, width: number, height: number): Promise<UnderpaintingImageLike> {
  assertStoryColorSize(width, height); if (blob.type !== "image/png" || blob.size > STORY_COLOR_LIMITS.maxResultBytes) throw new Error("보관된 채색 레이어 형식이 달라요.");
  const bytes = new Uint8Array(await blob.arrayBuffer()); inspectStudioPngStructure(bytes, width, height);
  const bitmap = await createImageBitmap(blob); const target = canvas(width, height);
  try { if (bitmap.width !== width || bitmap.height !== height) throw new Error("레이어의 실제 크기가 달라요."); target.context.drawImage(bitmap, 0, 0); return { width, height, data: target.context.getImageData(0, 0, width, height).data }; }
  finally { bitmap.close(); target.element.width = 0; target.element.height = 0; }
}
async function finish(input: Omit<StoryColorResult, "bytes">): Promise<StoryColorResult> {
  let result = input;
  if (result.provenance.origin === "ai-generated") {
    if (result.width < 160 || result.height < 48) throw new Error("AI 포함 표기를 읽을 수 있는 원본 크기가 필요해요.");
    const label = canvas(result.width, result.height), combined = canvas(result.width, result.height); const bitmap = await createImageBitmap(result.composite);
    try {
      paintStudioAiDisclosure(label.context, result.width, result.height);
      combined.context.drawImage(bitmap, 0, 0); combined.context.drawImage(label.element, 0, 0);
      const png = await label.element.convertToBlob({ type: "image/png" });
      result = { ...result, composite: await combined.element.convertToBlob({ type: "image/png" }), layers: [{ role: "disclosure", name: "AI 생성 포함 표기", blendMode: "normal", opacity: 1, locked: false, clipping: false, png }, ...result.layers] };
    } finally { bitmap.close(); label.element.width = 0; label.element.height = 0; combined.element.width = 0; combined.element.height = 0; }
  }
  const bytes = result.composite.size + result.layers.reduce((sum, layer) => sum + layer.png.size, 0);
  if (bytes > STORY_COLOR_LIMITS.maxResultBytes) throw new RangeError("채색 결과가 128MiB 한도를 넘어요. 원본은 유지했어요.");
  return { ...result, bytes };
}
async function localResult(task: Extract<StoryColorWorkerRequest["task"], { type: "local" }>): Promise<StoryColorResult> {
  const { snapshot } = task; memory(snapshot.source.width * snapshot.source.height * 96, task.retainedBytes);
  const input = await sourceRgba(snapshot.source); const colored = colorStoryRgba(input, snapshot); const layers: StoryColorLayer[] = [];
  for (const layer of colored.layers) {
    if (layer.role === "flattened") throw new Error("분리 채색 결과에 합성 전용 레이어가 섞였어요.");
    layers.push({ role: layer.role, name: layer.label, blendMode: layer.blendMode, opacity: layer.opacity, locked: layer.locked, clipping: layer.clipping, png: await png(layer.imageData) });
  }
  return finish({ sourceSha256: snapshot.source.sha256, width: input.width, height: input.height, mode: "local", provenance: withStudioMediaSourceHash(snapshot.source.provenance, snapshot.source.sha256), composite: await png(colored.composite), layers, statistics: colored.statistics, alignment: "native-source" });
}
async function aiResult(task: Extract<StoryColorWorkerRequest["task"], { type: "ai-result" }>): Promise<StoryColorResult> {
  const { source } = task.snapshot; const { artifact, prepared } = task;
  memory(source.width * source.height * 40 + artifact.blob.size, task.retainedBytes);
  if (artifact.receipt.requestId !== prepared.body.requestId) throw new Error("채색 응답과 원래 요청이 달라요.");
  if (Math.abs(artifact.width / artifact.height - prepared.referenceWidth / prepared.referenceHeight) > .005) throw new Error("AI 출력 비율이 전송 참조와 달라 자동 정합하지 않았어요. 보관된 AI 원본을 내려받아 확인해 주세요.");
  const bitmap = await decodeStoryColorBitmap({ ...artifact, mime: artifact.blob.type === "image/png" ? "image/png" : artifact.blob.type === "image/jpeg" ? "image/jpeg" : "image/webp" });
  const color = canvas(source.width, source.height);
  try {
    const rect = prepared.sourceRect; const scaleX = bitmap.width / prepared.referenceWidth, scaleY = bitmap.height / prepared.referenceHeight;
    if (rect.x + rect.width > prepared.referenceWidth || rect.y + rect.height > prepared.referenceHeight) throw new Error("원본 정합 영역이 전송 캔버스 밖이에요.");
    color.context.drawImage(bitmap, rect.x * scaleX, rect.y * scaleY, rect.width * scaleX, rect.height * scaleY, 0, 0, source.width, source.height);
    const generated = color.context.getImageData(0, 0, source.width, source.height);
    const line = await sourceRgba(source); const linePng = await png(line); const colorPng = await png({ width: source.width, height: source.height, data: generated.data });
    // 원래 선화는 별도 잠금 레이어이며 실제 AI 완성 채색 위에 Multiply로 합성한다.
    color.context.globalCompositeOperation = "multiply"; const lineBitmap = await createImageBitmap(linePng);
    try { color.context.drawImage(lineBitmap, 0, 0); } finally { lineBitmap.close(); }
    const composite = await color.element.convertToBlob({ type: "image/png" });
    const richProvenance = studioMediaProvenanceSchema.safeParse({ schemaVersion: 1, origin: "ai-generated", sourceSha256: artifact.sha256, provider: artifact.receipt.provider, model: artifact.receipt.model, providerRequestId: artifact.receipt.requestId, generatedAtIso: task.snapshot.createdAtIso });
    const provenance: StudioMediaProvenance = richProvenance.success ? richProvenance.data : { schemaVersion: 1, origin: "ai-generated", sourceSha256: artifact.sha256 };
    return finish({ sourceSha256: source.sha256, width: source.width, height: source.height, mode: "ai", provenance, composite, layers: [
      { role: "lineart", name: "원본 선화 · 잠금", blendMode: "multiply", opacity: 1, locked: true, clipping: false, png: linePng },
      { role: "ai-color", name: "AI 완성 채색 · 밑색/명암 미분리", blendMode: "normal", opacity: 1, locked: false, clipping: false, png: colorPng },
    ], statistics: null, alignment: "provider-reference-crop-to-source" });
  } finally { bitmap.close(); color.element.width = 0; color.element.height = 0; }
}
async function renderView(task: Extract<StoryColorWorkerRequest["task"], { type: "view" }>): Promise<Blob> {
  const { result } = task; memory(result.width * result.height * 48 + result.bytes, task.retainedBytes);
  validateStoryColorLayerViews(result.layers, task.layers);
  const layers: StoryColorPixelLayer[] = [];
  for (const layer of result.layers) {
    const view = task.layers.find(value => value.role === layer.role);
    layers.push({ ...layer, visible: view?.visible ?? true, opacity: view?.opacity ?? layer.opacity, imageData: await decodeLayer(layer.png, result.width, result.height) });
  }
  return png(compositeStoryColorLayers(result.width, result.height, layers));
}
async function psd(result: StoryColorResult, retained: number): Promise<Blob> {
  memory(result.width * result.height * 48 + result.bytes, retained);
  const composite = await decodeLayer(result.composite, result.width, result.height); const layers = [];
  for (const layer of result.layers) {
    const rgba = await decodeLayer(layer.png, result.width, result.height);
    layers.push({ ...layer, imageData: rgba });
  }
  return encodeStoryColorPsd(composite, layers);
}
async function lineart(task: Extract<StoryColorWorkerRequest["task"], { type: "lineart" }>): Promise<Blob> {
  const source = task.source; memory(source.width * source.height * 28 + 1_048_576, task.retainedBytes);
  if (source.provenance?.origin === "ai-generated" && (source.width < 160 || source.height < 48)) throw new Error("AI 포함 표기를 읽을 수 있도록 160×48px 이상의 원본이 필요해요.");
  const extracted = extractStoryColorLineart(await sourceRgba(source), task.method, task.threshold);
  const target = canvas(source.width, source.height);
  try {
    target.context.putImageData(new ImageData(new Uint8ClampedArray(extracted.data), extracted.width, extracted.height), 0, 0);
    if (source.provenance?.origin === "ai-generated") paintStudioAiDisclosure(target.context, source.width, source.height);
    const blob = await target.element.convertToBlob({ type: "image/png" });
    if (blob.type !== "image/png" || !blob.size || blob.size > STORY_COLOR_LIMITS.maxResultBytes) throw new Error("실제 선화 PNG를 만들지 못했어요.");
    return blob;
  } finally { target.element.width = 0; target.element.height = 0; }
}
async function zip(task: Extract<StoryColorWorkerRequest["task"], { type: "zip" }>): Promise<Blob> {
  const total = task.files.reduce((sum, item) => sum + item.blob.size, 0);
  if (total > STORY_COLOR_LIMITS.maxArchiveBytes) throw new RangeError("ZIP 입력이 128MiB를 넘어요. 완료 이미지를 나눠 내보내 주세요.");
  memory(total * 2 + 1_048_576, task.retainedBytes);
  const entries: Record<string, Uint8Array> = {}; const names = new Set<string>();
  for (const file of task.files) {
    if (!/^[\p{L}\p{N}_. -]+(?:\/[\p{L}\p{N}_. -]+)*$/u.test(file.name) || file.name.includes("..") || names.has(file.name)) throw new Error("ZIP 파일 경로가 중복되거나 안전하지 않아요.");
    names.add(file.name); entries[file.name] = new Uint8Array(await file.blob.arrayBuffer());
  }
  const { zipSync } = await import("fflate"); const bytes = zipSync(entries, { level: 0 });
  if (bytes.length > STORY_COLOR_LIMITS.maxArchiveBytes) throw new RangeError("ZIP 파일이 128MiB를 넘어요. 일부 결과만 선택해 내보내 주세요.");
  return new Blob([Uint8Array.from(bytes).buffer], { type: "application/zip" });
}
export async function runStoryColorWorker(request: StoryColorWorkerRequest): Promise<StoryColorWorkerReply> {
  const { id, task } = request;
  if (task.type === "local") return { id, type: "result", result: await localResult(task) };
  if (task.type === "ai-result") return { id, type: "result", result: await aiResult(task) };
  if (task.type === "ai-depth-input") return { id, type: "depth-input", size: 392, rgba: Uint8ClampedArray.from(await createStoryColorDepthInput(task)) };
  if (task.type === "view") return { id, type: "file", blob: await renderView(task) };
  if (task.type === "psd") return { id, type: "file", blob: await psd(task.result, task.retainedBytes) };
  if (task.type === "zip") return { id, type: "file", blob: await zip(task) };
  if (task.type === "lineart") return { id, type: "file", blob: await lineart(task) };
  memory(task.source.width * task.source.height * 4 + 1_048_576, task.retainedBytes);
  const bitmap = await decodeStoryColorBitmap(task.source); const target = canvas(64, 64);
  try {
    target.context.drawImage(bitmap, 0, 0, 64, 64); const data = target.context.getImageData(0, 0, 64, 64).data;
    const bins = new Map<number, { count: number; r: number; g: number; b: number }>();
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2]; if (data[i + 3] < 128 || Math.max(r, g, b) < 20 || Math.min(r, g, b) > 240) continue;
      const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5); const bin = bins.get(key) ?? { count: 0, r: 0, g: 0, b: 0 }; bin.count++; bin.r += r; bin.g += g; bin.b += b; bins.set(key, bin);
    }
    const chosen = [...bins.values()].sort((a, b) => b.count - a.count)[0];
    if (!chosen) throw new Error("참조에서 대표 색을 찾지 못했어요. 색상값을 직접 지정해 주세요.");
    const r = Math.round(chosen.r / chosen.count), g = Math.round(chosen.g / chosen.count), b = Math.round(chosen.b / chosen.count);
    return { id, type: "palette", baseRgb: [r, g, b], shadowRgb: [Math.round(r * .65), Math.round(g * .65), Math.round(b * .65)], highlightRgb: [Math.round(r + (255 - r) * .4), Math.round(g + (255 - g) * .4), Math.round(b + (255 - b) * .4)] };
  } finally { bitmap.close(); target.element.width = 0; target.element.height = 0; }
}
