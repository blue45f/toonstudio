import { useEffect, useReducer, useRef, useState } from "react";

import {
  createInitialWorkbenchState,
  validateWorkbenchLayers,
  type WorkbenchDocumentState,
} from "./layered-stage-canvas-engine";
import { loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb, WorkbenchStorageConflictError } from "./layered-stage-storage-and-psd";

import { boundedDocumentHistory, validateCharacterImages } from "./layered-stage-document-memory";

interface DocumentHistory {
  readonly document: WorkbenchDocumentState;
  readonly history: readonly WorkbenchDocumentState[];
  readonly revision: number;
}
type DocumentAction =
  | { readonly type: "restore"; readonly document: WorkbenchDocumentState }
  | { readonly type: "edit"; readonly document: WorkbenchDocumentState; readonly baseRevision: number }
  | { readonly type: "undo" };

function reduceDocument(state: DocumentHistory, action: DocumentAction): DocumentHistory {
  if (action.type === "restore") return { document: action.document, history: [], revision: 0 };
  if (action.type === "undo") {
    const previous = state.history.at(-1);
    return previous ? { document: previous, history: state.history.slice(0, -1), revision: state.revision + 1 } : state;
  }
  if (action.baseRevision !== state.revision) return state;
  const document = action.document;
  if (document === state.document) return state;
  validateWorkbenchLayers(document.layers);
  return {
    document: { ...document, lastSavedAtIso: null },
    history: boundedDocumentHistory(document, [...state.history, state.document]),
    revision: state.revision + 1,
  };
}

function saveFailureMessage(error: unknown): string {
  if (error && typeof error === "object" && "name" in error && error.name === "QuotaExceededError") {
    return "원고 저장 공간이 부족해요. PSD로 내보내고 저장 공간을 확보해 주세요.";
  }
  return error instanceof Error ? error.message : "원고 자동 저장에 실패했어요.";
}

/** 계정 경계 안에서 불변 문서·되돌리기·실제 저장 완료 상태를 함께 소유한다. */
export function useLayeredStageDocument(actorId: string | null) {
  const [state, dispatch] = useReducer(reduceDocument, undefined, (): DocumentHistory => ({
    document: createInitialWorkbenchState(), history: [], revision: 0,
  }));
  const [hydrating, setHydrating] = useState(true);
  const [saveConflict, setSaveConflict] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [savedRevision, setSavedRevision] = useState(-1);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const storageRevision = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHydrating(true);
    void loadWorkbenchFromLocalDb(actorId).then((restored) => {
      if (cancelled) return;
      storageRevision.current = restored?.storageRevision ?? null;
      setSaveConflict(false);
      if (restored) {
        dispatch({ type: "restore", document: restored });
        setSavedRevision(0);
      }
      setLoadFailed(false);
      setStorageError(null);
    }).catch((error: unknown) => {
      if (cancelled) return;
      setLoadFailed(true);
      setStorageError(error instanceof Error ? error.message : "저장된 원고를 불러오지 못했어요.");
    }).finally(() => { if (!cancelled) setHydrating(false); });
    return () => { cancelled = true; };
  }, [actorId, loadAttempt]);

  useEffect(() => {
    // 읽지 못한 원본을 빈 문서나 수정본으로 덮어쓰지 않는다.
    if (hydrating || loadFailed || saveConflict || savedRevision === state.revision) return;
    let active = true;
    const timer = globalThis.setTimeout(() => {
      saveQueue.current = saveQueue.current.catch(() => undefined)
        .then(() => saveWorkbenchToLocalDb(state.document, actorId, storageRevision.current))
        .then((saved) => {
          storageRevision.current = saved.storageRevision;
          if (!active) return;
          setSavedRevision(state.revision);
          setStorageError(null);
        }).catch((error: unknown) => {
          if (active) {
            if (error instanceof WorkbenchStorageConflictError) setSaveConflict(true);
            setStorageError(saveFailureMessage(error));
          }
        });
    }, 350);
    return () => { active = false; globalThis.clearTimeout(timer); };
  }, [actorId, hydrating, loadFailed, saveConflict, savedRevision, state.document, state.revision, saveAttempt]);

  return {
    document: state.document, revision: state.revision, canUndo: state.history.length > 0,
    hydrating, loadFailed, storageError,
    saved: !hydrating && !storageError && savedRevision === state.revision,
    edit: (update: (document: WorkbenchDocumentState) => WorkbenchDocumentState) => {
      const document = update(state.document);
      validateWorkbenchLayers(document.layers);
      validateCharacterImages(document.characters);
      dispatch({ type: "edit", document, baseRevision: state.revision });
    },
    undo: () => dispatch({ type: "undo" }),
    retryStorage: () => {
      if (saveConflict || loadFailed && state.revision !== 0) return;
      if (loadFailed) setLoadAttempt((attempt) => attempt + 1);
      else setSaveAttempt((attempt) => attempt + 1);
    },
    canRetryLoad: !saveConflict && (!loadFailed || state.revision === 0),
  };
}
