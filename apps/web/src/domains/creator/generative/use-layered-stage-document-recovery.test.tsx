// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { createInitialWorkbenchState, type WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { useLayeredStageDocument } from "./use-layered-stage-document";
import type { LayeredStageRecoveryCandidate, LayeredStageRecoveryPreview } from "./layered-stage-storage-recovery";
import { StudioLocalDatabaseCommitOutcomeUnknownError } from "../workspace/local-database-commit-outcome";
import type { LayeredStageStorageGuard } from "./layered-stage-storage-authority";

const storage = vi.hoisted(() => ({
  load: vi.fn<() => Promise<WorkbenchDocumentState | null>>(),
  save: vi.fn<() => Promise<{ savedAtIso: string; storageRevision: string }>>(),
  archiveDocument: vi.fn<(document: WorkbenchDocumentState, actorId: string | null, guard?: LayeredStageStorageGuard) => Promise<LayeredStageRecoveryCandidate>>(),
  restoreRecovery: vi.fn<(preview: LayeredStageRecoveryPreview, actorId: string | null, guard?: LayeredStageStorageGuard, currentDocument?: WorkbenchDocumentState) => Promise<{ document: WorkbenchDocumentState; savedAtIso: string; storageRevision: string }>>(),
}));
vi.mock("./layered-stage-sqlite-storage", () => ({ layeredStageSqliteStorage: storage }));
vi.mock("./layered-stage-canvas-engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./layered-stage-canvas-engine")>();
  return { ...actual, createInitialWorkbenchState: (width = 2, height = 2) => actual.createInitialWorkbenchState(width, height) };
});
const savedAtIso = "2026-12-09T02:30:00.000Z";
const storageRevision = "05938e3f-d095-482e-82ee-1b0578db75ab";
const candidate: LayeredStageRecoveryCandidate = {
  id: "preserved", label: "보존본", sourceNamespace: "studio-layered-artwork", sourceKey: "scope", sourceRaw: "original",
  recordNamespace: "recovery", recordKey: "preserved", recordRaw: "original-ledger",
};
function recoveryPreview(): LayeredStageRecoveryPreview {
  return { candidate, document: { ...createInitialWorkbenchState(2, 2), title: "복원할 원고" }, currentRaw: null, alternateRaw: "original" };
}
function deferred<T>() {
  let finish: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { finish = resolve; });
  return { promise, resolve: (value: T) => { if (!finish) throw new Error("missing resolver"); finish(value); } };
}
beforeEach(() => {
  vi.resetAllMocks();
  useApp.setState({ userId: null, authGeneration: 0, sessionToken: null });
  storage.load.mockResolvedValue({ ...createInitialWorkbenchState(2, 2), title: "기존 원고", storageRevision, lastSavedAtIso: savedAtIso });
  storage.save.mockResolvedValue({ savedAtIso, storageRevision });
  storage.archiveDocument.mockResolvedValue(candidate);
});
afterEach(() => cleanup());

