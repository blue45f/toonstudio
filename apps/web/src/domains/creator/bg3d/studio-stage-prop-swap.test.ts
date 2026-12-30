import { BoxGeometry, Euler, Mesh, Vector3, WebGLRenderer } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dModelAttachment, isVerifiedBg3dModelRecord, normalizeBg3dModelRights, type Bg3dModelLibraryEntry, type Bg3dVerifiedStoredRecord } from "./bg3d-model-library";
import * as metadata from "./studio-bg3d-asset-metadata-store";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { studioBg3dModalOperationCoordinator as coordinator } from "./studio-bg3d-modal-operation-coordinator";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import * as library from "./studio-bg3d-model-library-loader";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import * as runtime from "./studio-bg3d-model-runtime-admission";
import { createStudioBg3dPlacementSession } from "./studio-bg3d-placement-session";
import {
  DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument,
  type StudioBg3dCameraSettings, type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { createStudioBg3dTrackedViewportApi } from "./studio-bg3d-viewport-mutation";
import { offerStagePropSwap, type StagePropSwapHost } from "./studio-stage-prop-swap-offer";
import { createStudioBg3dViewportHostRef } from "./useStudioBg3dViewportHost";

afterEach(() => { vi.restoreAllMocks(); });

const key = (id: string) => studioBg3dModelCacheKey(id, "webgl");

function row(record: Bg3dVerifiedStoredRecord): Bg3dModelLibraryEntry {
  return {
    id: record.id, name: record.name, format: "glb", source: "sqlite-opfs", thumbnail: null,
    createdAt: record.createdAt, updatedAt: record.updatedAt, byteSize: record.byteSize, contentHash: record.contentHash,
    canUse: true, status: "verified", statusMessage: "", commercialUse: record.rights.commercialUse,
  };
}

function setup(duplicate = false) {
  const source = createStudioBg3dCacheTestRecord("local-mug");
  const a = { ...source, name: "머그잔", rights: normalizeBg3dModelRights(source.rights) };
  const b: Bg3dVerifiedStoredRecord = {
    ...createStudioBg3dCacheTestRecord("local-kettle", `sha256:${"b".repeat(64)}`),
    name: "유리 주전자", rights: { status: "licensed", commercialUse: false, attributionRequired: true, attribution: "도예가", licenseName: "연습용" },
    sourceRestriction: { version: 1, modelFileExport: "service-only", origin: null, parent: null },
  };
  expect(isVerifiedBg3dModelRecord(a)).toBe(true);
  expect(isVerifiedBg3dModelRecord(b)).toBe(true);
  const prop: BgCustomModelInstance = {
    id: "placed-cup", modelId: a.id, name: "언니의 선물", tags: ["주방"],
    position: [4, 1, -2], rotation: [0.31, -0.6, 0.54], scale: [0.3, 0.6, 0.5],
    stagePlacement: { ownerId: "placed-cup", sceneId: "coffee-break", position: [2, 0, 4], rotation: [0, 0, 0], scale: [1, 1, 1] },
  };
  const other: BgCustomModelInstance = {
    id: "another-cup", modelId: a.id, name: "머그잔 2", position: [3, 2, -1], rotation: [0, 0, 0], scale: [1, 1, 1],
  };
  const models = duplicate ? [prop, other] : [prop];
  const bindings = new Map([[a.id, createStudioBg3dModelAttachment(a)]]);
  const base = adaptStudioBg3dRuntimeToDocument({ primitives: [], customModels: models, attachmentByStorageModelId: bindings }).document;
  const document: StudioBg3dSceneDocument = {
    ...base, shots: [{ id: "detail", name: "근접 컷", nodeVisibility: [{ nodeId: prop.id, visible: false }] }],
    output: { ...base.output, objectScope: { mode: "excluded", nodeIds: [prop.id] } },
  };
  const live = { current: { revision: 1, customModels: models, primitives: [], document } };
  const history: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(live.current));
  const viewport = {
    readView: vi.fn(() => document.camera), applyView: vi.fn((_view: StudioBg3dCameraSettings) => true),
    zoomBy: vi.fn(() => true), applyPreset: vi.fn(() => true), focusOn: vi.fn(),
    readFramingState: vi.fn<() => { view: StudioBg3dCameraSettings; viewportAspect: number } | null>(() => null),
  };
  // 머그잔은 높이 4·바닥 중앙 (1, 1, -2), 주전자는 높이 1·바닥 중앙 (-1, -0.5, 3).
  const original = { ...createStudioBg3dCacheTestEntry(a), normalizationScale: 2 };
  const next = { ...createStudioBg3dCacheTestEntry(b), normalizationScale: 0.5 };
  original.root.scale.setScalar(2);
  original.root.position.set(1, 3, -2);
  original.root.add(new Mesh(new BoxGeometry(1, 2, 1)));
  next.root.scale.setScalar(0.5);
  next.root.position.set(-1, 0, 3);
  next.root.add(new Mesh(new BoxGeometry(4, 2, 3)));
  const cache = new Map<string, runtime.StudioBg3dModelRootCacheEntry>([[key(a.id), original]]);
  const read = vi.spyOn(library, "getStoredBg3dModelV12").mockResolvedValue(b);
  vi.spyOn(metadata, "getStudioBg3dAssetMetadata").mockResolvedValue(null);
  const admit = vi.spyOn(runtime, "admitAndCacheStudioBg3dModel").mockImplementation(async args => {
    cache.set(key(b.id), next);
    args.onCacheEntryCreated?.(b.id, next);
    return next;
  });
  const selectedIds = new Set([prop.id]);
  const session = coordinator.beginSession();
  const commit = vi.fn<StagePropSwapHost["commitImmediateHistoryTransition"]>((primitives, customModels, document, before, command) => {
    if (!before) throw new Error("교체 전 상태 누락");
    commitStudioBg3dHistoryTransition(history, {
      ...command, before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }),
    });
  });
  const asset = row(b);
  const host: { -readonly [K in keyof StagePropSwapHost]: StagePropSwapHost[K] } = {
    open: true, operation: "insert", sharedStageSessionScopeKey: "scope", cutWorkId: "work", cutDocumentKey: "page",
    cameraFrameLocked: true, isRestoringScene: false, isCapturing: false, isTransforming: false, isUploadingModel: false,
    isBatchRenderingShots: false, isQuadView: false, applyingTemplateId: null, deletingModelId: null, physicsInteractionLocked: false,
    frozenCut: false, sharedStageUpdateBlockedReason: null, liveSharedSceneSession: undefined, sharedCharacters: [],
    modelRenderer: new (vi.fn<typeof WebGLRenderer>())(), materialBackend: "webgl", isMaterialBackendCurrent: () => true,
    isModalAssetSessionCurrent: value => coordinator.isCurrent(value), selectedIds, canRecastStageFamily: () => true,
    readyCloneIds: new Set(models.map(model => model.id)), failedCloneIds: new Set(), modelLibrary: [row(a), asset],
    physicsRuntimeSourceRef: live, physicsPhaseRef: { current: "idle" }, historyCommandTimelineRef: history.historyCommandTimelineRef,
    destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() }, sceneRestoreAbortRef: { current: null },
    captureInFlightRef: { current: false }, surfaceSnapArmedRef: { current: false }, placementSessionRef: { current: createStudioBg3dPlacementSession() },
    selectedIdsRef: { current: selectedIds }, modalAssetSessionRef: { current: session }, pendingInitialCameraRef: { current: null },
    cameraLensGestureBeforeViewRef: { current: null }, modelImportAbortRef: { current: null }, measurementActiveRef: { current: false },
    immersiveSceneActive: false, immersiveTransitionActive: false, genericModelSourceFormats: new Map(), placementTokenSequenceRef: { current: 0 },
    viewportApiRef: { current: createStudioBg3dTrackedViewportApi(viewport).api }, viewportHostRef: createStudioBg3dViewportHostRef(),
    modelRootCacheRef: { current: cache }, modelLoadPendingRef: { current: new Map() }, genericModelClassifications: new Map(),
    attachmentByStorageModelIdRef: { current: bindings },
    storageModelIdByAttachmentIdRef: { current: new Map([...bindings].map(([id, item]) => [item.id, id])) },
    commitImmediateHistoryTransition: commit,
    replaceCanonicalDocumentState: patch => live.current = {
      ...live.current, revision: live.current.revision + 1, document: patch.document ?? document,
      customModels: [...(patch.customModels ?? live.current.customModels)],
    },
    setSelectedIds: vi.fn(), setRefTick: vi.fn(), setError: vi.fn(), setGenericModelSourceFormats: vi.fn(),
  };
  const swap = (signal = new AbortController().signal) => offerStagePropSwap(host)?.replace(asset, signal);
  return { host, live, history, document, swap, bindings, cache, original, next, read, admit, viewport, commit, a, b, prop, other, asset };
}

