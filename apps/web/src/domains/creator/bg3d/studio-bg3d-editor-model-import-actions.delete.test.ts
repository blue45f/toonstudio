import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioBg3dModelImportActions, type StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES } from "./studio-bg3d-glb-validation";
import { confirmSessionModelStorage, hasTemporaryStudioModels, rememberSessionModelSource } from "./studio-bg3d-session-model-storage";
import { StudioBg3dPersonalLibrarySourceInUseError } from "./studio-bg3d-model-delete-receipt";

const runtime = vi.hoisted(() => ({
  deleteModel: vi.fn(), list: vi.fn(), preflight: vi.fn(), run: vi.fn(), commit: vi.fn(),
}));
vi.mock("./studio-bg3d-model-library-loader", () => ({
  deleteStoredBg3dModelV12: runtime.deleteModel,
  listBg3dModelLibraryEntriesV12: runtime.list,
  createStudioBg3dModelAttachment: vi.fn(), getStoredBg3dModelV12: vi.fn(),
  importVerifiedBg3dModelsAtomicallyV12: vi.fn(),
}));
vi.mock("./studio-bg3d-scene-removal", () => ({ preflightAndDeleteStudioBg3dPersistedModel: runtime.preflight }));
vi.mock("./studio-bg3d-modal-operation-coordinator", () => ({
  StudioBg3dStaleModalOperationError: class extends Error {},
  studioBg3dModalOperationCoordinator: { runSceneMutation: runtime.run, commitIfCurrent: runtime.commit },
}));

type Lease = { readonly signal: AbortSignal; readonly throwIfRevoked: () => void };
type Rows = { id: string }[];

