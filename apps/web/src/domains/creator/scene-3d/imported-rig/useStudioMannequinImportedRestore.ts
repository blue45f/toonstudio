import { useCallback, useEffect, useRef, useState } from "react";

import type { StudioMannequinBodyParams, StudioMannequinSpec } from "../studio-mannequin-model";
import type { StudioMannequinPersistentState } from "../studio-mannequin-poses";
import type { StudioMannequinImportedCandidate } from "./studio-mannequin-imported-candidate";
import { restoreStudioMannequinImportedModel } from "./studio-mannequin-imported-loader-lazy";
import type { StudioMannequinImportedSceneApi } from "./studio-mannequin-imported-scene";
import type { StudioMannequinImportedState } from "./studio-mannequin-imported-state";

interface Operation { readonly abort: AbortController; readonly candidates: Set<StudioMannequinImportedCandidate> }

/** 모든 저장 모델을 검증한 뒤 pose/metadata/장면을 함께 바꾸고 늦은 결과는 해제한다. */
export function useStudioMannequinImportedRestore(input: {
  readonly active: boolean;
  readonly getContextKey: () => string;
  readonly getScene: () => { readonly importedModels?: StudioMannequinImportedSceneApi } | null;
  readonly getRevision: () => number;
  readonly createSpec: (params: StudioMannequinBodyParams) => StudioMannequinSpec;
  readonly applyBase: (loaded: StudioMannequinPersistentState, userEdit: boolean) => void;
  readonly setModels: (state: StudioMannequinImportedState | undefined, userEdit: boolean) => void;
}) {
  const latest = useRef(input); latest.current = input;
  const operationRef = useRef<Operation | null>(null), mounted = useRef(false);
  const previousContext = useRef<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const cancelRestore = useCallback(() => {
    const operation = operationRef.current; operationRef.current = null;
    operation?.abort.abort(); for (const candidate of operation?.candidates ?? []) candidate.dispose();
    if (mounted.current) setRestoring(false);
  }, []);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; cancelRestore(); }; }, [cancelRestore]);
  useEffect(() => {
    const context = latest.current.getContextKey();
    if (!latest.current.active || (previousContext.current !== null && previousContext.current !== context)) cancelRestore();
    previousContext.current = context;
  });
  const hydrateLoadedMannequinState = useCallback((
    loaded: StudioMannequinPersistentState,
    userEdit = false,
    beforeCommit?: () => void,
  ): number | Promise<number> => {
    cancelRestore();
    const start = latest.current, api = start.getScene()?.importedModels, revision = start.getRevision(), scope = start.getContextKey();
    if (!start.active || !mounted.current) throw new DOMException("Pose restore was cancelled.", "AbortError");
    if (!loaded.imported && !api?.getState()) {
      beforeCommit?.(); start.setModels(undefined, false); start.applyBase(loaded, userEdit); return latest.current.getRevision();
    }
    if (!api) throw new Error("The 3D model renderer is unavailable for this saved pose.");
    // 기존 인형의 복원은 위에서 동기 완료하여 같은 turn의 최종 저장 순서를 보존한다.
    return (async () => {
      const operation: Operation = { abort: new AbortController(), candidates: new Set() };
      operationRef.current = operation; setRestoring(true);
      const assertCurrent = () => {
        if (!mounted.current || operationRef.current !== operation || operation.abort.signal.aborted || !latest.current.active
          || latest.current.getContextKey() !== scope || latest.current.getScene()?.importedModels !== api
          || latest.current.getRevision() !== revision) throw new DOMException("Pose restore is no longer current.", "AbortError");
      };
      const candidates: Partial<Record<"lead" | "partner", StudioMannequinImportedCandidate>> = {};
      try {
        for (const id of ["lead", "partner"] as const) {
          const descriptor = loaded.imported?.[id]; if (!descriptor) continue;
          assertCurrent();
          const other = id === "lead" ? "partner" : "lead";
          const candidate = await restoreStudioMannequinImportedModel(descriptor, { ...api.loadContext(), signal: operation.abort.signal,
            cumulativeUsedBytes: loaded.imported?.[other]?.model.byteSize ?? 0 });
          operation.candidates.add(candidate); candidates[id] = candidate; assertCurrent();
        }
        assertCurrent();
        const lead = { spec: start.createSpec(loaded.params), pose: loaded.pose, candidate: candidates.lead, joints: loaded.imported?.lead?.joints };
        const partner = loaded.partner ? { spec: start.createSpec(loaded.partner.params), pose: loaded.partner.pose,
          offset: loaded.partner.offset, yawRad: loaded.partner.yawRad, candidate: candidates.partner, joints: loaded.imported?.partner?.joints } : null;
        // beforeCommit은 파일 가져오기의 history를 검증 완료 이후에만 기록하는 동기 콜백이다.
        api.restore({ lead, partner }, beforeCommit);
        start.setModels(api.getState(), false); start.applyBase(loaded, userEdit);
        return latest.current.getRevision();
      } finally {
        for (const candidate of operation.candidates) candidate.dispose();
        if (operationRef.current === operation) { operationRef.current = null; if (mounted.current) setRestoring(false); }
      }
    })();
  }, [cancelRestore]);
  return { hydrateLoadedMannequinState, restoring, cancelRestore };
}
