import { useCallback, useEffect, useRef, useState } from "react";

import type { StudioMannequinBodyParams, StudioMannequinSpec } from "../studio-mannequin-model";
import type { StudioMannequinPersistentState } from "../studio-mannequin-poses";
import type { StudioMannequinImportedCandidate } from "./studio-mannequin-imported-candidate";
import { restoreStudioMannequinImportedModel } from "./studio-mannequin-imported-loader-lazy";
import type { StudioMannequinImportedSceneApi } from "./studio-mannequin-imported-scene";
import type { StudioMannequinImportedState } from "./studio-mannequin-imported-state";

interface Operation { readonly abort: AbortController; readonly candidates: Set<StudioMannequinImportedCandidate> }

interface SceneReconnect {
  readonly readSnapshot: () => StudioMannequinPersistentState;
  readonly onAttached: () => void;
  readonly onFailure: () => void;
}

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
    operation?.abort.abort();
    for (const candidate of operation?.candidates ?? []) candidate.dispose();
    operation?.candidates.clear();
    if (mounted.current) setRestoring(false);
  }, []);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; cancelRestore(); }; }, [cancelRestore]);
  useEffect(() => {
    const context = latest.current.getContextKey();
    if (!latest.current.active || (previousContext.current !== null && previousContext.current !== context)) cancelRestore();
    previousContext.current = context;
  });
  const restore = useCallback((
    loaded: StudioMannequinPersistentState,
    userEdit = false,
    beforeCommit?: () => void,
    reconnect?: SceneReconnect,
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
      const ownsScene = () => mounted.current && operationRef.current === operation && !operation.abort.signal.aborted
        && latest.current.active && latest.current.getContextKey() === scope && latest.current.getScene()?.importedModels === api;
      const assertCurrent = () => {
        if (!ownsScene() || (!reconnect && latest.current.getRevision() !== revision)) {
          throw new DOMException("Pose restore is no longer current.", "AbortError");
        }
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
        // 원고를 열 때와 달리, 재연결은 자산을 기다리는 동안에도 달라질 수 있는 현재 포즈를 사용한다.
        const target = reconnect?.readSnapshot() ?? loaded;
        if (reconnect && JSON.stringify(target.imported) !== JSON.stringify(loaded.imported)) return latest.current.getRevision();
        const lead = { spec: start.createSpec(target.params), pose: target.pose, candidate: candidates.lead, joints: target.imported?.lead?.joints };
        const partner = target.partner ? { spec: start.createSpec(target.partner.params), pose: target.partner.pose,
          offset: target.partner.offset, yawRad: target.partner.yawRad, candidate: candidates.partner, joints: target.imported?.partner?.joints } : null;
        api.restore({ lead, partner }, beforeCommit);
        if (reconnect) {
          // 문서를 다시 열면 손가락 고정과 상대 인형의 이력까지 초기화된다. 새 씬에만 연결한다.
          reconnect.onAttached();
        } else {
          start.setModels(api.getState(), false);
          start.applyBase(loaded, userEdit);
        }
        return latest.current.getRevision();
      } catch (cause) {
        if (!reconnect) throw cause;
        if (ownsScene()) reconnect.onFailure();
        return latest.current.getRevision();
      } finally {
        for (const candidate of operation.candidates) candidate.dispose();
        if (operationRef.current === operation) { operationRef.current = null; if (mounted.current) setRestoring(false); }
      }
    })();
  }, [cancelRestore]);
  const hydrateLoadedMannequinState = useCallback((
    loaded: StudioMannequinPersistentState, userEdit = false, beforeCommit?: () => void,
  ) => restore(loaded, userEdit, beforeCommit), [restore]);
  const reconnectSceneModels = useCallback((reconnect: SceneReconnect) => {
    const snapshot = reconnect.readSnapshot();
    if (snapshot.imported) return restore(snapshot, false, undefined, reconnect);
  }, [restore]);
  return { hydrateLoadedMannequinState, reconnectSceneModels, restoring, cancelRestore };
}
