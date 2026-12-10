import { useCallback, useEffect, useRef, useState } from "react";

import { TG_AUTOSAVE_DEBOUNCE_MS } from "./story-cut-splitter-suite";
import {
  createStoryWorkspaceDocument, parseStoryWorkspaceDocument, STORY_BACKUP_MAX_BYTES, storyWorkspaceStorageKey,
  type StoryWorkspaceDocument,
} from "./story-workspace-document";

interface StoryState {
  readonly document: StoryWorkspaceDocument;
  readonly dirty: boolean;
  readonly blocked: boolean;
  readonly error: string;
  readonly recoveryRaw: string | null;
  readonly persistedRaw: string | null;
  readonly generation: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readStory(key: string | null, initialText: string): StoryState {
  let raw: string | null = null;
  try {
    raw = key && typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
    return {
      document: raw === null ? createStoryWorkspaceDocument(initialText) : parseStoryWorkspaceDocument(raw, { trustedLocalBinding: true }),
      dirty: raw === null, blocked: false, error: "", recoveryRaw: null, persistedRaw: raw, generation: 0,
    };
  } catch (error) {
    return { document: createStoryWorkspaceDocument(initialText), dirty: true, blocked: true, error: errorMessage(error), recoveryRaw: raw, persistedRaw: raw, generation: 0 };
  }
}

/** workspaceId가 없는 임시 화면은 프로젝트 간 오염을 막기 위해 브라우저에 저장하지 않는다. */
export function useStoryWorkspace(workspaceId: string | undefined, initialText: string) {
  const key = storyWorkspaceStorageKey(workspaceId);
  const [state, setState] = useState(() => readStory(key, initialText));
  const latest = useRef(state);
  latest.current = state;

  const saveNow = useCallback((): boolean => {
    const current = latest.current;
    if (!key || current.blocked) return false;
    try {
      const persistedRaw = JSON.stringify(current.document);
      if (new TextEncoder().encode(persistedRaw).byteLength > STORY_BACKUP_MAX_BYTES) throw new Error("자동 저장 용량을 넘었습니다. 본문을 문서로 내려받고 분량을 나누어 주세요.");
      const stored = window.localStorage.getItem(key);
      if (stored !== current.persistedRaw) {
        setState((previous) => ({ ...previous, blocked: true, recoveryRaw: stored, error: "다른 탭에서 이 스토리의 저장 내용이 바뀌었습니다. 두 원본을 보존한 뒤 저장할 내용을 선택해 주세요." }));
        return false;
      }
      window.localStorage.setItem(key, persistedRaw);
      setState((previous) => ({ ...previous, persistedRaw, dirty: previous.document !== current.document, error: "" }));
      return true;
    } catch (error) {
      setState((previous) => ({ ...previous, blocked: true, error: errorMessage(error) }));
      return false;
    }
  }, [key]);

  useEffect(() => {
    if (!key || !state.dirty || state.blocked) return;
    const timer = window.setTimeout(saveNow, TG_AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [key, saveNow, state.document, state.dirty, state.blocked]);

  useEffect(() => {
    const flush = () => { if (latest.current.dirty && !latest.current.blocked) saveNow(); };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [saveNow]);

  const update = useCallback((patch: Partial<StoryWorkspaceDocument>) => {
    setState((current) => {
      const bodyChanged = patch.canvasText !== undefined && patch.canvasText !== current.document.canvasText;
      if (bodyChanged && current.document.bodyRevision >= Number.MAX_SAFE_INTEGER) {
        return { ...current, error: "본문 버전 한도에 도달했습니다. 백업을 내려받고 새 스토리로 시작해 주세요." };
      }
      return { ...current, dirty: true, document: { ...current.document, ...patch,
        bodyRevision: current.document.bodyRevision + (bodyChanged ? 1 : 0), updatedAt: new Date().toISOString() } };
    });
  }, []);

  const replaceDocument = useCallback((document: StoryWorkspaceDocument) => {
    setState((current) => ({ ...current, dirty: true, generation: current.generation + 1,
      document: { ...document, updatedAt: new Date().toISOString() } }));
  }, []);

  const importDocument = useCallback((raw: string) => {
    const document = parseStoryWorkspaceDocument(raw);
    replaceDocument(document);
  }, [replaceDocument]);

  const recoverStorage = useCallback((): boolean => {
    if (!key) return false;
    try {
      const original = window.localStorage.getItem(key);
      if (original !== null) window.localStorage.setItem(`${key}:recovery:${Date.now()}`, original);
      const persistedRaw = JSON.stringify(latest.current.document);
      if (new TextEncoder().encode(persistedRaw).byteLength > STORY_BACKUP_MAX_BYTES) throw new Error("자동 저장 용량을 넘었습니다. 본문을 문서로 내려받고 분량을 나누어 주세요.");
      window.localStorage.setItem(key, persistedRaw);
      setState((current) => ({ ...current, persistedRaw, dirty: false, blocked: false, error: "", recoveryRaw: null }));
      return true;
    } catch (error) {
      setState((current) => ({ ...current, blocked: true, error: errorMessage(error) }));
      return false;
    }
  }, [key]);

  return { ...state, key, update, replaceDocument, importDocument, saveNow, recoverStorage };
}
