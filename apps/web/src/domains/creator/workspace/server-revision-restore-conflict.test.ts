import { expect, it, vi } from "vitest";

import { restoreStudioServerRevision } from "./server-revision-restore-controller";

const { restore, getWork, getShared } = vi.hoisted(() => ({
  restore: vi.fn(), getWork: vi.fn(), getShared: vi.fn(),
}));
vi.mock("@/platform/creator-client", () => ({ restoreWorkRevision: restore, getWork }));
vi.mock("./shared-document-client", () => ({
  getStudioSharedDocument: getShared, isStudioSharedDocumentScopeCurrent: () => true,
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  translateBilingualPair: (_key: string, korean: string) => korean,
}));

it("공동 기록과 다른 서버 버전은 복구 지점을 보존하고 명확한 사유를 알린다", async () => {
  restore.mockRejectedValueOnce(Object.assign(new Error("일반 충돌"), { code: "studio_revision_crdt_restore_conflict" }));
  const scope = { authScopeKey: "owner", workId: "work" };
  const documentSaveInFlightRef = { current: false };
  const sharedDocumentRestoreAbortRef = { current: null };
  const setServerRevisionError = vi.fn(), setDocumentReloadRequired = vi.fn(), lockStudioMutationsNow = vi.fn();
  const applyStudioProjectSnapshot = vi.fn(), setLoadedWork = vi.fn(), setSharedDocumentScope = vi.fn(), setHasAutosave = vi.fn();
  const saveNamedCheckpoint = vi.fn(async () => true), reloadServerRevisions = vi.fn();
  const result = await restoreStudioServerRevision({
    revision: { revision: 1, restoredFromRevision: null, createdAt: "2026-12-01T00:00:00.000Z" },
    comparedBaseRevision: 2, workId: "work", studioAuthUserId: "owner", serverCurrentRevision: 2,
    sharedDocumentRole: "owner", serverRevisionLoading: false, autosaveKey: "autosave",
    documentSaveInFlightRef, studioRevisionProjectGenerationRef: { current: 1 }, sharedDocumentRestoreAbortRef,
    currentStudioDocumentScopeRef: { current: scope }, editorMountedRef: { current: true },
    isAsyncScopeCurrent: () => true, isCuttoonSourceFormat: (value): value is "cuttoon" => value === "cuttoon",
    saveNamedCheckpoint, markStudioDocumentChanged: () => true,
    captureStudioMutationTicket: () => ({ ...scope, accessGeneration: 1, documentGeneration: 1 }),
    canApplyStudioMutation: () => true, lockStudioMutationsNow, applyStudioProjectSnapshot, reloadServerRevisions,
    setLoadedWork, setSharedDocumentScope, setDocumentReloadRequired, setServerRevisionLoading: vi.fn(),
    setServerRevisionError, setHasAutosave, setAutosaveRestoreBlockedReason: vi.fn(), setAutosaveChecked: vi.fn(),
  });
  expect(result).toBe(false);
  expect(saveNamedCheckpoint).toHaveBeenCalledOnce();
  expect(setServerRevisionError).toHaveBeenLastCalledWith(expect.stringContaining("공동 편집 기록"));
  expect(setServerRevisionError).toHaveBeenLastCalledWith(expect.stringContaining("변경하지 않았어요"));
  for (const effect of [getWork, getShared, applyStudioProjectSnapshot, setLoadedWork, setSharedDocumentScope, setHasAutosave,
    lockStudioMutationsNow, setDocumentReloadRequired, reloadServerRevisions]) expect(effect).not.toHaveBeenCalled();
  expect(documentSaveInFlightRef.current).toBe(false);
  expect(sharedDocumentRestoreAbortRef.current).toBeNull();
});
