import { useEffect } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import type { StoryDirection } from "./story-continuation";
import type { SequenceEntry } from "./story-episode-sequence";
import type { readPlannedScripts } from "./studio-episode-continuation";

type PlanChoice = ReturnType<typeof readPlannedScripts>[number];

export function sequenceScope(projectId: string, sourceId: string, season: boolean) {
  return JSON.stringify([getAuthUserId(), getAuthSessionRevision(), projectId, season, sourceId]);
}

export function interruptedSequence(scope: string) {
  return interrupted.get(scope) ?? null;
}

export interface EpisodeSequenceReview {
  /** 편수를 더 늘릴 때 쓸 숫자만 보존한다. 참고 원고와 분석 기록은 담지 않는다. */
  readonly repeat?: readonly number[];
  readonly rows: readonly SequenceEntry[];
  readonly snapshot: string;
  readonly originals: readonly PlanChoice[];
  readonly edited: boolean;
  readonly uniquePlans: ReadonlySet<number>;
}

interface InterruptedDraft {
  readonly scope: string;
  readonly inputStart: number;
  readonly quantity: string;
  readonly panels: string;
  readonly direction: StoryDirection;
  readonly lead: string;
  readonly events: string;
  readonly finale: string;
  readonly selected: ReadonlyMap<number, string>;
  readonly review: EpisodeSequenceReview | null;
  readonly index: number;
}

// 작품·기획 화면·기준 회차별로 이 탭 안에서만 보관한다. 저장하거나 직접 버린 초안은 즉시 비운다.
const interrupted = new Map<string, InterruptedDraft>();

function warnBeforeExit(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = "";
}

function forgetDraft(scope?: string) {
  if (scope !== undefined) interrupted.delete(scope);
  else interrupted.clear();
  if (interrupted.size) return;
  listeners.delete(clearSessionDrafts);
  window.removeEventListener("pagehide", onPageHide);
  window.removeEventListener("beforeunload", warnBeforeExit);
}

function clearSessionDrafts() {
  forgetDraft();
}

function onPageHide(event: PageTransitionEvent) {
  if (!event.persisted) forgetDraft();
}

export function useDraftRecovery(draft: InterruptedDraft, dirty: boolean) {
  useEffect(() => {
    if (!dirty) { forgetDraft(draft.scope); return; }
    if (!interrupted.size) {
      listeners.add(clearSessionDrafts);
      window.addEventListener("pagehide", onPageHide);
      window.addEventListener("beforeunload", warnBeforeExit);
    }
    interrupted.set(draft.scope, draft);
  }, [draft, dirty]);
  return () => forgetDraft(draft.scope);
}
