import { readFileSync } from "node:fs";
import { WebGLRenderer } from "three";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dModelAttachment, prepareVerifiedBg3dModelRecord } from "./bg3d-model-library";
import { copyStudioBg3dBundledEnvironmentLibraryEntries } from "./studio-bg3d-bundled-environment-library";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { offerStudioBg3dLocationChange, type StudioBg3dLocationHost } from "./studio-bg3d-location-offer";
import { studioBg3dModalOperationCoordinator as coordinator } from "./studio-bg3d-modal-operation-coordinator";
import { createStudioBg3dCacheTestEntry } from "./studio-bg3d-model-cache.test-fixture";
import * as library from "./studio-bg3d-model-library-loader";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import * as runtime from "./studio-bg3d-model-runtime-admission";
import { createStudioBg3dPlacementSession } from "./studio-bg3d-placement-session";
import { createDefaultStudioBg3dSceneDocument, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { createStudioBg3dTrackedViewportApi } from "./studio-bg3d-viewport-mutation";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { normalizeVrmBytesToStageGlb } from "./studio-stage-actor-spawner";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
import { createStudioBg3dViewportHostRef } from "./useStudioBg3dViewportHost";

async function loadRoom(fileName: string) {
  const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(row => row.fileName === fileName);
  if (!asset) throw new Error(fileName);
  const bytes = readFileSync(new URL("../../../../public" + asset.url, import.meta.url));
  const record = await prepareVerifiedBg3dModelRecord({
    expectedSha256: asset.sha256,
    file: new File([Uint8Array.from(bytes)], fileName, { type: "model/gltf-binary" }),
    rights: { status: "public-domain", commercialUse: true, attributionRequired: false, licenseName: "CC0 1.0" },
  }, { executionBackend: "direct", now: 0, profile: "mobile", idFactory: () => asset.id });
  const { root } = await loadStageMesh(asset.url);
  return { record, root };
}

const cacheKey = (id: string) => studioBg3dModelCacheKey(id, "webgl");
let from: Awaited<ReturnType<typeof loadRoom>>, to: typeof from;
async function loadActor(name: string, index: 0 | 1) {
  const actor = await dialogueActor(name, index);
  const entry = findStudioStageActorCatalogEntry(actor.model.modelId);
  if (!entry) throw new Error(name);
  const bytes = readFileSync(new URL("../../../../public" + entry.assetUrl, import.meta.url));
  const record = await prepareVerifiedBg3dModelRecord({
    file: new File([normalizeVrmBytesToStageGlb(bytes)], name + ".glb", { type: "model/gltf-binary" }),
    expectedSha256: actor.contentHash, rights: { status: "owned", commercialUse: true, attributionRequired: false },
  }, { executionBackend: "direct", profile: "desktop", idFactory: () => entry.id });
  return { ...actor, record };
}
const actors: Awaited<ReturnType<typeof loadActor>>[] = [];
beforeAll(async () => {
  from = await loadRoom("webtoon_apartment_lobby_module.glb");
  to = await loadRoom("webtoon_rooftop_stairwell_entry.glb");
  actors.push(await loadActor("romance-female", 0), await loadActor("romance-male", 1));
});
afterEach(() => {
  vi.restoreAllMocks();
});

function scenario(count = 0) {
  const room = createBgCustomModelInstance(from.record.id, 0);
  room.position = [4, 1, -2];
  room.rotation = [0, 0.35, 0];
  const models = [room, ...actors.slice(0, count).map(item => ({ ...item.model }))];
  const document = createDefaultStudioBg3dSceneDocument();
  const source = { current: { revision: 1, customModels: models, primitives: [], document } };
  const history: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(source.current));
  const viewport = {
    readView: vi.fn(() => document.camera), applyView: vi.fn((_view: StudioBg3dCameraSettings) => true),
    zoomBy: vi.fn(() => true), applyPreset: vi.fn(() => true), readFramingState: () => null, focusOn: vi.fn(),
  };
  const bindings = new Map([[room.modelId, createStudioBg3dModelAttachment(from.record)]]);
  const originalCache = { ...createStudioBg3dCacheTestEntry(from.record), root: from.root, normalizationScale: 1 };
  const cache = new Map<string, runtime.StudioBg3dModelRootCacheEntry>([[cacheKey(room.modelId), originalCache]]);
  for (const actor of actors.slice(0, count)) {
    const { record } = actor;
    bindings.set(record.id, createStudioBg3dModelAttachment(record));
    cache.set(cacheKey(record.id), { ...createStudioBg3dCacheTestEntry(record), root: actor.root });
  }
  const next = { ...createStudioBg3dCacheTestEntry(to.record), root: to.root, normalizationScale: 1 };
  const get = vi.spyOn(library, "getStoredBg3dModelV12").mockResolvedValue(to.record);
  const admit = vi.spyOn(runtime, "admitAndCacheStudioBg3dModel").mockImplementation(async args => {
    cache.set(cacheKey(to.record.id), next);
    args.onCacheEntryCreated?.(to.record.id, next);
    return next;
  });
  const selectedIds = new Set([room.id]);
  const session = coordinator.beginSession();
  const commit = vi.fn<StudioBg3dLocationHost["commitImmediateHistoryTransition"]>((primitives, customModels, document, before, command) => {
    if (!before) throw new Error("교체 전 상태 누락");
    commitStudioBg3dHistoryTransition(history, {
      ...command, before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }),
    });
  });
  const host: StudioBg3dLocationHost = {
    open: true, operation: "insert", sharedStageSessionScopeKey: "scope", cutWorkId: "work", cutDocumentKey: "page",
    cameraFrameLocked: false, isRestoringScene: false, isCapturing: false, isTransforming: false, isUploadingModel: false,
    isBatchRenderingShots: false, isQuadView: false, applyingTemplateId: null, deletingModelId: null, physicsInteractionLocked: false,
    frozenCut: false, sharedStageUpdateBlockedReason: null, liveSharedSceneSession: undefined, sharedCharacters: [],
    modelRenderer: new (vi.fn<typeof WebGLRenderer>())(), materialBackend: "webgl", isMaterialBackendCurrent: () => true,
    isModalAssetSessionCurrent: value => coordinator.isCurrent(value), selectedIds,
    readyCloneIds: new Set(models.map(model => model.id)), failedCloneIds: new Set(), modelLibrary: copyStudioBg3dBundledEnvironmentLibraryEntries(),
    physicsRuntimeSourceRef: source, physicsPhaseRef: { current: "idle" },
    destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() }, sceneRestoreAbortRef: { current: null },
    captureInFlightRef: { current: false }, surfaceSnapArmedRef: { current: false }, placementSessionRef: { current: createStudioBg3dPlacementSession() },
    selectedIdsRef: { current: selectedIds }, modalAssetSessionRef: { current: session }, pendingInitialCameraRef: { current: null },
    cameraLensGestureBeforeViewRef: { current: null }, modelImportAbortRef: { current: null }, measurementActiveRef: { current: false },
    immersiveSceneActive: false, immersiveTransitionActive: false,
    viewportApiRef: { current: createStudioBg3dTrackedViewportApi(viewport).api }, viewportHostRef: createStudioBg3dViewportHostRef(),
    modelRootCacheRef: { current: cache }, modelLoadPendingRef: { current: new Map() }, genericModelClassifications: new Map(),
    attachmentByStorageModelIdRef: { current: bindings },
    storageModelIdByAttachmentIdRef: { current: new Map([...bindings].map(([id, item]) => [item.id, id])) },
    commitImmediateHistoryTransition: commit,
    replaceCanonicalDocumentState: patch => source.current = {
      ...source.current, revision: source.current.revision + 1, document: patch.document ?? document,
      customModels: [...(patch.customModels ?? models)],
    },
    setSelectedIds: vi.fn(), setRefTick: vi.fn(), setError: vi.fn(), setGenericModelSourceFormats: vi.fn(),
  };
  const change = (signal = new AbortController().signal) => offerStudioBg3dLocationChange(host)?.replace(to.record.id, signal);
  return { host, source, room, bindings, cache, next, originalCache, history, get, admit, commit, change, viewport, session };
}

