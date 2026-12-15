import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { useApp } from "@/shared/lib/store";
import { TG_AUTOSAVE_DEBOUNCE_MS } from "./story-cut-splitter-suite";
import { assertStoryWorkspaceBudget, createStoryEditBudgetGuard, createStoryWorkspaceDocument, parseStoryWorkspaceDocument, storyWorkspaceStorageKey, type StoryWorkspaceDocument } from "./story-workspace-document";
import { storyWorkspaceStorage, StoryStorageConflictError, StoryStorageUnverifiedError,
  type StoryStorageReceipt, type StoryStorageSnapshot, type StoryRecoveryEntry } from "./story-workspace-storage";
import { acknowledgeClosingStoryWrite, awaitClosingStoryWrite, scheduleClosingStoryWrite, StoryClosingAcknowledgementError } from "./story-workspace-close";
import { studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import { editStoryCanvas, type StoryCanvasAction } from "./story-workspace-canvases";

export interface StoryWorkspaceState {
  readonly document: StoryWorkspaceDocument;
  readonly documentGeneration: number;
  readonly dirty: boolean;
  readonly hasLocalEdits: boolean;
  readonly blocked: boolean;
  readonly needsChoice: boolean;
  readonly loading: boolean;
  readonly saving: boolean;
  readonly error: string;
  readonly editError?: string;
  readonly code: "unavailable" | "corrupt" | "conflict" | "unverified" | "scope-changed" | null;
  readonly recoveryRaw: string | null;
  readonly receipt: StoryStorageReceipt | null;
  readonly attempted: StoryStorageSnapshot | null;
  readonly recoveryEntries: readonly StoryRecoveryEntry[];
  readonly recoveryCursor?: string;
}
interface ControllerOptions {
  readonly workspaceId?: string;
  readonly initialText: string;
  readonly awaitServerDocument?: boolean;
  readonly isCurrent: () => boolean;
  readonly restored?: StoryWorkspaceState;
  readonly onState?: (state: StoryWorkspaceState) => void;
}
type Guard = () => boolean;
const sameDocument = (a: StoryWorkspaceDocument | null, b: StoryWorkspaceDocument | null) => JSON.stringify(a) === JSON.stringify(b);
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const choiceMessage = "저장본과 현재 편집이 다릅니다. 두 원본을 보존한 뒤 저장할 내용을 선택해 주세요.";

/** SQLite 확인 전의 같은 탭 초안만 보관한다. 닫기 저장이 실패해도 경고와 원문을 지우지 않는다. */
const pendingDrafts = new Map<string, { readonly owner: symbol; readonly state: StoryWorkspaceState }>();
let removeUnloadGuard: (() => void) | null = null;
function preservePending(key: string, owner: symbol, state: StoryWorkspaceState): void {
  if (state.saving || state.dirty && (state.hasLocalEdits || !state.loading)) pendingDrafts.set(key, { owner, state });
  else if (pendingDrafts.get(key)?.owner === owner) pendingDrafts.delete(key);
  if (pendingDrafts.size === 0) { removeUnloadGuard?.(); removeUnloadGuard = null; return; }
  if (removeUnloadGuard || typeof window === "undefined") return;
  const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
  window.addEventListener("beforeunload", beforeUnload);
  removeUnloadGuard = () => window.removeEventListener("beforeunload", beforeUnload);
}

/** 한 계정·문서 수명이 상태와 비동기 queue를 함께 소유한다. 저장 정본은 영수증 기반 SQLite 하나다. */
export function createStoryWorkspaceController(options: ControllerOptions) {
  const key = storyWorkspaceStorageKey(options.workspaceId);
  const checkEditBudget = createStoryEditBudgetGuard();
  // 서버 응답을 기다리는 빈 문서를 먼저 저장하면 다음 진입에서 실제 로컬 원고로 오인한다.
  const emptyServerPlaceholder = options.awaitServerDocument === true && options.initialText === "" && !options.restored;
  let state: StoryWorkspaceState = options.restored ? { ...options.restored, loading: Boolean(key), saving: false } : {
    document: createStoryWorkspaceDocument(options.initialText), documentGeneration: 0, dirty: !emptyServerPlaceholder, hasLocalEdits: false,
    blocked: false, needsChoice: false, loading: Boolean(key), saving: false, error: "", code: null,
    recoveryRaw: null, receipt: null, attempted: null, recoveryEntries: [],
  };
  // 서버 본문으로 자동 교체할 수 있는 것은 최초의 손대지 않은 임시 문서뿐이다.
  const initialDocument = (options.awaitServerDocument && !emptyServerPlaceholder)
    || state.hasLocalEdits || state.receipt?.raw || state.needsChoice || state.documentGeneration
    ? null : state.document;
  let active = false;
  let epoch = 0;
  let loaded = false;
  let recoveryEpoch = 0;
  let inFlight: Promise<boolean> | null = null;
  let replacing = false;
  const listeners = new Set<() => void>();
  const current = () => active && options.isCurrent();
  const emit = (patch: Partial<StoryWorkspaceState>) => {
    state = { ...state, ...patch }; options.onState?.(state); listeners.forEach((listener) => listener());
  };
  const fail = (cause: unknown) => {
    const conflict = cause instanceof StoryStorageConflictError;
    const unverified = cause instanceof StoryStorageUnverifiedError;
    const closing = cause instanceof StoryClosingAcknowledgementError;
    emit({ loading: false, saving: false, blocked: true, error: errorMessage(cause),
      code: conflict ? "conflict" : unverified ? "unverified" : cause instanceof Error && cause.name === "AbortError" ? "scope-changed" : "unavailable",
      ...(conflict ? { receipt: cause.snapshot.receipt, recoveryRaw: cause.snapshot.receipt.raw, needsChoice: true }
        : unverified ? { attempted: cause.attempted, needsChoice: replacing || state.needsChoice }
          : closing ? { receipt: cause.receipt, needsChoice: true } : {}) });
  };
  const acknowledge = (snapshot: StoryStorageSnapshot, captured: StoryWorkspaceDocument, replace = false) => {
    const dirty = !replace && state.document !== captured && !sameDocument(state.document, snapshot.document);
    emit({ receipt: snapshot.receipt, attempted: null, loading: false, saving: false, dirty, hasLocalEdits: dirty,
      blocked: false, needsChoice: false, code: null, error: "", recoveryRaw: null,
      ...(replace && snapshot.document ? { document: snapshot.document, editError: "", documentGeneration: state.documentGeneration + 1 } : {}) });
  };

  async function load(): Promise<boolean> {
    if (!key) return false;
    if (!current()) {
      if (active) fail(new DOMException("이 스토리의 계정이나 문서가 바뀌어 저장소를 읽지 않았습니다.", "AbortError"));
      return false;
    }
    const run = ++epoch; const startDocument = state.document; const wasLoaded = loaded;
    const alive = () => current() && epoch === run;
    emit({ loading: true });
    try {
      const closing = await awaitClosingStoryWrite(key, alive);
      if (!alive()) return false;
      if (closing) emit({ needsChoice: true, blocked: true, error: closing.error,
        ...(!state.hasLocalEdits && state.document === startDocument ? { document: closing.document, dirty: true, hasLocalEdits: true } : {}) });
      const snapshot = await storyWorkspaceStorage.read(key, alive);
      if (!alive()) return false;
      loaded = true;
      const attemptedMatches = state.attempted !== null && state.attempted.receipt.raw === snapshot.receipt.raw;
      // 닫기 queue가 저장을 이어서 완료했어도 실제 전체 본문·단조 증가 revision을 다시 읽어야 확인한다.
      const storedLocalEdit = state.hasLocalEdits && snapshot.document !== null && sameDocument(state.document, snapshot.document)
        && snapshot.receipt.storageRevision >= (state.receipt?.storageRevision ?? 0);
      if (!snapshot.warning && !state.needsChoice && (attemptedMatches || storedLocalEdit)) {
        acknowledge(snapshot, state.attempted?.document ?? state.document);
        return true;
      }
      const untouched = !wasLoaded && !state.hasLocalEdits && !state.needsChoice && state.document === startDocument;
      const needsChoice = Boolean(snapshot.warning) || state.needsChoice
        || !untouched && snapshot.receipt.raw !== (state.receipt?.raw ?? null);
      emit({ document: untouched && snapshot.document ? snapshot.document : state.document,
        dirty: untouched ? snapshot.document === null && !emptyServerPlaceholder : state.dirty,
        hasLocalEdits: untouched ? false : state.hasLocalEdits,
        receipt: snapshot.receipt, loading: false, blocked: needsChoice, needsChoice,
        error: snapshot.warning || (needsChoice ? choiceMessage : ""),
        code: snapshot.warning ? "corrupt" : needsChoice ? "conflict" : null,
        recoveryRaw: needsChoice ? snapshot.receipt.raw : null, attempted: needsChoice ? state.attempted : null });
      return !needsChoice;
    } catch (cause) { if (alive()) fail(cause); return false; }
  }

  async function flush(): Promise<boolean> {
    if (!key || !loaded || !current() || state.loading || state.blocked || !state.receipt) return false;
    while (state.dirty && current()) {
      const captured = state.document; const receipt = state.receipt;
      if (!receipt || state.loading || state.blocked) return false;
      const run = epoch; const alive = () => current() && epoch === run;
      emit({ saving: true });
      try {
        const snapshot = await storyWorkspaceStorage.save(captured, receipt, alive);
        if (!alive()) return false;
        await acknowledgeClosingStoryWrite(snapshot.receipt.key, snapshot.receipt, alive);
        if (!alive()) return false;
        acknowledge(snapshot, captured);
      } catch (cause) { if (alive()) fail(cause); return false; }
    }
    return current() && !state.dirty;
  }
  function saveNow(): Promise<boolean> {
    if (inFlight) return inFlight;
    inFlight = Promise.resolve().then(flush).finally(() => { inFlight = null; });
    return inFlight;
  }

  function replace(operation: (receipt: StoryStorageReceipt, alive: Guard, document: StoryWorkspaceDocument) => Promise<StoryStorageSnapshot>): Promise<boolean> {
    if (!key || !current() || !state.receipt || state.loading || inFlight) return Promise.resolve(false);
    const captured = state.document; const receipt = state.receipt; const run = epoch;
    const lifetime = () => current() && epoch === run;
    const alive = () => lifetime() && state.document === captured;
    replacing = true;
    emit({ saving: true });
    inFlight = Promise.resolve().then(async () => {
      try {
        const snapshot = await operation(receipt, alive, captured);
        if (!alive()) return false;
        await acknowledgeClosingStoryWrite(snapshot.receipt.key, snapshot.receipt, alive);
        if (!alive()) return false;
        loaded = true; acknowledge(snapshot, captured, true); return true;
      } catch (cause) { if (lifetime()) fail(cause); return false; }
      finally { if (lifetime() && state.saving) emit({ saving: false }); replacing = false; inFlight = null; }
    });
    return inFlight;
  }
  const recoverStorage = () => replace((receipt, alive, document) => storyWorkspaceStorage.save(document, receipt, alive, { memoryDocument: document }));
  const importLegacy = () => replace((receipt, alive, document) => storyWorkspaceStorage.importLegacy(receipt, document, alive));
  const restoreEntry = (entry: StoryRecoveryEntry) => {
    const restored = entry.document;
    return restored ? replace((receipt, alive, document) => storyWorkspaceStorage.save(restored, receipt, alive, { memoryDocument: document })) : Promise.resolve(false);
  };

  async function loadRecovery(more = false): Promise<boolean> {
    const receipt = state.receipt; const run = ++recoveryEpoch;
    const alive = () => current() && recoveryEpoch === run;
    if (!receipt || !alive()) return false;
    try {
      const page = await storyWorkspaceStorage.listRecovery(receipt, more ? state.recoveryCursor : undefined, alive);
      if (!alive()) return false;
      emit({ recoveryEntries: more ? [...state.recoveryEntries, ...page.entries] : page.entries, recoveryCursor: page.nextCursor });
      return true;
    } catch (cause) { if (alive()) fail(cause); return false; }
  }
  async function retryStorage(): Promise<boolean> {
    if (!key || !current() || state.loading || inFlight) return false;
    const run = epoch; const alive = () => current() && epoch === run;
    emit({ loading: true });
    try {
      const { retryFailedStudioLocalDatabaseOpen } = await import("../workspace/local-database-runtime");
      if (!alive()) return false;
      await retryFailedStudioLocalDatabaseOpen();
      if (!alive()) return false;
      if (!await load()) return false;
      return state.dirty ? saveNow() : !state.blocked;
    } catch (cause) { if (alive()) fail(cause); return false; }
  }

  /** 현재 원고의 다운로드 뒤 명시적으로 호출한다. 복구 목록에도 보존한 후에만 저장본으로 바꾼다. */
  async function reloadStoredDocument(): Promise<boolean> {
    if (!key || !current() || state.loading || inFlight) return false;
    const captured = state.document; const run = ++epoch;
    const lifetime = () => current() && epoch === run;
    const alive = () => lifetime() && state.document === captured;
    emit({ loading: true });
    try {
      const snapshot = await storyWorkspaceStorage.read(key, alive);
      if (!alive()) return false;
      if (snapshot.warning) throw new Error(snapshot.warning);
      await storyWorkspaceStorage.archiveDocument(snapshot.receipt, captured, alive);
      if (!alive()) return false;
      await acknowledgeClosingStoryWrite(key, snapshot.receipt, alive);
      if (!alive()) return false;
      loaded = true;
      emit({ document: snapshot.document ?? createStoryWorkspaceDocument(options.initialText), editError: "", documentGeneration: state.documentGeneration + 1,
        receipt: snapshot.receipt, attempted: null, dirty: snapshot.document === null, hasLocalEdits: false,
        loading: false, saving: false, blocked: false, needsChoice: false, error: "", code: null, recoveryRaw: null });
      return true;
    } catch (cause) { if (lifetime()) fail(cause); return false; }
    finally { if (lifetime() && state.loading) emit({ loading: false }); }
  }

  function replaceDocument(document: StoryWorkspaceDocument) {
    if (!current()) return;
    const next = { ...document, updatedAt: new Date().toISOString() };
    assertStoryWorkspaceBudget(next);
    emit({ document: next, editError: "", documentGeneration: state.documentGeneration + 1,
      dirty: true, hasLocalEdits: true });
  }

  function dispose() { active = false; epoch += 1; recoveryEpoch += 1; options.onState?.(state); }
  function close() {
    const closing = state;
    if (key && closing.dirty && (loaded || closing.hasLocalEdits)) {
      const replacementAtClose = replacing;
      const pending = inFlight ? inFlight.then(() => state.receipt) : Promise.resolve(state.receipt);
      void scheduleClosingStoryWrite(key, closing.document, closing.receipt, options.isCurrent, pending,
        () => replacementAtClose || state.needsChoice || state.blocked).then(async () => {
        const retained = await awaitClosingStoryWrite(key, options.isCurrent);
        if (!retained && options.isCurrent()) options.onState?.({ ...closing, dirty: false, hasLocalEdits: false, saving: false });
      });
    }
    dispose();
  }
  return {
    key, getSnapshot: () => state, getDocument: () => state.document, getDocumentGeneration: () => state.documentGeneration,
    canReplaceInitialDocument: () => current() && !state.loading && !state.blocked && !state.hasLocalEdits
      && state.document === initialDocument,
    replaceDocument,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate() { active = true; options.onState?.(state); }, dispose, close,
    load, saveNow, recoverStorage, importLegacy, restoreEntry, loadRecovery, retryStorage, reloadStoredDocument,
    repairStorage: () => state.code === "corrupt" ? recoverStorage() : Promise.resolve(false),
    editCanvas(expected: StoryWorkspaceDocument, action: StoryCanvasAction) {
      if (!current() || state.blocked || state.loading || replacing || state.document !== expected) {
        throw new Error("원고나 저장 상태가 바뀌었습니다. 현재 캔버스를 확인하고 다시 시도해 주세요.");
      }
      // 작품 자체를 교체하지 않으므로 기존 서버 저장 영수증과 캔버스별 본문 버전을 유지한다.
      const document = editStoryCanvas(state.document, action);
      if (document !== expected) emit({ document, editError: "", dirty: true, hasLocalEdits: true });
    },
    update(patch: Partial<StoryWorkspaceDocument>) {
      if (!current()) return;
      const bodyChanged = patch.canvasText !== undefined && patch.canvasText !== state.document.canvasText;
      if (bodyChanged && state.document.bodyRevision >= Number.MAX_SAFE_INTEGER) {
        emit({ error: "본문 버전 한도에 도달했습니다. 백업을 내려받고 새 스토리로 시작해 주세요." });
        return;
      }
      const next = { ...state.document, ...patch, bodyRevision: state.document.bodyRevision + (bodyChanged ? 1 : 0),
        updatedAt: new Date().toISOString() };
      try { checkEditBudget(next); }
      catch (cause) {
        emit({ editError: "방금 변경을 적용하지 못했습니다. " + errorMessage(cause) });
        if (patch.cloudBinding) throw new Error("서버에는 저장됐지만 8MB 한도로 연결 정보를 보관하지 못했습니다. 백업 후 작품 목록에서 최신 원고를 열어 주세요.", { cause });
        return;
      }
      emit({ document: next, editError: "", dirty: true, hasLocalEdits: true });
    },
    importDocument(raw: string) {
      replaceDocument(parseStoryWorkspaceDocument(raw));
    },
  };
}

function matchesWorkspaceOwner(workspaceId: string | undefined, userId: string | null): boolean {
  if (!workspaceId) return true;
  try {
    const scope: unknown = JSON.parse(workspaceId);
    return !Array.isArray(scope) || (scope[0] !== "story" && scope[0] !== "stories") || scope[1] === (userId ?? "guest");
  }
  catch { return true; }
}

export function useStoryWorkspace(workspaceId: string | undefined, initialText: string,
  { awaitServerDocument = false }: Pick<ControllerOptions, "awaitServerDocument"> = {}) {
  const userId = useApp((state) => state.userId);
  const authGeneration = useApp((state) => state.authGeneration);
  const sessionToken = useApp((state) => state.sessionToken);
  const seed = useRef(initialText);
  const controller = useMemo(() => {
    const auth = { userId, authGeneration, sessionToken }; const owner = Symbol("story-draft");
    const key = storyWorkspaceStorageKey(workspaceId); const draftKey = key ? JSON.stringify([userId, key]) : null;
    return createStoryWorkspaceController({ workspaceId, initialText: seed.current, awaitServerDocument,
      restored: draftKey ? pendingDrafts.get(draftKey)?.state : undefined,
      isCurrent: () => matchesWorkspaceOwner(workspaceId, userId) && studioComicAuthScopeIsCurrent(auth),
      onState: (state) => { if (draftKey && matchesWorkspaceOwner(workspaceId, userId)) preservePending(draftKey, owner, state); },
    });
  }, [workspaceId, userId, authGeneration, sessionToken, awaitServerDocument]);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => { controller.activate(); void controller.load(); return () => controller.close(); }, [controller]);
  useEffect(() => {
    if (!controller.key || !state.dirty || state.blocked || state.loading || state.saving) return;
    const timer = window.setTimeout(() => { void controller.saveNow(); }, TG_AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [controller, state.document, state.dirty, state.blocked, state.loading, state.saving]);
  useEffect(() => {
    const flush = () => { if (controller.getSnapshot().dirty && !controller.getSnapshot().blocked) void controller.saveNow(); };
    window.addEventListener("pagehide", flush); return () => window.removeEventListener("pagehide", flush);
  }, [controller]);
  return { ...state, key: controller.key, update: controller.update, importDocument: controller.importDocument,
    editCanvas: controller.editCanvas,
    getDocument: controller.getDocument, getDocumentGeneration: controller.getDocumentGeneration,
    canReplaceInitialDocument: controller.canReplaceInitialDocument, replaceDocument: controller.replaceDocument,
    saveNow: controller.saveNow, recoverStorage: controller.recoverStorage, importLegacy: controller.importLegacy,
    restoreEntry: controller.restoreEntry, loadRecovery: controller.loadRecovery, retryStorage: controller.retryStorage,
    repairStorage: controller.repairStorage, reloadStoredDocument: controller.reloadStoredDocument };
}
