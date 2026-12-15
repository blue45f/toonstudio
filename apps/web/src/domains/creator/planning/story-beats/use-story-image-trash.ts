import { useCallback, useEffect, useRef, useState } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import { storyDocumentContentKey } from "./story-document-validation";
import {
  restoreStoryImageAsCopy, storyImageChangesBeforeDiscard, storyImageTrashScopeKey, storyImageTrashText as t,
  type StoryImageTrashEntry, type StoryImageTrashRecovered, type StoryImageTrashScope,
} from "./story-image-trash";
import { storyImageTrashRepository, type StoryImageTrashRepository } from "./story-image-trash-storage";

interface Options {
  readonly scope: StoryImageTrashScope | null;
  readonly readCurrent: () => PlotrDocumentState;
  readonly commit: (update: (document: PlotrDocumentState) => PlotrDocumentState) => boolean;
  readonly readOnly?: boolean;
  readonly repository?: StoryImageTrashRepository;
}
interface State {
  readonly key: string | null; readonly entries: readonly StoryImageTrashEntry[];
  readonly loading: boolean; readonly busy: boolean; readonly error: string | null;
  readonly notice: string | null; readonly cleanupPending: boolean; readonly preview: StoryImageTrashRecovered | null;
}
function empty(key: string | null): State { return { key, entries: [], loading: key !== null, busy: false, error: null, notice: null, cleanupPending: false, preview: null }; }
function causeMessage(cause: unknown): string {
  if (cause && typeof cause === "object") {
    try { const message: unknown = Reflect.get(cause, "message"); if (typeof message === "string" && message.trim()) return message; } catch { /* 원문 메시지 접근 자체가 실패하면 일반 오류를 표시한다. */ }
  }
  return t("이미지 보관 작업에 실패했어요. 현재 원고를 유지했어요.", "The image archive operation failed. The current document was retained.");
}

