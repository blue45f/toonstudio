import { useCallback, useEffect, useRef, useState } from "react";
import type { PlotrDocumentState } from "./plotr-types";
import { readStoryDocumentBackup, saveStoryDocumentBackup } from "./story-document-history";
import { storyDocumentContentKey } from "./story-document-validation";

export function useStoryDocumentReplacement(read: () => PlotrDocumentState, commit: (update: (doc: PlotrDocumentState) => PlotrDocumentState, guard?: () => boolean) => boolean | Promise<boolean>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const replace = useCallback(async (update: (doc: PlotrDocumentState) => PlotrDocumentState, guard: () => boolean = () => true): Promise<boolean> => {
    if (lock.current || !mounted.current || !guard()) return false;
    lock.current = true; setBusy(true); setError(null);
    const previous = read();
    const fingerprint = storyDocumentContentKey(previous);
    try {
      const next = update(previous);
      await saveStoryDocumentBackup(previous);
      if (!mounted.current || !guard()) return false;
      if (storyDocumentContentKey(read()) !== fingerprint) throw new Error("백업 중 원고가 바뀌어 교체하지 않았어요. 최신 원고에서 다시 실행해 주세요.");
      return await commit(() => next, () => mounted.current && guard() && storyDocumentContentKey(read()) === fingerprint);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : "백업하지 못해 원고를 유지했어요.");
      return false;
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }, [commit, read]);
  const restore = useCallback(async () => {
    const previous = read();
    const before = storyDocumentContentKey(previous);
    try {
      const backup = await readStoryDocumentBackup(previous.projectId);
      if (!backup) throw new Error("이전에 보관한 콘티가 없어요.");
      if (!mounted.current || storyDocumentContentKey(read()) !== before) return;
      await replace(() => backup);
    } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : "이전 콘티를 읽지 못했어요."); }
  }, [read, replace]);
  return { replace, restore, busy, error };
}
