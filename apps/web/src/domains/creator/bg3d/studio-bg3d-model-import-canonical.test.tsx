// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import { createStudioBg3dModelImportActions, type StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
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
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { useStudioBg3dCanonicalDocumentState } from "./useStudioBg3dCanonicalDocumentState";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";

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
  StudioBg3dModelImportError: (await import("./studio-bg3d-model-import-shared")).StudioBg3dModelImportError,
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

async function fixture(fallback: boolean) {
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
    const context: StudioBg3dModelImportActionsContext = {
      ...refs, physicsRuntimeSourceRef: canonical.liveSceneRef, replaceCanonicalDocumentState: canonical.replaceCanonicalDocumentState,
      commitImmediateHistoryTransition: commitHistory, sceneBaseDocument: canonical.sceneBaseDocument,
      setCustomModels: canonical.setCustomModels, setSelectedIds, deviceQuality: quality, genericModelClassifications: new Map(),
      isRestoringScene: false, modelRenderer: null, materialBackend: "webgl", isMaterialBackendCurrent: () => true,
      isModalAssetSessionCurrent: value => session.current === value && studioBg3dModalOperationCoordinator.isCurrent(value),
      canAdmitSceneNodes: count => canonical.liveSceneRef.current.primitives.length + canonical.liveSceneRef.current.customModels.length + count <= 100,
      cancelCustomModelPlacement: vi.fn(), commitSceneEntityRemoval: vi.fn(), invalidateModelThumbnailCaptures: () => null,
      setDeletingModelId: vi.fn(), setError: reportError, setGenericModelClassifications: vi.fn(), setGenericModelSourceFormats: vi.fn(),
      setIsUploadingModel: vi.fn(), setModelImportProgress: vi.fn(), setModelLibrary: vi.fn(), setModelLibraryStatus: vi.fn(), setRefTick: vi.fn(),
      setSurfaceSnapStatus: reportStatus, startModelThumbnailCaptureBatch: thumbnail,
    };
    return { canonical, selectedIds, actions: createStudioBg3dModelImportActions(context) };
  });
  act(() => hook.result.current.canonical.replaceCanonicalDocumentState({ primitives: [primitive] }));
  const before = hook.result.current.canonical.liveSceneRef.current;
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(before));
  return { ...hook, before, file, record, entry, kept, refs, session, history, commitHistory, reportError, reportStatus, thumbnail };
}

describe("모델 가져오기의 실제 정본 게시", () => {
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
