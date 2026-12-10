import { useCallback, useEffect, useRef, useState } from "react";

import { TG_AUTOSAVE_DEBOUNCE_MS } from "./story-cut-splitter-suite";
import { createStoryWorkspaceDocument, parseStoryWorkspaceDocument, storyWorkspaceStorageKey, type StoryWorkspaceDocument } from "./story-workspace-document";
import { storyWorkspaceStorage, StoryStorageConflictError, type StoryStorageReceipt, type StoryStorageSnapshot, type StoryRecoveryEntry } from "./story-workspace-storage";
import { acknowledgeClosingStoryWrite, awaitClosingStoryWrite, scheduleClosingStoryWrite, StoryClosingAcknowledgementError } from "./story-workspace-close";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";

interface StoryState {
  readonly document: StoryWorkspaceDocument;
  readonly documentGeneration: number;
  readonly dirty: boolean;
  readonly blocked: boolean;
  readonly needsChoice: boolean;
  readonly loading: boolean;
  readonly saving: boolean;
  readonly error: string;
  readonly recoveryRaw: string | null;
  readonly receipt: StoryStorageReceipt | null;
  readonly recoveryEntries: readonly StoryRecoveryEntry[];
  readonly recoveryCursor?: string;
}
type Guard = () => boolean;
function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function initialState(key: string | null, initialText: string): StoryState {
  return { document: createStoryWorkspaceDocument(initialText), documentGeneration: 0, dirty: true, blocked: false, needsChoice: false, loading: key !== null,
    saving: false, error: "", recoveryRaw: null, receipt: null, recoveryEntries: [] };
}

