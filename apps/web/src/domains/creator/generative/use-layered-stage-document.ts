import { useCallback, useEffect, useRef, useState } from "react";
import { sha256HexPortable } from "../studio-sha256";

import {
  createInitialWorkbenchState,
  validateWorkbenchLayers,
  type WorkbenchDocumentState,
} from "./layered-stage-canvas-engine";
import { deserializeWorkbench, loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb, serializeWorkbench, WorkbenchStorageConflictError } from "./layered-stage-storage-and-psd";
import { boundedDocumentHistory, retainedDocumentBytes, validateCharacterImages } from "./layered-stage-document-memory";
import { assertWorkbenchLayeredExportFits } from "./layered-stage-export-budget";
import { captureLayeredStageStorageGuard } from "./layered-stage-storage-authority";
import { isStudioLocalDatabaseCommitOutcomeUnknownError } from "../workspace/local-database-commit-outcome";
import { studioLocalDatabaseOwnershipBusyUserMessage } from "../workspace/local-database-ownership";
import type { LayeredStageRecoveryPreview } from "./layered-stage-storage-recovery";

interface DocumentSnapshot {
  readonly document: WorkbenchDocumentState;
  readonly identity: string;
}
interface DocumentHistory extends DocumentSnapshot {
  readonly history: readonly DocumentSnapshot[];
  readonly revision: number;
}
type DocumentAction =
  | { readonly type: "restore"; readonly document: WorkbenchDocumentState; readonly identity: string }
  | { readonly type: "edit"; readonly update: (document: WorkbenchDocumentState) => WorkbenchDocumentState }
  | { readonly type: "replace"; readonly document: WorkbenchDocumentState; readonly expectedRevision: number; readonly identity: string }
  | { readonly type: "undo" };

function reduceDocument(state: DocumentHistory, action: DocumentAction): DocumentHistory {
  if (action.type === "restore") return { document: action.document, identity: action.identity, history: [], revision: 0 };
  if (action.type === "undo") {
    const previous = state.history.at(-1);
    return previous ? { ...previous, history: state.history.slice(0, -1), revision: state.revision + 1 } : state;
  }
  if (action.type === "replace" && action.expectedRevision !== state.revision) {
    throw new Error("파일을 읽는 동안 원고가 바뀌어 가져오기를 적용하지 않았어요. 최신 원고를 확인한 뒤 다시 가져와 주세요.");
  }
  const document = action.type === "edit" ? action.update(state.document) : action.document;
  if (document === state.document) return state;
  if (document.documentId !== state.document.documentId) throw new Error("다른 작품의 원고로 바꿀 수 없어요.");
  validateWorkbenchLayers(document.layers);
  validateCharacterImages(document.characters);
  assertWorkbenchLayeredExportFits(document);
  const candidates = [...state.history, { document: state.document, identity: state.identity }];
  const retained = boundedDocumentHistory(document, candidates.map((entry) => entry.document));
  return {
    document: { ...document, lastSavedAtIso: null },
    identity: action.type === "replace" ? action.identity : state.identity,
    history: retained.length > 0 ? candidates.slice(-retained.length) : [],
    revision: state.revision + 1,
  };
}

function saveFailureMessage(error: unknown): string {
  if (isStudioLocalDatabaseCommitOutcomeUnknownError(error)) {
    return "원고 저장 응답을 확인하지 못해 자동 저장을 멈췄어요. 현재 원고를 PSD로 보관한 뒤 저장소를 다시 열어 주세요.";
  }
  if (error && typeof error === "object" && "name" in error && error.name === "QuotaExceededError") {
    return "원고 저장 공간이 부족해요. PSD로 내보내고 저장 공간을 확보해 주세요.";
  }
  return error instanceof Error ? error.message : "원고 자동 저장에 실패했어요.";
}

/** 작품이 없는 작업실은 기존 계정 원고를 유지한다. 긴 ID도 자르지 않고 원문 전체를 구분한다. */
export function layeredProjectDocumentId(projectId?: string): string {
  if (!projectId || projectId === "local") return "local-layered-document";
  return "project-" + sha256HexPortable(new TextEncoder().encode(JSON.stringify(projectId)));
}

