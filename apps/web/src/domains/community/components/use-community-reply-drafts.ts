import { useCallback, useSyncExternalStore, type SetStateAction } from "react";

import { getCommunityActorKey, useCommunityActorKey } from "./community-draft-scope";

import { listeners as authListeners } from "@/domains/auth/public/session/auth-session-state";

interface ReplyDraftState {
  readonly drafts: Record<string, string>;
  readonly spoilerDrafts: Record<string, boolean>;
  readonly openComposerFor: string | null;
  readonly open: boolean;
  readonly pending: Record<string, boolean>;
  readonly writeRevision: number;
}

const EMPTY: ReplyDraftState = {
  drafts: {}, spoilerDrafts: {}, openComposerFor: null, open: false, pending: {}, writeRevision: 0,
};
const draftsByThread = new Map<string, ReplyDraftState>();
const listeners = new Set<() => void>();
function notify(): void { listeners.forEach((listener) => listener()); }
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
authListeners.add(() => {
  // 같은 계정이어도 인증 세대가 바뀌면 이전 메모리 초안의 수명을 끝낸다.
  draftsByThread.clear();
  notify();
});

/** 차단 상태 재조회로 대화가 재마운트될 수 있으므로 작성 중인 초안을 별도로 보관한다. */
export function useCommunityReplyDrafts(kind: "post" | "review", threadId: string) {
  const actorKey = useCommunityActorKey();
  const key = JSON.stringify([actorKey, kind, threadId]);
  const getSnapshot = useCallback(() => draftsByThread.get(key) ?? EMPTY, [key]);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const update = useCallback((transform: (current: ReplyDraftState) => ReplyDraftState) => {
    if (getCommunityActorKey() !== actorKey) return;
    const before = draftsByThread.get(key) ?? EMPTY;
    const after = transform(before);
    if (before === after) return;
    draftsByThread.set(key, after);
    notify();
  }, [actorKey, key]);

  function setField<K extends "drafts" | "spoilerDrafts" | "openComposerFor" | "open">(
    field: K, action: SetStateAction<ReplyDraftState[K]>,
  ): void {
    update((current) => ({
      ...current,
      [field]: typeof action === "function" ? action(current[field]) : action,
    }));
  }

  function beginWrite(writeKey: string): boolean {
    let started = false;
    update((current) => {
      if (current.pending[writeKey]) return current;
      started = true;
      return { ...current, pending: { ...current.pending, [writeKey]: true } };
    });
    return started;
  }

  function finishWrite(writeKey: string, saved: boolean): void {
    update((current) => ({ ...current, pending: { ...current.pending, [writeKey]: false },
      writeRevision: current.writeRevision + (saved ? 1 : 0) }));
  }

  function clearSubmitted(writeKey: string, submittedValue: string, spoiler?: boolean): void {
    update((current) => {
      if (current.drafts[writeKey] !== submittedValue
        || (spoiler !== undefined && (current.spoilerDrafts[writeKey] ?? false) !== spoiler)) return current;
      return { ...current, drafts: { ...current.drafts, [writeKey]: "" },
        spoilerDrafts: { ...current.spoilerDrafts, [writeKey]: false } };
    });
  }

  return {
    ...state, actorKey, beginWrite, finishWrite, clearSubmitted,
    setDrafts: (action: SetStateAction<Record<string, string>>) => setField("drafts", action),
    setSpoilerDrafts: (action: SetStateAction<Record<string, boolean>>) => setField("spoilerDrafts", action),
    setOpenComposerFor: (action: SetStateAction<string | null>) => setField("openComposerFor", action),
    setOpen: (action: SetStateAction<boolean>) => setField("open", action),
  };
}