/** 원고 authority는 부모가 제공한다. 보관 성공만으로 원고 변경 성공을 대신하지 않는다. */
export function useStoryImageTrash({ scope, readCurrent, commit, readOnly = false, repository = storyImageTrashRepository }: Options) {
  const key = scope ? storyImageTrashScopeKey(scope) : null;
  const latest = useRef({ scope, key, readCurrent, commit, readOnly, repository }); latest.current = { scope, key, readCurrent, commit, readOnly, repository };
  const mounted = useRef(true);
  const reading = useRef<AbortController | null>(null);
  const mutation = useRef<AbortController | null>(null);
  const [state, setState] = useState<State>(() => empty(key));
  const visible = state.key === key ? state : empty(key);
  const publish = useCallback((expected: string, patch: Partial<State>) => {
    if (mounted.current && latest.current.key === expected) setState((current) => ({ ...(current.key === expected ? current : empty(expected)), ...patch }));
  }, []);
  const reload = useCallback(async (): Promise<boolean> => {
    const current = latest.current; if (!current.scope || !current.key || mutation.current) return false;
    reading.current?.abort(); const controller = new AbortController(); reading.current = controller;
    publish(current.key, { loading: true, error: null });
    try {
      const result = await current.repository.list(current.scope, controller.signal);
      if (controller.signal.aborted || reading.current !== controller || latest.current.key !== current.key || latest.current.repository !== current.repository) return false;
      publish(current.key, { loading: false, entries: result.entries, cleanupPending: result.cleanupPending,
        notice: result.expiredCount ? t(`30일이 지난 이미지 ${result.expiredCount}개가 만료됐어요.`, `${result.expiredCount} images expired after 30 days.`) : null }); return true;
    } catch (cause) { if (!controller.signal.aborted) publish(current.key, { loading: false, error: causeMessage(cause) }); return false; }
    finally { if (reading.current === controller) reading.current = null; }
  }, [publish]);
  useEffect(() => {
    mounted.current = true; setState(empty(key)); void reload();
    return () => { mounted.current = false; reading.current?.abort(); reading.current = null; mutation.current?.abort(); mutation.current = null; };
  }, [key, repository, reload]);
  useEffect(() => { if (readOnly) { mutation.current?.abort(); mutation.current = null; if (key) publish(key, { busy: false }); } }, [readOnly, key, publish]);

  const archiveBeforeChange = useCallback(async (before: PlotrDocumentState, next: PlotrDocumentState, guard: () => boolean = () => true): Promise<boolean> => {
    const current = latest.current;
    const fingerprint = storyDocumentContentKey(before);
    const valid = () => mounted.current && current.scope !== null && current.key !== null && latest.current.key === current.key && latest.current.repository === current.repository && !latest.current.readOnly && guard()
      && latest.current.readCurrent().projectId === current.scope.projectId && storyDocumentContentKey(latest.current.readCurrent()) === fingerprint;
    if (!valid()) return false;
    // 이미지가 사라지지 않는 편집은 이 비동기 경로를 거치지 않고 동기 commit을 유지한다.
    if (!storyImageChangesBeforeDiscard(before, next).length) return true;
    if (mutation.current) { if (current.key) publish(current.key, { error: t("다른 원본을 보관하고 있어요. 끝난 뒤 다시 시도해 주세요.", "Another original is being archived. Retry after it finishes.") }); return false; }
    if (!current.scope || !current.key) return false;
    reading.current?.abort(); reading.current = null;
    const controller = new AbortController(); mutation.current = controller;
    publish(current.key, { busy: true, loading: false, error: null, preview: null, notice: null });
    try {
      const result = await current.repository.archiveBeforeChange(current.scope, before, next, controller.signal);
      if (controller.signal.aborted || mutation.current !== controller || !valid()) {
        if (!controller.signal.aborted && latest.current.key === current.key) publish(current.key, { error: t("보관 중 원고가 바뀌어 교체하지 않았어요. 최신 원고에서 다시 시도해 주세요.", "The document changed while archiving. It was not replaced. Retry with the current document.") });
        return false;
      }
      publish(current.key, { entries: result.entries, cleanupPending: result.cleanupPending }); return true;
    } catch (cause) { if (!controller.signal.aborted) publish(current.key, { error: causeMessage(cause) }); return false; }
    finally { if (mutation.current === controller) { mutation.current = null; publish(current.key, { busy: false }); } }
  }, [publish]);

  const recover = useCallback(async (id: string, apply: boolean): Promise<boolean> => {
    const current = latest.current; if (!current.scope || !current.key || current.readOnly || mutation.current) return false;
    const before = current.readCurrent(); if (before.projectId !== current.scope.projectId) return false;
    const fingerprint = storyDocumentContentKey(before); const controller = new AbortController(); mutation.current = controller;
    reading.current?.abort(); reading.current = null;
    publish(current.key, { busy: true, loading: false, error: null, notice: null, preview: null });
    const valid = () => mounted.current && !controller.signal.aborted && mutation.current === controller && latest.current.key === current.key && latest.current.repository === current.repository && !latest.current.readOnly
      && storyDocumentContentKey(latest.current.readCurrent()) === fingerprint;
    try {
      const restored = await current.repository.recover(current.scope, id, controller.signal);
      if (!valid()) return false;
      if (!apply) { publish(current.key, { preview: restored }); return true; }
      const next = restoreStoryImageAsCopy(before, restored);
      if (!valid()) return false;
      let applied = false;
      const accepted = latest.current.commit((document) => {
        if (!valid() || storyDocumentContentKey(document) !== fingerprint) return document;
        applied = true; return next;
      });
      if (!accepted || !applied) throw new Error(t("현재 편집 권한이나 원고가 바뀌어 복원하지 않았어요.", "The current permission or document changed. The image was not restored."));
      publish(current.key, { notice: t("현재 원고를 유지하고 새 항목으로 복원했어요. 보관 기록은 만료일까지 남아요.", "Restored as a new item while preserving the current document. The archive remains until its expiry.") }); return true;
    } catch (cause) { if (!controller.signal.aborted) publish(current.key, { error: causeMessage(cause) }); return false; }
    finally { if (mutation.current === controller) { mutation.current = null; publish(current.key, { busy: false }); } }
  }, [publish]);
  return { ...visible, enabled: key !== null, archiveBeforeChange, reload,
    previewImage: (id: string) => recover(id, false), restore: (id: string) => recover(id, true),
    closePreview: () => { if (key) publish(key, { preview: null }); } };
}
export type StoryImageTrashControlsState = ReturnType<typeof useStoryImageTrash>;
