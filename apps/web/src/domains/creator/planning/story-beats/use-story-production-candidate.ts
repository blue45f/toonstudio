import "./story-production-i18n";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, listeners as authListeners } from "@/domains/auth/public/session/auth-session-state";
import { getUserAiSnapshot, subscribeUserAi } from "@/shared/ai/user-ai-store";
import { translateNow as t } from "@/shared/lib/i18n";
import type { PlotrDocumentState } from "./story-beat-types";
import { useStoryStyleAuth } from "./use-story-style-auth";

export interface StoryProductionControlProps {
  readonly document: PlotrDocumentState;
  readonly readCurrent: () => PlotrDocumentState;
  readonly readOnly?: boolean;
  readonly onUpdateDocument: (update: (previous: PlotrDocumentState) => PlotrDocumentState, notice?: string, guard?: () => boolean) => boolean | void | Promise<boolean | void>;
}

const configurationRevision = () => getUserAiSnapshot().revision;

/** 후보는 입력·인증·연결 세대에 귀속된다. 같은 값으로 돌아와도 이전 후보와 저장 권한은 복원하지 않는다. */
export function useStoryProductionCandidate<T>(inputKey: string, readOnly = false) {
  const { authRevision } = useStoryStyleAuth();
  const aiRevision = useSyncExternalStore(subscribeUserAi, configurationRevision, configurationRevision);
  const live = useRef({ inputKey, readOnly, authRevision, aiRevision, generation: 0, mounted: true });
  if (live.current.inputKey !== inputKey || live.current.readOnly !== readOnly || live.current.authRevision !== authRevision || live.current.aiRevision !== aiRevision) {
    live.current = { inputKey, readOnly, authRevision, aiRevision, generation: live.current.generation + 1, mounted: live.current.mounted };
  }
  const active = useRef<AbortController | null>(null);
  const [stored, setStored] = useState<{ value: T; generation: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const candidate = stored?.generation === live.current.generation ? stored.value : null;
  const invalidate = useCallback(() => {
    live.current.generation += 1;
    active.current?.abort(); active.current = null;
    setStored(null); setBusy(false); setError(null);
  }, []);
  useEffect(() => {
    live.current.mounted = true;
    // 인증 A→B→A가 한 번의 React 렌더로 묶여도 실제 진행 중 요청을 즉시 중단한다.
    authListeners.add(invalidate);
    const unsubscribe = subscribeUserAi(invalidate);
    return () => {
      authListeners.delete(invalidate); unsubscribe();
      live.current.mounted = false; live.current.generation += 1;
      active.current?.abort(); active.current = null;
    };
  }, [invalidate]);
  useEffect(() => { invalidate(); }, [inputKey, readOnly, authRevision, aiRevision, invalidate]);
  const cancel = useCallback(() => { invalidate(); }, [invalidate]);
  const currentOperation = useCallback((controller: AbortController, generation: number, auth: number, ai: number) => (
    active.current === controller && !controller.signal.aborted && live.current.mounted && !live.current.readOnly
    && live.current.generation === generation && getAuthSessionRevision() === auth && configurationRevision() === ai
  ), []);
  const run = useCallback(async (request: (signal: AbortSignal) => Promise<T>) => {
    if (live.current.readOnly || !live.current.mounted) return;
    active.current?.abort();
    live.current.generation += 1;
    const controller = new AbortController(); active.current = controller;
    const { generation, authRevision: auth, aiRevision: ai } = live.current;
    const current = () => currentOperation(controller, generation, auth, ai);
    setBusy(true); setError(null); setStored(null);
    try { if (!current()) return; const value = await request(controller.signal); if (current()) setStored({ value, generation }); }
    catch (cause) { if (current()) setError(cause instanceof Error ? cause.message : t("storyProduction.theRequestCouldNotBeCompleted")); }
    finally { if (active.current === controller) { active.current = null; setBusy(false); } }
  }, [currentOperation]);
  const apply = useCallback(async (commit: (value: T, guard: () => boolean) => boolean | void | Promise<boolean | void>) => {
    if (stored === null || stored.generation !== live.current.generation || live.current.readOnly || !live.current.mounted || active.current) return;
    const controller = new AbortController(); active.current = controller;
    const { generation, authRevision: auth, aiRevision: ai } = live.current;
    const current = () => currentOperation(controller, generation, auth, ai);
    setBusy(true); setError(null);
    try {
      if (!current()) return;
      const applied = await commit(stored.value, current);
      if (!current()) return;
      if (applied === false) throw new Error(t("storyProduction.theManuscriptChangedOrCouldNotBeSavedSo"));
      live.current.generation += 1; setStored(null);
    } catch (cause) { if (current()) setError(cause instanceof Error ? cause.message : t("storyProduction.theCandidateCouldNotBeApplied")); }
    finally { if (active.current === controller) { active.current = null; setBusy(false); } }
  }, [stored, currentOperation]);
  return { candidate, busy, error, run, apply, cancel, discard: cancel };
}
