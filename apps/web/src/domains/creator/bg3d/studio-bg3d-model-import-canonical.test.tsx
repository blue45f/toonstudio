// @vitest-environment jsdom
import { createHash, webcrypto } from "node:crypto";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { BoxGeometry, Mesh, MeshBasicMaterial } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import { createStudioBg3dModelImportActions, type StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { captureStudioStageReplacement, readStudioStageSettingItems } from "./studio-bg3d-selected-model-replacement";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { imageCharacterFixture } from "./studio-bg3d-image-character.test-fixture";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { createStudioBg3dPlacementSession } from "./studio-bg3d-placement-session";
import { recoverStudioBg3dRendererModels } from "./studio-bg3d-renderer-model-recovery";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { hasTemporaryStudioModels, persistTemporaryStudioModels, readSessionModelSource, retainSessionModelSource } from "./studio-bg3d-session-model-storage";
import { useStudioBg3dCanonicalDocumentState } from "./useStudioBg3dCanonicalDocumentState";
import { withStudioGeneric3dWorkflowMetadata, type StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";

// 변환·영구 저장·GPU 디코드만 포트로 대체한다. 정본 훅·원자적 장면 명령·이력은 제품 구현이다.
const runtime = vi.hoisted(() => ({
  plan: vi.fn<typeof import("./studio-bg3d-model-import").planStudioBg3dModelImports>(),
  convert: vi.fn<typeof import("./studio-bg3d-model-import").convertStudioBg3dModelFilesToGlb>(),
  importVerified: vi.fn<typeof import("./studio-bg3d-model-library-loader").importVerifiedBg3dModelsAtomicallyV12>(),
  getStored: vi.fn<typeof import("./studio-bg3d-model-library-loader").getStoredBg3dModelV12>(),
  list: vi.fn<typeof import("./studio-bg3d-model-library-loader").listBg3dModelLibraryEntriesV12>(),
  admit: vi.fn<typeof import("./studio-bg3d-model-runtime-admission").admitAndCacheStudioBg3dModel>(),
  prepare: vi.fn<typeof import("./bg3d-model-library").prepareVerifiedBg3dModelRecord>(),
}));
vi.mock("./studio-bg3d-model-import", async () => ({
  ...(await import("./studio-bg3d-model-import-shared")),
  planStudioBg3dModelImports: runtime.plan, convertStudioBg3dModelFilesToGlb: runtime.convert,
}));
vi.mock("./studio-bg3d-model-library-loader", async original => ({
  ...(await original<typeof import("./studio-bg3d-model-library-loader")>()),
  importVerifiedBg3dModelsAtomicallyV12: runtime.importVerified,
  getStoredBg3dModelV12: runtime.getStored, listBg3dModelLibraryEntriesV12: runtime.list,
}));
vi.mock("./bg3d-model-library", async original => ({
  ...(await original<typeof import("./bg3d-model-library")>()), prepareVerifiedBg3dModelRecord: runtime.prepare,
}));
vi.mock("./studio-bg3d-model-runtime-admission", async original => ({
  ...(await original<typeof import("./studio-bg3d-model-runtime-admission")>()), admitAndCacheStudioBg3dModel: runtime.admit,
}));

const disposers: Array<() => void> = [];
beforeEach(() => { vi.resetAllMocks(); });
afterEach(async () => {
  cleanup();
  for (const dispose of disposers.splice(0)) dispose();
  await studioBg3dModalOperationCoordinator.waitForSceneMutationLane();
});
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("준비하지 않은 응답입니다."); };
  const promise = new Promise<T>(accept => { resolve = accept; });
  return { promise, resolve };
}

