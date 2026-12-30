import { useEffect, useImperativeHandle, useReducer, useRef, type Ref } from "react";

import type { Studio3dQuickPoseHandle, StudioMannequinPoserPanelProps, StudioUserPosePresetApplyResult } from "./poser/studio-mannequin-poser-contracts";
import { clampStudioMannequinBodyParams, type StudioMannequinBodyParams } from "./studio-mannequin-model";
import { canonicalizeStudioMannequinHands, normalizeStudioMannequinPose, type StudioMannequinPersistentState, type StudioMannequinPose } from "./studio-mannequin-poses";
import type { StudioPoseHistory, StudioMannequinPoseSemanticMeta } from "./studio-pose-history";
import type { StudioMannequinJointLockMap } from "./studio-mannequin-kinematics";
import type { StudioMannequinSceneHandle } from "./studio-mannequin-scene";

type Cell<T> = { current: T };

interface StoryboardFigure {
  readonly stateRef: Cell<StudioMannequinPersistentState>;
  readonly presetEdit?: {
    readonly jointLocksRef: Cell<StudioMannequinJointLockMap>;
    readonly commitParams: (params: StudioMannequinBodyParams) => void;
    readonly commitPoseWithHistory: (pose: StudioMannequinPose, meta: StudioMannequinPoseSemanticMeta, edit: { preservePlacement: true }) => StudioMannequinPose;
  };
  readonly loadedDocument: Cell<number>;
  readonly hydrationGenerationRef: Cell<number>;
  readonly stateRevisionRef: Cell<number>;
  readonly poseHistoryRef: Cell<StudioPoseHistory>;
  readonly morphBaseParamsRef: Cell<StudioMannequinBodyParams | null>;
  readonly poseSourceRef: Cell<"panel" | "scene" | "gaze">;
  readonly lastPosePresetId: string | null;
  readonly scapulohumeralRhythm: boolean;
  readonly capturePartnerUndo: () => () => void;
  readonly setPoseHistorySnapshot: (history: StudioPoseHistory) => void;
  readonly setLastPosePresetId: (preset: string | null) => void;
  readonly hydrate: (state: StudioMannequinPersistentState, userEdit: false, restorePartner: () => void) => void;
}

function captureFigure(figure: StoryboardFigure) {
  const { stateRef, loadedDocument, hydrationGenerationRef, poseHistoryRef, morphBaseParamsRef } = figure;
  const state = stateRef.current;
  const history = poseHistoryRef.current;
  const base = morphBaseParamsRef.current;
  const version = loadedDocument.current;
  const generation = hydrationGenerationRef.current;
  const restorePartner = figure.capturePartnerUndo();
  return () => {
    const current = stateRef.current;
    if (loadedDocument.current !== version || hydrationGenerationRef.current !== generation
      || state.imported?.partner !== current.imported?.partner || Boolean(state.partner) !== Boolean(current.partner)) return false;
    // 접촉점 재계산과 손가락 잠금 초기화는 문서 가져오기용이다. 같은 씬의 스냅샷은 원래 좌표를 그대로 쓴다.
    figure.poseSourceRef.current = "panel";
    figure.hydrate(state, false, restorePartner);
    morphBaseParamsRef.current = base;
    poseHistoryRef.current = history;
    figure.setPoseHistorySnapshot(history);
    figure.setLastPosePresetId(figure.lastPosePresetId);
    figure.stateRevisionRef.current += 1;
    return true;
  };
}

/** Use the live edit and persistence path; never substitute a model or bypass joint locks. */
export async function applyUserPosePreset(
  figure: Pick<StoryboardFigure, "presetEdit" | "morphBaseParamsRef" | "setLastPosePresetId">,
  body: StudioMannequinBodyParams,
  savedPose: StudioMannequinPose,
  applyAppearance: () => void,
  persist: () => Promise<boolean>,
  hands?: StudioMannequinPersistentState["hands"],
): Promise<StudioUserPosePresetApplyResult> {
  const edit = figure.presetEdit;
  if (!edit || Object.values(edit.jointLocksRef.current).some(Boolean)) return "blocked";
  const next = clampStudioMannequinBodyParams(body);
  figure.morphBaseParamsRef.current = next;
  edit.commitParams(next);
  figure.setLastPosePresetId(null);
  // Appearance may apply a hand-grip pose edit. Finish with the saved joints, before awaiting storage.
  // A later storage result must never replay these operations over a newer local edit.
  applyAppearance();
  edit.commitPoseWithHistory(normalizeStudioMannequinPose(savedPose), hands ? { hands } : {}, { preservePlacement: true });
  try { return await persist() ? "applied" : "applied-persistence-unconfirmed"; }
  catch { return "applied-persistence-unconfirmed"; }
}