describe("복원 선택과 현재 편집의 저장 수명", () => {
  it("기존 읽기가 실패해도 현재 미저장 픽셀을 복사해 보존하고 복원 ACK 뒤에만 원고를 바꾼다", async () => {
    storage.load.mockRejectedValue(new Error("서로 다른 원고 저장 기록"));
    const hook = renderHook(() => useLayeredStageDocument("actor-a"));
    await waitFor(() => expect(hook.result.current.loadFailed).toBe(true));
    act(() => hook.result.current.edit((document) => ({ ...document, title: "현재 미저장 편집" })));
    const before = hook.result.current.document;
    const layer = before.layers.find((entry) => entry.kind === "raster");
    if (layer?.kind !== "raster") throw new Error("missing pixels");
    layer.rgba[0] = 9;
    const preview = recoveryPreview();
    const gate = deferred<{ document: typeof preview.document; storageRevision: string; savedAtIso: string }>();
    storage.restoreRecovery.mockReturnValue(gate.promise);
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = hook.result.current.restoreRecovery(preview, hook.result.current.revision, hook.result.current.documentIdentity); });
    await waitFor(() => expect(storage.restoreRecovery).toHaveBeenCalledOnce());
    expect(hook.result.current.document.title).toBe("현재 미저장 편집");
    const captured = storage.restoreRecovery.mock.calls[0]?.[3];
    expect(captured).toMatchObject({ title: "현재 미저장 편집" });
    const capturedLayer = captured?.layers[0];
    if (capturedLayer?.kind !== "raster") throw new Error("missing captured pixels");
    expect(capturedLayer.rgba[0]).toBe(9);
    layer.rgba[0] = 99;
    expect(capturedLayer.rgba[0]).toBe(9);
    await act(async () => { gate.resolve({ document: preview.document, savedAtIso, storageRevision }); await pending; });
    expect(hook.result.current.document.title).toBe("복원할 원고");
    expect(hook.result.current.saved).toBe(true);
    expect(hook.result.current.loadFailed).toBe(false);
    expect(hook.result.current.canUndo).toBe(true);
    expect(storage.save).not.toHaveBeenCalled();
  });

  it("복원 저장 ACK가 유실되면 화면 편집을 보존하고 자동 저장·일반 재시도를 막는다", async () => {
    const hook = renderHook(() => useLayeredStageDocument("actor-a"));
    await waitFor(() => expect(hook.result.current.saved).toBe(true));
    storage.restoreRecovery.mockRejectedValue(new StudioLocalDatabaseCommitOutcomeUnknownError("kvCompareAndSet", new Error("lost ACK")));
    await act(async () => {
      await expect(hook.result.current.restoreRecovery(recoveryPreview(), hook.result.current.revision, hook.result.current.documentIdentity)).rejects.toThrow();
    });
    expect(hook.result.current.document.title).toBe("기존 원고");
    expect(hook.result.current.saved).toBe(false);
    act(() => { hook.result.current.edit((document) => ({ ...document, title: "복원 실패 뒤 편집" })); hook.result.current.retryStorage(); });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 420)));
    expect(storage.save).not.toHaveBeenCalled();
    expect(hook.result.current.document.title).toBe("복원 실패 뒤 편집");
    expect(hook.result.current.canRetryLoad).toBe(false);
  });

  it("복원 중 편집이 추가되면 오래된 복원 결과로 교체하지 않는다", async () => {
    const hook = renderHook(() => useLayeredStageDocument("actor-a"));
    await waitFor(() => expect(hook.result.current.saved).toBe(true));
    const preview = recoveryPreview();
    const gate = deferred<{ document: typeof preview.document; storageRevision: string; savedAtIso: string }>();
    storage.restoreRecovery.mockReturnValue(gate.promise);
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = hook.result.current.restoreRecovery(preview, hook.result.current.revision, hook.result.current.documentIdentity); });
    await waitFor(() => expect(storage.restoreRecovery).toHaveBeenCalledOnce());
    act(() => hook.result.current.edit((document) => ({ ...document, title: "복원 대기 중 추가 편집" })));
    await act(async () => {
      gate.resolve({ document: preview.document, savedAtIso, storageRevision });
      await expect(pending).rejects.toThrow(/현재 작업/u);
    });
    expect(hook.result.current.document.title).toBe("복원 대기 중 추가 편집");
    expect(hook.result.current.saved).toBe(false);
    expect(hook.result.current.canRetryLoad).toBe(false);
  });

  it("이전 기기 원고 가져오기는 현재 원고의 내구성 보존 ACK 뒤에만 현재 저장을 교체한다", async () => {
    const hook = renderHook(() => useLayeredStageDocument("actor-a"));
    await waitFor(() => expect(hook.result.current.saved).toBe(true));
    const gate = deferred<LayeredStageRecoveryCandidate>();
    storage.archiveDocument.mockReturnValue(gate.promise);
    const imported = { ...createInitialWorkbenchState(2, 2), title: "이전 기기 원고" };
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = hook.result.current.importDocument(imported, hook.result.current.revision, hook.result.current.documentIdentity); });
    await waitFor(() => expect(storage.archiveDocument).toHaveBeenCalledOnce());
    expect(storage.archiveDocument.mock.calls[0]?.[0]).toMatchObject({ title: "기존 원고" });
    expect(storage.save).not.toHaveBeenCalled();
    expect(hook.result.current.document.title).toBe("기존 원고");
    await act(async () => { gate.resolve(candidate); await pending; });
    expect(storage.save).toHaveBeenCalledOnce();
    expect(hook.result.current.document.title).toBe("이전 기기 원고");
    expect(hook.result.current.saved).toBe(true);
  });

  it("현재 원고 보존 실패는 이전 기기 원고의 교체 저장을 시작하지 않는다", async () => {
    const hook = renderHook(() => useLayeredStageDocument("actor-a"));
    await waitFor(() => expect(hook.result.current.saved).toBe(true));
    storage.archiveDocument.mockRejectedValue(new Error("보존 공간 부족"));
    await act(async () => {
      await expect(hook.result.current.importDocument({ ...createInitialWorkbenchState(2, 2), title: "가져올 원고" },
        hook.result.current.revision, hook.result.current.documentIdentity)).rejects.toThrow("보존 공간 부족");
    });
    expect(storage.save).not.toHaveBeenCalled();
    expect(hook.result.current.document.title).toBe("기존 원고");
  });
});