/** 영수증을 받은 SQLite 저장만 완료로 표시한다. 범위 없는 임시 작업은 메모리에만 둔다. */
export function useStoryWorkspace(workspaceId: string | undefined, initialText: string) {
  const key = storyWorkspaceStorageKey(workspaceId);
  const [state, setState] = useState(() => initialState(key, initialText));
  const latest = useRef(state);
  const activeKey = useRef(key);
  activeKey.current = key;
  const guard = useRef<Guard>(() => false);
  const writeQueue = useRef<Promise<boolean>>(Promise.resolve(false));
  const initialDocument = useRef(state.document);
  const initialAuth = useRef(captureStudioComicAuthScope());
  const didLoad = useRef(false);
  const publish = useCallback((change: (current: StoryState) => StoryState) => {
    latest.current = change(latest.current);
    setState(latest.current);
  }, []);

  const fail = useCallback((cause: unknown, current: Guard) => {
    if (!current()) return;
    publish((previous) => ({ ...previous, loading: false, saving: false, blocked: true, error: errorMessage(cause),
      ...(cause instanceof StoryStorageConflictError ? {
        receipt: cause.snapshot.receipt, recoveryRaw: cause.snapshot.receipt.raw, needsChoice: true,
      } : cause instanceof StoryClosingAcknowledgementError ? {
        receipt: cause.receipt, needsChoice: true,
      } : {}) }));
  }, [publish]);

  const loadStorage = useCallback(async (current = guard.current): Promise<boolean> => {
    if (!key || !current()) return false;
    publish((previous) => ({ ...previous, loading: true }));
    try {
      const closing = await awaitClosingStoryWrite(key, current);
      if (!current()) return false;
      if (closing) publish((previous) => ({ ...previous, needsChoice: true, blocked: true, error: closing.error,
        document: !didLoad.current && previous.document === initialDocument.current ? closing.document : previous.document,
      }));
      const snapshot = await storyWorkspaceStorage.read(key, current);
      if (!current()) return false;
      const untouched = !didLoad.current && latest.current.document === initialDocument.current;
      const needsChoice = Boolean(snapshot.warning) || latest.current.needsChoice
        || !untouched && snapshot.receipt.raw !== (latest.current.receipt?.raw ?? null);
      didLoad.current = true;
      publish((previous) => ({ ...previous,
        document: untouched && snapshot.document ? snapshot.document : previous.document,
        dirty: !untouched || snapshot.document === null,
        receipt: snapshot.receipt, loading: false, blocked: needsChoice, needsChoice,
        error: snapshot.warning || (needsChoice ? "저장본과 현재 편집이 다릅니다. 두 원본을 보존한 뒤 저장할 내용을 선택해 주세요." : ""),
        recoveryRaw: needsChoice ? snapshot.receipt.raw : null,
      }));
      return true;
    } catch (cause) { fail(cause, current); return false; }
  }, [fail, key, publish]);

  useEffect(() => {
    let active = true;
    const documentAtMount = initialDocument.current;
    const authAtMount = initialAuth.current;
    const current = () => active && activeKey.current === key;
    guard.current = current;
    if (key) void loadStorage(current);
    return () => {
      active = false;
      const closing = latest.current;
      if (key && closing.dirty && (didLoad.current || closing.document !== documentAtMount)) {
        void scheduleClosingStoryWrite(key, closing.document, closing.receipt,
          () => studioComicAuthScopeIsCurrent(authAtMount), writeQueue.current.then(() => latest.current.receipt),
          () => latest.current.needsChoice || latest.current.blocked);
      }
    };
  }, [key, loadStorage]);

  const enqueue = useCallback((operation: (receipt: StoryStorageReceipt, current: Guard) => Promise<StoryStorageSnapshot>,
    expectedDocument: StoryWorkspaceDocument, replaceDocument: boolean, allowBlocked = false): Promise<boolean> => {
    const lifetime = guard.current;
    const current = () => lifetime() && (!replaceDocument || latest.current.document === expectedDocument);
    const work = async () => {
      if (!current() || !latest.current.receipt || latest.current.loading || latest.current.blocked && !allowBlocked) return false;
      publish((previous) => ({ ...previous, saving: true }));
      try {
        const snapshot = await operation(latest.current.receipt, current);
        if (!current()) return false;
        await acknowledgeClosingStoryWrite(snapshot.receipt.key, snapshot.receipt, current);
        if (!current()) return false;
        publish((previous) => ({ ...previous, receipt: snapshot.receipt, saving: false, blocked: false, needsChoice: false, error: "", recoveryRaw: null,
          document: replaceDocument && snapshot.document ? snapshot.document : previous.document,
          documentGeneration: previous.documentGeneration + (replaceDocument ? 1 : 0),
          dirty: !replaceDocument && previous.document !== expectedDocument,
        }));
        return true;
      } catch (cause) { fail(cause, lifetime); return false; }
      finally { if (lifetime() && latest.current.saving) publish((previous) => ({ ...previous, saving: false })); }
    };
    const task = writeQueue.current.then(work, work);
    writeQueue.current = task;
    return task;
  }, [fail, publish]);

  const saveNow = useCallback((): Promise<boolean> => {
    const current = latest.current;
    if (!key || current.blocked || current.loading) return Promise.resolve(false);
    return enqueue((receipt, alive) => storyWorkspaceStorage.save(current.document, receipt, alive), current.document, false);
  }, [enqueue, key]);

  useEffect(() => {
    if (!key || !state.dirty || state.blocked || state.loading || state.saving) return;
    const timer = window.setTimeout(() => { void saveNow(); }, TG_AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [key, saveNow, state.document, state.dirty, state.blocked, state.loading, state.saving]);

  useEffect(() => {
    const flush = () => { if (latest.current.dirty && !latest.current.blocked) void saveNow(); };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (key && (latest.current.dirty || latest.current.saving)) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", beforeUnload);
    return () => { window.removeEventListener("pagehide", flush); window.removeEventListener("beforeunload", beforeUnload); };
  }, [key, saveNow]);

  const update = useCallback((patch: Partial<StoryWorkspaceDocument>) => {
    publish((current) => {
      const bodyChanged = patch.canvasText !== undefined && patch.canvasText !== current.document.canvasText;
      if (bodyChanged && current.document.bodyRevision >= Number.MAX_SAFE_INTEGER) {
        return { ...current, error: "본문 버전 한도에 도달했습니다. 백업을 내려받고 새 스토리로 시작해 주세요." };
      }
      return { ...current, dirty: true, document: { ...current.document, ...patch,
        bodyRevision: current.document.bodyRevision + (bodyChanged ? 1 : 0), updatedAt: new Date().toISOString() } };
    });
  }, [publish]);

  const replaceDocument = useCallback((document: StoryWorkspaceDocument) => {
    publish((current) => ({ ...current, dirty: true, documentGeneration: current.documentGeneration + 1,
      document: { ...document, updatedAt: new Date().toISOString() } }));
  }, [publish]);

  const importDocument = useCallback((raw: string) => {
    const document = parseStoryWorkspaceDocument(raw);
    replaceDocument(document);
  }, [replaceDocument]);

  const recoverStorage = useCallback((): Promise<boolean> => {
    const document = latest.current.document;
    return enqueue((receipt, current) => storyWorkspaceStorage.save(document, receipt, current, { memoryDocument: document }), document, true, true);
  }, [enqueue]);
  const importLegacy = useCallback((): Promise<boolean> => {
    const document = latest.current.document;
    return enqueue((receipt, current) => storyWorkspaceStorage.importLegacy(receipt, document, current), document, true, true);
  }, [enqueue]);
  const restoreEntry = useCallback((entry: StoryRecoveryEntry): Promise<boolean> => {
    if (!entry.document) return Promise.resolve(false);
    const document = latest.current.document;
    const restored = entry.document;
    return enqueue((receipt, current) => storyWorkspaceStorage.save(restored, receipt, current, { memoryDocument: document }), document, true, true);
  }, [enqueue]);
  const loadRecovery = useCallback(async (more = false): Promise<boolean> => {
    const receipt = latest.current.receipt;
    const current = guard.current;
    if (!receipt || !current()) return false;
    try {
      const page = await storyWorkspaceStorage.listRecovery(receipt, more ? latest.current.recoveryCursor : undefined, current);
      if (!current()) return false;
      publish((previous) => ({ ...previous, recoveryEntries: more ? [...previous.recoveryEntries, ...page.entries] : page.entries,
        recoveryCursor: page.nextCursor }));
      return true;
    } catch (cause) { fail(cause, current); return false; }
  }, [fail, publish]);
  const retryStorage = useCallback(async () => {
    const current = guard.current;
    try {
      const { retryFailedStudioLocalDatabaseOpen } = await import("../studio-local-database-runtime");
      if (!current()) return false;
      await retryFailedStudioLocalDatabaseOpen();
      return loadStorage(current);
    } catch (cause) { fail(cause, current); return false; }
  }, [fail, loadStorage]);

  const getDocument = useCallback(() => latest.current.document, []);
  const getDocumentGeneration = useCallback(() => latest.current.documentGeneration, []);
  const canReplaceInitialDocument = useCallback(() => !latest.current.loading && !latest.current.blocked
    && latest.current.document === initialDocument.current, []);

  return { ...state, key, update, replaceDocument, importDocument, saveNow, recoverStorage, importLegacy, restoreEntry,
    loadRecovery, retryStorage, getDocument, getDocumentGeneration, canReplaceInitialDocument };
}