async function fixture(fallback: boolean, stageCamera?: StudioBg3dModelImportActionsContext["stageCamera"]) {
  const nodeBudget = { maximum: 100 };
  const image = await imageCharacterFixture(); disposers.push(image.dispose);
  const bytes = new Uint8Array(image.asset.bytes).buffer;
  const file = new File([bytes], "직접-그린-캐릭터.glb", { type: "model/gltf-binary" });
  const baseRecord = createStudioBg3dCacheTestRecord("import-image", `sha256:${createHash("sha256").update(new Uint8Array(bytes)).digest("hex")}`);
  const record = { ...baseRecord, name: file.name, blob: file, byteSize: file.size,
    rights: { status: "owned" as const, commercialUse: true, attributionRequired: false },
    validatorMetrics: { ...baseRecord.validatorMetrics, byteSize: file.size } };
  const entry: StudioBg3dModelRootCacheEntry = { ...createStudioBg3dCacheTestEntry(record),
    root: image.root, normalizationScale: 1, dispose: vi.fn() };
  const kept = createStudioBg3dCacheTestEntry(createStudioBg3dCacheTestRecord("previous-cache"));
  runtime.plan.mockReturnValue({ items: [{ primary: file, primaryPath: file.name, format: "glb" }],
    resources: new Map(), ignoredFiles: [], totalBytes: file.size });
  runtime.convert.mockResolvedValue([{ name: file.name, type: file.type, size: file.size, arrayBuffer: async () => bytes }]);
  if (fallback) runtime.importVerified.mockRejectedValue(new Error("SqliteUnavailableError: Studio OPFS SQLite is already owned by another page"));
  else runtime.importVerified.mockResolvedValue([record]);
  runtime.prepare.mockResolvedValue(record); runtime.getStored.mockResolvedValue(record); runtime.list.mockResolvedValue([]);
  runtime.admit.mockImplementation(async args => {
    args.cache.set(studioBg3dModelCacheKey(record.id, "webgl"), entry);
    args.onCacheEntryCreated?.(record.id, entry);
    return entry;
  });
  const primitive: BgPrimitive = { id: "original-box", kind: "box", color: "#ffffff", position: [0, 0.5, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  const document = adaptStudioBg3dRuntimeToDocument({ primitives: [primitive], customModels: [],
    attachmentByStorageModelId: new Map(), baseDocument: createDefaultStudioBg3dSceneDocument() }).document;
  const session: StudioBg3dModelImportActionsContext["modalAssetSessionRef"] = { current: studioBg3dModalOperationCoordinator.beginSession() };
  disposers.push(() => { if (session.current) studioBg3dModalOperationCoordinator.endSession(session.current); });
  const history: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
  const commitHistory = vi.fn<StudioBg3dModelImportActionsContext["commitImmediateHistoryTransition"]>((primitives, customModels, next, before, meta) => {
    if (!before) throw new Error("가져오기 전 정본이 없습니다.");
    commitStudioBg3dHistoryTransition(history, { before,
      after: createStudioBg3dHistorySnapshot({ primitives: [...primitives], customModels: [...customModels], document: next }), ...meta });
  });
  const refs: Pick<StudioBg3dModelImportActionsContext, "attachmentByStorageModelIdRef" | "storageModelIdByAttachmentIdRef"
    | "captureInFlightRef" | "destructiveMutationGuardRef" | "modalAssetSessionRef" | "modelImportAbortRef"
    | "modelLoadPendingRef" | "modelRootCacheRef" | "placementSessionRef" | "sceneRestoreAbortRef"> = {
    attachmentByStorageModelIdRef: { current: new Map() }, storageModelIdByAttachmentIdRef: { current: new Map() },
    captureInFlightRef: { current: false }, destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() },
    modalAssetSessionRef: session, modelImportAbortRef: { current: null }, modelLoadPendingRef: { current: new Map() },
    modelRootCacheRef: { current: new Map([[studioBg3dModelCacheKey(kept.record.id, "webgl"), kept]]) },
    placementSessionRef: { current: createStudioBg3dPlacementSession() }, sceneRestoreAbortRef: { current: null },
  };
  const reportError = vi.fn(), reportStatus = vi.fn(), thumbnail = vi.fn();
  const quality = resolveStudioBg3dDeviceQuality({ document, mode: "edit", signals: {} });
  const hook = renderHook(() => {
    const canonical = useStudioBg3dCanonicalDocumentState({ initialDocument: document });
    const [selectedIds, setSelectedIds] = useState(new Set([primitive.id]));
    const [classifications, setGenericModelClassifications] = useState<StudioBg3dModelImportActionsContext["genericModelClassifications"]>(new Map());
    const context: StudioBg3dModelImportActionsContext = {
      ...(stageCamera ? { stageCamera } : {}),
      ...refs, physicsRuntimeSourceRef: canonical.liveSceneRef, replaceCanonicalDocumentState: canonical.replaceCanonicalDocumentState,
      commitImmediateHistoryTransition: commitHistory, sceneBaseDocument: canonical.sceneBaseDocument,
      setCustomModels: canonical.setCustomModels, setSelectedIds, deviceQuality: quality, genericModelClassifications: classifications,
      isRestoringScene: false, modelRenderer: null, materialBackend: "webgl", isMaterialBackendCurrent: () => true,
      isModalAssetSessionCurrent: value => session.current === value && studioBg3dModalOperationCoordinator.isCurrent(value),
      canAdmitSceneNodes: count => count >= 0 && canonical.liveSceneRef.current.primitives.length
        + canonical.liveSceneRef.current.customModels.length + count <= nodeBudget.maximum,
      cancelCustomModelPlacement: vi.fn(), commitSceneEntityRemoval: vi.fn(), invalidateModelThumbnailCaptures: () => null,
      setDeletingModelId: vi.fn(), setError: reportError, setGenericModelClassifications, setGenericModelSourceFormats: vi.fn(),
      setIsUploadingModel: vi.fn(), setModelImportProgress: vi.fn(), setModelLibrary: vi.fn(), setModelLibraryStatus: vi.fn(), setRefTick: vi.fn(),
      setSurfaceSnapStatus: reportStatus, startModelThumbnailCaptureBatch: thumbnail,
    };
    return { canonical, selectedIds, classifications, actions: createStudioBg3dModelImportActions(context) };
  });
  act(() => hook.result.current.canonical.replaceCanonicalDocumentState({ primitives: [primitive] }));
  const before = hook.result.current.canonical.liveSceneRef.current;
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(before));
  return { ...hook, before, bytes, file, record, entry, kept, refs, session, history, commitHistory, reportError, reportStatus, thumbnail, nodeBudget };
}

function localAvatar(bytes: ArrayBuffer, read: () => Promise<ArrayBuffer> = async () => bytes) {
  const file = new File([bytes], "주인공.VRM");
  Object.defineProperty(file, "arrayBuffer", { value: read });
  return file;
}

async function pairFixture(fallback: boolean, stageCamera?: StudioBg3dModelImportActionsContext["stageCamera"]) {
  const f = await fixture(fallback, stageCamera);
  const desk = { ...createStudioBg3dCacheTestRecord("desk", `sha256:${"d".repeat(64)}`), rights: f.record.rights };
  const actor = { ...f.record, name: "주인공.glb" };
  const deskFile = new File([desk.blob], "desk.glb", { type: desk.mime });
  const deskEntry = createStudioBg3dCacheTestEntry(desk);
  const actorEntry: StudioBg3dModelRootCacheEntry = {
    ...createStudioBg3dCacheTestEntry(actor),
    normalizationScale: 2,
    joints: ["arm", "arm-alias"].map((key, skinIndex) => ({
      name: "J_Bip_L_UpperArm", key, canonicalKey: "arm",
      skinIndex, jointIndex: 0, parentKey: null, restPosition: [0, 0, 0] as const,
    })),
  };
  const mesh = new Mesh(new BoxGeometry(0.5, 1, 0.5), new MeshBasicMaterial());
  mesh.position.set(0.25, 0.125, -0.5);
  actorEntry.root.add(mesh);
  deskEntry.root.add(mesh.clone());
  actorEntry.root.scale.setScalar(2);
  disposers.push(() => { mesh.geometry.dispose(); mesh.material.dispose(); });
  runtime.plan.mockImplementation(files => ({
    items: files.filter(file => file.name.endsWith(".glb"))
      .map(file => ({ primary: file, primaryPath: file.name, format: "glb" as const })),
    resources: new Map(), ignoredFiles: [], totalBytes: desk.byteSize + actor.byteSize,
  }));
  runtime.convert.mockImplementation(async files => files.filter(file => file.name.endsWith(".glb")));
  if (!fallback) runtime.importVerified.mockResolvedValue([desk, actor]);
  runtime.prepare.mockResolvedValueOnce(desk).mockResolvedValueOnce(actor);
  runtime.getStored.mockImplementation(async id => id === desk.id ? desk : actor);
  runtime.admit.mockImplementation(async args => {
    const cached = args.record.id === desk.id ? deskEntry : actorEntry;
    args.cache.set(studioBg3dModelCacheKey(args.record.id, "webgl"), cached);
    args.onCacheEntryCreated?.(args.record.id, cached);
    return cached;
  });
  return { ...f, desk, actor, deskFile, deskEntry, actorEntry };
}

