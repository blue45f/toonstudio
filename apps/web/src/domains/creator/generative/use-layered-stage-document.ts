import { useCallback, useEffect, useRef, useState } from "react";
import { studioLocalDatabaseOwnershipBusyUserMessage } from "../studio-local-database-ownership";

import {
  createInitialWorkbenchState,
  validateWorkbenchLayers,
  type WorkbenchDocumentState,
} from "./layered-stage-canvas-engine";
import { loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb, retryWorkbenchStorage, WorkbenchStorageConflictError } from "./layered-stage-storage-and-psd";
import { validateLayerComfyRecipeMap } from "./layered-stage-comfy-recipe-store";
import { boundedDocumentHistory, validateCharacterImages } from "./layered-stage-document-memory";
import { assertWorkbenchLayeredExportFits } from "./layered-stage-export-budget";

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
  validateWorkbenchLayers(document.layers);
  validateCharacterImages(document.characters);
  validateLayerComfyRecipeMap(document.layerRecipes);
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
  const ownership = studioLocalDatabaseOwnershipBusyUserMessage(error,
    "다른 Studio 탭이 로컬 저장소를 사용 중이에요. 이 탭의 편집은 임시로만 유지되니 PSD로 보관해 주세요.");
  if (ownership) return ownership;
  if (error && typeof error === "object" && "name" in error && error.name === "QuotaExceededError") {
    return "원고 저장 공간이 부족해요. PSD로 내보내고 저장 공간을 확보해 주세요.";
  }
  return error instanceof Error ? error.message : "원고 자동 저장에 실패했어요.";
}

/** 원고 교체의 수명과 일반 편집 이력을 분리하고, 같은 이벤트의 편집도 현재 문서에 순서대로 적용한다. */
export function useLayeredStageDocument(actorId: string | null) {
  const [state, setState] = useState<DocumentHistory>(() => ({
    document: createInitialWorkbenchState(), identity: crypto.randomUUID(), history: [], revision: 0,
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
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const storageRevision = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const expected = current.current;
    setHydrating(true);
    void loadWorkbenchFromLocalDb(actorId).then((restored) => {
      if (cancelled) return;
      if (current.current !== expected) throw new Error("원고를 불러오는 동안 편집한 내용이 있어 현재 작업을 보존했어요. 파일로 보관한 뒤 다시 열어 주세요.");
      storageRevision.current = restored?.storageRevision ?? null;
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
      setStorageError(saveFailureMessage(error));
    }).finally(() => { if (!cancelled) setHydrating(false); });
    return () => { cancelled = true; };
  }, [actorId, loadAttempt, transition]);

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
    document: state.document, documentIdentity: state.identity, revision: state.revision, canUndo: state.history.length > 0,
    isCurrentDocument: (identity: string) => current.current.identity === identity,
    hydrating, loadFailed, storageError,
    saved: !hydrating && !storageError && savedRevision === state.revision,
    edit: (update: (document: WorkbenchDocumentState) => WorkbenchDocumentState) => transition({ type: "edit", update }),
    replace: (document: WorkbenchDocumentState, expectedRevision: number) =>
      transition({ type: "replace", document, expectedRevision, identity: crypto.randomUUID() }),
    undo: () => transition({ type: "undo" }),
    retryStorage: () => {
      if (saveConflict || loadFailed && current.current.revision !== 0) return;
      const expected = current.current;
      void retryWorkbenchStorage().then(() => {
        if (current.current !== expected) return;
        if (loadFailed) setLoadAttempt((attempt) => attempt + 1);
        else setSaveAttempt((attempt) => attempt + 1);
      }).catch((error: unknown) => setStorageError(saveFailureMessage(error)));
    },
    canRetryLoad: !saveConflict && (!loadFailed || state.revision === 0),
  };
}
