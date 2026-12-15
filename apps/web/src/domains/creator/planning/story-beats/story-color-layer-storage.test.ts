import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodePng } from "image-js";
import { createStoryColorArchiveService, validateCompletedStoryColorArchive } from "./story-color-archive";
import { storyColorArchiveManifestSchema, storyColorArchiveRefs } from "./story-color-archive-model";
import { createStoryColorStorage } from "./story-color-storage";
import { normalizeStoryColorLayerViews, storyColorLayerViews, storyColorResultBytes } from "./story-color-output";
import { storyColorHash } from "./story-color-source";
import { colorTestArtifact, colorTestInput, colorTestJob, colorTestLineart, colorTestPng, colorTestPrepared, colorTestResult, colorTestSnapshot, colorTestStorage, COLOR_TEST_SCOPE } from "./story-color-test-fixtures";

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => null, getAuthSessionRevision: () => 0 }));
beforeEach(() => vi.stubGlobal("createImageBitmap", vi.fn(async (blob: Blob): Promise<ImageBitmap> => { const image = decodePng(new Uint8Array(await blob.arrayBuffer())); return { width: image.width, height: image.height, close() {} }; })));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const hash = async (blob: Blob) => storyColorHash(new Uint8Array(await blob.arrayBuffer()));

describe("기본색·기기 명암·별도 표시 합성의 CAS와 archive", () => {
  it.each(["composite", "base", "base-shadow", "base-shadow-highlight"] as const)("%s의 실제 PNG와 영수증·표시 설정을 재접속 및 archive 왕복 후에도 보존한다", async aiOutput => {
    const h = colorTestStorage(), input = await colorTestInput("ai");
    const settings = aiOutput === "composite" ? { mode: input.settings.mode, shading: input.settings.shading, inkThreshold: input.settings.inkThreshold, instruction: input.settings.instruction } : { ...input.settings, aiOutput, instruction: "파란 셔츠" };
    const snapshot = colorTestSnapshot({ ...input, marks: aiOutput === "composite" ? input.marks : [], settings }), artifact = await colorTestArtifact(snapshot);
    const original = colorTestResult(snapshot), pixels = colorTestLineart(); pixels.data.set([200, 100, 50, 255], 0);
    const changed = { ...original, view: { layers: normalizeStoryColorLayerViews(storyColorLayerViews(original).map(layer => ({ ...layer, visible: layer.role !== "highlight", opacity: .5 }))), composite: colorTestPng(pixels) } };
    const result = { ...changed, bytes: storyColorResultBytes(changed) };
    await h.storage.save(COLOR_TEST_SCOPE, { ...colorTestJob(snapshot), phase: "complete", request: colorTestPrepared(snapshot), artifact, remoteJobId: artifact.receipt.jobId, result }, null);
    const restored = (await createStoryColorStorage(h.options).load(COLOR_TEST_SCOPE))[0]; if (!restored?.result?.view) throw new Error("실제 표시 PNG 복원 누락");
    expect(await hash(restored.result.composite)).toBe(await hash(original.composite)); expect(await hash(restored.result.view.composite)).toBe(await hash(result.view.composite));
    expect(await hash(restored.snapshot.source.blob)).toBe(input.source.sha256); expect(restored.result.depth).toEqual(result.depth); expect(restored.result.view.layers).toEqual(result.view.layers);
    const service = createStoryColorArchiveService({ storage: h.storage, actor: () => COLOR_TEST_SCOPE.ownerId, authRevision: () => 1 }), archive = await service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE);
    const viewHash = "sha256:" + await hash(result.view.composite);
    expect(storyColorArchiveRefs(archive.manifest).some(ref => ref.hash === viewHash)).toBe(true);
    const media = new Map(archive.assets.map(asset => [asset.hash, asset.blob])); await validateCompletedStoryColorArchive(archive.manifest, media);
    const target = { ...COLOR_TEST_SCOPE, projectId: "layer-restored-" + aiOutput }; await service.stageCompletedStoryColorArchive(target, archive.manifest, media, () => true);
    const reopened = (await h.storage.load(target))[0]; if (!reopened?.result?.view) throw new Error("archive 표시 PNG 복원 누락");
    expect(reopened.snapshot.marks).toEqual(snapshot.marks); expect(reopened.request).toBeNull(); expect(reopened.remoteJobId).toBeNull(); expect(reopened.detachedComplete).toBe(true);
    if (aiOutput === "composite") { expect(reopened.snapshot.settings.aiOutput).toBeUndefined(); expect(reopened.result.aiOutput).toBeUndefined(); }
    expect(await hash(reopened.result.composite)).toBe(await hash(original.composite)); expect(await hash(reopened.result.view.composite)).toBe(await hash(result.view.composite)); expect(reopened.result.view.layers).toEqual(result.view.layers);
    const record = archive.manifest.records[0]; if (!record?.result.view) throw new Error("archive metadata 누락");
    expect(storyColorArchiveManifestSchema.safeParse({ ...archive.manifest, records: [{ ...record, result: { ...record.result, layers: [...record.result.layers].reverse() } }] }).success).toBe(false);
    if (record.result.depth) expect(storyColorArchiveManifestSchema.safeParse({ ...archive.manifest, records: [{ ...record, result: { ...record.result, depth: { ...record.result.depth, artifactSha256: "f".repeat(64) } } }] }).success).toBe(false);
    const corrupted = new Map(media); corrupted.set(record.result.view.composite.hash, colorTestPng());
    await expect(validateCompletedStoryColorArchive(archive.manifest, corrupted)).rejects.toThrow(/SHA-256|길이|크기/u);
  });
});