async function replacementFixture(fallback: boolean, grouped = false) {
  const base = createDefaultStudioBg3dSceneDocument();
  const applyView = vi.fn(() => true);
  const f = await pairFixture(fallback, {
    isFresh: () => true, pendingInitialCameraRef: { current: null },
    viewportApiRef: { current: { applyView, readFramingState: () => ({ view: base.camera, viewportAspect: 1 }) } },
  });
  await act(async () => {
    expect(await f.result.current.actions.importModelFiles([f.deskFile, f.file], f.record.rights, undefined, undefined, [
      { classification: "prop", position: [0, 0, -1] },
      { classification: "character", heightMeters: 1.8, position: [2, 0, 1], relaxedPose: true },
    ])).toBe(true);
  });
  const { canonical, classifications } = f.result.current;
  const [target, actor] = canonical.customModels;
  if (!target || !actor?.pose) throw new Error("교체할 배경과 포즈 인물이 필요합니다.");
  const models: typeof canonical.customModels = [
    { ...target, name: "정류장" }, { ...actor, position: [-1.5, 0.4, 1], rotation: [0, 0.7, 0] },
    { ...actor, id: "second-actor", position: [1, 0.4, 0.8], rotation: [0, -1, 0] },
    { ...target, id: "hand-placed", position: [2, 0.5, 0], name: "내가 놓은 같은 모델" },
    ...(grouped ? [{ ...target, id: "also-selected", name: "자판기" }] : []),
  ];
  const attachments = f.refs.attachmentByStorageModelIdRef.current;
  // 저장 컷을 만들기 전에 컷이 가리키는 소품부터 문서에 등록한다.
  const scene = adaptStudioBg3dRuntimeToDocument({
    primitives: canonical.primitives, customModels: models, attachmentByStorageModelId: attachments,
    baseDocument: canonical.sceneBaseDocument,
  }).document;
  expect(scene.nodes.some(item => item.id === "hand-placed")).toBe(true);
  const document = {
    ...scene, camera: { ...base.camera, fovDegrees: 43 },
    lighting: { ...base.lighting, ambientIntensity: 1.8 },
    shots: [{ id: "talk", name: "대화 컷", camera: { fovDegrees: 36 },
      nodeVisibility: [{ nodeId: "hand-placed", visible: false }] }],
    activeShotId: "talk",
  };
  act(() => { canonical.replaceCanonicalDocumentState({ customModels: models, document }); });
  const before = canonical.liveSceneRef.current;
  expect(before.document.activeShotId).toBe("talk");
  expect(before.document.camera.fovDegrees).toBe(43);
  expect(before.document.shots?.[0]?.nodeVisibility?.[0]?.nodeId).toBe("hand-placed");
  resetStudioBg3dCommandHistory(f.history, createStudioBg3dHistorySnapshot(before));
  f.commitHistory.mockClear();
  const selectedIdsRef = { current: new Set([target.id]) };
  const host = {
    selectedIdsRef, physicsRuntimeSourceRef: canonical.liveSceneRef, genericModelClassifications: classifications,
  };
  const setting = grouped ? readStudioStageSettingItems(host) : undefined;
  if (grouped) {
    expect(setting?.map(item => item.instanceId)).toEqual([target.id, "also-selected"]);
    f.nodeBudget.maximum = before.primitives.length + before.customModels.length;
  }
  const replacement = captureStudioStageReplacement(host, target.id, setting);
  if (!replacement) throw new Error("교체 대상을 고정할 수 없습니다.");
  const set = { ...createStudioBg3dCacheTestRecord("new-set", `sha256:${"e".repeat(64)}`), rights: f.record.rights };
  const plant = { ...createStudioBg3dCacheTestRecord("new-plant", `sha256:${"f".repeat(64)}`), rights: f.record.rights };
  const files = [set, plant].map(record => new File([record.blob], record.name, { type: record.mime }));
  if (!fallback) runtime.importVerified.mockResolvedValue([set, plant]);
  runtime.prepare.mockReset().mockResolvedValueOnce(set).mockResolvedValueOnce(plant);
  runtime.getStored.mockImplementation(async id => id === set.id ? set : plant);
  runtime.admit.mockClear().mockImplementation(async ({ record }) => ({ ...f.deskEntry, record }));
  const replace = (signal?: AbortSignal) => f.result.current.actions.importModelFiles(files, f.record.rights, signal, undefined,
    [{ classification: "prop", position: [0, 0, -1] }, { classification: "prop", position: [2, 0, -1] }],
    { position: [0, 1, 4], target: [0, 1, 0], fovDegrees: 29, atmosphere: "sage" }, replacement);
  return { ...f, target, before, selectedIdsRef, replacement, attachments, applyView, replace, set, plant };
}

