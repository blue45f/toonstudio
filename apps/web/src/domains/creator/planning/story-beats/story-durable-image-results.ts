import { z } from "zod";
import { zipSync, strToU8 } from "fflate";
import { downloadPersonalInferenceArtifact } from "../../ai/personal-inference-client";
import { storyInferenceReferenceSchema } from "../../ai/personal-story-inference-contract";
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import type { StoryDurableReceipt } from "./story-durable-image-storage";
import { decodeStoryImage, readStoryImageFile } from "./story-image-raster";
import { storyDurableInputKey } from "./story-durable-image-plan";
import { STORY_DOCUMENT_MAX_CHARS } from "./story-beat-device-store";

const manifestSchema = z.object({ version: z.literal(1), mode: z.literal("storyboard-images"), model: z.string().min(1).max(200), adapter: z.string().min(1).max(200), disclosure: z.string().max(1000),
  items: z.array(z.object({ id: z.string(), kind: z.enum(["asset", "cut"]), name: z.string().regex(/^(?:asset|cut)-\d{3}\.png$/u), width: z.number().int().positive(), height: z.number().int().positive(), sha256: z.string().regex(/^[a-f0-9]{64}$/u), seed: z.number().int(), prompt: z.string().max(2000), references: z.array(storyInferenceReferenceSchema).max(8) }).strict()).max(48),
}).strict();
export interface StoryDurableResults { images: Map<string, StoryCutImage>; files: Record<string, Uint8Array> }
export async function readStoryDurableResults(receipt: StoryDurableReceipt, signal: AbortSignal, download = downloadPersonalInferenceArtifact): Promise<StoryDurableResults> {
  const job = receipt.job;
  if (job?.state !== "succeeded") throw new Error("완료된 생성 결과가 필요해요.");
  const manifestArtifact = job.artifacts.find((artifact) => artifact.name === "storyboard-images.json");
  if (!manifestArtifact || manifestArtifact.mime !== "application/json" || manifestArtifact.bytes > 512 * 1024) throw new Error("생성 결과 목록을 확인하지 못했어요.");
  const manifestBlob = await download(job, manifestArtifact, signal, () => {}, receipt.scope);
  const manifestText = await manifestBlob.text();
  const manifest = manifestSchema.parse(JSON.parse(manifestText));
  if (manifest.items.length !== receipt.targets.length || new Set(manifest.items.map((item) => item.id)).size !== manifest.items.length || new Set(manifest.items.map((item) => item.name)).size !== manifest.items.length) throw new Error("생성 결과 개수나 식별자가 요청과 달라요.");
  const images = new Map<string, StoryCutImage>();
  const files: Record<string, Uint8Array> = { "storyboard-images.json": strToU8(manifestText) };
  let bytes = manifestArtifact.bytes;
  for (const [index, target] of receipt.targets.entries()) {
    signal.throwIfAborted();
    const entry = manifest.items.find((item) => item.id === target.id); const input = receipt.request.items[index];
    if (!entry || entry.kind !== target.kind || entry.name !== `${target.kind}-${String(index).padStart(3, "0")}.png` || entry.width !== input.width || entry.height !== input.height || entry.prompt !== input.prompt || entry.seed !== receipt.request.seed + index || JSON.stringify(entry.references) !== JSON.stringify(input.references)) throw new Error("생성 이미지의 요청 정보가 달라 적용하지 않았어요.");
    const artifact = job.artifacts.find((item) => item.name === entry.name);
    if (!artifact || artifact.mime !== "image/png" || artifact.sha256 !== entry.sha256 || artifact.bytes > 12 * 1024 * 1024) throw new Error("검증된 PNG 원본을 찾지 못했어요.");
    bytes += artifact.bytes; if (bytes > 96 * 1024 * 1024) throw new Error("한 번에 받을 수 있는 결과는 96MiB까지예요. Creator Runtime에서 원본을 개별 저장해 주세요.");
    const blob = await download(job, artifact, signal, () => {}, receipt.scope);
    const dataUrl = await readStoryImageFile(new File([blob], entry.name, { type: "image/png" }), signal);
    const dimensions = await decodeStoryImage(dataUrl, signal);
    if (dimensions.width !== entry.width || dimensions.height !== entry.height) throw new Error("생성 이미지의 실제 크기가 요청과 달라요.");
    files[entry.name] = new Uint8Array(await blob.arrayBuffer());
    images.set(target.id, { dataUrl, width: entry.width, height: entry.height, model: manifest.model, provider: "personal-runtime", prompt: entry.prompt, createdAtIso: new Date().toISOString(), inputFingerprint: receipt.inputKey });
  }
  return { images, files };
}
export function applyStoryDurableResults(document: PlotrDocumentState, receipt: StoryDurableReceipt, results: StoryDurableResults): PlotrDocumentState {
  if (document.projectId !== receipt.projectId || storyDurableInputKey(document) !== receipt.inputKey || results.images.size !== receipt.targets.length) throw new Error("생성 시작 후 원고가 바뀌었어요. 결과 ZIP을 받아 필요한 이미지를 직접 가져오세요.");
  const byTarget = new Map(receipt.targets.map((target) => [`${target.kind}/${target.targetId}`, results.images.get(target.id)]));
  if ([...byTarget.values()].some((image) => !image)) throw new Error("생성 결과가 빠져 원고를 바꾸지 않았어요.");
  const next = { ...document, assets: document.assets.map((asset) => byTarget.has(`asset/${asset.id}`) ? { ...asset, generatedImage: byTarget.get(`asset/${asset.id}`)! } : asset),
    cuts: document.cuts.map((cut) => byTarget.has(`cut/${cut.id}`) ? { ...cut, generatedImage: byTarget.get(`cut/${cut.id}`)!, renderReady: true, renderedPrompt: byTarget.get(`cut/${cut.id}`)!.prompt } : cut) };
  if (JSON.stringify(next).length > STORY_DOCUMENT_MAX_CHARS) throw new Error("결과를 합치면 원고 저장 한도를 넘어요. ZIP으로 원본을 받고 회차를 나눠 주세요.");
  return next;
}
export function archiveStoryDurableResults(results: StoryDurableResults): Blob {
  const bytes = zipSync(results.files, { level: 0 }); return new Blob([Uint8Array.from(bytes).buffer], { type: "application/zip" });
}

/** A receipt alone is insufficient: a failed draft save must still allow reapplying its originals after reload. */
export function storyDurableResultsPresent(document: PlotrDocumentState, receipt: StoryDurableReceipt): boolean {
  if (document.projectId !== receipt.projectId) return false;
  return receipt.targets.every((target) => {
    const image = target.kind === "cut" ? document.cuts.find((cut) => cut.id === target.targetId)?.generatedImage : document.assets.find((asset) => asset.id === target.targetId)?.generatedImage;
    return image?.provider === "personal-runtime" && image.inputFingerprint === receipt.inputKey;
  });
}
