import { useCallback, useEffect, useRef, type ChangeEvent } from "react";

import type { StudioMannequinBodyParams } from "../studio-mannequin-model";
import type { StudioMannequinPersistentState } from "../studio-mannequin-poses";
import type { StudioMannequinSceneHandle } from "../studio-mannequin-scene";
import { exportStudioMannequinStateToJSON } from "../studio-mannequin-poses";
import { importStudioMannequinStateWithDiagnostics } from "../studio-mannequin-semantic-persistence";
import { downloadTextBlob } from "../studio-mannequin-poser-io";

interface JsonFilesContext {
  readonly active: boolean;
  readonly getScene: () => StudioMannequinSceneHandle | null;
  readonly getRevision: () => number;
  readonly contextKey: string;
  readonly imported: StudioMannequinPersistentState["imported"];
  readonly readSnapshot: () => StudioMannequinPersistentState;
  readonly getFallbackParams: () => StudioMannequinBodyParams;
  readonly hydrate: (state: StudioMannequinPersistentState, userEdit: boolean, beforeCommit?: () => void) => number | Promise<number>;
  readonly recordHistory: () => void;
  readonly setError: (message: string | null) => void;
  readonly setCaptureNotice: (message: string | null) => void;
  readonly failureMessage: string;
}

/** JSON 파일 작업은 현재 문서·revision을 확인하고, 기존 ref의 쓰기는 소유 Panel callback에 맡긴다. */
export function useStudioMannequinJsonFiles(input: JsonFilesContext) {
  const latest = useRef(input); latest.current = input;
  const generationContextKey = input.contextKey + ":" + JSON.stringify(input.imported ?? null);
  const generationContextKeyRef = useRef(generationContextKey);
  generationContextKeyRef.current = generationContextKey;
  const requestedGenerationContextKeyRef = useRef(input.contextKey);
  requestedGenerationContextKeyRef.current = input.contextKey;
  const epochRef = useRef(0);
  useEffect(() => () => { epochRef.current += 1; }, [input.active]);
  const handleImportJson = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const current = latest.current, file = event.target.files?.[0];
    if (!file || !current.active) return;
    const epoch = ++epochRef.current, revision = current.getRevision();
    const scene = current.getScene(), scope = generationContextKeyRef.current, baseScope = current.contextKey;
    const currentScope = () => epochRef.current === epoch && latest.current.active
      && latest.current.getScene() === scene && generationContextKeyRef.current === scope;
    const reader = new FileReader();
    reader.onload = event => {
      if (!currentScope() || latest.current.getRevision() !== revision) return;
      void (async () => {
        const result = importStudioMannequinStateWithDiagnostics(event.target?.result, { fallbackParams: latest.current.getFallbackParams() });
        if (!result.ok) { latest.current.setError(result.messageKo); return; }
        const restoredRevision = await latest.current.hydrate(result.state, true, () => {
          if (!currentScope() || latest.current.contextKey !== baseScope || latest.current.getRevision() !== revision) {
            throw new DOMException("The selected pose file is no longer current.", "AbortError");
          }
          latest.current.recordHistory();
        });
        // commit 후 모델 metadata가 달라져도 같은 요청의 현재 상태 알림은 유지한다.
        if (epochRef.current !== epoch || !latest.current.active || latest.current.getScene() !== scene
          || latest.current.contextKey !== baseScope || latest.current.getRevision() !== restoredRevision) return;
        latest.current.setError(null);
        if (result.warnings.length) latest.current.setCaptureNotice(result.warnings.join(" "));
      })().catch(cause => {
        if (currentScope() && latest.current.getRevision() === revision && !(cause instanceof DOMException && cause.name === "AbortError")) {
          latest.current.setError(latest.current.failureMessage);
        }
      });
    };
    reader.readAsText(file);
    event.target.value = "";
  }, []);
  const handleExportJson = useCallback(() => {
    const json = exportStudioMannequinStateToJSON(latest.current.readSnapshot());
    downloadTextBlob(json, `toonstudio-mannequin-${Date.now()}.mannequin`, "application/json");
  }, []);
  return { handleImportJson, handleExportJson, generationContextKey, generationContextKeyRef, requestedGenerationContextKeyRef };
}