describe("선택한 장소의 단일 이력 교체", () => {
  it.each([0, 1, 2])("인물 %i명의 위치와 카메라, 원본 연결을 한 번에 실행 취소하고 재실행한다", async count => {
    const test = scenario(count);
    const before = test.source.current;
    expect(await test.change()).toBe(true);
    const changed = test.source.current;
    expect(test.commit).toHaveBeenCalledOnce();
    expect(changed.customModels[0]).toMatchObject({ id: test.room.id, modelId: to.record.id });
    expect(test.viewport.applyView).toHaveBeenCalledWith(changed.document.camera);
    expect(changed.document.camera.position).not.toEqual(before.document.camera.position);
    expect(test.history.historyRef.current).toHaveLength(2);
    expect(test.bindings.has(from.record.id)).toBe(true);
    expect(test.bindings.get(to.record.id)?.source).toBe("bundled");
    expect(changed.document.attachments.map(a => a.hash)).not.toContain(from.record.contentHash);
    expect(test.host.setSelectedIds).toHaveBeenCalledWith(new Set([test.room.id]));
    const undo = stepStudioBg3dCommandHistory(test.history, "undo");
    expect(undo?.state.customModels).toEqual(before.customModels);
    expect(undo?.state.document.camera).toEqual(before.document.camera);
    const redo = stepStudioBg3dCommandHistory(test.history, "redo");
    expect(redo?.state.customModels).toEqual(changed.customModels);
    expect(redo?.state.document.camera).toEqual(changed.document.camera);
    const reopened = hydrateStudioBg3dDocumentToRuntime({
      document: changed.document, storageModelIdByAttachmentId: test.host.storageModelIdByAttachmentIdRef.current,
    });
    expect(reopened.diagnostics).toEqual([]);
    expect(reopened.customModels.map(m => m.position)).toEqual(changed.customModels.map(m => m.position));
    expect(test.originalCache.dispose).not.toHaveBeenCalled();
  });

  it("카메라가 잠겼으면 실제 구도를 보존하고 뷰포트에 쓰지 않는다", async () => {
    const test = scenario();
    test.host.cameraFrameLocked = true;
    const view: StudioBg3dCameraSettings = { ...test.source.current.document.camera, position: [12, 4, 3] };
    test.viewport.readView.mockReturnValue(view);
    expect(await test.change()).toBe(true);
    expect(test.source.current.document.camera.position).toEqual(view.position);
    expect(test.viewport.applyView).not.toHaveBeenCalled();
  });

  it("잠금·연결·중복 선택·소품·권리 충돌·불러오기에 실패한 모델은 교체에 쓰지 않는다", () => {
    const test = scenario(1);
    const { host, room } = test;
    const offer = () => offerStudioBg3dLocationChange(host);
    expect(offer()?.accepts(room.modelId)).toBe(false);
    expect(offer()?.accepts("my-file.glb")).toBe(false);
    host.selectedIds.add("extra");
    expect(offer()).toBeUndefined();
    host.selectedIds.delete("extra");
    room.locked = true;
    expect(offer()).toBeUndefined();
    room.locked = false;
    room.linkedSourceId = "other";
    expect(offer()).toBeUndefined();
    delete room.linkedSourceId;
    host.failedCloneIds.add(room.id);
    expect(offer()).toBeUndefined();
    host.failedCloneIds.clear();
    host.modelLibrary = host.modelLibrary.map(row => row.id === to.record.id ? { ...row, canUse: false } : row);
    expect(offer()?.accepts(to.record.id)).toBe(false);
    test.source.current.customModels.push(createBgCustomModelInstance("prop", 2));
    expect(offer()).toBeUndefined();
    expect(test.get).not.toHaveBeenCalled();
  });

  it("미확정 렌즈와 XR 전환, 파일 수신이 끝날 때까지 이전 장면을 보호한다", async () => {
    const test = scenario();
    const { host } = test;
    host.cameraLensGestureBeforeViewRef.current = test.source.current.document.camera;
    expect(await test.change()).toBe(false);
    host.cameraLensGestureBeforeViewRef.current = null;
    host.immersiveTransitionActive = true;
    expect(await test.change()).toBe(false);
    host.immersiveTransitionActive = false;
    host.modelImportAbortRef.current = new AbortController();
    expect(await test.change()).toBe(false);
    expect(test.get).not.toHaveBeenCalled();
    expect(test.commit).not.toHaveBeenCalled();
    host.modelImportAbortRef.current = null;
    expect(await test.change()).toBe(true);
    expect(test.commit).toHaveBeenCalledOnce();
  });

  it("원본 수신 중 취소하면 다운로드가 끝나기 전에도 다음 장면 편집을 허용한다", async () => {
    const test = scenario();
    const download = Promise.withResolvers<library.Bg3dVerifiedStoredRecord>();
    const started = Promise.withResolvers<void>();
    test.get.mockImplementationOnce(() => { started.resolve(); return download.promise; });
    const controller = new AbortController();
    const operation = test.change(controller.signal);
    await started.promise;
    controller.abort();
    expect(await operation).toBe(false);
    await coordinator.waitForSceneMutationLane();
    expect(test.admit).not.toHaveBeenCalled();
    expect(test.commit).not.toHaveBeenCalled();
    download.resolve(to.record);
    expect(await test.change()).toBe(true);
    expect(test.commit).toHaveBeenCalledOnce();
  });

  it("현재 기기 캐시는 보존하고 해시·사용 조건이 다른 신규 원본은 렌더 전에 거부한다", async () => {
    const test = scenario();
    test.cache.set(cacheKey(to.record.id), test.next);
    test.get.mockResolvedValueOnce({ ...to.record, contentHash: from.record.contentHash });
    expect(await test.change()).toBe(false);
    test.get.mockResolvedValueOnce({ ...to.record, rights: { ...to.record.rights, commercialUse: false } });
    expect(await test.change()).toBe(false);
    expect(test.admit).not.toHaveBeenCalled();
    expect(test.commit).not.toHaveBeenCalled();
    expect(test.next.dispose).not.toHaveBeenCalled();
    expect(test.cache.get(cacheKey(to.record.id))).toBe(test.next);
  });

  it.each(["취소", "선택", "원고", "편집", "잠금", "카메라", "동일 구도 재선택", "렌즈 미리보기", "세션", "권리", "이력 오류"])(
    "불러온 직후 %s 변경은 새 연결과 새 캐시만 폐기한다", async reason => {
      const test = scenario();
      const { host, source, room, bindings, next, cache } = test;
      const controller = new AbortController();
      const pending = Promise.withResolvers<runtime.StudioBg3dModelRootCacheEntry>();
      const started = Promise.withResolvers<void>();
      test.admit.mockImplementationOnce(async args => {
        cache.set(cacheKey(to.record.id), next);
        args.onCacheEntryCreated?.(to.record.id, next);
        started.resolve();
        return pending.promise;
      });
      const operation = test.change(controller.signal);
      if (!operation) throw new Error("교체 대상을 선택할 수 없습니다.");
      await Promise.race([started.promise, operation.then(() => { throw new Error("디코드가 시작되기 전에 요청이 끝났습니다."); })]);
      if (reason === "취소") controller.abort();
      if (reason === "선택") host.selectedIdsRef.current = new Set(["other"]);
      if (reason === "원고") host.cutDocumentKey = "other";
      if (reason === "편집") source.current = { ...source.current, revision: 3 };
      if (reason === "잠금") room.locked = true;
      if (reason === "카메라") test.viewport.readView.mockReturnValue({ ...source.current.document.camera, position: [0, 8, 4] });
      if (reason === "동일 구도 재선택") {
        host.viewportApiRef.current?.zoomBy(2);
        host.viewportApiRef.current?.zoomBy(0.5);
      }
      if (reason === "렌즈 미리보기") host.cameraLensGestureBeforeViewRef.current = source.current.document.camera;
      if (reason === "세션") coordinator.endSession(test.session);
      if (reason === "권리") host.modelLibrary = host.modelLibrary.map(row => row.id === to.record.id ? { ...row, canUse: false } : row);
      if (reason === "이력 오류") test.commit.mockImplementationOnce(() => { throw new Error("commit"); });
      pending.resolve(next);
      expect(await operation).toBe(false);
      await coordinator.waitForSceneMutationLane();
      expect(source.current.customModels[0].modelId).toBe(from.record.id);
      expect(host.storageModelIdByAttachmentIdRef.current.size).toBe(1);
      expect([...bindings.keys()]).toEqual([from.record.id]);
      expect(cache.has(cacheKey(to.record.id))).toBe(false);
      expect(next.dispose).toHaveBeenCalledOnce();
      expect(test.originalCache.dispose).not.toHaveBeenCalled();
      expect(test.viewport.applyView).not.toHaveBeenCalled();
      expect(test.history.historyRef.current).toHaveLength(1);
    },
  );
});