function anchor(model: BgCustomModelInstance, base: Vector3) {
  return base.multiply(new Vector3(...model.scale)).applyEuler(new Euler(...model.rotation)).add(new Vector3(...model.position));
}

describe("기기 보관함의 소품으로 교체", () => {
  it("서로 다른 중심과 정규화 배율을 보정하고 조명·컷·이름·선택을 보존해 다시 열고 되돌린다", async () => {
    const f = setup();
    expect(offerStagePropSwap(f.host)?.restricted(f.asset)).toBe(true);
    expect(f.read).not.toHaveBeenCalled();
    expect(await f.swap()).toBe(true);
    const { document, customModels } = f.live.current;
    const [placed] = customModels;
    expect(placed).toMatchObject({ id: f.prop.id, name: f.prop.name, tags: f.prop.tags, modelId: f.b.id, rotation: f.prop.rotation });
    expect(placed.stagePlacement).toBeUndefined();
    expect(placed.scale).toEqual([1.2, 2.4, 2]);
    expect(anchor(placed, new Vector3(-1, -0.5, 3)).distanceTo(anchor(f.prop, new Vector3(1, 1, -2)))).toBeLessThan(1e-9);
    expect(f.viewport.applyView).not.toHaveBeenCalled();
    expect(f.host.setSelectedIds).toHaveBeenCalledWith(new Set([f.prop.id]));
    expect(document.camera).toEqual(f.document.camera);
    expect(document.lighting).toEqual(f.document.lighting);
    expect(document.output.objectScope?.nodeIds).toEqual([f.prop.id]);
    expect(document.shots).toEqual(f.document.shots);
    expect(document.shots?.[0].nodeVisibility).toEqual([{ nodeId: f.prop.id, visible: false }]);
    expect(document.attachments).toHaveLength(1);
    expect(document.attachments[0]).toMatchObject({ hash: f.b.contentHash, source: "local-library", rights: f.b.rights });
    expect(f.admit).toHaveBeenCalledWith(expect.objectContaining({ record: f.b, cumulativeUsedBytes: 0 }));
    expect(f.cache.get(key(f.b.id))?.record.sourceRestriction?.modelFileExport).toBe("service-only");
    expect(f.bindings.size).toBe(2);
    const serialized = serializeStudioBg3dSceneDocument(document);
    const parsed = serialized && parseStudioBg3dSceneDocument(serialized);
    if (!parsed) throw new Error("교체 후 저장한 원고를 다시 열 수 없습니다.");
    expect(serialized).not.toContain(f.b.id);
    const reopened = hydrateStudioBg3dDocumentToRuntime({
      document: parsed, storageModelIdByAttachmentId: f.host.storageModelIdByAttachmentIdRef.current,
    });
    expect(reopened.diagnostics).toEqual([]);
    expect(reopened.customModels[0]).toMatchObject({ id: f.prop.id, modelId: f.b.id, name: f.prop.name, scale: placed.scale });
    expect(f.commit).toHaveBeenCalledTimes(1);
    expect(f.history.historyRef.current).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.customModels).toEqual([f.prop]);
    expect(stepStudioBg3dCommandHistory(f.history, "redo")?.state.customModels).toEqual([placed]);
  });

  it("같은 모델의 복제본과 예산은 유지하고 자동 이름만 새 파일 이름으로 바꾼다", async () => {
    const f = setup(true);
    f.prop.name = "머그잔 1";
    expect(await f.swap()).toBe(true);
    expect(f.live.current.customModels[0].name).toBe("유리 주전자 1");
    expect(f.live.current.customModels[1]).toBe(f.other);
    expect(f.live.current.document.attachments).toHaveLength(2);
    expect(f.admit).toHaveBeenCalledWith(expect.objectContaining({ cumulativeUsedBytes: f.a.byteSize }));
    expect(f.original.dispose).not.toHaveBeenCalled();
  });

  it("같은 파일, 미검증·내장 항목, 인물이나 중복된 저장 ID를 후보에서 제외한다", () => {
    const { host, asset, a, read } = setup();
    expect(offerStagePropSwap(host)?.accepts(row(a))).toBe(false);
    for (const row of [{ ...asset, canUse: false }, { ...asset, source: "sample" as const }, { ...asset, contentHash: null }]) {
      host.modelLibrary = [row];
      expect(offerStagePropSwap(host)?.accepts(asset)).toBe(false);
    }
    host.modelLibrary = [asset, asset];
    expect(offerStagePropSwap(host)?.accepts(asset)).toBe(false);
    host.modelLibrary = [asset];
    host.genericModelClassifications = new Map([[asset.id, "character"]]);
    expect(offerStagePropSwap(host)?.accepts(asset)).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });

  it("원고 배우가 손에 든 소품은 목록에서도 교체할 수 없고 이전 제안도 다시 검사한다", async () => {
    const { host, prop, asset, read } = setup();
    const prior = offerStagePropSwap(host);
    expect(prior?.accepts(asset)).toBe(true);
    const hash = host.attachmentByStorageModelIdRef.current.get(prop.modelId)?.hash;
    Object.assign(host, { sharedCharacters: [
      { elementId: "원고 인물", heldArtwork: { propNodeId: prop.id, hash, side: "right" } },
    ] });
    expect(offerStagePropSwap(host)?.blocked).toContain("제자리로");
    expect(offerStagePropSwap(host)?.accepts(asset)).toBe(false);
    await expect(prior?.replace(asset, new AbortController().signal)).resolves.toBe(false);
    expect(read).not.toHaveBeenCalled();
    host.sharedCharacters = [];
    expect(offerStagePropSwap(host)?.accepts(asset)).toBe(true);
  });

  it("붙잡은 소품, 부모·자식·연결 복제, 잠금, 편집 재질, 다중 선택은 원본을 읽지 않는다", () => {
    const { host, prop, other, read, asset } = setup(true);
    prop.parentId = other.id;
    prop.handGrip = { side: "right", before: [] };
    expect(offerStagePropSwap(host)?.blocked).toContain("손");
    expect(offerStagePropSwap(host)?.accepts(asset)).toBe(false);
    delete prop.handGrip;
    expect(offerStagePropSwap(host)?.blocked).toContain("연결");
    delete prop.parentId;
    other.parentId = prop.id;
    expect(offerStagePropSwap(host)?.accepts(asset)).toBe(false);
    delete other.parentId;
    prop.linkedSourceId = other.id;
    expect(offerStagePropSwap(host)?.accepts(asset)).toBe(false);
    delete prop.linkedSourceId;
    prop.locked = true;
    expect(offerStagePropSwap(host)).toBeUndefined();
    delete prop.locked;
    prop.materialOverride = { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, opacityMultiplier: 0.6 };
    expect(offerStagePropSwap(host)).toBeUndefined();
    delete prop.materialOverride;
    host.selectedIds = new Set([prop.id, other.id]);
    expect(offerStagePropSwap(host)).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["권리", "수정 시각", "선택", "문서", "새 배치", "중단"])("읽는 동안 %s 변경 시 이력과 모델을 건드리지 않는다", async reason => {
    const f = setup();
    const controller = new AbortController();
    f.read.mockImplementationOnce(async () => {
      if (reason === "권리") return { ...f.b, rights: f.a.rights };
      if (reason === "수정 시각") return { ...f.b, updatedAt: f.b.updatedAt + 1 };
      if (reason === "선택") f.host.selectedIdsRef.current = new Set();
      if (reason === "문서") f.host.cutDocumentKey = "another-page";
      if (reason === "새 배치") f.host.placementTokenSequenceRef.current++;
      if (reason === "중단") controller.abort();
      return f.b;
    });
    expect(await f.swap(controller.signal)).toBe(false);
    expect(f.read).toHaveBeenCalledTimes(1);
    expect(f.admit).not.toHaveBeenCalled();
    expect(f.commit).not.toHaveBeenCalled();
    expect(f.live.current.document).toBe(f.document);
  });

  it.each(["경계", "관절", "배율", "이력"])("%s 오류가 나면 임시 캐시와 첨부만 정리한다", async reason => {
    const f = setup();
    if (reason === "경계") f.next.root.clear();
    if (reason === "관절") Object.assign(f.next.metrics, { skins: 1 });
    if (reason === "배율") f.prop.scale = [300, 1, 1];
    if (reason === "이력") f.commit.mockImplementationOnce(() => { throw new Error("이력 저장 실패"); });
    expect(await f.swap()).toBe(false);
    expect(f.live.current.document).toBe(f.document);
    expect(f.bindings.has(f.b.id)).toBe(false);
    expect(f.host.storageModelIdByAttachmentIdRef.current.size).toBe(1);
    expect(f.cache.size).toBe(1);
    expect(f.next.dispose).toHaveBeenCalledTimes(1);
    expect(f.original.dispose).not.toHaveBeenCalled();
    expect(f.history.historyRef.current).toHaveLength(1);
  });

  it("같은 해시라도 캐시가 원본 파일 반출을 더 넓게 허용하면 교체하지 않는다", async () => {
    const f = setup();
    const incoming: Bg3dVerifiedStoredRecord = {
      ...f.b, sourceRestriction: {
        version: 1, modelFileExport: "allowed", origin: { kind: "user-file", recordId: f.b.id, sha256: f.b.contentHash }, parent: null,
      },
    };
    const conflicting = { ...f.next, record: incoming };
    f.cache.set(key(f.b.id), conflicting);
    f.admit.mockResolvedValueOnce(conflicting);
    expect(await f.swap()).toBe(false);
    expect(f.commit).not.toHaveBeenCalled();
    expect(f.cache.get(key(f.b.id))).toBe(conflicting);
    expect(f.next.dispose).not.toHaveBeenCalled();
  });
});
