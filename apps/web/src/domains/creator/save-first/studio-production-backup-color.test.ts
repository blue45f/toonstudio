// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decode } from "image-js";
import { createStudioProject, readStudioProjectLibrary, STUDIO_PROJECT_LIBRARY_STORAGE_KEY } from "../project/project-library-store";
import type { GeneratedVideoProjectRepository } from "../generative/generated-video-project-storage";
import { storyColorArchiveManifestSchema, storyColorArchiveRefSchema, type StoryColorArchiveRef } from "../planning/story-beats/story-color-archive-model";
import type { exportCompletedStoryColorArchive, stageCompletedStoryColorArchive } from "../planning/story-beats/story-color-archive";
import { colorTestArtifact, colorTestInput, colorTestPrepared, colorTestResult, colorTestSnapshot } from "../planning/story-beats/story-color-test-fixtures";
import type { StoryColorSource } from "../planning/story-beats/story-color-model";
import { encodeStudioProductionBackup, decodeStudioProductionBackup } from "./studio-production-backup-codec";
import { prepareStudioProductionBackup, restoreStudioProductionBackup } from "./studio-production-backup-device";
import { uploadPersonalCloudBackup } from "./personal-cloud-backup-transfer";
import { cloudBackupHash, parseCloudBackupManifest } from "./personal-cloud-backup-model";
import { importStudioProjectPackage } from "./studio-project-package-import";
import { importedTestPorts } from "./studio-project-package-import-test-fixture";
import { BACKUP_DATE, BACKUP_SCOPE, backupMediaPorts, backupMetadata, backupPackage, backupRemote, backupStory, backupVideo } from "./personal-cloud-backup-test-fixtures";

