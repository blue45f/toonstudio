import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { useApp } from "@/shared/lib/store";
import { studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import { TG_AUTOSAVE_DEBOUNCE_MS } from "./story-cut-splitter-suite";
import { createStoryWorkspaceDocument, parseStoryWorkspaceDocument, storyWorkspaceStorageKey, type StoryWorkspaceDocument } from "./story-workspace-document";
import {
  readStoryWorkspace, repairStoryWorkspace, retryStoryWorkspaceStorage, saveStoryWorkspace, StoryWorkspaceStorageError,
  type StoredStoryWorkspace, type StoryWorkspaceStorageErrorCode,
} from "./story-workspace-storage";

export interface StoryWorkspaceState {
  readonly document: StoryWorkspaceDocument;
  readonly dirty: boolean;
  readonly hasLocalEdits: boolean;
  readonly blocked: boolean;
  readonly loading: boolean;
  readonly saving: boolean;
  readonly error: string;
  readonly code: StoryWorkspaceStorageErrorCode | null;
  readonly recoveryRaw: string | null;
  readonly persisted: StoredStoryWorkspace | null;
  readonly attempted: StoredStoryWorkspace | null;
}
interface StoryControllerOptions {
  readonly workspaceId?: string;
  readonly initialText: string;
  readonly isCurrent: () => boolean;
  readonly restored?: StoryWorkspaceState;
  readonly onState?: (state: StoryWorkspaceState) => void;
}

/** 같은 탭의 미확정 원고만 보관한다. SQLite 확인과 별개이며 종료 경고를 제거하지 않는다. */
const pendingDrafts = new Map<string | symbol, { readonly owner: symbol; readonly state: StoryWorkspaceState }>();
let removeUnloadGuard: (() => void) | null = null;
function preservePending(key: string | symbol, owner: symbol, state: StoryWorkspaceState): void {
  if (state.dirty || state.saving) pendingDrafts.set(key, { owner, state });
  else if (pendingDrafts.get(key)?.owner === owner) pendingDrafts.delete(key);
  if (pendingDrafts.size === 0) { removeUnloadGuard?.(); removeUnloadGuard = null; return; }
  if (removeUnloadGuard || typeof window === "undefined") return;
  const listener = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
  window.addEventListener("beforeunload", listener);
  removeUnloadGuard = () => window.removeEventListener("beforeunload", listener);
}

/** 저장 한 번의 결과가 다른 문서 수명이나 나중에 입력한 본문을 확정하지 않게 한다. */
export function createStoryWorkspaceController(options: StoryControllerOptions) {
  const key = storyWorkspaceStorageKey(options.workspaceId);
  let state: StoryWorkspaceState = options.restored ? { ...options.restored, loading: Boolean(key), saving: false } : {
    document: createStoryWorkspaceDocument(options.initialText), dirty: true, hasLocalEdits: false, blocked: false,
    loading: Boolean(key), saving: false, error: "", code: null, recoveryRaw: null, persisted: null, attempted: null,
  };
  let active = false;
  let epoch = 0;
  let touched = Boolean(options.restored?.hasLocalEdits);
  let loaded = !key;
  let inFlight: Promise<boolean> | null = null;
  const listeners = new Set<() => void>();
  const current = () => active && options.isCurrent();
  const emit = (patch: Partial<StoryWorkspaceState>) => {
    state = { ...state, ...patch };
    options.onState?.(state);
    listeners.forEach(listener => listener());
  };
  const fail = (error: unknown) => {
    const failure = error instanceof StoryWorkspaceStorageError ? error
      : new StoryWorkspaceStorageError("unavailable", error instanceof Error ? error.message : "스토리 저장을 확인하지 못했습니다.");
    emit({ loading: false, saving: false, blocked: true, error: failure.message, code: failure.code,
      recoveryRaw: failure.originalRaw ?? state.recoveryRaw, attempted: failure.attempted ?? state.attempted });
  };
  const conflict = (saved: StoredStoryWorkspace | null) => fail(new StoryWorkspaceStorageError("conflict",
    "저장본을 불러오는 동안 편집했거나 다른 탭의 원고가 바뀌었습니다. 현재 편집을 백업한 뒤 저장본을 다시 열어 주세요.", saved?.raw ?? null));
  const acknowledge = (saved: StoredStoryWorkspace, captured: StoryWorkspaceDocument) => {
    const dirty = state.document !== captured && JSON.stringify(state.document) !== JSON.stringify(saved.document);
    touched = dirty;
    emit({ persisted: saved, attempted: null, loading: false, saving: false, dirty, hasLocalEdits: dirty, blocked: false, code: null, error: "" });
  };

  async function load(): Promise<boolean> {
    if (!key) return false;
    if (!current()) {
      if (active) fail(new StoryWorkspaceStorageError("scope-changed", "이 스토리의 계정이나 문서가 바뀌어 저장 작업을 중지했습니다."));
      return false;
    }
    const run = ++epoch;
    const startDocument = state.document;
    const expectedRaw = state.persisted?.raw ?? (state.code !== "conflict" ? state.recoveryRaw : null);
    const isCurrent = () => current() && epoch === run;
    emit({ loading: true });
    try {
      const saved = await readStoryWorkspace(key, isCurrent);
      if (!isCurrent()) return false;
      loaded = true;
      if (saved && ((state.attempted && saved.raw === state.attempted.raw)
        || (state.dirty && saved.revision === (state.persisted?.revision ?? 0) + 1
          && JSON.stringify(saved.document) === JSON.stringify(state.document)))) {
        acknowledge(saved, state.attempted?.document ?? state.document);
      } else if (touched || state.document !== startDocument) {
        if ((saved?.raw ?? null) !== expectedRaw) { conflict(saved); return false; }
        emit({ persisted: saved, loading: false, blocked: false, code: null, error: "", attempted: null });
      } else {
        emit({ document: saved?.document ?? state.document, persisted: saved, dirty: saved === null, hasLocalEdits: false,
          loading: false, blocked: false, code: null, error: "", recoveryRaw: null, attempted: null });
      }
      return true;
    } catch (error) { if (isCurrent()) fail(error); return false; }
  }

  async function flush(): Promise<boolean> {
    if (!key || !current() || !loaded || state.loading || state.blocked) return false;
    while (state.dirty && current()) {
      const captured = state.document;
      const run = epoch;
      const isCurrent = () => current() && epoch === run;
      emit({ saving: true });
      try {
        const saved = await saveStoryWorkspace(key, captured, state.persisted, isCurrent);
        if (!isCurrent()) return false;
        acknowledge(saved, captured);
      } catch (error) { if (isCurrent()) fail(error); return false; }
    }
    return current() && !state.dirty;
  }
  function saveNow(): Promise<boolean> {
    if (inFlight) return inFlight;
    inFlight = Promise.resolve().then(flush).finally(() => { inFlight = null; });
    return inFlight;
  }

  async function retryStorage(): Promise<boolean> {
    if (!key || !current() || state.loading || inFlight || state.code === "conflict" || state.code === "corrupt") return false;
    const retryEpoch = epoch;
    const retryIsCurrent = () => current() && epoch === retryEpoch;
    emit({ loading: true });
    try {
      await retryStoryWorkspaceStorage(retryIsCurrent);
      if (!retryIsCurrent()) return false;
      emit({ loading: false });
    } catch (error) { if (retryIsCurrent()) fail(error); return false; }
    if (!loaded) { if (!await load()) return false; }
    else if (state.attempted) {
      const attempted = state.attempted;
      const run = epoch;
      const isCurrent = () => current() && epoch === run;
      emit({ loading: true });
      try {
        const saved = await readStoryWorkspace(key, isCurrent);
        if (!isCurrent()) return false;
        if (saved?.raw === attempted.raw) acknowledge(saved, attempted.document);
        else if ((saved?.raw ?? null) !== (state.persisted?.raw ?? null)) { conflict(saved); return false; }
        else emit({ attempted: null, loading: false, blocked: false, code: null, error: "" });
      } catch (error) { if (isCurrent()) fail(error); return false; }
    } else emit({ blocked: false, code: null, error: "" });
    return saveNow();
  }

  async function repairStorage(): Promise<boolean> {
    if (!key || !current() || state.loading || inFlight || state.saving || state.code !== "corrupt" || state.recoveryRaw === null) return false;
    const captured = state.document;
    const original = state.recoveryRaw;
    const run = epoch;
    const isCurrent = () => current() && epoch === run;
    emit({ saving: true });
    try {
      const saved = await repairStoryWorkspace(key, captured, original, isCurrent);
      if (!isCurrent()) return false;
      loaded = true;
      acknowledge(saved, captured);
      return true;
    } catch (error) { if (isCurrent()) fail(error); return false; }
  }

  /** 화면이 현재 원고의 백업 다운로드를 시작한 뒤 명시적으로 호출한다. */
  async function reloadStoredDocument(): Promise<boolean> {
    if (!key || !current() || state.loading || state.saving || inFlight) return false;
    const run = ++epoch;
    const captured = state.document;
    const isCurrent = () => current() && epoch === run;
    emit({ loading: true });
    try {
      const saved = await readStoryWorkspace(key, isCurrent);
      if (!isCurrent()) return false;
      loaded = true;
      if (state.document !== captured) { conflict(saved); return false; }
      touched = false;
      emit({ document: saved?.document ?? createStoryWorkspaceDocument(options.initialText), persisted: saved,
        dirty: saved === null, hasLocalEdits: false, attempted: null, recoveryRaw: null, loading: false, saving: false, blocked: false, code: null, error: "" });
      return true;
    } catch (error) { if (isCurrent()) fail(error); return false; }
  }

  return {
    key, getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate() { active = true; options.onState?.(state); },
    dispose() {
      active = false; epoch += 1;
      // 종료 시 새 비동기 저장을 시작하거나 미확정 원고를 저장됨으로 바꾸지 않는다.
      options.onState?.(state);
    },
    load, saveNow, retryStorage, repairStorage, reloadStoredDocument,
    update(patch: Partial<StoryWorkspaceDocument>) {
      if (!current()) return;
      touched = true;
      emit({ document: { ...state.document, ...patch, updatedAt: new Date().toISOString() }, dirty: true, hasLocalEdits: true });
    },
    importDocument(raw: string) {
      const document = parseStoryWorkspaceDocument(raw);
      if (!current()) return;
      touched = true;
      emit({ document: { ...document, updatedAt: new Date().toISOString() }, dirty: true, hasLocalEdits: true });
    },
  };
}

function matchesWorkspaceOwner(workspaceId: string | undefined, userId: string | null): boolean {
  if (!workspaceId) return true;
  try {
    const scope: unknown = JSON.parse(workspaceId);
    return !Array.isArray(scope) || scope[0] !== "story" || scope[1] === (userId ?? "guest");
  } catch { return true; }
}

export function useStoryWorkspace(workspaceId: string | undefined, initialText: string) {
  const userId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const sessionToken = useApp(state => state.sessionToken);
  const seed = useRef(initialText);
  const controller = useMemo(() => {
    const auth = { userId, authGeneration, sessionToken };
    const owner = Symbol("story-draft");
    const key = storyWorkspaceStorageKey(workspaceId);
    const draftKey = key ? JSON.stringify([userId, key]) : owner;
    return createStoryWorkspaceController({
      workspaceId, initialText: seed.current, restored: pendingDrafts.get(draftKey)?.state,
      isCurrent: () => matchesWorkspaceOwner(workspaceId, userId) && studioComicAuthScopeIsCurrent(auth),
      onState: state => preservePending(draftKey, owner, state),
    });
  }, [workspaceId, userId, authGeneration, sessionToken]);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => {
    controller.activate();
    void controller.load();
    return () => controller.dispose();
  }, [controller]);
  useEffect(() => {
    if (!controller.key || !state.dirty || state.blocked || state.loading || state.saving) return;
    const timer = window.setTimeout(() => { void controller.saveNow(); }, TG_AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [controller, state.document, state.dirty, state.blocked, state.loading, state.saving]);
  return { ...state, key: controller.key, update: controller.update, importDocument: controller.importDocument,
    saveNow: controller.saveNow, retryStorage: controller.retryStorage, repairStorage: controller.repairStorage,
    reloadStoredDocument: controller.reloadStoredDocument };
}