interface MannequinPageActions {
  readonly handle?: Ref<Studio3dQuickPoseHandle>;
  readonly controls: Omit<Studio3dQuickPoseHandle, "captureStoryboardUndo" | "readStageFigures" | "readUserPosePreset" | "applyUserPosePreset">;
  readonly scene: StudioMannequinSceneHandle | null;
  readonly solver: StudioMannequinPoserPanelProps["externalSolverRequest"];
  readonly autoBalance: () => void;
  readonly setRhythm: (active: boolean) => void;
  readonly applyPosePreset: (id: string) => void;
  readonly canEdit: () => boolean;
  readonly figure: StoryboardFigure;
  readonly persist: () => Promise<boolean>;
}

/** 패널이 생성한 복원 동작만 외부로 보낸다. 외부에서 임의의 문서를 넣거나 다른 씬에 적용할 수 없다. */
export function useStudioMannequinPageActions(input: MannequinPageActions) {
  const { handle, controls, scene, solver, autoBalance, setRhythm, applyPosePreset } = input;
  const latest = useRef(input);
  latest.current = input;

  // 체형·포즈를 반영하는 씬 효과가 자동 구도를 다시 잡으므로 마지막에 원래의 이동과 확대를 복원한다.
  const pending = useRef<{ scene: StudioMannequinSceneHandle; restore: () => void } | null>(null);
  const [revision, queueCamera] = useReducer((value: number) => value + 1, 0);
  useEffect(() => {
    const frame = pending.current;
    pending.current = null;
    if (frame && frame.scene === scene) frame.restore();
  }, [revision, scene]);

  useImperativeHandle(handle, () => ({
    ...controls,
    readUserPosePreset: () => {
      const state = input.figure.stateRef.current;
      if (!scene || !input.canEdit() || state.imported || state.partner) return null;
      return {
        params: { ...state.params }, pose: normalizeStudioMannequinPose(state.pose),
        hands: canonicalizeStudioMannequinHands(state.hands ?? { fingerPose: {} }),
        expressionId: state.rig?.expression ?? "calm",
      };
    },
    applyUserPosePreset: async (params, pose, applyAppearance, hands) => {
      const state = input.figure.stateRef.current;
      if (!scene || !input.canEdit() || state.imported || state.partner) return "blocked";
      return applyUserPosePreset(input.figure, params, pose, applyAppearance, input.persist, hands);
    },
    readStageFigures: () => {
      const { figure } = input;
      if (figure.stateRef.current.imported) return null;
      if (!scene || !input.canEdit()) return undefined;
      const generation = figure.hydrationGenerationRef.current;
      const revision = figure.stateRevisionRef.current;
      const document = figure.loadedDocument.current;
      const source = scene.readStageFigures?.();
      if (!source) return null;
      // GLB 모듈과 바이너리를 준비하는 사이에 다른 인형이나 복구된 장면을 보내지 않는다.
      return { ...source, isCurrent: () => latest.current.scene === scene && latest.current.canEdit()
        && figure.hydrationGenerationRef.current === generation && figure.stateRevisionRef.current === revision
        && figure.loadedDocument.current === document && !figure.stateRef.current.imported };
    },
    captureStoryboardUndo: () => {
      if (!scene || !input.canEdit()) return null;
      const camera = scene.captureStoryboardCamera?.();
      if (!camera) return null;
      const restoreFigure = captureFigure(input.figure);
      let used = false;
      let restoring = false;
      return async () => {
        const current = latest.current;
        if (used || restoring || current.scene !== scene || !current.canEdit() || !restoreFigure()) return false;
        restoring = true;
        try {
          current.setRhythm(input.figure.scapulohumeralRhythm);
          pending.current = { scene, restore: camera };
          queueCamera();
          used = await current.persist();
          return used;
        } finally {
          restoring = false;
        }
      };
    },
  }));

  // 같은 명령의 선택 표시를 복원할 때는 균형이나 손 쥐기를 두 번 실행하지 않는다.
  const lastSolverRequest = useRef(0);
  useEffect(() => {
    if (!solver || solver.nonce <= lastSolverRequest.current) return;
    lastSolverRequest.current = solver.nonce;
    if (solver.solverId === "com-gravity-balance") autoBalance();
    else if (solver.solverId === "clavicle-auto-twist") setRhythm(true);
    else if (solver.solverId === "hand-grip-preset") applyPosePreset("hand-fist");
  }, [applyPosePreset, solver, autoBalance, setRhythm]);
}