type Completed = Awaited<ReturnType<typeof exportCompletedStoryColorArchive>>;
beforeEach(() => {
  localStorage.clear();
  // JSDOM의 ImageBitmap 대신 실제 PNG를 CPU 해독한다. 해시·크기·형식 검증은 제품 코드가 수행한다.
  vi.stubGlobal("createImageBitmap", async (blob: Blob) => {
    const image = decode(new Uint8Array(await blob.arrayBuffer()));
    return { width: image.width, height: image.height, close: vi.fn() };
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

/** 실제 PNG 바이트를 가진 명시적 완료 경계 fixture다. 채색 픽셀 엔진은 자체 시험이 검증한다. */
async function completedArchive(): Promise<Completed> {
  const assets = new Map<string, StoryColorArchiveRef & { readonly blob: Blob }>();
  const ref = async (blob: Blob) => {
    const value = storyColorArchiveRefSchema.parse({ hash: await cloudBackupHash(blob), bytes: blob.size, mime: blob.type });
    assets.set(value.hash, { ...value, blob }); return value;
  };
  const source = async ({ blob, ...value }: StoryColorSource) => ({ ...value, blob: await ref(blob) });
  const records = [];
  for (const mode of ["local", "ai"] as const) {
    const base = colorTestSnapshot(await colorTestInput(mode));
    const snapshot = { ...base, source: { ...base.source, origin: { kind: "clipboard" as const, capturedAtIso: base.createdAtIso } }, settings: { ...base.settings, carryFirstAi: mode === "ai" } };
    const firstAiReference = mode === "ai" ? { ...snapshot.source, id: crypto.randomUUID(), provenance: { schemaVersion: 1 as const, origin: "ai-generated" as const, sourceSha256: snapshot.source.sha256 } } : undefined;
    const artifact = mode === "ai" ? await colorTestArtifact(snapshot) : null;
    const result = colorTestResult(snapshot, artifact?.sha256);
    const palettes = [];
    for (const palette of snapshot.palettes) palettes.push({ ...palette, ...(palette.label === "A" ? { reference: await source(snapshot.source) } : {}) });
    const prepared = colorTestPrepared(snapshot);
    records.push({ id: snapshot.id, createdAtIso: snapshot.createdAtIso, source: await source(snapshot.source), marks: snapshot.marks, palettes, settings: snapshot.settings, ...(firstAiReference ? { firstAiReference: await source(firstAiReference) } : {}),
      artifact: artifact ? { ...artifact, blob: await ref(artifact.blob) } : null,
      result: { ...result, composite: await ref(result.composite), layers: await Promise.all(result.layers.map(async ({ png, ...layer }) => ({ ...layer, png: await ref(png) }))) },
      referenceTransform: mode === "ai" ? { sourceRect: prepared.sourceRect, referenceWidth: prepared.referenceWidth, referenceHeight: prepared.referenceHeight } : null });
  }
  const manifest = storyColorArchiveManifestSchema.parse({ schemaVersion: 1, records });
  return { manifest, assets: [...assets.values()], contentKey: await cloudBackupHash(new Blob([JSON.stringify(manifest)])) };
}

async function roundtrip(colorOnly = false) {
  const completedColor = await completedArchive(); const raster = completedColor.assets[0]; if (!raster) throw new Error("실제 PNG 원본 누락");
  const encoded = btoa(String.fromCharCode(...new Uint8Array(await raster.blob.arrayBuffer())));
  const dataUrl = `data:image/png;base64,${encoded}`; const image = { dataUrl, width: 160, height: 80 }; const original = backupStory();
  const story = { ...original, cuts: original.cuts.map(cut => ({ ...cut, ...(cut.generatedImage ? { generatedImage: { ...cut.generatedImage, ...image } } : {}), ...(cut.sourceImages ? { sourceImages: cut.sourceImages.map(source => ({ ...source, ...image })) } : {}) })),
    assets: original.assets.map(asset => ({ ...asset, ...(asset.generatedImage ? { generatedImage: { ...asset.generatedImage, ...image } } : {}), ...(asset.referenceImageDataUrl ? { referenceImageDataUrl: dataUrl } : {}), ...(asset.originalVisualSnapshot ? { originalVisualSnapshot: { ...asset.originalVisualSnapshot, referenceImageDataUrl: dataUrl } } : {}) })),
    artStyle: { ...original.artStyle, referenceImages: [dataUrl] } };
  const ports = backupMediaPorts(); ports.decodeImage.mockResolvedValue({ width: 160, height: 80, source: {} });
  const input = { scope: BACKUP_SCOPE, projectTitle: backupMetadata().title, basePackage: backupPackage(), story: colorOnly ? null : story, video: colorOnly ? null : backupVideo(), completedColor };
  const draft = await encodeStudioProductionBackup(input, ports); const remote = backupRemote();
  const uploaded = await uploadPersonalCloudBackup(draft, remote.remote, { validateSource: async () => true });
  const blobs = new Map(draft.parts.map(part => [part.hash, part.blob]));
  const decoded = await decodeStudioProductionBackup(uploaded.manifest, blobs, undefined, ports);
  return { input, draft, uploaded, blobs, decoded, ports };
}

function devicePorts() {
  const save = vi.fn<GeneratedVideoProjectRepository["save"]>(async () => ({ revision: "new-video-revision", savedAtIso: BACKUP_DATE }));
  const discardImport = vi.fn(async () => undefined); const undoStory = vi.fn(async () => undefined); const undoColor = vi.fn(async () => undefined);
  const video: GeneratedVideoProjectRepository = { load: async () => backupVideo(), save, discardImport };
  const stageStory = vi.fn(async (story: ReturnType<typeof backupStory>) => ({ document: story, rollback: undoStory }));
  const stageColor = vi.fn<typeof stageCompletedStoryColorArchive>(async () => ({ rollback: undoColor }));
  const importPackage: typeof importStudioProjectPackage = (file, options) => importStudioProjectPackage(file, { ...options, autosavePorts: importedTestPorts(options.storage), createProjectId: () => "color-cloud-target", createDocumentId: () => "color-cloud-document" });
  return { video, stageStory, stageColor, importPackage, save, discardImport, undoStory, undoColor };
}

describe("완료 채색·원본·레이어의 개인 클라우드 보존", () => {
  it("콘티와 같은 PNG는 한 번만 전송하고 로컬·AI 완료 레이어·참조·영수증을 그대로 되살린다", async () => {
    const h = await roundtrip(); expect(h.draft.parts).toHaveLength(4);
    expect(h.decoded.completedColor?.manifest).toEqual(h.input.completedColor.manifest);
    expect(h.decoded.completedColor?.mediaMap.size).toBe(1);
    const ref = h.input.completedColor.assets[0]; if (!ref) throw new Error("원본 누락");
    expect(await h.decoded.completedColor?.mediaMap.get(ref.hash)?.arrayBuffer()).toEqual(await ref.blob.arrayBuffer());
    const serialized = JSON.stringify(h.uploaded.manifest.completedColor);
    for (const key of ["accessToken", "request", "remoteJobId", "phase", "revision", "ownerId", "projectId", "firstAiJobId"]) expect(serialized).not.toContain(`"${key}":`);
    expect(h.decoded.completedColor?.manifest.records[1]?.artifact?.receipt).toEqual(h.input.completedColor.manifest.records[1]?.artifact?.receipt);
    expect(h.decoded.completedColor?.manifest.records[0]?.source.origin?.kind).toBe("clipboard");
    expect(h.decoded.completedColor?.manifest.records[1]?.firstAiReference?.provenance?.origin).toBe("ai-generated");
    expect(h.decoded.completedColor?.manifest.records[1]?.settings.carryFirstAi).toBe(true);
  });
  it("완료 archive의 실행 권한 필드·추가 원본·누락 원본·손상 bytes는 저장 전에 거절한다", async () => {
    const h = await roundtrip(); const manifest = h.input.completedColor.manifest; const first = manifest.records[0]; if (!first) throw new Error("완료 기록 누락");
    expect(() => parseCloudBackupManifest({ ...h.uploaded.manifest, completedColor: { ...manifest, records: [{ ...first, remoteJobId: "must-not-restore-authority" }] } })).toThrow();
    const extraBlob = new Blob(["unreferenced original"], { type: "image/png" }); const extra = { hash: await cloudBackupHash(extraBlob), bytes: extraBlob.size, mime: "image/png" as const, blob: extraBlob };
    await expect(encodeStudioProductionBackup({ ...h.input, completedColor: { ...h.input.completedColor, assets: [...h.input.completedColor.assets, extra] } }, h.ports)).rejects.toThrow(/count|개수/u);
    const ref = h.input.completedColor.assets[0]; if (!ref) throw new Error("원본 누락");
    h.blobs.delete(ref.hash); await expect(decodeStudioProductionBackup(h.uploaded.manifest, h.blobs, undefined, h.ports)).rejects.toThrow(/missing|누락/u);
    h.blobs.set(ref.hash, new Blob(["changed png"])); await expect(decodeStudioProductionBackup(h.uploaded.manifest, h.blobs, undefined, h.ports)).rejects.toThrow(/SHA|hash/u);
  });
  it("처음에는 완료 결과가 없어도 전송 중 새 완료 기록이 생기면 오래된 백업 완료를 거부한다", async () => {
    createStudioProject(localStorage, { id: BACKUP_SCOPE.projectId, title: backupMetadata().title, kind: "storyboard" });
    const empty: Completed = { manifest: { schemaVersion: 1, records: [] }, assets: [], contentKey: "empty-color-fixture" };
    const exportColor = vi.fn<typeof exportCompletedStoryColorArchive>().mockResolvedValue(empty);
    const h = devicePorts();
    const prepared = await prepareStudioProductionBackup({ scope: BACKUP_SCOPE, storage: localStorage, isCurrent: () => true }, {
      video: h.video, loadStory: async () => backupStory(), storyIsUnsaved: () => false, collectWorkspace: async () => [], exportColor,
      encode: input => encodeStudioProductionBackup(input, backupMediaPorts()),
    });
    expect(prepared.draft.completedColor).toBeUndefined(); expect(await prepared.validateSource()).toBe(true);
    exportColor.mockResolvedValue(await completedArchive()); expect(await prepared.validateSource()).toBe(false);
    const remote = backupRemote();
    await expect(uploadPersonalCloudBackup(prepared.draft, remote.remote, { validateSource: prepared.validateSource })).rejects.toMatchObject({ code: "conflict" });
    expect([...remote.files.values()].some(file => file.name.endsWith(".toonstudio-backup"))).toBe(false);
  });
  it("새 프로젝트의 채색 quota 실패는 먼저 보관한 새 영상·원고를 회수하고 현재 프로젝트를 보존한다", async () => {
    createStudioProject(localStorage, { id: "current", title: "현재 원본", kind: "storyboard" }); const before = localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY);
    const h = devicePorts(); h.stageColor.mockRejectedValueOnce(new DOMException("color CAS quota full", "QuotaExceededError"));
    await expect(restoreStudioProductionBackup((await roundtrip()).decoded, { ownerId: "new-owner", storage: localStorage, isCurrent: () => true }, h)).rejects.toThrow("color CAS quota full");
    expect(h.discardImport).toHaveBeenCalledOnce(); expect(h.undoStory).toHaveBeenCalledOnce(); expect(h.undoColor).not.toHaveBeenCalled();
    expect(localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY)).toBe(before);
  });
  it("채색 stage 중 계정이 바뀌면 자기 임시 저장만 회수하고 프로젝트를 공개하지 않는다", async () => {
    const h = devicePorts(); let current = true;
    h.stageColor.mockImplementationOnce(async (scope, manifest, media, guard) => {
      expect(scope).toEqual({ ownerId: "new-owner", projectId: "import-color-cloud-target" }); expect(manifest.records).toHaveLength(2); expect(media.size).toBe(1); expect(guard()).toBe(true);
      current = false; return { rollback: h.undoColor };
    });
    await expect(restoreStudioProductionBackup((await roundtrip()).decoded, { ownerId: "new-owner", storage: localStorage, isCurrent: () => current }, h)).rejects.toThrow();
    expect(h.undoColor).toHaveBeenCalledOnce(); expect(h.discardImport).toHaveBeenCalledOnce(); expect(h.undoStory).toHaveBeenCalledOnce(); expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(0);
  });
  it("채색만 있는 백업도 새 로컬 프로젝트에 복원하고 기존 계정이나 요청 ID를 실행권한으로 전달하지 않는다", async () => {
    const h = devicePorts(); const input = (await roundtrip(true)).decoded;
    h.stageColor.mockImplementationOnce(async (scope) => { expect(scope).toEqual({ ownerId: null, projectId: "import-color-cloud-target" }); expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(0); return { rollback: h.undoColor }; });
    const result = await restoreStudioProductionBackup(input, { ownerId: "local", storage: localStorage, isCurrent: () => true }, h);
    expect(result.result.project.id).toBe("import-color-cloud-target"); expect(result.colorHref).toBe("/studio/p/import-color-cloud-target/story?view=episodes"); expect(h.stageColor).toHaveBeenCalledOnce(); expect(h.save).not.toHaveBeenCalled(); expect(h.stageStory).not.toHaveBeenCalled();
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1); expect(h.undoColor).not.toHaveBeenCalled();
  });
});
