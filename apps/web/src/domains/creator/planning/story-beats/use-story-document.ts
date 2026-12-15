import { useCallback, useEffect, useRef, useState } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import { loadPlotrDocument, loadPlotrDocumentSync, savePlotrDocument, storyDocumentIsUnsaved, STUDIO_PLOTR_UPDATED_EVENT } from "./story-beat-device-store";
import { storyDocumentContentKey, validateStoryDocument } from "./story-document-validation";

export type StorySaveState = "loading" | "saved" | "saving" | "unsaved" | "load-error";

export function useStoryDocument(projectId: string) {
  const [document, setDocument] = useState(() => loadPlotrDocumentSync(projectId));
  const [saveState, setSaveState] = useState<StorySaveState>("loading");
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(document);
  const scope = useRef(0);
  const version = useRef(0);
  const dirty = useRef(false);
  const ready = useRef(false);
  const [reloadIndex, setReloadIndex] = useState(0);
  useEffect(() => {
    const generation = ++scope.current;
    ready.current = false;
    dirty.current = false;
    setSaveState("loading");
    setError(null);
    const fallback = loadPlotrDocumentSync(projectId);
    latest.current = fallback;
    setDocument(fallback);
    void loadPlotrDocument(projectId).then((loaded) => {
      if (scope.current !== generation) return;
      latest.current = loaded;
      setDocument(loaded);
      ready.current = true;
      dirty.current = storyDocumentIsUnsaved(projectId);
      setSaveState(dirty.current ? "unsaved" : "saved");
      if (dirty.current) setError("세션의 최신 편집을 복구했어요. 기기 저장을 재시도해 주세요.");
    }).catch((cause: unknown) => {
      if (scope.current !== generation) return;
      setSaveState("load-error");
      setError(cause instanceof Error ? cause.message : "콘티를 읽지 못했어요.");
    });
    const onExternal = (event: Event) => {
      if (!ready.current || dirty.current || !(event instanceof CustomEvent)) return;
      try {
        const incoming = validateStoryDocument(event.detail, projectId);
        if (storyDocumentContentKey(incoming) === storyDocumentContentKey(latest.current)) return;
        if (Date.parse(incoming.updatedAtIso) < Date.parse(latest.current.updatedAtIso)) return;
        latest.current = incoming;
        setDocument(incoming);
      } catch {
        // 다른 프로젝트 또는 손상된 외부 이벤트는 현재 문서를 바꾸지 않는다.
      }
    };
    window.addEventListener(STUDIO_PLOTR_UPDATED_EVENT, onExternal);
    return () => { scope.current += 1; ready.current = false; window.removeEventListener(STUDIO_PLOTR_UPDATED_EVENT, onExternal); };
  }, [projectId, reloadIndex]);

  const persist = useCallback(async (next: PlotrDocumentState, revision: number, generation: number) => {
    setSaveState("saving");
    setError(null);
    try {
      const result = await savePlotrDocument(next);
      if (scope.current !== generation || version.current !== revision) return;
      dirty.current = !result.savedToDevice;
      setSaveState(result.savedToDevice ? "saved" : "unsaved");
      if (!result.savedToDevice) setError("기기에 저장하지 못했어요. 현재 편집을 유지하고 있어요. 저장을 재시도하거나 JSON 백업을 내려받으세요.");
    } catch (cause) {
      if (scope.current !== generation || version.current !== revision) return;
      dirty.current = true;
      setSaveState("unsaved");
      setError(cause instanceof Error ? cause.message : "저장하지 못했어요.");
    }
  }, []);
  const commit = useCallback((updater: (current: PlotrDocumentState) => PlotrDocumentState) => {
    if (!ready.current || latest.current.projectId !== (projectId.trim() || "default")) return false;
    const next = validateStoryDocument(updater(latest.current), projectId);
    latest.current = next;
    dirty.current = true;
    setDocument(next);
    void persist(next, ++version.current, scope.current);
    return true;
  }, [persist, projectId]);
  const retrySave = useCallback(() => {
    if (ready.current) void persist(latest.current, version.current, scope.current);
  }, [persist]);
  const read = useCallback(() => latest.current, []);
  useEffect(() => {
    if (saveState !== "saving" && saveState !== "unsaved") return;
    const preventLoss = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", preventLoss);
    return () => window.removeEventListener("beforeunload", preventLoss);
  }, [saveState]);
  return { document, commit, read, saveState, error, retrySave, reload: () => setReloadIndex((value) => value + 1), readOnly: saveState === "loading" || saveState === "load-error" };
}
