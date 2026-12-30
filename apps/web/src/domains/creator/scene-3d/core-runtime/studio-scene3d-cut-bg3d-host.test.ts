// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioScene3dAuthority } from "./studio-scene3d-authority";
import { prepareStudioScene3dCutAssets, type StudioScene3dPreparedCutAssets } from "./studio-scene3d-cut-assets";
import { createStudioScene3dCutBg3dHost, type StudioScene3dCutBg3dEditorHost } from "./studio-scene3d-cut-bg3d-host";
import {
  createDefaultStudioBg3dSceneDocument,
  normalizeStudioBg3dGlbAttachment,
  type StudioBg3dModelAttachment,
} from "../../bg3d/studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument } from "../../bg3d/studio-bg3d-scene-runtime";
import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT } from "../../contracts/studio-bg3d-six-pass-settings";
import { createStudioShared3dSceneSession } from "../../workspace/shared-3d-scene-bridge";
import { createStudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import { createStudioScene3dVersionedCut, parseStudioScene3dCutSource } from "./studio-scene3d-shot-versions";

vi.mock("./studio-scene3d-cut-assets", () => ({ prepareStudioScene3dCutAssets: vi.fn() }));
afterEach(() => vi.clearAllMocks());

function attachment(id: string): StudioBg3dModelAttachment {
  const value = normalizeStudioBg3dGlbAttachment({
    id, name: "고정 모델.glb", mime: "model/gltf-binary", byteSize: 100,
    hash: `sha256:${"a".repeat(64)}`, source: "local-library",
    rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!value) throw new Error("첨부 fixture 검증 실패");
  return value;
}

function fixture() {
  const events: string[] = [];
  const desiredAttachment = attachment("cut-attachment");
  const initialDocument = createDefaultStudioBg3dSceneDocument();
  let liveDocument = initialDocument;
  const attachmentByStorageModelIdRef = { current: new Map<string, StudioBg3dModelAttachment>() };
  const storageModelIdByAttachmentIdRef = { current: new Map<string, string>() };
  const history = vi.fn<StudioScene3dCutBg3dEditorHost["commitImmediateHistoryTransition"]>(() => { events.push("history"); });
  const replace = vi.fn<StudioScene3dCutBg3dEditorHost["replaceCanonicalDocumentState"]>((mutation) => {
    if (!mutation.document) throw new Error("컷 복귀 canonical 문서 없음");
    events.push("document"); liveDocument = mutation.document;
  });
  const camera = vi.fn(() => { events.push("camera"); return true; });
  const host: StudioScene3dCutBg3dEditorHost = {
    open: true, sceneBaseDocument: initialDocument, primitives: [], customModels: [],
    viewportBoxSize: { width: 1280, height: 720 },
    sharedStageSessionScopeKey: "cut-model-restore-test",
    modelRenderer: { domElement: document.createElement("canvas"), isWebGPURenderer: true, hasFeature: () => false },
    modelRootCacheRef: { current: new Map() },
    attachmentByStorageModelIdRef, storageModelIdByAttachmentIdRef,
    pendingInitialCameraRef: { current: null }, viewportApiRef: { current: { applyView: camera } },
    physicsRuntimeSourceRef: { current: { revision: 7 } },
    modalAssetSessionRef: { current: { epoch: 1 } },
    readCurrentCanonicalSceneForShot: () => liveDocument,
    commitImmediateHistoryTransition: history,
    replaceCanonicalDocumentState: replace,
    setLineArtPreview: vi.fn(),
  };
  const adapter = createStudioScene3dCutBg3dHost(host);
  const targetDocument = adaptStudioBg3dRuntimeToDocument({
    primitives: [],
    customModels: [{ id: "cut-model-node", modelId: "storage-new", position: [1, 0, 2], rotation: [0, 0, 0], scale: [1, 1, 1] }],
    attachmentByStorageModelId: new Map([["storage-new", desiredAttachment]]),
  }).document;
  const authority = createStudioScene3dAuthority({ authorityId: adapter.projectId, bg3d: targetDocument, viewportAspectRatio: 16 / 9, now: "2026-09-27T00:00:00.000Z" });
  const source = parseStudioScene3dCutSource({
    scene: { ...authority.document, activeCameraId: "camera:main" }, characters: {}, legacyBg3d: targetDocument,
  });
  const commitCache = vi.fn(() => { events.push("cache"); });
  const dispose = vi.fn(() => { events.push("dispose"); });
  const prepared: StudioScene3dPreparedCutAssets = {
    attachmentByStorageModelId: new Map([["storage-new", desiredAttachment]]),
    storageModelIdByAttachmentId: new Map([["cut-attachment", "storage-new"]]),
    commitCache, dispose,
  };
  vi.mocked(prepareStudioScene3dCutAssets).mockResolvedValue(prepared);
  return {
    adapter, source, host, initialDocument, targetDocument, attachmentByStorageModelIdRef,
    storageModelIdByAttachmentIdRef, history, replace, camera, prepared, commitCache, dispose, events,
  };
}

describe("실제 BG3D 컷 호스트의 모델 연결 확정 경계", () => {
  it("원화 소품은 놓은 상태를 원고에 적용한 뒤에만 보관 컷으로 전환한다", async () => {
    const f = fixture();
    const character = { scene: createStudioVrmSceneDocument(), elementId: "lead" };
    const heldArtwork = { propNodeId: "phone", hash: `sha256:${"c".repeat(64)}`, side: "right" } as const;
    const holding = createStudioShared3dSceneSession([{ ...character, heldArtwork }]);
    const released = createStudioShared3dSceneSession([{ ...character, heldArtwork: null }]);
    Object.assign(f.host, { sharedCharacters: holding.characters, liveSharedSceneSession: holding });
    const first = f.adapter.readRevision?.();
    expect(f.adapter.blockedReason()).toContain("원화 소품");
    expect(() => f.adapter.readSource()).toThrow(/원화 소품/u);
    await expect(f.adapter.applySource(f.source, null, new AbortController().signal)).rejects.toThrow(/원화 소품/u);
    Object.assign(f.host, { sharedCharacters: released.characters });
    expect(f.adapter.readRevision?.()).not.toEqual(first);
    expect(f.adapter.blockedReason()).toContain("원화 소품");
    Object.assign(f.host, { liveSharedSceneSession: released });
    expect(f.adapter.blockedReason()).toBeNull();
    expect(f.history).not.toHaveBeenCalled();
    expect(f.replace).not.toHaveBeenCalled();
  });

  it("원본 레이어가 교체되거나 사라져도 A의 컷만 복귀하고 다른 원고·팀에는 적용하지 않는다", async () => {
    const f = fixture(), scope = `sha256:${"a".repeat(64)}`;
    const make = (id: string, label: string) => createStudioShared3dSceneSession([{ elementId: "actor", label,
      scene: createStudioVrmSceneDocument({ source: "bundled", id, name: label }),
      stageTransform: { position: [1, 0, 0], rotationY: 0.1 } }]);
    const a = make("sample-vrm", "A"), b = make("other", "B");
    Object.assign(f.host, { cutDocumentKey: scope, includeSharedCharactersInCapture: true, sharedSceneSession: a });
    const adapter = createStudioScene3dCutBg3dHost(f.host);
    const cut = createStudioScene3dVersionedCut({ ...adapter.readSource(), id: "cut-a", name: "A 컷" });
    expect(cut.source.linkedVrm?.characters[0]?.vrmScene.model).toMatchObject({ id: "sample-vrm" });
    for (const live of [b, createStudioShared3dSceneSession([])]) {
      Object.assign(f.host, { sharedSceneSession: live });
      await adapter.applySource(cut.source, cut, new AbortController().signal);
      expect(f.replace.mock.lastCall?.[0].document?.pinnedVersionedCut?.source.linkedVrm?.characters[0]?.label).toBe("A");
      expect(f.host.sharedSceneSession).toBe(live);
    }
    Object.assign(f.host, { cutTeamDocument: true });
    await expect(adapter.applySource(cut.source, cut, new AbortController().signal)).rejects.toThrow(/접근 범위/);
    Object.assign(f.host, { cutTeamDocument: false, cutDocumentKey: `sha256:${"c".repeat(64)}` });
    await expect(createStudioScene3dCutBg3dHost(f.host).applySource(cut.source, cut, new AbortController().signal)).rejects.toThrow(/원고/);
    expect(f.replace).toHaveBeenCalledTimes(2);
  });
  it("원본 비교는 고정 미리보기를 원본으로 간주하지 않고 다른 인물을 컷에 추가하지 않는다", () => {
    const f = fixture(), scope = `sha256:${"a".repeat(64)}`;
    const actor = (elementId: string, label: string) => ({ elementId, label,
      scene: createStudioVrmSceneDocument({ source: "bundled" as const, id: "sample-vrm", name: label }),
      stageTransform: { position: [1, 0, 0] as const, rotationY: 0.1 } });
    const original = createStudioShared3dSceneSession([actor("a", "A"), actor("b", "B")]);
    Object.assign(f.host, { cutDocumentKey: scope, includeSharedCharactersInCapture: true, sharedSceneSession: original });
    const adapter = createStudioScene3dCutBg3dHost(f.host);
    const cut = createStudioScene3dVersionedCut({ ...adapter.readSource(), id: "cut-a", name: "A 컷" });
    expect(() => adapter.readSource(undefined, true, cut.source)).toThrow(/원본.*찾지 못했어요/u);
    Object.assign(f.host, { liveSharedSceneSession: createStudioShared3dSceneSession([actor("a", "A 2")]) });
    expect(() => adapter.readSource(undefined, true, cut.source)).toThrow(/원본.*찾지 못했어요/u);
    Object.assign(f.host, { liveSharedSceneSession: createStudioShared3dSceneSession([
      actor("c", "C"), actor("b", "B"),
      { ...actor("a", "A 2"), stageTransform: { position: [9, 0, 0], rotationY: 1 } },
    ]) });
    const refreshed = adapter.readSource(undefined, true, cut.source);
    expect(refreshed.linkedVrm?.characters
      .map(({ elementId, label }) => [elementId, label])).toEqual([["a", "A 2"], ["b", "B"]]);
    expect(refreshed.linkedVrm?.characters[0]?.stageTransform.position).toEqual([1, 0, 0]);
    expect(adapter.readSource(undefined, true, { ...cut.source, linkedVrm: undefined }).linkedVrm)
      .toBeUndefined();
    expect(adapter.readSource().linkedVrm?.characters.map(({ label }) => label)).toEqual(["A", "B"]);
  });

  it("6패스 레이어 최초 재진입은 저장한 카메라와 출력, 명시적 컷 복귀는 원본 카메라와 6패스 출력을 사용한다", async () => {
    const f = fixture();
    const cut = createStudioScene3dVersionedCut({ ...f.adapter.readSource(), id: "cut-a", name: "A 컷" });
    const initialScene = { ...f.initialDocument, camera: { ...f.initialDocument.camera, position: [2, 3, 6] as const },
      output: { ...f.initialDocument.output, sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT }, pinnedVersionedCut: cut };
    Object.assign(f.host, { initialScene, sceneBaseDocument: initialScene });
    const host = createStudioScene3dCutBg3dHost(f.host);
    await host.applySource(cut.source, cut, new AbortController().signal, true);
    expect(f.replace.mock.lastCall?.[0].document).toMatchObject({camera: {position: [2,3,6]}, output:{sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT}});
    await host.applySource(cut.source, cut, new AbortController().signal);
    expect(f.replace.mock.lastCall?.[0].document).toMatchObject({camera:{position: f.initialDocument.camera.position}, output:{sixPassLt:DEFAULT_STUDIO_BG3D_SIX_PASS_LT}});
  });

  it("같은 원고의 미연결 인물은 배경 컷을 막지 않고, 연결을 고른 인물과 누락된 연결은 보호한다", () => {
    const { host, adapter } = fixture();
    Object.assign(host, { sharedSceneSession: { characters: [{}] }, includeSharedCharactersInCapture: false });
    expect(adapter.blockedReason()).toBeNull();
    expect(adapter.readSource().scene.entities.some((entity) => entity.kind === "character")).toBe(false);
    Object.assign(host, { includeSharedCharactersInCapture: true });
    expect(adapter.blockedReason()).toMatch(/연결 VRM/u);
    Object.assign(host, { sharedSceneSession: { characters: [] }, targetHasLinkedCharacters: true });
    expect(adapter.blockedReason()).toMatch(/연결 VRM/u);
  });

  it("준비에 캡처한 backend를 전달하고 callback이 바뀌어도 이전 fence가 실패하면 commit하지 않는다", async () => {
    const value = fixture(), gate = Promise.withResolvers<StudioScene3dPreparedCutAssets>(); let current = true;
    Object.assign(value.host, { materialBackend: "webgpu", isMaterialBackendCurrent: () => current });
    const adapter = createStudioScene3dCutBg3dHost(value.host);
    vi.mocked(prepareStudioScene3dCutAssets).mockReturnValueOnce(gate.promise);
    const applying = adapter.applySource(value.source, null, new AbortController().signal);
    const request = vi.mocked(prepareStudioScene3dCutAssets).mock.calls.at(-1)?.[0];
    expect(request?.materialBackend).toBe("webgpu"); expect(request?.isCurrent()).toBe(true);
    current = false; Object.assign(value.host, { isMaterialBackendCurrent: () => true });
    expect(request?.isCurrent()).toBe(false); gate.resolve(value.prepared);
    await expect(applying).rejects.toThrow(/표시 엔진/u);
    expect(value.commitCache).not.toHaveBeenCalled(); expect(value.history).not.toHaveBeenCalled(); expect(value.replace).not.toHaveBeenCalled(); expect(value.dispose).toHaveBeenCalledOnce();
  });

  it("renderer 인스턴스가 준비 중 교체되면 같은 backend라도 이전 컷 commit을 취소한다", async () => {
    const value = fixture(), gate = Promise.withResolvers<StudioScene3dPreparedCutAssets>();
    vi.mocked(prepareStudioScene3dCutAssets).mockReturnValueOnce(gate.promise);
    const applying = value.adapter.applySource(value.source, null, new AbortController().signal);
    Object.assign(value.host, { modelRenderer: { ...value.host.modelRenderer } }); gate.resolve(value.prepared);
    await expect(applying).rejects.toThrow(/표시 엔진/u);
    expect(value.commitCache).not.toHaveBeenCalled(); expect(value.replace).not.toHaveBeenCalled(); expect(value.dispose).toHaveBeenCalledOnce();
  });

  it("첨부 ID가 다른 저장 모델에 이미 연결되면 cache·maps·history·문서를 모두 보존한다", async () => {
    const value = fixture();
    value.storageModelIdByAttachmentIdRef.current.set("cut-attachment", "storage-old");
    value.attachmentByStorageModelIdRef.current.set("storage-old", attachment("cut-attachment"));
    const originalStorageMap = value.storageModelIdByAttachmentIdRef.current;
    const originalAttachmentMap = value.attachmentByStorageModelIdRef.current;

    await expect(value.adapter.applySource(value.source, null, new AbortController().signal))
      .rejects.toThrow(/같은 첨부 식별자가 다른 모델 원본/);

    expect(prepareStudioScene3dCutAssets).toHaveBeenCalledTimes(1);
    expect(value.commitCache).not.toHaveBeenCalled();
    expect(value.storageModelIdByAttachmentIdRef.current).toBe(originalStorageMap);
    expect([...originalStorageMap]).toEqual([["cut-attachment", "storage-old"]]);
    expect(value.attachmentByStorageModelIdRef.current).toBe(originalAttachmentMap);
    expect([...originalAttachmentMap.keys()]).toEqual(["storage-old"]);
    expect(value.history).not.toHaveBeenCalled();
    expect(value.replace).not.toHaveBeenCalled();
    expect(value.camera).not.toHaveBeenCalled();
    expect(value.host.readCurrentCanonicalSceneForShot()).toBe(value.initialDocument);
    expect(value.dispose).toHaveBeenCalledTimes(1);
  });

  it("저장 모델 ID에 다른 첨부가 있으면 반대 방향 충돌도 확정 전에 거부한다", async () => {
    const value = fixture();
    value.attachmentByStorageModelIdRef.current.set("storage-new", attachment("undo-attachment"));
    value.storageModelIdByAttachmentIdRef.current.set("undo-attachment", "storage-new");
    await expect(value.adapter.applySource(value.source, null, new AbortController().signal))
      .rejects.toThrow(/같은 모델의 첨부 식별자/);
    expect(value.commitCache).not.toHaveBeenCalled();
    expect(value.history).not.toHaveBeenCalled();
    expect(value.replace).not.toHaveBeenCalled();
    expect(value.storageModelIdByAttachmentIdRef.current.has("cut-attachment")).toBe(false);
    expect(value.dispose).toHaveBeenCalledTimes(1);
  });

  it("정상 준비가 끝난 뒤 cache·maps·history·canonical·camera 순서로 모델을 복원한다", async () => {
    const value = fixture();
    value.attachmentByStorageModelIdRef.current.set("undo-storage", attachment("undo-attachment"));
    value.storageModelIdByAttachmentIdRef.current.set("undo-attachment", "undo-storage");
    const gate = Promise.withResolvers<StudioScene3dPreparedCutAssets>();
    vi.mocked(prepareStudioScene3dCutAssets).mockReturnValueOnce(gate.promise);
    value.commitCache.mockImplementationOnce(() => {
      expect(value.history).not.toHaveBeenCalled();
      expect(value.replace).not.toHaveBeenCalled();
      expect(value.storageModelIdByAttachmentIdRef.current.has("cut-attachment")).toBe(false);
      value.events.push("cache");
    });
    value.history.mockImplementationOnce(() => {
      expect(value.storageModelIdByAttachmentIdRef.current.get("cut-attachment")).toBe("storage-new");
      expect(value.attachmentByStorageModelIdRef.current.get("storage-new")?.id).toBe("cut-attachment");
      value.events.push("history");
    });
    const applying = value.adapter.applySource(value.source, null, new AbortController().signal);
    expect(value.events).toEqual([]);
    expect(value.host.readCurrentCanonicalSceneForShot()).toBe(value.initialDocument);
    gate.resolve(value.prepared);
    await expect(applying).resolves.toBe("applied");
    expect(value.events).toEqual(["cache", "history", "document", "camera", "dispose"]);
    expect(value.storageModelIdByAttachmentIdRef.current.get("undo-attachment")).toBe("undo-storage");
    expect(value.replace).toHaveBeenCalledWith(expect.objectContaining({
      customModels: [expect.objectContaining({ id: "cut-model-node", modelId: "storage-new", position: [1, 0, 2] })],
      document: expect.objectContaining({ attachments: value.targetDocument.attachments }),
    }));
    expect(value.history.mock.calls[0]?.[4]).toMatchObject({ commandId: "scene3d.cut.restore", source: "inspector" });
    expect(value.dispose).toHaveBeenCalledTimes(1);
  });

  it("cache 확정 실패는 준비한 maps를 공개하거나 문서 명령을 시작하지 않는다", async () => {
    const value = fixture();
    value.commitCache.mockImplementationOnce(() => { throw new Error("준비 cache가 다른 작업으로 교체됨"); });
    await expect(value.adapter.applySource(value.source, null, new AbortController().signal)).rejects.toThrow(/다른 작업/);
    expect(value.storageModelIdByAttachmentIdRef.current.size).toBe(0);
    expect(value.attachmentByStorageModelIdRef.current.size).toBe(0);
    expect(value.history).not.toHaveBeenCalled();
    expect(value.replace).not.toHaveBeenCalled();
    expect(value.dispose).toHaveBeenCalledTimes(1);
  });
});