describe("명시적으로 선택한 배경 인스턴스 교체", () => {
  const modes = [
    { fallback: false, grouped: false }, { fallback: true, grouped: false },
    { fallback: false, grouped: true }, { fallback: true, grouped: true },
  ];
  it.each(modes)("인물 둘과 같은 원본의 소품·구도·조명과 이력을 보존한다 (임시 $fallback, 묶음 $grouped)", async ({ fallback, grouped }) => {
    const f = await replacementFixture(fallback, grouped);
    const oldAttachment = f.attachments.get(f.desk.id);
    await act(async () => { expect(await f.replace()).toBe(true); });
    const live = f.result.current.canonical.liveSceneRef.current;
    expect(live.revision).toBe(f.before.revision + 1);
    expect(live.primitives).toEqual(f.before.primitives);
    expect(live.customModels.slice(0, 3)).toEqual(f.before.customModels.slice(1, 4));
    expect(live.customModels.slice(3).map(model => model.modelId)).toEqual([f.set.id, f.plant.id]);
    expect(live.document.nodes.some(node => node.id === f.target.id)).toBe(false);
    expect(live.document.nodes.some(node => node.id === "also-selected")).toBe(false);
    expect(live.document.shots).toEqual(f.before.document.shots);
    expect(live.document.activeShotId).toBe(f.before.document.activeShotId);
    expect(live.document.camera).toEqual(f.before.document.camera);
    expect(live.document.lighting).toEqual(f.before.document.lighting);
    expect(live.document.background).toEqual(f.before.document.background);
    expect(f.applyView).not.toHaveBeenCalled();
    expect(f.attachments.get(f.desk.id)).toBe(oldAttachment);
    expect(f.deskEntry.dispose).not.toHaveBeenCalled();
    expect(f.commitHistory).toHaveBeenCalledOnce();
    expect(f.history.historyRef.current).toHaveLength(2);
    const saved = adaptStudioBg3dRuntimeToDocument({
      primitives: live.primitives, customModels: live.customModels, baseDocument: live.document,
      attachmentByStorageModelId: f.attachments,
    });
    expect(saved.diagnostics).toEqual([]);
    const restored = hydrateStudioBg3dDocumentToRuntime({
      document: saved.document, storageModelIdByAttachmentId: f.refs.storageModelIdByAttachmentIdRef.current,
    });
    expect(restored.diagnostics).toEqual([]);
    expect(saved.document.shots).toEqual(f.before.document.shots);
    expect(restored.customModels.map(model => model.id)).toEqual(live.customModels.map(model => model.id));
    expect(restored.customModels.slice(0, 2).every(model => model.pose?.joints.length)).toBe(true);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state).toEqual(createStudioBg3dHistorySnapshot(f.before));
    expect(stepStudioBg3dCommandHistory(f.history, "redo")?.state).toEqual(createStudioBg3dHistorySnapshot(live));
    expect(hasTemporaryStudioModels(live.customModels, f.attachments)).toBe(fallback);
  });

  it.each([false, true])("두 번째 대상의 잠금이 바뀌면 새 잠금과 기존 배경 모두 유지한다 (임시 %s)", async fallback => {
    const f = await replacementFixture(fallback, true);
    const original = new Map(f.attachments);
    const locked = f.before.customModels.map(item => item.id === "also-selected" ? { ...item, locked: true } : item);
    runtime.admit.mockImplementationOnce(async () => {
      f.result.current.canonical.replaceCanonicalDocumentState({ customModels: locked });
      return f.deskEntry;
    });
    await act(async () => { expect(await f.replace()).toBe(false); });
    expect(f.result.current.canonical.liveSceneRef.current.customModels).toEqual(locked);
    expect(f.attachments).toEqual(original);
    expect(f.commitHistory).not.toHaveBeenCalled();
    expect(f.applyView).not.toHaveBeenCalled();
  });

  it.each(modes)("디코드 직전 변경·취소·실패 시 전체 배경과 연결을 보존한다 (임시 $fallback, 묶음 $grouped)", async ({ fallback, grouped }) => {
    const f = await replacementFixture(fallback, grouped);
    const original = new Map(f.attachments);
    for (const action of ["선택 변경", "취소", "오류", "문서 변경"]) {
      f.selectedIdsRef.current = new Set([f.target.id]);
      const controller = new AbortController();
      runtime.prepare.mockReset().mockResolvedValueOnce(f.set).mockResolvedValueOnce(f.plant);
      runtime.admit.mockImplementationOnce(async () => {
        if (action === "선택 변경") f.selectedIdsRef.current = new Set(["hand-placed"]);
        if (action === "취소") controller.abort();
        if (action === "오류") throw new Error("모델 디코드 실패");
        if (action === "문서 변경") {
          const document = { ...f.before.document, camera: { ...f.before.document.camera, fovDegrees: 38 } };
          f.result.current.canonical.replaceCanonicalDocumentState({ document });
        }
        return f.deskEntry;
      });
      await act(async () => { expect(await f.replace(controller.signal)).toBe(false); });
      const current = f.result.current.canonical.liveSceneRef.current;
      expect(current.customModels).toEqual(f.before.customModels);
      expect(current.document.camera.fovDegrees).toBe(action === "문서 변경" ? 38 : 43);
      expect(f.attachments).toEqual(original);
      expect(f.commitHistory).not.toHaveBeenCalled();
    }
    expect(f.deskEntry.dispose).not.toHaveBeenCalled();
    expect(f.applyView).not.toHaveBeenCalled();
  });
});

