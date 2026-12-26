import { useCallback, useRef, useState } from "react";

import { composeStudioMannequinDuoState } from "../use-studio-mannequin-duo-partner";
import type { StudioMannequinBodyParams } from "../studio-mannequin-model";
import type { StudioMannequinPersistentPartner, StudioMannequinPersistentRigState, StudioMannequinPersistentState, StudioMannequinPose } from "../studio-mannequin-poses";
import { parseStudioMannequinImportedState, type StudioMannequinImportedState } from "./studio-mannequin-imported-state";

type BaseState = Pick<StudioMannequinPersistentState, "params" | "pose" | "rig">;

/** 공개 모델 매핑은 이 hook이, 문서·partner·revision ref 쓰기는 원래 Panel 소유자가 담당한다. */
export function useStudioMannequinStateSnapshots(input: {
  readonly readSnapshot: () => StudioMannequinPersistentState;
  readonly writeSnapshot: (state: StudioMannequinPersistentState) => void;
  readonly readPartner: () => StudioMannequinPersistentPartner | null;
  readonly writePartner: (partner: StudioMannequinPersistentPartner | null) => void;
  readonly markEdited: () => void;
  readonly readRig: () => StudioMannequinPersistentRigState | undefined;
  readonly readHands?: () => StudioMannequinPersistentState["hands"];
  readonly clearPoseHistory?: () => void;
  readonly resetPartnerHistory?: (partner: StudioMannequinPersistentPartner | null) => void;
}) {
  const importedModelsRef = useRef<StudioMannequinImportedState | undefined>(undefined);
  const latest = useRef(input); latest.current = input;
  const [, redraw] = useState(0);
  const composePersistentState = useCallback((base: BaseState, partner: StudioMannequinPersistentPartner | null) => {
    const hands = latest.current.readHands?.();
    const combined = composeStudioMannequinDuoState(hands ? { ...base, hands } : base, partner);
    const imported = importedModelsRef.current;
    if (!imported) return combined;
    const active = { ...(imported.lead ? { lead: imported.lead } : {}), ...(partner && imported.partner ? { partner: imported.partner } : {}) };
    return Object.keys(active).length ? { ...combined, imported: active } : combined;
  }, []);
  const syncStateSnapshot = useCallback((params: StudioMannequinBodyParams, pose: StudioMannequinPose) => {
    latest.current.writeSnapshot(composePersistentState({ params, pose, rig: latest.current.readRig() }, latest.current.readPartner()));
  }, [composePersistentState]);
  const commitDuoPartnerState = useCallback((partner: StudioMannequinPersistentPartner | null, userEdit: boolean) => {
    latest.current.writePartner(partner);
    // 삭제한 인물의 모델을 ref에서도 지워 다음 기본 인물 생성 때 되살리지 않는다.
    if (!partner && importedModelsRef.current?.partner) {
      const lead = importedModelsRef.current.lead;
      importedModelsRef.current = lead ? { lead } : undefined;
      latest.current.clearPoseHistory?.();
    }
    if (userEdit) latest.current.markEdited();
    const state = latest.current.readSnapshot();
    syncStateSnapshot(state.params, state.pose);
  }, [syncStateSnapshot]);
  const setImportedModels = useCallback((value: StudioMannequinImportedState | undefined, userEdit: boolean) => {
    const imported = value ? parseStudioMannequinImportedState(value) : undefined;
    if (value && !imported) throw new Error("Invalid imported mannequin metadata.");
    const partnerChanged = JSON.stringify(importedModelsRef.current?.partner ?? null)
      !== JSON.stringify(imported?.partner ?? null);
    // 모델을 바꾼 뒤에는 이전 관절 경로나 보관함의 다른 모델을 이력에서 다시 연결하지 않는다.
    if (partnerChanged || JSON.stringify(importedModelsRef.current?.lead) !== JSON.stringify(imported?.lead)) {
      latest.current.clearPoseHistory?.();
    }
    importedModelsRef.current = imported ?? undefined;
    if (userEdit) latest.current.markEdited();
    const state = latest.current.readSnapshot();
    syncStateSnapshot(state.params, state.pose);
    // 이전 모델의 체형을 가진 undo snapshot을 새 모델에 적용하지 않는다.
    if (userEdit && partnerChanged) latest.current.resetPartnerHistory?.(latest.current.readPartner());
    redraw(value => value + 1);
  }, [syncStateSnapshot]);
  return { importedModelsRef, composePersistentState, syncStateSnapshot, commitDuoPartnerState, setImportedModels };
}
