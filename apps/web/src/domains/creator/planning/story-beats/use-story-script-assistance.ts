import { useCallback, useEffect, useRef, useState } from "react";
import type { PlotrDocumentState, PlotrScriptHelperConfig } from "./story-beat-types";
import { requestStoryScript, storyScriptInputFingerprint, type StoryScriptCandidate, type StoryScriptOperation } from "./story-script-assistance";

export function useStoryScriptAssistance(document: PlotrDocumentState) {
  const [candidate, setCandidate] = useState<StoryScriptCandidate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(document); current.current = document;
  const active = useRef<AbortController | null>(null);
  const fingerprint = storyScriptInputFingerprint(document);
  useEffect(() => {
    active.current?.abort(); active.current = null;
    setBusy(false); setCandidate(null); setError(null);
    return () => { active.current?.abort(); active.current = null; };
  }, [fingerprint]);
  const run = useCallback(async (operation: StoryScriptOperation, instruction = "", helper?: PlotrScriptHelperConfig) => {
    active.current?.abort();
    const controller = new AbortController(); active.current = controller;
    const input = current.current; const original = storyScriptInputFingerprint(input);
    setBusy(true); setError(null); setCandidate(null);
    try {
      const result = await requestStoryScript(input, operation, instruction, controller.signal, helper);
      if (active.current !== controller || controller.signal.aborted || storyScriptInputFingerprint(current.current) !== original) return;
      setCandidate(result);
    } catch (cause) {
      if (active.current === controller && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : "AI 요청을 완료하지 못했어요.");
    } finally { if (active.current === controller) { active.current = null; setBusy(false); } }
  }, []);
  const cancel = useCallback(() => { active.current?.abort(); active.current = null; setBusy(false); }, []);
  return { candidate, busy, error, run, cancel, discard: () => setCandidate(null), canApply: candidate?.script != null && candidate.inputFingerprint === fingerprint };
}