describe("모델 가져오기의 실제 정본 게시", () => {
  const propLayouts = [false, true].flatMap(fallback => [false, true].map(multiple => ({ fallback, multiple })));
  it("잠금 중 두 번, 잠금 해제 뒤 한 번 가져온 동일 원본을 하나의 첨부와 세 인스턴스로 저장·복원한다", async () => {
    const f = await fixture(true);
    const add = () => act(async () => {
      const imported = await f.result.current.actions.importModelFiles([f.file], f.record.rights,
        undefined, undefined, [{ classification: "character" }]);
      expect(imported).toBe(true);
    });
    await add();
    const connections = f.refs.attachmentByStorageModelIdRef.current;
    const first = connections.get(f.record.id);
    if (!first) throw new Error("첫 임시 원본이 연결되지 않았습니다.");
    runtime.prepare.mockResolvedValueOnce({ ...f.record, id: "second-temporary" });
    await add();
    expect(hasTemporaryStudioModels(f.result.current.canonical.customModels, connections)).toBe(true);
    const permanent = { ...f.record, id: "durable-image" };
    runtime.importVerified.mockResolvedValue([permanent]);
    runtime.getStored.mockResolvedValue(permanent);
    await add();
    const { canonical, classifications } = f.result.current;
    const models = canonical.customModels;
    expect(models.map(model => model.modelId)).toEqual([f.record.id, f.record.id, f.record.id]);
    expect(new Set(models.map(model => model.id)).size).toBe(3);
    expect(classifications).toEqual(new Map([[f.record.id, "character"]]));
    expect(connections.size).toBe(1);
    expect(connections.get(f.record.id)).toBe(first);
    expect(f.refs.storageModelIdByAttachmentIdRef.current).toEqual(new Map([[first.id, f.record.id]]));
    expect(readSessionModelSource(first, f.record.id)).toBe(f.record);
    expect(runtime.admit.mock.calls.map(([args]) => args.cumulativeUsedBytes)).toEqual([0, 0, 0]);
    expect(hasTemporaryStudioModels(models, connections)).toBe(false);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(true);
    expect(runtime.importVerified).toHaveBeenCalledTimes(3);
    const saved = adaptStudioBg3dRuntimeToDocument({
      primitives: canonical.primitives, customModels: models, baseDocument: canonical.sceneBaseDocument,
      attachmentByStorageModelId: connections,
    });
    expect(saved.diagnostics).toEqual([]);
    expect(saved.document.attachments).toHaveLength(1);
    const restored = hydrateStudioBg3dDocumentToRuntime({
      document: saved.document, storageModelIdByAttachmentId: new Map([[first.id, permanent.id]]),
    });
    expect(restored.diagnostics).toEqual([]);
    expect(restored.customModels.map(model => model.modelId)).toEqual([permanent.id, permanent.id, permanent.id]);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.customModels).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(f.history, "redo")?.state.customModels).toEqual(models);
  });

  it.each([false, true])("재배치를 기다리는 동안 수정한 인물 분류를 덮어쓰지 않는다 (메모리 대체 %s)", async fallback => {
    const f = await fixture(fallback);
    await act(async () => {
      expect(await f.result.current.actions.importModelFiles([f.file], f.record.rights)).toBe(true);
    });
    const connections = f.refs.attachmentByStorageModelIdRef.current;
    const first = connections.get(f.record.id);
    if (!first) throw new Error("첫 원본이 연결되지 않았습니다.");
    const edited = retainSessionModelSource(first, withStudioGeneric3dWorkflowMetadata(first, {
      classification: "character", sourceFormat: "glb",
    }));
    runtime.admit.mockImplementationOnce(async () => {
      connections.set(f.record.id, edited);
      return f.entry;
    });
    await act(async () => {
      expect(await f.result.current.actions.importModelFiles([f.file], f.record.rights)).toBe(false);
    });
    expect(connections.get(f.record.id)).toBe(edited);
    expect(f.commitHistory).toHaveBeenCalledOnce();
    expect(f.result.current.canonical.customModels).toHaveLength(1);
    expect(f.reportError).toHaveBeenLastCalledWith(expect.stringContaining("분류가 바뀌어"));
    if (fallback) expect(readSessionModelSource(edited, f.record.id)).toBe(f.record);
  });

  it.each([false, true])("같은 바이트라도 기존 분류나 권리가 다르면 두 번째 배치만 거절한다 (메모리 대체 %s)", async fallback => {
    const f = await fixture(fallback);
    await act(async () => {
      expect(await f.result.current.actions.importModelFiles([f.file], f.record.rights, undefined, undefined,
        [{ classification: "prop" }])).toBe(true);
    });
    const before = f.result.current.canonical.liveSceneRef.current;
    const original = f.refs.attachmentByStorageModelIdRef.current.get(f.record.id);
    const changed = { ...f.record, id: "different-binding" };
    runtime.prepare.mockResolvedValue(changed);
    if (!fallback) runtime.importVerified.mockResolvedValue([changed]);
    runtime.getStored.mockResolvedValue(changed);
    await act(async () => {
      expect(await f.result.current.actions.importModelFiles([f.file], f.record.rights, undefined, undefined,
        [{ classification: "character" }])).toBe(false);
    });
    const otherRights = { ...changed, rights: { ...changed.rights, commercialUse: false } };
    runtime.prepare.mockResolvedValue(otherRights);
    if (!fallback) runtime.importVerified.mockResolvedValue([otherRights]);
    runtime.getStored.mockResolvedValue(otherRights);
    await act(async () => {
      expect(await f.result.current.actions.importModelFiles([f.file], otherRights.rights, undefined, undefined,
        [{ classification: "prop" }])).toBe(false);
    });
    expect(f.result.current.canonical.liveSceneRef.current).toBe(before);
    expect(f.refs.attachmentByStorageModelIdRef.current.size).toBe(1);
    expect(f.refs.attachmentByStorageModelIdRef.current.get(f.record.id)).toBe(original);
    expect(f.result.current.classifications).toEqual(new Map([[f.record.id, "prop"]]));
    expect(f.reportError).toHaveBeenLastCalledWith(expect.stringContaining("기존 장면"));
    expect(runtime.admit).toHaveBeenCalledOnce();
    expect(f.commitHistory).toHaveBeenCalledOnce();
  });

  it.each([false, true])("이미지 가져오기 후 렌더 배열·revision·선택을 함께 게시하고 한 번 undo한다 (메모리 대체 %s)", async fallback => {
    const f = await fixture(fallback);
    await act(async () => { expect(await f.result.current.actions.importModelFiles([f.file], f.record.rights, undefined, "floor")).toBe(true); });
    const canonical = f.result.current.canonical;
    expect(canonical.customModels).toHaveLength(1);
    expect(canonical.customModels).toBe(canonical.liveSceneRef.current.customModels);
    expect(canonical.canonicalRevision).toBe(f.before.revision + 1);
    const model = canonical.customModels[0];
    expect(model).toMatchObject({ modelId: f.record.id, billboard: "upright", scale: [1, 1, 1] });
    expect(model?.position.every(value => Math.abs(value) < 1e-6)).toBe(true);
    expect(f.result.current.selectedIds).toEqual(new Set([model?.id]));
    expect(canonical.primitives).toEqual(f.before.primitives);
    const saved = adaptStudioBg3dRuntimeToDocument({ primitives: canonical.primitives, customModels: canonical.customModels,
      attachmentByStorageModelId: f.refs.attachmentByStorageModelIdRef.current, baseDocument: canonical.sceneBaseDocument }).document;
    expect(saved.nodes).toHaveLength(2); expect(saved.attachments).toHaveLength(1);
    expect(f.commitHistory).toHaveBeenCalledOnce(); expect(f.history.historyRef.current).toHaveLength(2);
    expect(f.reportError).toHaveBeenLastCalledWith(null);
    expect(f.reportError.mock.calls.every(([message]) => message === null)).toBe(true);
    expect(f.refs.modelRootCacheRef.current.get(studioBg3dModelCacheKey(f.kept.record.id, "webgl"))).toBe(f.kept);
    expect(f.kept.dispose).not.toHaveBeenCalled(); expect(f.entry.dispose).not.toHaveBeenCalled();
    if (fallback) { expect(f.reportStatus).toHaveBeenCalledOnce(); expect(f.thumbnail).not.toHaveBeenCalled(); }
    else expect(f.thumbnail).toHaveBeenCalledWith([f.record], f.session.current);
    const undo = stepStudioBg3dCommandHistory(f.history, "undo");
    if (!undo) throw new Error("가져오기 실행 취소 명령이 없습니다.");
    act(() => f.result.current.canonical.replaceCanonicalDocumentState(undo.state));
    expect(f.result.current.canonical.customModels).toEqual([]);
    expect(f.result.current.canonical.primitives).toEqual(f.before.primitives);
    expect(f.result.current.canonical.canonicalRevision).toBe(f.before.revision + 2);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.status).toBe("empty");
  });

  it.each([false, true])("동반 파일과 가구를 함께 가져와도 VRM만 원래 키로 접지하고 분류를 원고에 남긴다 (메모리 대체 %s)", async fallback => {
    const f = await pairFixture(fallback);
    const files = [f.deskFile, new File(["texture"], "desk.png"), localAvatar(f.bytes)];
    await act(async () => {
      expect(await f.result.current.actions.importModelFiles(files, f.record.rights)).toBe(true);
    });
    const { canonical, classifications, selectedIds } = f.result.current;
    const [desk, actor] = canonical.customModels;
    expect(classifications).toEqual(new Map([[f.actor.id, "character"]]));
    expect(desk).toMatchObject({ modelId: f.desk.id, scale: [1, 1, 1], position: [0, 0, 0] });
    expect(desk?.pose).toBeUndefined();
    expect(actor).toMatchObject({ modelId: f.actor.id, scale: [0.5, 0.5, 0.5], position: [0.55, 0.375, 0.5] });
    expect(actor?.pose?.joints.map(joint => joint.jointKey)).toEqual(["arm"]);
    expect(actor?.pose?.joints[0]?.rotationOffset).toHaveLength(4);
    expect(selectedIds).toEqual(new Set([actor?.id]));
    const saved = adaptStudioBg3dRuntimeToDocument({
      primitives: canonical.primitives, customModels: canonical.customModels,
      attachmentByStorageModelId: f.refs.attachmentByStorageModelIdRef.current,
      baseDocument: canonical.sceneBaseDocument,
    }).document;
    expect(saved.attachments.find(item => item.hash === f.actor.contentHash)).toMatchObject({
      metricPolicy: "authored-metres", generic3dWorkflow: { classification: "character", sourceFormat: "glb" },
    });
    expect(saved.attachments.find(item => item.hash === f.desk.contentHash)?.generic3dWorkflow?.classification).toBeUndefined();
    expect(f.commitHistory).toHaveBeenCalledOnce();
    expect(f.actorEntry.root.scale.toArray()).toEqual([2, 2, 2]);
  });

  it.each(propLayouts)("인물과 소품을 함께 되돌리고 다시 실행한다 (임시 $fallback, 세 자리 $multiple)", async ({ fallback, multiple }) => {
    const f = await pairFixture(fallback);
    const additionalPlacements = multiple ? [
      { position: [1, 0, 1], heightMeters: 0.8, rotationYRadians: Math.PI / 2 },
      { position: [2, 0, 2], heightMeters: 1.2, rotationYRadians: Math.PI },
    ] as const : undefined;
    const add = () => f.result.current.actions.importModelFiles([f.deskFile, f.file], f.record.rights, undefined, undefined, [
      { classification: "prop", heightMeters: 0.74, position: [-1, 0, 1], ...(multiple && { label: "의자", additionalPlacements }) },
      { classification: "character", heightMeters: 1.8, position: [2, 0.1, -2], rotationYRadians: Math.PI / 2, relaxedPose: true },
    ]);
    await act(async () => {
      if (multiple) {
        f.nodeBudget.maximum = 4;
        expect(await add()).toBe(false);
        expect(runtime.convert).not.toHaveBeenCalled();
        expect(f.commitHistory).not.toHaveBeenCalled();
        f.nodeBudget.maximum = 5;
      }
      expect(await add()).toBe(true);
      expect(f.result.current.canonical.liveSceneRef.current.customModels).toHaveLength(multiple ? 4 : 2);
    });
    const { canonical, classifications } = f.result.current;
    const models = canonical.customModels;
    const actor = models.at(-1);
    if (multiple) {
      expect(models.map(model => model.modelId)).toEqual([f.desk.id, f.desk.id, f.desk.id, f.actor.id]);
      expect(new Set(models.map(model => model.id)).size).toBe(4);
      expect(models.slice(0, 3).map(model => model.name)).toEqual(["의자 1", "의자 2", "의자 3"]);
      expect(models[1]?.position).toEqual([expect.closeTo(1.4), expect.closeTo(0.3), expect.closeTo(1.2)]);
      expect(models[2]?.position).toEqual([expect.closeTo(2.3), expect.closeTo(0.45), expect.closeTo(1.4)]);
      expect(runtime.admit.mock.calls.map(([args]) => args.cumulativeUsedBytes)).toEqual([0, f.desk.byteSize]);
      expect(f.refs.attachmentByStorageModelIdRef.current.size).toBe(2);
      expect(f.refs.storageModelIdByAttachmentIdRef.current.size).toBe(2);
      expect(fallback ? runtime.prepare : runtime.getStored).toHaveBeenCalledTimes(2);
    }
    expect(classifications).toEqual(new Map([[f.desk.id, "prop"], [f.actor.id, "character"]]));
    expect(models[0]?.scale).toEqual([0.74, 0.74, 0.74]);
    expect(models[0]?.position[1]).toBeCloseTo(0.2775);
    expect(models[0]?.pose).toBeUndefined();
    expect(actor?.scale).toEqual([0.9, 0.9, 0.9]);
    expect(actor?.position[0]).toBeCloseTo(2.9);
    expect(actor?.position[1]).toBeCloseTo(0.775);
    expect(actor?.position[2]).toBeCloseTo(-1.55);
    expect(actor?.rotation).toEqual([0, Math.PI / 2, 0]);
    expect(actor?.pose).toMatchObject({ enabled: true, weight: 1, joints: [{ jointKey: "arm" }] });
    expect(f.commitHistory).toHaveBeenCalledOnce();
    const undo = stepStudioBg3dCommandHistory(f.history, "undo");
    if (!undo) throw new Error("가져오기 실행 취소 명령이 없습니다.");
    act(() => f.result.current.canonical.replaceCanonicalDocumentState(undo.state));
    expect(f.result.current.canonical.customModels).toEqual([]);
    expect(f.result.current.canonical.primitives).toEqual(f.before.primitives);
    const redo = stepStudioBg3dCommandHistory(f.history, "redo");
    if (!redo) throw new Error("가져오기 다시 실행 명령이 없습니다.");
    act(() => f.result.current.canonical.replaceCanonicalDocumentState(redo.state));
    expect(f.result.current.canonical.customModels).toEqual(models);
  });

  it.each([false, true])("빈 원고의 장면 구도·인물·소품을 한 번에 저장하고 되돌린다 (메모리 대체 %s)", async fallback => {
    const document = createDefaultStudioBg3dSceneDocument();
    const camera = { position: [1, 2, 5], target: [0, 1, 0], fovDegrees: 32 } as const;
    const applyView = vi.fn(() => true);
    const f = await pairFixture(fallback, {
      isFresh: () => true, pendingInitialCameraRef: { current: null },
      viewportApiRef: { current: { applyView, readFramingState: () => ({ view: document.camera, viewportAspect: 16 / 9 }) } },
    });
    act(() => { f.result.current.canonical.replaceCanonicalDocumentState({ primitives: [], document }); });
    const before = f.result.current.canonical.liveSceneRef.current;
    resetStudioBg3dCommandHistory(f.history, createStudioBg3dHistorySnapshot(before));

    await act(async () => {
      const ok = await f.result.current.actions.importModelFiles([f.deskFile, f.file], f.record.rights, undefined, undefined, [
        { classification: "prop", heightMeters: 0.74, position: [-1, 0, 1] },
        { classification: "character", heightMeters: 1.8, position: [2, 0.1, -2], rotationYRadians: Math.PI / 2 },
      ], camera);
      expect(ok).toBe(true);
    });
    const { canonical } = f.result.current;
    expect(canonical.canonicalRevision).toBe(before.revision + 1);
    expect(applyView).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(camera));
    const saved = adaptStudioBg3dRuntimeToDocument({
      primitives: canonical.primitives, customModels: canonical.customModels,
      attachmentByStorageModelId: f.refs.attachmentByStorageModelIdRef.current, baseDocument: canonical.sceneBaseDocument,
    }).document;
    expect(saved.camera).toMatchObject(camera);
    expect(saved.nodes).toHaveLength(2);
    expect(f.commitHistory).toHaveBeenCalledOnce();
    expect(f.history.historyRef.current).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state).toMatchObject({ customModels: [], document });
    expect(stepStudioBg3dCommandHistory(f.history, "redo")?.state)
      .toMatchObject({ customModels: canonical.customModels, document: { camera } });
  });

  it("저장 전에 렌더러를 교체해도 방금 가져온 인물·소품의 배치와 원본 연결을 보존한다", async () => {
    const f = await pairFixture(false);
    await act(async () => {
      const ok = await f.result.current.actions.importModelFiles([f.deskFile, f.file], f.record.rights, undefined, undefined, [
        { classification: "prop", heightMeters: 0.74, position: [-1, 0, 1] },
        { classification: "character", heightMeters: 1.8, position: [2, 0.1, -2], rotationYRadians: Math.PI / 2 },
      ]);
      expect(ok).toBe(true);
    });
    const live = f.result.current.canonical.liveSceneRef.current;
    const attachments = f.refs.attachmentByStorageModelIdRef.current;
    const before = new Map(attachments);
    expect(live.document.attachments).toHaveLength(0);
    expect(before.size).toBe(2);
    const admit = vi.fn<Parameters<typeof recoverStudioBg3dRendererModels>[0]["admit"]>().mockResolvedValue(undefined);
    const result = await recoverStudioBg3dRendererModels({
      live, history: f.history.historyRef.current, attachments, storageIds: f.refs.storageModelIdByAttachmentIdRef.current,
      signal: new AbortController().signal, isCurrent: () => true,
      resolve: async hash => ({ record: hash === f.actor.contentHash ? f.actor : f.desk, deletionReceipt: null }),
      admit,
    });
    expect(result).toBe("ready");
    expect(admit.mock.calls).toEqual([[f.desk, 0], [f.actor, f.desk.byteSize]]);
    expect(attachments).toEqual(before);
    expect(f.result.current.canonical.liveSceneRef.current).toBe(live);
    expect(f.commitHistory).toHaveBeenCalledOnce();
    const saved = adaptStudioBg3dRuntimeToDocument({
      primitives: live.primitives, customModels: live.customModels, baseDocument: live.document, attachmentByStorageModelId: attachments,
    });
    expect(saved.diagnostics).toEqual([]);
    expect(saved.document.attachments).toHaveLength(2);
    expect(saved.document.nodes.filter(node => node.kind === "model").map(node => node.transform.position))
      .toEqual(live.customModels.map(model => model.position));
  });

  it("두 인물의 키와 방향을 각자의 모델 경계에 맞추고 한 번에 장면에 넣는다", async () => {
    const f = await pairFixture(false);
    await act(async () => {
      const ok = await f.result.current.actions.importModelFiles([f.deskFile, f.file], f.record.rights, undefined, undefined, [
        { classification: "character", heightMeters: 1.6, position: [-1, 0, 0], rotationYRadians: Math.PI / 2 },
        { classification: "character", heightMeters: 1.8, position: [1, 0, 0], rotationYRadians: -Math.PI / 2 },
      ]);
      expect(ok).toBe(true);
    });
    expect(f.commitHistory).toHaveBeenCalledOnce();
    const { canonical, selectedIds, classifications } = f.result.current;
    const [left, right] = canonical.customModels;
    expect(classifications).toEqual(new Map([[f.desk.id, "character"], [f.actor.id, "character"]]));
    expect(left?.scale).toEqual([1.6, 1.6, 1.6]);
    expect(left?.position[0]).toBeCloseTo(-0.2);
    expect(left?.position[1]).toBeCloseTo(0.6);
    expect(left?.position[2]).toBeCloseTo(0.4);
    expect(right?.scale).toEqual([0.9, 0.9, 0.9]);
    expect(right?.position[0]).toBeCloseTo(0.1);
    expect(right?.position[1]).toBeCloseTo(0.675);
    expect(right?.position[2]).toBeCloseTo(-0.45);
    expect(selectedIds).toEqual(new Set([right?.id]));
  });

  it.each([false, true])("동일 파일 두 개를 서로 다른 위치에 지정하면 하나의 원본과 이력으로 배치한다 (메모리 대체 %s)", async fallback => {
    const f = await fixture(fallback);
    const other = new File([f.bytes], "복사본.glb", { type: f.file.type });
    const files = [f.file, other];
    runtime.plan.mockReturnValue({
      items: files.map(primary => ({ primary, primaryPath: primary.name, format: "glb" as const })),
      resources: new Map(), ignoredFiles: [], totalBytes: f.file.size * 2,
    });
    runtime.convert.mockResolvedValue(files.map(file => ({
      name: file.name, type: file.type, size: file.size, arrayBuffer: async () => f.bytes,
    })));
    if (fallback) runtime.prepare.mockResolvedValueOnce(f.record).mockResolvedValueOnce({ ...f.record, id: "other-temporary" });
    vi.stubGlobal("crypto", webcrypto);
    try {
      await act(async () => {
        expect(await f.result.current.actions.importModelFiles(files, f.record.rights, undefined, undefined, [
          { classification: "prop", position: [-1, 0, 0] }, { classification: "prop", position: [1, 0, 0] },
        ])).toBe(true);
      });
    } finally {
      vi.unstubAllGlobals();
    }
    const models = f.result.current.canonical.customModels;
    expect(models.map(model => model.modelId)).toEqual([f.record.id, f.record.id]);
    expect(models.map(model => model.position[0])).toEqual([expect.closeTo(-1), expect.closeTo(1)]);
    expect(f.refs.attachmentByStorageModelIdRef.current.size).toBe(1);
    expect(f.refs.storageModelIdByAttachmentIdRef.current.size).toBe(1);
    expect(runtime.admit.mock.calls.map(([args]) => args.cumulativeUsedBytes)).toEqual([0, 0]);
    expect(f.commitHistory).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.customModels).toEqual([]);
    if (!fallback) expect(runtime.getStored).toHaveBeenCalledOnce();
  });

  it("카탈로그 저장 결과가 두 인물 중 하나뿐이면 이전 선택이나 장면을 변경하지 않는다", async () => {
    const f = await pairFixture(false);
    runtime.importVerified.mockResolvedValue([f.actor]);
    await act(async () => {
      expect(await f.result.current.actions.importModelFiles([f.deskFile, f.file], f.record.rights, undefined, undefined, [
        { classification: "character" }, { classification: "character" },
      ])).toBe(false);
    });
    expect(f.result.current.selectedIds).toEqual(new Set(["original-box"]));
    expect(f.result.current.classifications.size).toBe(0);
    expect(runtime.admit).not.toHaveBeenCalled();
    expect(f.commitHistory).not.toHaveBeenCalled();
  });

  const failures = propLayouts.flatMap(item => [false, true].map(stale => ({ ...item, stale })));
  it.each(failures)("배율 초과나 인물 이동 시 전부 취소한다 (임시 $fallback, 추가 $multiple, 이동 $stale)", async ({ fallback, multiple, stale }) => {
    const f = await pairFixture(fallback), heightMeters = stale ? 1 : 0.0001;
    await act(async () => {
      expect(await f.result.current.actions.importModelFiles([f.deskFile, f.file], f.record.rights, undefined, undefined, [
        { classification: "prop" },
        multiple ? { classification: "prop", position: [1, 0, 0], heightMeters: 1, additionalPlacements: [
          { position: [2, 0, 0], rotationYRadians: 0, heightMeters },
        ] } : { classification: "character", heightMeters },
      ], undefined, undefined, stale ? () => runtime.admit.mock.calls.length < 2 : undefined)).toBe(false);
    });
    expect(f.commitHistory).not.toHaveBeenCalled();
    expect(f.result.current.classifications.size).toBe(0);
    expect(f.refs.attachmentByStorageModelIdRef.current.size).toBe(0);
    expect(f.result.current.canonical.liveSceneRef.current).toBe(f.before);
    expect(f.deskEntry.dispose).toHaveBeenCalledOnce();
    expect(f.actorEntry.dispose).toHaveBeenCalledOnce();
    expect(f.reportError).toHaveBeenLastCalledWith(expect.stringContaining(stale ? "장면이 바뀌었어요" : "배율"));
  });

  it("기기 한도를 넘는 VRM은 메모리에 원본을 읽기 전에 거절한다", async () => {
    const f = await fixture(false);
    const read = vi.fn(async () => f.bytes), oversized = localAvatar(f.bytes, read);
    Object.defineProperty(oversized, "size", { value: Number.MAX_SAFE_INTEGER });
    await act(async () => {
      expect(await f.result.current.actions.importModelFiles([oversized], f.record.rights)).toBe(false);
    });
    expect(read).not.toHaveBeenCalled();
    expect(runtime.convert).not.toHaveBeenCalled();
    expect(f.commitHistory).not.toHaveBeenCalled();
    expect(f.reportError).toHaveBeenLastCalledWith(expect.stringContaining("용량"));
  });

  it("VRM 읽기가 실패해도 장면을 유지하고 일반 오류 경로로 종료한다", async () => {
    const f = await fixture(false);
    const unreadable = localAvatar(f.bytes, async () => { throw new Error("read-failed"); });
    await act(async () => {
      expect(await f.result.current.actions.importModelFiles([unreadable], f.record.rights)).toBe(false);
    });
    expect(f.refs.modelImportAbortRef.current).toBeNull();
    expect(f.commitHistory).not.toHaveBeenCalled();
    expect(runtime.importVerified).not.toHaveBeenCalled();
    expect(f.reportError).toHaveBeenLastCalledWith(expect.any(String));
  });

  it("느린 VRM 읽기가 늦게 끝나도 새 가져오기를 취소하거나 새 선택을 인물로 바꾸지 않는다", async () => {
    const f = await fixture(false), gate = deferred<ArrayBuffer>();
    const started = deferred<void>();
    const slow = localAvatar(f.bytes, () => { started.resolve(); return gate.promise; });
    await act(async () => {
      const earlier = f.result.current.actions.importModelFiles([slow], f.record.rights);
      await started.promise;
      expect(await f.result.current.actions.importModelFiles([f.file], f.record.rights, undefined, "floor")).toBe(true);
      gate.resolve(f.bytes);
      expect(await earlier).toBe(false);
    });
    expect(f.commitHistory).toHaveBeenCalledOnce();
    expect(runtime.plan).toHaveBeenCalledOnce();
    expect(f.result.current.classifications.size).toBe(0);
    expect(f.result.current.canonical.customModels).toHaveLength(1);
    expect(f.result.current.selectedIds).toEqual(new Set([f.result.current.canonical.customModels[0]?.id]));
  });

  it.each([false, true])("디코드 중 취소하면 정본·이력을 게시하지 않고 자기 캐시만 정리한다 (메모리 대체 %s)", async fallback => {
    const f = await fixture(fallback), gate = deferred<StudioBg3dModelRootCacheEntry>(), controller = new AbortController();
    runtime.admit.mockImplementation(async args => {
      args.cache.set(studioBg3dModelCacheKey(f.record.id, "webgl"), f.entry); args.onCacheEntryCreated?.(f.record.id, f.entry);
      return gate.promise;
    });
    let pending: Promise<unknown> | null = null;
    act(() => { pending = f.result.current.actions.importModelFiles([f.file], f.record.rights, controller.signal, "floor").catch((error: unknown) => error); });
    await waitFor(() => expect(runtime.admit).toHaveBeenCalledOnce());
    if (!pending) throw new Error("가져오기 요청이 없습니다.");
    const task = pending;
    controller.abort(); gate.resolve(f.entry);
    await act(async () => { expect(await task).toBe(false); });
    expect(f.result.current.canonical.liveSceneRef.current).toBe(f.before);
    expect(f.result.current.canonical.customModels).toHaveLength(0); expect(f.commitHistory).not.toHaveBeenCalled();
    expect(f.entry.dispose).toHaveBeenCalledOnce(); expect(f.kept.dispose).not.toHaveBeenCalled();
    expect(f.refs.modelRootCacheRef.current.get(studioBg3dModelCacheKey(f.kept.record.id, "webgl"))).toBe(f.kept);
    expect(f.refs.modelRootCacheRef.current.has(studioBg3dModelCacheKey(f.record.id, "webgl"))).toBe(false);
    expect(f.reportStatus).not.toHaveBeenCalled(); expect(f.thumbnail).not.toHaveBeenCalled();
  });

  it.each([false, true])("디코드 중 세션 교체는 성공으로 보고하거나 새 화면을 변경하지 않는다 (메모리 대체 %s)", async fallback => {
    const f = await fixture(fallback), gate = deferred<StudioBg3dModelRootCacheEntry>();
    runtime.admit.mockImplementation(async () => gate.promise);
    let pending: Promise<unknown> | null = null;
    act(() => { pending = f.result.current.actions.importModelFiles([f.file], f.record.rights, undefined, "floor").catch((error: unknown) => error); });
    await waitFor(() => expect(runtime.admit).toHaveBeenCalledOnce());
    if (!pending) throw new Error("가져오기 요청이 없습니다.");
    const task = pending;
    const previousErrors = f.reportError.mock.calls.length;
    f.session.current = studioBg3dModalOperationCoordinator.beginSession();
    gate.resolve(f.entry);
    await act(async () => { expect(await task).toBe(false); });
    expect(f.result.current.canonical.liveSceneRef.current).toBe(f.before);
    expect(f.result.current.canonical.customModels).toHaveLength(0); expect(f.commitHistory).not.toHaveBeenCalled();
    expect(f.reportError).toHaveBeenCalledTimes(previousErrors); expect(f.reportStatus).not.toHaveBeenCalled();
    expect(f.thumbnail).not.toHaveBeenCalled(); expect(f.kept.dispose).not.toHaveBeenCalled();
  });
});
