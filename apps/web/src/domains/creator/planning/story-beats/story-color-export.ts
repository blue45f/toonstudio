import { translateNow } from "@/shared/lib/i18n";
import { STORY_COLOR_ERROR_KEYS } from "./story-color-errors";
import { assertStoryColorActive, STORY_COLOR_LIMITS, storyColorJobInputSources, storyColorSourcesBytes, type StoryColorJob, type StoryColorSource } from "./story-color-model";
import { storyColorRenderedLayers, type StoryColorLayerView } from "./story-color-output";
import { runStoryColorTask } from "./story-color-worker-client";
import { decodeStoryColorLayer, storyColorHash } from "./story-color-source";
import type { StoryColorLineartMethod } from "./story-color-lineart";

export function storyColorFileName(name: string): string { return name.normalize("NFKC").replace(/[^\p{L}\p{N}_ .-]/gu, "-").replace(/\.\./gu, "-").replace(/^\.+/u, "").trim().slice(0, 70) || "coloring"; }
export function storyColorOriginalExtension(mime: string): string { return mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "png"; }
export function storyColorRetainedBytes(jobs: readonly StoryColorJob[]): number { return storyColorSourcesBytes(jobs.flatMap(job => storyColorJobInputSources(job.snapshot))) + jobs.reduce((sum, job) => sum + (job.result?.bytes ?? 0) + (job.artifact?.blob.size ?? 0), 0); }
/** 단독 선화 추출은 명도/윤곽 로컬 처리이며 원본과 처리 영수증을 같은 ZIP에 보존한다. */
export async function storyColorLineartArchive(source: StoryColorSource, method: StoryColorLineartMethod, threshold: number, retainedBytes: number, signal?: AbortSignal): Promise<Blob> {
  const response = await runStoryColorTask({ type: "lineart", source, method, threshold, retainedBytes }, signal);
  if (response.type !== "file" || response.blob.type !== "image/png") throw new Error("실제 선화 PNG를 확인하지 못했어요.");
  const bitmap = await decodeStoryColorLayer(response.blob, source.width, source.height, signal); bitmap.close();
  const originalSha256 = storyColorHash(new Uint8Array(await source.blob.arrayBuffer()));
  if (originalSha256 !== source.sha256) throw new Error("선화 추출의 원본 바이트가 바뀌었어요.");
  const outputSha256 = storyColorHash(new Uint8Array(await response.blob.arrayBuffer())); assertStoryColorActive(signal);
  const manifest = { schemaVersion: 1, operation: "local-lineart-extraction", method, threshold, semanticAiExtraction: false, originalBytesPreserved: true, width: source.width, height: source.height,
    source: { name: source.name, sha256: source.sha256, mime: source.mime, bytes: source.blob.size, provenance: source.provenance ?? { schemaVersion: 1, origin: "unknown" }, origin: source.origin ?? null },
    output: { path: "lineart.png", sha256: outputSha256, bytes: response.blob.size, mime: "image/png", aiDisclosurePainted: source.provenance?.origin === "ai-generated" }, c2paSignaturesValidated: false, synthIdPersistenceGuaranteed: false };
  const files = [{ name: "lineart.png", blob: response.blob }, { name: "original." + storyColorOriginalExtension(source.mime), blob: source.blob }, { name: "manifest.json", blob: new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" }) }];
  const bytes = files.reduce((sum, file) => sum + file.blob.size, 0);
  const zipped = await runStoryColorTask({ type: "zip", files, retainedBytes: retainedBytes + bytes }, signal);
  if (zipped.type !== "file" || zipped.blob.type !== "application/zip") throw new Error("선화 PNG·원본 ZIP을 확인하지 못했어요."); assertStoryColorActive(signal); return zipped.blob;
}
export async function storyColorPsd(job: StoryColorJob, retainedBytes: number, signal?: AbortSignal): Promise<Blob> {
  if (!job.result) throw new Error("내보낼 실제 채색 레이어가 없어요.");
  const reply = await runStoryColorTask({ type: "psd", result: job.result, retainedBytes }, signal);
  if (reply.type !== "file" || reply.blob.type !== "image/vnd.adobe.photoshop") throw new Error("PSD 파일을 확인하지 못했어요."); assertStoryColorActive(signal); return reply.blob;
}
/** 실제 PSD와 원본 바이트를 함께 담는다. 출처 서명/워터마크 보존 검증을 주장하지 않는다. */
export async function storyColorPsdArchive(jobs: readonly StoryColorJob[], retainedBytes: number, signal?: AbortSignal): Promise<Blob> {
  if (!jobs.length || jobs.length > STORY_COLOR_LIMITS.maxJobs || jobs.some(job => !job.result)) throw new Error("실제 결과가 있는 채색 작업 1~24개를 선택해 주세요.");
  const files: { name: string; blob: Blob }[] = []; const records = []; const originals = new Map<string, StoryColorSource>(); let total = 0;
  const add = async (name: string, blob: Blob) => {
    assertStoryColorActive(signal); if (total + blob.size > STORY_COLOR_LIMITS.maxArchiveBytes) throw new Error("PSD ZIP이 128MiB를 넘어요. 완료 작업을 나눠 내보내 주세요.");
    const bytes = new Uint8Array(await blob.arrayBuffer()); assertStoryColorActive(signal); files.push({ name, blob }); total += blob.size; return { path: name, bytes: blob.size, sha256: storyColorHash(bytes), mime: blob.type };
  };
  for (const [index, job] of jobs.entries()) {
    const result = job.result; if (!result) throw new Error("완료 이미지가 사라져 ZIP을 중단했어요.");
    const directory = String(index + 1).padStart(3, "0") + "-" + storyColorFileName(job.snapshot.source.name);
    const psd = await storyColorPsd(job, retainedBytes + total, signal); const psdRecord = await add(directory + "/coloring.psd", psd);
    const pngRecord = await add(directory + "/composite.png", result.composite);
    for (const original of storyColorJobInputSources(job.snapshot)) originals.set(original.sha256, original);
    const aiOriginal = job.artifact ? await add(directory + "/provider-original." + storyColorOriginalExtension(job.artifact.blob.type), job.artifact.blob) : null;
    records.push({ projectId: job.snapshot.scope.projectId, jobId: job.snapshot.id, createdAtIso: job.snapshot.createdAtIso, source: { name: job.snapshot.source.name, sha256: job.snapshot.source.sha256, width: job.snapshot.source.width, height: job.snapshot.source.height, provenance: job.snapshot.source.provenance ?? { schemaVersion: 1, origin: "unknown" }, origin: job.snapshot.source.origin ?? null }, firstAiReference: job.snapshot.firstAiReference ? { sha256: job.snapshot.firstAiReference.sha256, provenance: job.snapshot.firstAiReference.provenance } : null, settings: job.snapshot.settings, marks: job.snapshot.marks, palettes: job.snapshot.palettes.map(palette => ({ label: palette.label, baseRgb: palette.baseRgb, shadowRgb: palette.shadowRgb, highlightRgb: palette.highlightRgb, referenceSha256: palette.reference?.sha256 ?? null })), mode: result.mode, provenance: result.provenance, width: result.width, height: result.height, alignment: result.alignment, layerOrderTopToBottom: result.layers.map(layer => ({ role: layer.role, name: layer.name, blendMode: layer.blendMode, opacity: layer.opacity, clipping: layer.clipping, locked: layer.locked })), statistics: result.statistics, psd: psdRecord, composite: pngRecord, aiOriginal, aiReceipt: job.artifact?.receipt ?? null, referenceTransform: job.request ? { sourceRect: job.request.sourceRect, width: job.request.referenceWidth, height: job.request.referenceHeight } : job.archivedReferenceTransform ?? null });
  }
  const sourceRecords = [];
  for (const source of originals.values()) { const record = await add("originals/" + source.sha256 + "." + storyColorOriginalExtension(source.mime), source.blob); if (record.sha256 !== source.sha256) throw new Error("ZIP 원본 바이트의 해시가 달라요."); sourceRecords.push({ ...record, sourceName: source.name, provenance: source.provenance ?? { schemaVersion: 1, origin: "unknown" }, origin: source.origin ?? null }); }
  const manifest = { version: 1, kind: "toonstudio-coloring-originals-and-layers", originalBytesPreserved: true, c2paSignaturesValidated: false, synthIdPersistenceGuaranteed: false, notice: "원본 파일의 SHA-256 무결성과 실제 래스터 레이어만 기록한다. 서명 유효성 또는 파생 출력의 워터마크 지속성을 보장하지 않는다. AI 색상은 완성 채색 한 레이어이며 밑색/음영 분리 산출물이 아니다.", originals: sourceRecords, records };
  await add("manifest.json", new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" }));
  const reply = await runStoryColorTask({ type: "zip", files, retainedBytes: retainedBytes + total }, signal);
  if (reply.type !== "file" || reply.blob.type !== "application/zip") throw new Error("실제 PSD ZIP을 확인하지 못했어요."); assertStoryColorActive(signal); return reply.blob;
}
/** 개별 층 픽셀은 바꾸지 않고 AI 출처·혼합·표시 설정을 같은 ZIP의 sidecar로 전달한다. */
export async function storyColorLayerPngArchive(job: StoryColorJob, role: StoryColorLayerView["role"], retainedBytes: number, signal?: AbortSignal): Promise<Blob> {
  const result = job.result, layer = result?.layers.find(value => value.role === role);
  if (!result || !layer) throw new Error(STORY_COLOR_ERROR_KEYS.layerMissing);
  const bitmap = await decodeStoryColorLayer(layer.png, result.width, result.height, signal); bitmap.close();
  const sha256 = storyColorHash(new Uint8Array(await layer.png.arrayBuffer())); assertStoryColorActive(signal);
  const displayed = storyColorRenderedLayers(result).find(value => value.role === role);
  const manifest = { schemaVersion: 1, kind: "coloring-layer-png", role, sha256, width: result.width, height: result.height, originalPixelsPreserved: true,
    sourceSha256: result.sourceSha256, aiOutput: result.aiOutput ?? (result.mode === "ai" ? "composite" : null), provenance: result.provenance, depth: result.depth ?? null,
    providerOriginalSha256: job.artifact?.sha256 ?? null, providerReceipt: job.artifact?.receipt ?? null,
    blendMode: layer.blendMode, clipping: layer.clipping, opacity: displayed?.opacity ?? layer.opacity, visible: displayed?.visible ?? true,
    notice: translateNow("studio.imageAdjustments.storyColor.layerNotice") };
  const files = [{ name: role + ".png", blob: layer.png }, { name: "provenance.json", blob: new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" }) }];
  const reply = await runStoryColorTask({ type: "zip", files, retainedBytes: retainedBytes + files.reduce((sum, value) => sum + value.blob.size, 0) }, signal);
  if (reply.type !== "file" || reply.blob.type !== "application/zip") throw new Error(STORY_COLOR_ERROR_KEYS.layerZip); assertStoryColorActive(signal); return reply.blob;
}
export function downloadStoryColorFile(blob: Blob, name: string, signal?: AbortSignal, isCurrent?: () => boolean): void {
  assertStoryColorActive(signal); if (isCurrent?.() === false) throw new DOMException("계정·작품이 바뀌어 다운로드하지 않았어요.", "AbortError");
  if (!blob.size || blob.size > STORY_COLOR_LIMITS.maxArchiveBytes) throw new Error("내려받을 파일이 없거나 128MiB를 넘어요.");
  const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = name; link.rel = "noopener"; document.body.append(link);
  try { assertStoryColorActive(signal); if (isCurrent?.() === false) throw new DOMException("다운로드를 중단했어요.", "AbortError"); link.click(); }
  finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000); }
}