/** 원고 교체의 수명과 일반 편집 이력을 분리하고, 같은 이벤트의 편집도 현재 문서에 순서대로 적용한다. */
export function useLayeredStageDocument(actorId: string | null, documentId = "local-layered-document") {
  const [state, setState] = useState<DocumentHistory>(() => ({
    document: { ...createInitialWorkbenchState(), documentId }, identity: crypto.randomUUID(), history: [], revision: 0,
  }));
  const current = useRef(state);
  // React가 렌더를 묶더라도 다음 편집은 직전 편집을 읽고, 검증 오류는 호출자에게 동기적으로 전달한다.
  const transition = useCallback((action: DocumentAction) => {
    const next = reduceDocument(current.current, action);
    if (next === current.current) return;
    current.current = next;
    setState(next);
  }, []);
  const [hydrating, setHydrating] = useState(true);
  const [saveConflict, setSaveConflict] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [savedRevision, setSavedRevision] = useState(-1);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const [retryingStorage, setRetryingStorage] = useState(false);
  const [importing, setImporting] = useState(false);
  const importingRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const storageRevision = useRef<string | null>(null);
  const durableRevision = useRef(-1);
  const blocked = useRef(false);
  const blockWrites = useCallback(() => { blocked.current = true; setSaveConflict(true); }, []);

  useEffect(() => {
    let cancelled = false;
    const expected = current.current;
    setHydrating(true);
    const load = async () => {
      // 명시적 재시도에서만 다른 탭과 경합해 실패한 연결을 풀고 다시 연다.
      if (loadAttempt > 0) {
        const { resetFailedStudioLocalDatabaseOwnership } = await import("../workspace/local-database-runtime");
        if (cancelled || current.current !== expected) return null;
        await resetFailedStudioLocalDatabaseOwnership();
        if (cancelled || current.current !== expected) return null;
      }
      return loadWorkbenchFromLocalDb(actorId, documentId);
    };
    void load().then((restored) => {
      if (cancelled) return;
      if (current.current !== expected) throw new Error("원고를 불러오는 동안 편집한 내용이 있어 현재 작업을 보존했어요. 파일로 보관한 뒤 다시 열어 주세요.");
      storageRevision.current = restored?.storageRevision ?? null;
      blocked.current = false;
      durableRevision.current = restored ? 0 : -1;
      setSaveConflict(false);
      if (restored) {
        transition({ type: "restore", document: restored, identity: crypto.randomUUID() });
        setSavedRevision(0);
      }
      setLoadFailed(false);
      setStorageError(null);
    }).catch((error: unknown) => {
      if (cancelled) return;
      setLoadFailed(true);
      setStorageError(studioLocalDatabaseOwnershipBusyUserMessage(error,
        "다른 탭이 원고 저장소를 사용 중이에요. 그 탭에서 저장을 마치고 닫은 뒤 이 탭에서 ‘저장소 다시 확인’을 눌러 주세요.")
        ?? (error instanceof Error ? error.message : "저장된 원고를 불러오지 못했어요."));
    }).finally(() => {
      if (!cancelled) { setHydrating(false); setRetryingStorage(false); }
    });
    return () => { cancelled = true; };
  }, [actorId, documentId, loadAttempt, transition]);

  // 자동 저장과 명시적 인계는 한 큐와 같은 SQLite CAS를 거친다. 같은 편집본은 같은 ACK를 쓴다.
  const flush = useCallback(async (expectedRevision?: number) => {
    const issued = current.current;
    const guard = captureLayeredStageStorageGuard(() => {
      if (!mounted.current || current.current !== issued || issued.document.documentId !== documentId
        || expectedRevision !== undefined && issued.revision !== expectedRevision) {
        throw new Error("저장할 원고가 바뀌어 인계를 멈췄어요. 최신 원고를 다시 저장해 주세요.");
      }
      if (hydrating || loadFailed || importingRef.current) throw new Error("원고를 불러온 뒤 다시 저장해 주세요.");
      if (blocked.current) throw new WorkbenchStorageConflictError();
    });
    const operation = saveQueue.current.catch(() => undefined).then(async () => {
      guard.assertCurrent();
      if (durableRevision.current !== issued.revision || !storageRevision.current) {
        const saved = await saveWorkbenchToLocalDb(issued.document, actorId, storageRevision.current, guard);
        // ACK 직후 다른 편집이 도착해도 다음 쓰기는 실제 저장된 revision과 비교한다.
        storageRevision.current = saved.storageRevision;
        durableRevision.current = issued.revision;
      }
      guard.assertCurrent();
      setSavedRevision(issued.revision);
      setStorageError(null);
      setRetryingStorage(false);
      return { document: issued.document, identity: issued.identity, storageRevision: storageRevision.current, revision: issued.revision };
    }).catch((error: unknown) => {
      if (mounted.current) {
        const conflict = error instanceof WorkbenchStorageConflictError || isStudioLocalDatabaseCommitOutcomeUnknownError(error);
        if (conflict) blockWrites();
        if (conflict || current.current === issued && !importingRef.current && (expectedRevision === undefined || expectedRevision === issued.revision)) {
          setRetryingStorage(false);
          setStorageError(saveFailureMessage(error));
        }
      }
      throw error;
    });
    saveQueue.current = operation;
    return operation;
  }, [actorId, documentId, hydrating, loadFailed, blockWrites]);

  useEffect(() => {
    // 읽지 못한 원본을 빈 문서나 수정본으로 덮어쓰지 않는다.
    if (hydrating || loadFailed || saveConflict || importing || savedRevision === state.revision) return;
    const guard = captureLayeredStageStorageGuard();
    const timer = globalThis.setTimeout(() => {
      try { guard.assertCurrent(); }
      catch (error) { setRetryingStorage(false); setStorageError(saveFailureMessage(error)); return; }
      void flush(state.revision).catch(() => undefined);
    }, 350);
    return () => globalThis.clearTimeout(timer);
  }, [flush, hydrating, loadFailed, saveConflict, importing, savedRevision, state.revision, saveAttempt]);

  const importDocument = async (document: WorkbenchDocumentState, expectedRevision: number, identity: string, assertImportCurrent?: () => void): Promise<void> => {
    if (hydrating || loadFailed || saveConflict || importingRef.current) throw new Error("현재 저장 상태를 확인한 뒤 이전 원고를 가져와 주세요.");
    const issued = current.current;
    const guard = captureLayeredStageStorageGuard(() => {
      assertImportCurrent?.();
      if (blocked.current) throw new WorkbenchStorageConflictError();
      if (!mounted.current || current.current !== issued || issued.identity !== identity || issued.revision !== expectedRevision
        || document.documentId !== issued.document.documentId) {
        throw new Error("원고를 확인하는 동안 현재 작업이 바뀌어 가져오기를 중단했어요. 현재 편집은 보존돼요.");
      }
    });
    guard.assertCurrent();
    validateWorkbenchLayers(document.layers);
    validateCharacterImages(document.characters);
    assertWorkbenchLayeredExportFits(document);
    const importedSnapshot = deserializeWorkbench(serializeWorkbench(document, document.lastSavedAtIso ?? new Date().toISOString()));
    const currentSnapshot = deserializeWorkbench(serializeWorkbench(issued.document, issued.document.lastSavedAtIso ?? new Date().toISOString()));
    importingRef.current = true;
    setImporting(true);
    let committed = false;
    const task = saveQueue.current.catch(() => undefined).then(async () => {
      guard.assertCurrent();
      const { layeredStageSqliteStorage } = await import("./layered-stage-sqlite-storage");
      guard.assertCurrent();
      await layeredStageSqliteStorage.archiveDocument(currentSnapshot, actorId, guard);
      guard.assertCurrent();
      const saved = await saveWorkbenchToLocalDb(importedSnapshot, actorId, storageRevision.current, guard);
      committed = true;
      guard.assertCurrent();
      storageRevision.current = saved.storageRevision;
      transition({ type: "replace", document: { ...importedSnapshot, storageRevision: saved.storageRevision, lastSavedAtIso: saved.savedAtIso },
        expectedRevision, identity: crypto.randomUUID() });
      durableRevision.current = current.current.revision;
      setSavedRevision(current.current.revision);
      setStorageError(null);
    });
    saveQueue.current = task;
    try { await task; }
    catch (cause) {
      const unknownCommit = isStudioLocalDatabaseCommitOutcomeUnknownError(cause);
      const cancelledBeforeCommit = !committed && !unknownCommit
        && cause !== null && typeof cause === "object" && "name" in cause && cause.name === "AbortError";
      if (mounted.current && !cancelledBeforeCommit) {
        if (committed || cause instanceof WorkbenchStorageConflictError || unknownCommit) blockWrites();
        // 저장 ACK를 받은 뒤 화면 적용이 중단된 경우에는 취소를 저장 실패로 안내하지 않는다.
        setStorageError(committed
          ? "가져온 원고는 저장소에 보관됐지만 현재 화면에는 적용하지 못했어요. 덮어쓰기를 막도록 자동 저장을 멈췄어요. 현재 화면의 원고가 필요하면 PSD로 보관한 뒤 저장소를 다시 열어 주세요."
          : saveFailureMessage(cause));
      }
      throw cause;
    } finally {
      importingRef.current = false;
      if (mounted.current) setImporting(false);
    }
  };

  const restoreRecovery = async (preview: LayeredStageRecoveryPreview, expectedRevision: number, identity: string): Promise<void> => {
    if (hydrating || importingRef.current) throw new Error("진행 중인 저장이 끝난 뒤 보존된 원고를 확인해 주세요.");
    const issued = current.current;
    const guard = captureLayeredStageStorageGuard(() => {
      if (!mounted.current || current.current !== issued || issued.identity !== identity || issued.revision !== expectedRevision
        || preview.document.documentId !== issued.document.documentId) {
        throw new Error("원고를 확인하는 동안 현재 작업이 바뀌어 복원을 중단했어요. 현재 편집은 보존돼요.");
      }
    });
    guard.assertCurrent();
    const currentSnapshot = deserializeWorkbench(serializeWorkbench(issued.document, issued.document.lastSavedAtIso ?? new Date().toISOString()));
    const restoredSnapshot = deserializeWorkbench(serializeWorkbench(preview.document, preview.document.lastSavedAtIso ?? new Date().toISOString()));
    const capturedPreview = { ...preview, candidate: { ...preview.candidate }, document: restoredSnapshot };
    importingRef.current = true;
    setImporting(true);
    const task = saveQueue.current.catch(() => undefined).then(async () => {
      guard.assertCurrent();
      const { layeredStageSqliteStorage } = await import("./layered-stage-sqlite-storage");
      guard.assertCurrent();
      const saved = await layeredStageSqliteStorage.restoreRecovery(capturedPreview, actorId, guard, currentSnapshot);
      guard.assertCurrent();
      storageRevision.current = saved.storageRevision;
      transition({ type: "replace", document: { ...saved.document, storageRevision: saved.storageRevision, lastSavedAtIso: saved.savedAtIso },
        expectedRevision, identity: crypto.randomUUID() });
      durableRevision.current = current.current.revision;
      setSavedRevision(current.current.revision);
      setLoadFailed(false);
      blocked.current = false;
      setSaveConflict(false);
      setStorageError(null);
    });
    saveQueue.current = task;
    try { await task; }
    catch (cause) {
      if (mounted.current) { blockWrites(); setStorageError(saveFailureMessage(cause)); }
      throw cause;
    } finally {
      importingRef.current = false;
      if (mounted.current) setImporting(false);
    }
  };

  const isCurrentDocument = (identity: string, revision?: number) => mounted.current && current.current.identity === identity
    && (revision === undefined || current.current.revision === revision);
  return {
    document: state.document, documentIdentity: state.identity, revision: state.revision, canUndo: state.history.length > 0,
    retainedBytes: retainedDocumentBytes([state.document, ...state.history.map((entry) => entry.document)]),
    isCurrentDocument, isCurrentRevision: isCurrentDocument, flush,
    hydrating, loadFailed, storageError, retryingStorage, importing, importDocument, restoreRecovery,
    saved: !hydrating && !storageError && savedRevision === state.revision,
    edit: (update: (document: WorkbenchDocumentState) => WorkbenchDocumentState) => transition({ type: "edit", update }),
    replace: (document: WorkbenchDocumentState, expectedRevision: number) =>
      transition({ type: "replace", document, expectedRevision, identity: crypto.randomUUID() }),
    undo: () => transition({ type: "undo" }),
    retryStorage: () => {
      if (hydrating || importingRef.current || retryingStorage || saveConflict || loadFailed && current.current.revision !== 0) return;
      // 재시도 버튼을 누른 순간부터 저장 지연 시간과 실제 응답까지 작품 전환을 보류한다.
      if (!loadFailed && savedRevision === current.current.revision) return;
      setRetryingStorage(true);
      if (loadFailed) setLoadAttempt((attempt) => attempt + 1);
      else setSaveAttempt((attempt) => attempt + 1);
    },
    canRetryLoad: !saveConflict && (!loadFailed || state.revision === 0),
  };
}

export type LayeredStageDocumentSession = ReturnType<typeof useLayeredStageDocument>;