function harness() {
  let rows: Rows = [{ id: "model-a" }, { id: "model-b" }];
  // Only deletion dependencies are exercised; upload-only context fields are deliberately absent.
  const context = {
    attachmentByStorageModelIdRef: { current: new Map() },
    storageModelIdByAttachmentIdRef: { current: new Map() },
    modelRootCacheRef: { current: new Map() },
    physicsRuntimeSourceRef: { current: {} },
    modalAssetSessionRef: { current: {} },
    captureInFlightRef: { current: false },
    modelImportAbortRef: { current: null as AbortController | null },
    sceneRestoreAbortRef: { current: null as AbortController | null },
    placementSessionRef: { current: { phase: "idle" } },
    destructiveMutationGuardRef: { current: { begin: vi.fn(() => ({} as object | null)), finish: vi.fn() } },
    isRestoringScene: false,
    isSceneEditBlocked: vi.fn(() => false),
    invalidateModelThumbnailCaptures: vi.fn<() => Promise<void> | null>(() => null),
    isModalAssetSessionCurrent: vi.fn(() => true),
    cancelCustomModelPlacement: vi.fn(), commitSceneEntityRemoval: vi.fn(),
    setDeletingModelId: vi.fn(), setError: vi.fn(), setModelLibraryStatus: vi.fn(),
    setModelLibrary: vi.fn((update: Rows | ((current: Rows) => Rows)) => { rows = typeof update === "function" ? update(rows) : update; }),
    setSelectedIds: vi.fn(), setGenericModelSourceFormats: vi.fn(), setGenericModelClassifications: vi.fn(), setRefTick: vi.fn(),
  };
  return {
    context, rows: () => rows,
    actions: () => createStudioBg3dModelImportActions(context as unknown as StudioBg3dModelImportActionsContext),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  runtime.deleteModel.mockResolvedValue(undefined);
  runtime.list.mockResolvedValue([{ id: "model-b" }]);
  runtime.preflight.mockImplementation(async (input: { storageModelId: string; deletePersistedModel: (id: string) => Promise<void> }) => {
    await input.deletePersistedModel(input.storageModelId);
    return { ok: true, removedEntityIds: new Set(["placed-a"]) };
  });
  runtime.run.mockImplementation(async (_session: unknown, work: (lease: Lease) => Promise<unknown>, commit: (value: unknown) => void) => {
    const value = await work({ signal: new AbortController().signal, throwIfRevoked: () => undefined });
    commit(value);
    return { status: "committed" };
  });
  runtime.commit.mockImplementation((_session: unknown, commit: () => void) => { commit(); return true; });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("3D model deletion feedback and convergence", () => {
  it("실행 취소·다시 실행 또는 현재 장면이 임시 ID를 쓰는 동안에는 영구 원본 삭제를 차단한다", async () => {
    const h = harness(), record = createStudioBg3dCacheTestRecord("temporary");
    const attachment = {
      id: "attachment-a", name: record.name, source: "local-library" as const, rights: record.rights,
      hash: record.contentHash, byteSize: record.byteSize, mime: record.mime,
    };
    const connections = h.context.attachmentByStorageModelIdRef.current;
    connections.set(record.id, attachment);
    rememberSessionModelSource(attachment, record, { profile: "desktop", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES });
    expect(await confirmSessionModelStorage(attachment, { ...record, id: "model-a" })).toBe(true);
    const models = [{ modelId: record.id }];
    const historyRef = { current: [{ customModels: models }] };
    Object.assign(h.context, { historyRef });
    const actions = h.actions();
    h.context.physicsRuntimeSourceRef.current = { customModels: [] };
    await actions.handleDeleteModelFromLibrary("model-a");
    historyRef.current = [];
    h.context.physicsRuntimeSourceRef.current = { customModels: models };
    await actions.handleDeleteModelFromLibrary("model-a");
    expect(runtime.preflight).not.toHaveBeenCalled();
    expect(runtime.deleteModel).not.toHaveBeenCalled();
    expect(h.context.commitSceneEntityRemoval).not.toHaveBeenCalled();
    expect(h.context.setError).toHaveBeenLastCalledWith(expect.stringContaining("실행 취소 이력"));
    expect(h.rows()).toHaveLength(2);
    expect(hasTemporaryStudioModels(models, connections)).toBe(false);

    h.context.physicsRuntimeSourceRef.current = { customModels: [] };
    await actions.handleDeleteModelFromLibrary("model-a");
    expect(runtime.deleteModel).toHaveBeenCalledOnce();
    expect(h.rows()).toEqual([{ id: "model-b" }]);
    expect(hasTemporaryStudioModels(models, connections)).toBe(true);
  });

  it("돌리 미리보기 잠금은 가져오기·삭제를 시작하지 않고 비동기 썸네일 정리 후에도 다시 확인한다", async () => {
    const h = harness(), actions = h.actions(); h.context.isSceneEditBlocked.mockReturnValue(true);
    await actions.handleDeleteModelFromLibrary("model-a");
    expect(await actions.importModelFiles([new File(["model"], "scene.glb")], { status: "owned", commercialUse: true, attributionRequired: false })).toBe(false);
    expect(h.context.invalidateModelThumbnailCaptures).not.toHaveBeenCalled(); expect(runtime.deleteModel).not.toHaveBeenCalled();
    h.context.isSceneEditBlocked.mockReturnValue(false);
    h.context.invalidateModelThumbnailCaptures.mockImplementationOnce(async () => { h.context.isSceneEditBlocked.mockReturnValue(true); });
    await actions.handleDeleteModelFromLibrary("model-a");
    expect(h.context.invalidateModelThumbnailCaptures).toHaveBeenCalledOnce(); expect(runtime.deleteModel).not.toHaveBeenCalled();
    expect(h.context.destructiveMutationGuardRef.current.begin).not.toHaveBeenCalled(); expect(h.rows()).toHaveLength(2);
  });
  it("개인 재질 원본이면 장면과 캐시를 유지하고 먼저 재질함에서 제거해야 하는 이유를 표시한다", async () => {
    const h = harness(), entry = createStudioBg3dCacheTestEntry(createStudioBg3dCacheTestRecord("model-a"));
    h.context.modelRootCacheRef.current.set(studioBg3dModelCacheKey("model-a", "webgl"), entry);
    runtime.deleteModel.mockRejectedValueOnce(new StudioBg3dPersonalLibrarySourceInUseError());
    await h.actions().handleDeleteModelFromLibrary("model-a");
    expect(h.rows()).toHaveLength(2); expect(h.context.modelRootCacheRef.current.size).toBe(1);
    expect(entry.dispose).not.toHaveBeenCalled(); expect(h.context.commitSceneEntityRemoval).not.toHaveBeenCalled();
    expect(h.context.setError).toHaveBeenLastCalledWith(expect.stringContaining("개인 재질함에서 먼저 제거"));
    expect(h.context.destructiveMutationGuardRef.current.finish).toHaveBeenCalledOnce();
  });
  it("소품 조합의 참조가 남으면 캐시와 원고를 지우지 않고 해결 방법을 안내한다", async () => {
    const h = harness(), entry = createStudioBg3dCacheTestEntry(createStudioBg3dCacheTestRecord("model-a"));
    h.context.modelRootCacheRef.current.set(studioBg3dModelCacheKey("model-a", "webgl"), entry);
    runtime.deleteModel.mockRejectedValueOnce(new StudioBg3dPersonalLibrarySourceInUseError("propTemplates"));
    await h.actions().handleDeleteModelFromLibrary("model-a");
    expect(h.rows()).toHaveLength(2);
    expect(entry.dispose).not.toHaveBeenCalled();
    expect(h.context.commitSceneEntityRemoval).not.toHaveBeenCalled();
    expect(h.context.setError).toHaveBeenLastCalledWith(expect.stringContaining("조합을 먼저 삭제"));
    expect(h.context.destructiveMutationGuardRef.current.finish).toHaveBeenCalledOnce();
  });
  it("라이브러리 모델 삭제는 모든 variant를 떼고 rAF·fallback에서 unique entry를 한 번씩 정리한다", async () => {
    vi.useFakeTimers(); const frame = vi.fn<(callback: FrameRequestCallback) => number>(() => 1); vi.stubGlobal("requestAnimationFrame", frame); vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const h = harness(), record = createStudioBg3dCacheTestRecord("model-a"), webgl = createStudioBg3dCacheTestEntry(record), webgpu = createStudioBg3dCacheTestEntry(record, "webgpu");
    const other = createStudioBg3dCacheTestEntry(createStudioBg3dCacheTestRecord("model-b"));
    h.context.modelRootCacheRef.current.set(studioBg3dModelCacheKey(record.id, "webgl"), webgl);
    h.context.modelRootCacheRef.current.set(studioBg3dModelCacheKey(record.id, "webgpu"), webgpu);
    h.context.modelRootCacheRef.current.set("same-entry-alias", webgl);
    h.context.modelRootCacheRef.current.set(studioBg3dModelCacheKey(other.record.id, "webgl"), other);
    await h.actions().handleDeleteModelFromLibrary(record.id);
    expect([...h.context.modelRootCacheRef.current.values()]).toEqual([other]);
    expect(webgl.dispose).not.toHaveBeenCalled(); expect(webgpu.dispose).not.toHaveBeenCalled();
    const dispose = frame.mock.calls[0]?.[0]; if (typeof dispose !== "function") throw new Error("정리 frame이 없습니다.");
    dispose(0); await vi.advanceTimersByTimeAsync(300);
    expect(webgl.dispose).toHaveBeenCalledTimes(1); expect(webgpu.dispose).toHaveBeenCalledTimes(1); expect(other.dispose).not.toHaveBeenCalled();
  });

  it("정리 중 한 variant가 실패해도 다른 variant의 disposal을 생략하지 않는다", async () => {
    vi.useFakeTimers(); vi.stubGlobal("requestAnimationFrame", vi.fn(() => 0));
    const h = harness(), record = createStudioBg3dCacheTestRecord("model-a"), first = createStudioBg3dCacheTestEntry(record), second = createStudioBg3dCacheTestEntry(record, "webgpu");
    vi.mocked(first.dispose).mockImplementation(() => { throw new Error("dispose failed"); });
    h.context.modelRootCacheRef.current.set(studioBg3dModelCacheKey(record.id, "webgl"), first);
    h.context.modelRootCacheRef.current.set(studioBg3dModelCacheKey(record.id, "webgpu"), second);
    await h.actions().handleDeleteModelFromLibrary(record.id); await vi.advanceTimersByTimeAsync(300);
    expect(first.dispose).toHaveBeenCalledOnce(); expect(second.dispose).toHaveBeenCalledOnce();
    expect(h.context.setError).toHaveBeenCalledWith(expect.stringContaining("화면 자원"));
  });

  it("explains why scene restoration blocks deletion without touching storage", async () => {
    const h = harness(); h.context.isRestoringScene = true;
    await h.actions().handleDeleteModelFromLibrary("model-a");
    expect(runtime.deleteModel).not.toHaveBeenCalled();
    expect(h.context.setError).toHaveBeenCalledWith(expect.stringContaining("복원"));
  });
  it("explains an active renderer instead of silently ignoring the click", async () => {
    const h = harness(); h.context.captureInFlightRef.current = true;
    await h.actions().handleDeleteModelFromLibrary("model-a");
    expect(runtime.deleteModel).not.toHaveBeenCalled();
    expect(h.context.setError).toHaveBeenCalledWith(expect.stringContaining("렌더링"));
  });
  it("does not delete while model import owns the operation", async () => {
    const h = harness(); h.context.modelImportAbortRef.current = new AbortController();
    await h.actions().handleDeleteModelFromLibrary("model-a");
    expect(runtime.deleteModel).not.toHaveBeenCalled();
    expect(h.context.setError).toHaveBeenCalledWith(expect.stringContaining("가져오는 중"));
  });
  it("handles thumbnail cancellation failures without an unhandled rejection", async () => {
    const h = harness(); h.context.invalidateModelThumbnailCaptures.mockRejectedValueOnce(new Error("capture failed"));
    await h.actions().handleDeleteModelFromLibrary("model-a");
    expect(runtime.deleteModel).not.toHaveBeenCalled();
    expect(h.context.setError).toHaveBeenCalledWith(expect.stringContaining("미리보기"));
  });
  it("keeps the destructive-mutation guard and reports contention", async () => {
    const h = harness(); h.context.destructiveMutationGuardRef.current.begin.mockReturnValueOnce(null);
    await h.actions().handleDeleteModelFromLibrary("model-a");
    expect(runtime.deleteModel).not.toHaveBeenCalled();
    expect(h.context.setError).toHaveBeenCalledWith(expect.stringContaining("다른 변경 작업"));
  });
  it("keeps a committed deletion visible even when the follow-up list read fails", async () => {
    const h = harness(); runtime.list.mockRejectedValueOnce(new Error("list unavailable"));
    await h.actions().handleDeleteModelFromLibrary("model-a");
    expect(runtime.deleteModel).toHaveBeenCalledOnce();
    expect(h.rows()).toEqual([{ id: "model-b" }]);
    expect(h.context.commitSceneEntityRemoval).toHaveBeenCalledOnce();
    expect(h.context.setModelLibraryStatus).toHaveBeenLastCalledWith("degraded");
    expect(h.context.setError).toHaveBeenLastCalledWith(expect.stringContaining("원본 삭제는 완료"));
    expect(h.context.setDeletingModelId).toHaveBeenLastCalledWith(null);
  });
  it("does not remove the row or source when child-transform preflight rejects", async () => {
    const h = harness(); runtime.preflight.mockResolvedValueOnce({ ok: false });
    await h.actions().handleDeleteModelFromLibrary("model-a");
    expect(runtime.deleteModel).not.toHaveBeenCalled();
    expect(h.rows()).toHaveLength(2);
    expect(h.context.commitSceneEntityRemoval).not.toHaveBeenCalled();
  });
  it("retains the row on persistence failure and releases the guard for retry", async () => {
    const h = harness(); runtime.deleteModel.mockRejectedValueOnce(new Error("locked"));
    await h.actions().handleDeleteModelFromLibrary("model-a");
    expect(h.rows()).toHaveLength(2);
    expect(h.context.destructiveMutationGuardRef.current.finish).toHaveBeenCalledOnce();
    expect(h.context.setError).toHaveBeenLastCalledWith(expect.stringContaining("원본을 유지"));
  });
});
