import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodePng } from "image-js";
import { createStoryColorArchiveService, validateCompletedStoryColorArchive } from "./story-color-archive";
import { storyColorArchiveManifestSchema, storyColorArchiveRefs } from "./story-color-archive-model";
import { storyColorScopeKey } from "./story-color-storage";
import { colorTestArtifact, colorTestDeferred, colorTestInput, colorTestJob, colorTestPrepared, colorTestResult, colorTestSnapshot, colorTestStorage, COLOR_TEST_SCOPE } from "./story-color-test-fixtures";
import type { StoryColorJob } from "./story-color-model";
import { storyColorBlobBase64 } from "./story-color-source";

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => null, getAuthSessionRevision: () => 0 }));
beforeEach(() => {
  // 브라우저 ImageBitmap 핸들만 대역으로 둔다. PNG bytes는 image-js가 실제 압축 해독한다.
  vi.stubGlobal("createImageBitmap", vi.fn(async (blob: Blob): Promise<ImageBitmap> => {
    const image = decodePng(new Uint8Array(await blob.arrayBuffer()));
    return { width: image.width, height: image.height, close() {} };
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function harness() {
  const saved = colorTestStorage(), session = { actor: COLOR_TEST_SCOPE.ownerId, revision: 1 };
  const service = createStoryColorArchiveService({ storage: saved.storage, actor: () => session.actor, authRevision: () => session.revision });
  return { ...saved, session, service };
}
async function complete(h: ReturnType<typeof harness>, mode: "local" | "ai" = "local") {
  const snapshot = colorTestSnapshot(await colorTestInput(mode)), artifact = mode === "ai" ? await colorTestArtifact(snapshot) : null;
  const job: StoryColorJob = { ...colorTestJob(snapshot), phase: "complete", request: artifact ? colorTestPrepared(snapshot) : null, remoteJobId: artifact?.receipt.jobId ?? null, artifact, result: colorTestResult(snapshot, artifact?.sha256) };
  return h.storage.save(COLOR_TEST_SCOPE, job, null);
}

describe("완료 채색 원본·레이어의 클라우드 보관 계약", () => {
  it("진행·미확인 요청은 제외하고 완료 원본·참조·AI 산출물만 실제 바이트로 내보낸다", async () => {
    const h = harness(), local = await complete(h), ai = await complete(h, "ai");
    const pending = colorTestJob(colorTestSnapshot(await colorTestInput())); await h.storage.save(COLOR_TEST_SCOPE, pending, null);
    const exported = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE);
    expect(exported.manifest.records.map(record => record.id)).toEqual([local.snapshot.id, ai.snapshot.id]);
    const text = JSON.stringify(exported.manifest);
    for (const key of ["ownerId", "projectId", "remoteJobId", "requestIdempotency", "requestBody", "referenceImages", "phase", "revision"]) expect(text).not.toContain('"' + key + '"');
    expect(exported.manifest.records[1]?.artifact?.receipt).toEqual(ai.artifact?.receipt);
    expect(storyColorArchiveRefs(exported.manifest).length).toBe(exported.assets.length);
    expect(exported.assets.every(asset => asset.blob.size === asset.bytes)).toBe(true);
    const media = new Map(exported.assets.map(asset => [asset.hash, asset.blob])); media.set("other-product-file", new Blob(["외부 소비자가 검증할 파일"]));
    await expect(validateCompletedStoryColorArchive(exported.manifest, media)).resolves.toBeUndefined();
  });

  it("새 작품에만 완료 기록을 복원하고 공급자 영수증은 실행 권한 없는 출처로 남긴다", async () => {
    const h = harness(), before = await complete(h, "ai"), archive = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE);
    const scope = { ...COLOR_TEST_SCOPE, projectId: "restored-color-project" }, media = new Map(archive.assets.map(asset => [asset.hash, asset.blob]));
    await h.service.stageCompletedStoryColorArchive(scope, archive.manifest, media, () => true);
    const restored = (await h.storage.load(scope))[0];
    expect(restored).toMatchObject({ phase: "complete", persisted: true, detachedComplete: true, request: null, remoteJobId: null });
    expect(restored?.snapshot.id).not.toBe(before.snapshot.id); expect(restored?.artifact?.receipt).toEqual(before.artifact?.receipt);
    expect(restored?.snapshot.source.sha256).toBe(before.snapshot.source.sha256); expect(restored?.archivedReferenceTransform?.sourceRect).toEqual(before.request?.sourceRect);
    expect((await h.service.exportCompletedStoryColorArchive(scope)).manifest.records[0]?.referenceTransform).toEqual(archive.manifest.records[0]?.referenceTransform);
    const raw = h.values.get(storyColorScopeKey(scope));
    await expect(h.service.stageCompletedStoryColorArchive(scope, archive.manifest, media, () => true)).rejects.toThrow(/대상 작품/u);
    expect(h.values.get(storyColorScopeKey(scope))).toBe(raw);
  });

  it("빈 완료 기록의 contentKey도 작업 도중 새 완료 결과가 생기면 바뀐다", async () => {
    const h = harness(), before = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE);
    expect(before.manifest.records).toEqual([]); expect(before.contentKey).toMatch(/^[a-f0-9]{64}$/u);
    await complete(h); const after = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE);
    expect(after.contentKey).not.toBe(before.contentKey); expect((await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE)).contentKey).toBe(after.contentKey);
  });

  it("클립보드 원본과 공용 에셋의 권리·AI 출처를 완료 archive에 함께 유지한다", async () => {
    const h = harness(), input = await colorTestInput();
    const reference = { ...input.source, provenance: { schemaVersion: 1 as const, origin: "ai-generated" as const, sourceSha256: input.source.sha256 }, origin: { kind: "device-asset" as const, assetId: "shared-ref", contentHash: "sha256:" + input.source.sha256, originalKind: "ai", rights: { sourceKind: "ai-generated" as const, sourceId: "provider-original", licenseId: "fixture-license", licenseLabel: "실제 보관 문구", licenseUrl: null, attributionRequired: true, attributionText: "출처 원문", rightsConfirmed: true } } };
    const snapshot = colorTestSnapshot({ ...input, source: { ...input.source, origin: { kind: "clipboard", capturedAtIso: "2026-12-09T00:00:00.000Z" } }, palettes: input.palettes.map(palette => palette.label === "A" ? { ...palette, reference } : palette) });
    await h.storage.save(COLOR_TEST_SCOPE, { ...colorTestJob(snapshot), phase: "complete", result: colorTestResult(snapshot) }, null);
    const archive = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE), record = archive.manifest.records[0];
    expect(record?.source.origin).toEqual(snapshot.source.origin); expect(record?.palettes[0]?.reference?.origin).toEqual(reference.origin);
    const scope = { ...COLOR_TEST_SCOPE, projectId: "origin-restored" };
    await h.service.stageCompletedStoryColorArchive(scope, archive.manifest, new Map(archive.assets.map(asset => [asset.hash, asset.blob])), () => true);
    const restored = (await h.storage.load(scope))[0]; expect(restored?.snapshot.source.origin).toEqual(snapshot.source.origin); expect(restored?.snapshot.palettes[0]?.reference?.provenance?.origin).toBe("ai-generated");
  });

  it("첫 AI 참조의 실제 원본은 복원하되 과거 작업 의존 ID와 요청 권한은 되살리지 않는다", async () => {
    const h = harness(), first = await complete(h, "ai"); if (!first.artifact) throw new Error("첫 완료 원본 누락");
    const input = await colorTestInput("ai"), reference = { ...first.snapshot.source, blob: first.artifact.blob, sha256: first.artifact.sha256, provenance: { schemaVersion: 1 as const, origin: "ai-generated" as const, sourceSha256: first.artifact.sha256 } };
    const snapshot = { ...colorTestSnapshot({ ...input, settings: { ...input.settings, carryFirstAi: true } }), firstAiJobId: first.snapshot.id, firstAiReference: reference }, prepared = colorTestPrepared(snapshot), artifact = await colorTestArtifact(snapshot);
    const image = { contentType: "image/png" as const, base64: await storyColorBlobBase64(reference.blob) }, request = { ...prepared, body: { ...prepared.body, references: [image, image, image, image] }, firstAiReferenceSha256: reference.sha256 };
    await h.storage.save(COLOR_TEST_SCOPE, { ...colorTestJob(snapshot), phase: "complete", request, artifact, remoteJobId: artifact.receipt.jobId, result: colorTestResult(snapshot, artifact.sha256) }, null);
    const archive = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE); expect(JSON.stringify(archive.manifest)).not.toContain("firstAiJobId"); expect(archive.manifest.records[1]?.firstAiReference?.sha256).toBe(reference.sha256);
    const scope = { ...COLOR_TEST_SCOPE, projectId: "first-ref-restored" };
    await h.service.stageCompletedStoryColorArchive(scope, archive.manifest, new Map(archive.assets.map(asset => [asset.hash, asset.blob])), () => true);
    const restored = (await h.storage.load(scope))[1]; expect(restored?.snapshot.firstAiJobId).toBeUndefined(); expect(restored?.snapshot.firstAiReference?.sha256).toBe(reference.sha256); expect(restored?.request).toBeNull(); expect(restored?.remoteJobId).toBeNull();
  });

  it("strict metadata에 요청 권한을 끼우거나 실제 원본 bytes를 바꾸면 게시 전에 거절한다", async () => {
    const h = harness(); await complete(h); const archive = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE), first = archive.manifest.records[0];
    if (!first) throw new Error("완료 기록 fixture 누락");
    expect(storyColorArchiveManifestSchema.safeParse({ ...archive.manifest, records: [{ ...first, request: { requestId: crypto.randomUUID() } }] }).success).toBe(false);
    const media = new Map(archive.assets.map(asset => [asset.hash, asset.blob])), asset = archive.assets[0]; if (!asset) throw new Error("완료 bytes 누락");
    const changed = new Uint8Array(await asset.blob.arrayBuffer()); changed[changed.length - 1] ^= 1; media.set(asset.hash, new Blob([changed.buffer], { type: asset.mime }));
    const scope = { ...COLOR_TEST_SCOPE, projectId: "corrupt-restore" };
    await expect(h.service.stageCompletedStoryColorArchive(scope, archive.manifest, media, () => true)).rejects.toThrow(/SHA-256/u);
    expect(h.values.has(storyColorScopeKey(scope))).toBe(false);
  });

  it("복원 이후 다른 저장이 생기면 rollback은 그 head와 원본을 보존한다", async () => {
    const h = harness(); await complete(h); const archive = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE);
    const scope = { ...COLOR_TEST_SCOPE, projectId: "restore-then-edit" }, media = new Map(archive.assets.map(asset => [asset.hash, asset.blob]));
    const stage = await h.service.stageCompletedStoryColorArchive(scope, archive.manifest, media, () => true), restored = (await h.storage.load(scope))[0]; if (!restored) throw new Error("복원 누락");
    await h.storage.save(scope, { ...restored, error: "명시적으로 다시 보관한 revision" }, restored.revision);
    const raw = h.values.get(storyColorScopeKey(scope)); await expect(stage.rollback()).rejects.toThrow(/바뀌어/u); expect(h.values.get(storyColorScopeKey(scope))).toBe(raw);
    await h.cas.sweep({ graceMs: 0 }); expect((await h.storage.load(scope))[0]?.result).toBeTruthy();
  });

  it("자기 최초 복원만 rollback하며 다른 작품이 참조한 원본 bytes는 지우지 않는다", async () => {
    const h = harness(), original = await complete(h), archive = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE);
    const scope = { ...COLOR_TEST_SCOPE, projectId: "rollback-new-project" }, media = new Map(archive.assets.map(asset => [asset.hash, asset.blob]));
    const stage = await h.service.stageCompletedStoryColorArchive(scope, archive.manifest, media, () => true); await stage.rollback(); await stage.rollback();
    expect(h.values.has(storyColorScopeKey(scope))).toBe(false); await h.cas.sweep({ graceMs: 0 });
    expect((await h.storage.load(COLOR_TEST_SCOPE))[0]?.snapshot.source.sha256).toBe(original.snapshot.source.sha256);
  });

  it("metadata를 쓴 직후 취소·scope 변경은 자기 복원 head만 회수한다", async () => {
    for (const mode of ["abort", "guard"] as const) {
      const h = harness(); await complete(h); const archive = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE), controller = new AbortController(); let current = true;
      const scope = { ...COLOR_TEST_SCOPE, projectId: "cancelled-" + mode }, key = storyColorScopeKey(scope), set = h.kv.set;
      vi.spyOn(h.kv, "set").mockImplementation(async (name, value) => { await set(name, value); if (name === key) { if (mode === "abort") controller.abort(); else current = false; } });
      await expect(h.service.stageCompletedStoryColorArchive(scope, archive.manifest, new Map(archive.assets.map(asset => [asset.hash, asset.blob])), () => current, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
      expect(h.values.has(key)).toBe(false); expect((await h.storage.load(COLOR_TEST_SCOPE))[0]?.result).toBeTruthy();
    }
  });

  it("같은 계정 A→B→A에서도 이전 해독 결과는 새 복원에 게시하지 않는다", async () => {
    const h = harness(); await complete(h); const archive = await h.service.exportCompletedStoryColorArchive(COLOR_TEST_SCOPE), gate = colorTestDeferred<ImageBitmap>();
    const decoder = vi.fn(() => gate.promise); vi.stubGlobal("createImageBitmap", decoder);
    const scope = { ...COLOR_TEST_SCOPE, projectId: "aba-restore" };
    const running = h.service.stageCompletedStoryColorArchive(scope, archive.manifest, new Map(archive.assets.map(asset => [asset.hash, asset.blob])), () => true);
    await vi.waitFor(() => expect(decoder).toHaveBeenCalled()); h.session.revision += 2; gate.resolve({ width: 160, height: 80, close() {} });
    await expect(running).rejects.toMatchObject({ name: "AbortError" }); expect(h.values.has(storyColorScopeKey(scope))).toBe(false);
  });
});
