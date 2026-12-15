import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import { readStoryDocumentBackup, saveStoryDocumentBackup } from "./story-document-history";
import { storyDocumentContentKey, validateStoryDocument } from "./story-document-validation";

export function useStoryDocumentReplacement(
  read: () => PlotrDocumentState,
  commit: (update: (doc: PlotrDocumentState) => PlotrDocumentState, guard?: () => boolean) => boolean | Promise<boolean>,
  scopeId = read().projectId,
) {
  const projectId = scopeId.trim() || "default";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scope = useRef<{ projectId: string; locked: boolean } | null>(null);
  useLayoutEffect(() => {
    scope.current = { projectId, locked: false };
    setBusy(false);
    setError(null);
    return () => { scope.current = null; };
  }, [projectId]);

  const replace = useCallback(async (update: (doc: PlotrDocumentState) => PlotrDocumentState, guard: () => boolean = () => true): Promise<boolean> => {
    const session = scope.current;
    if (!session || session.projectId !== projectId || session.locked || !guard()) return false;
    const active = () => scope.current === session && guard();
    session.locked = true;
    setBusy(true);
    setError(null);
    try {
      const previous = read();
      if (previous.projectId !== projectId) return false;
      const fingerprint = storyDocumentContentKey(previous);
      const next = validateStoryDocument(update(previous), projectId);
      if (storyDocumentContentKey(next) === fingerprint) return false;
      await saveStoryDocumentBackup(previous);
      if (!active()) return false;
      if (storyDocumentContentKey(read()) !== fingerprint) throw new Error("백업 중 원고가 바뀌어 교체하지 않았어요. 최신 원고에서 다시 실행해 주세요.");
      return await commit(() => next, () => active() && storyDocumentContentKey(read()) === fingerprint);
    } catch (cause) {
      if (scope.current === session) setError(cause instanceof Error ? cause.message : "백업하지 못해 원고를 유지했어요.");
      return false;
    } finally {
      session.locked = false;
      if (scope.current === session) setBusy(false);
    }
  }, [commit, projectId, read]);

  const restore = useCallback(async () => {
    const session = scope.current;
    if (!session || session.projectId !== projectId || session.locked) return;
    const previous = read();
    if (previous.projectId !== projectId) return;
    const before = storyDocumentContentKey(previous);
    try {
      const backup = await readStoryDocumentBackup(projectId);
      if (scope.current !== session || storyDocumentContentKey(read()) !== before) return;
      if (!backup) throw new Error("이전에 보관한 콘티가 없어요.");
      await replace(() => backup);
    } catch (cause) {
      if (scope.current === session) setError(cause instanceof Error ? cause.message : "이전 콘티를 읽지 못했어요.");
    }
  }, [projectId, read, replace]);
  return { replace, restore, busy, error };
}
