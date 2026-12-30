import { Image, encodePng } from "image-js";
import type { LayeredStageGenerationResponse, LayeredStageStatus } from "@toonstudio/contracts/layered-stage-pipeline";
import { DEFAULT_CHARACTER_PALETTES, type UnderpaintingImageLike } from "../../fill/studio-underpainting-three-layer-engine";
import { STORY_COLOR_LABELS, DEFAULT_STORY_COLOR_SETTINGS, type StoryColorAiArtifact, type StoryColorAiPrepared, type StoryColorInput, type StoryColorJob, type StoryColorLayer, type StoryColorResult, type StoryColorScope, type StoryColorSnapshot, type StoryColorSource } from "./story-color-model";
import { storyColorHash } from "./story-color-source";
import { createStudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../../wasm64/core-runtime/studio-opfs-filesystem";
import { createStoryColorStorage } from "./story-color-storage";
import { storyColorAiOutput, storyColorExpectedRoles, storyColorNeedsDepth } from "./story-color-output";

export const COLOR_TEST_SCOPE: StoryColorScope = { ownerId: "color-owner", projectId: "color-project" };
export const COLOR_TEST_DATE = "2026-12-09T03:00:00.000Z";
export function colorTestLineart(width = 160, height = 80): UnderpaintingImageLike {
  const data = new Uint8ClampedArray(width * height * 4); data.fill(255);
  const ink = (x: number, y: number) => data.set([12, 12, 12, 255], (y * width + x) * 4);
  const mid = Math.floor(width / 2);
  for (let x = 3; x < width - 3; x++) { ink(x, 3); ink(x, height - 4); }
  for (let y = 3; y < height - 3; y++) { ink(3, y); ink(mid, y); ink(width - 4, y); }
  return { width, height, data };
}
export function colorTestPng(image: UnderpaintingImageLike = colorTestLineart()): Blob {
  const bytes = encodePng(new Image(image.width, image.height, { colorModel: "RGBA", data: Uint8Array.from(image.data) }));
  return new Blob([Uint8Array.from(bytes).buffer], { type: "image/png" });
}
export async function colorTestSource(image = colorTestLineart(), knownAi = false): Promise<StoryColorSource> {
  const blob = colorTestPng(image), sha256 = storyColorHash(new Uint8Array(await blob.arrayBuffer()));
  return { id: crypto.randomUUID(), name: "원본 선화.png", blob, sha256, width: image.width, height: image.height, mime: "image/png", provenance: { schemaVersion: 1, origin: knownAi ? "ai-generated" : "unknown", sourceSha256: sha256 } };
}
export async function colorTestInput(mode: "local" | "ai" = "local", image = colorTestLineart()): Promise<StoryColorInput> {
  return { source: await colorTestSource(image), marks: [{ label: "A", x: .25, y: .5 }, { label: "B", x: .75, y: .5 }], palettes: STORY_COLOR_LABELS.map(label => ({ ...DEFAULT_CHARACTER_PALETTES[label] })), settings: { ...DEFAULT_STORY_COLOR_SETTINGS, mode } };
}
export function colorTestSnapshot(input: StoryColorInput, scope = COLOR_TEST_SCOPE): StoryColorSnapshot { return { ...input, id: crypto.randomUUID(), scope, createdAtIso: COLOR_TEST_DATE }; }
export function colorTestJob(snapshot: StoryColorSnapshot): StoryColorJob { return { snapshot, phase: "prepared", error: null, request: null, remoteJobId: null, artifact: null, result: null, revision: 0, persisted: false }; }
export const COLOR_TEST_STATUS: LayeredStageStatus = {
  configured: true, provider: "fixture-provider", model: "fixture-image-model", width: 160, height: 80, userDailyLimit: 10,
  references: { configured: true, model: "fixture-reference-model", maxReferences: 4, maxEdge: 512 },
  account: { planId: "free", credits: { available: 0, reserved: 0 } },
  commercialRights: { status: "unknown", planAtGeneration: "free", commercialUseAllowed: null, retroactiveUpgradeAllowed: false, rightsNoticeKo: "검증용 공급자이며 실제 공급자 호출을 하지 않아요." },
  billing: { mode: "free-pool", creditsPerImage: 0, externalPaidFallback: false }, quality: { applied: "provider-default", selectable: false },
};
export function colorTestPrepared(snapshot: StoryColorSnapshot): StoryColorAiPrepared {
  return { body: { requestId: snapshot.id, projectId: snapshot.scope.projectId, targetStages: ["coloring"], regionMask: { kind: "rect", x: 0, y: 0, width: snapshot.source.width, height: snapshot.source.height }, characterId: null, sceneInstruction: "테스트 원본과 실제 팔레트를 사용한 채색", backgroundReferenceRef: null }, sourceRect: { x: 0, y: 0, width: snapshot.source.width, height: snapshot.source.height }, referenceWidth: snapshot.source.width, referenceHeight: snapshot.source.height };
}
export async function colorTestResponse(snapshot: StoryColorSnapshot, status: "complete" | "processing" = "complete"): Promise<LayeredStageGenerationResponse> {
  const bytes = new Uint8Array(await snapshot.source.blob.arrayBuffer());
  const asset = { id: "color-result", stage: "coloring" as const, base64: btoa(String.fromCharCode(...bytes)), contentType: "image/png" as const, width: snapshot.source.width, height: snapshot.source.height, provider: "fixture-provider", model: "fixture-image-model" };
  return { jobId: "ls_" + "a".repeat(64), requestId: snapshot.id, status, assets: status === "complete" ? [asset] : [], failures: [], commercialRights: COLOR_TEST_STATUS.commercialRights, settlement: { billingMode: "free-pool", quotedCredits: 0, reservedCredits: 0, committedCredits: 0, releasedCredits: 0, deliveredSheets: status === "complete" ? 1 : 0 }, quality: { requested: "standard", applied: "provider-default", selectable: false } };
}
export async function colorTestArtifact(snapshot: StoryColorSnapshot): Promise<StoryColorAiArtifact> {
  const response = await colorTestResponse(snapshot); const source = snapshot.source;
  return { blob: source.blob, sha256: source.sha256, width: source.width, height: source.height, receipt: { jobId: response.jobId, requestId: response.requestId, assetId: "color-result", provider: "fixture-provider", model: "fixture-image-model", commercialRights: response.commercialRights, settlement: response.settlement, quality: response.quality } };
}
/** 상태·저장 경계 테스트의 명시적 Worker 대역. 실제 픽셀 채색은 별도 엔진/브라우저 테스트가 맡는다. */
export function colorTestResult(snapshot: StoryColorSnapshot, artifactSha256 = snapshot.source.sha256): StoryColorResult {
  const knownAi = snapshot.settings.mode === "ai" || snapshot.source.provenance?.origin === "ai-generated";
  const image = colorTestLineart(snapshot.source.width, snapshot.source.height), png = colorTestPng(image);
  const output = storyColorAiOutput(snapshot.settings);
  const roles = storyColorExpectedRoles(snapshot.settings.mode, knownAi, output);
  const layers: StoryColorLayer[] = roles.map(role => ({ role, name: role, blendMode: role === "lineart" || role === "shadow" ? "multiply" : role === "highlight" ? "screen" : "normal", opacity: 1, clipping: role === "shadow" || role === "highlight", locked: role === "lineart", png }));
  return { sourceSha256: snapshot.source.sha256, width: image.width, height: image.height, mode: snapshot.settings.mode, provenance: { schemaVersion: 1, origin: knownAi ? "ai-generated" : "unknown", sourceSha256: snapshot.settings.mode === "ai" ? artifactSha256 : snapshot.source.sha256 }, composite: png, layers, bytes: png.size * (layers.length + 1), statistics: snapshot.settings.mode === "ai" ? null : { painted: 1, shadow: 0, highlight: 0, tiles: 1 }, alignment: snapshot.settings.mode === "ai" ? "provider-reference-crop-to-source" : "native-source",
    ...(snapshot.settings.mode === "ai" && output !== "composite" ? { aiOutput: output } : {}),
    ...(snapshot.settings.mode === "ai" && storyColorNeedsDepth(output) ? { depth: { provider: "toonstudio-on-device" as const, model: "explicit-unit-depth-fixture-not-inference", modelSha256: "sha256:" + "a".repeat(64), artifactSha256, inputSize: 392 as const, elapsedMs: 1 } } : {}),
  };
}
export function colorTestDeferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("지연 fixture 초기화 누락"); };
  let reject: (cause: unknown) => void = () => { throw new Error("지연 fixture 초기화 누락"); };
  const promise = new Promise<T>((accept, fail) => { resolve = accept; reject = fail; }); return { promise, resolve, reject };
}
export function colorTestStorage() {
  const values = new Map<string, string>();
  const kv = { get: async (key: string) => values.get(key) ?? null, set: async (key: string, value: string) => { values.set(key, value); }, delete: async (key: string) => { values.delete(key); } };
  const fs = createStudioOpfsMemoryFileSystem(), cas = createStudioOpfsAssetStore({ fs });
  const options = { metadata: async () => kv, assets: async () => cas };
  return { values, kv, fs, cas, options, storage: createStoryColorStorage(options) };
}
