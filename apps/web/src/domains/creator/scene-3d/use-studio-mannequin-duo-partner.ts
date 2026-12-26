/**
 * Studio 3D 데생 인형 — 2인 구도 상대 인형 상태 훅(B-02).
 *
 * 2인 프리셋을 적용하면 상대 인형이 계산된 거리·시선·접지로 실제 씬에 그려진다. 예전에는
 * 배치 계산 결과를 문구로만 보여 줘서 캡처에 상대가 없었다. 이 훅이 상대 인형의 단일 진실
 * 공급원이다.
 * - 상대(체형·포즈·배치)는 저장 정본(StudioMannequinPersistentPartner)으로 들고, 바뀔 때마다
 *   같은 틱에 onPartnerCommitted 로 알려 패널이 영속 스냅샷·개정 번호를 맞추게 한다 — 닫기
 *   저장·JSON 내보내기·공유 해시가 항상 최신 상대를 담는다(상대가 없으면 v1 문서 그대로).
 * - 씬에는 setPartner 로 넣고, 뷰포트에서 상대를 다듬은 결과는 리스너로 받아 상대 전용
 *   되돌리기 히스토리에 기록한다(드래그 1회 = 1단계, 주인공 히스토리와 섞지 않는다).
 * - 조작 대상(주인공/상대)은 씬과 양방향으로 맞춘다 — 인형을 누르면 씬이, 전환 버튼을 누르면
 *   이 훅이 바꾼다.
 * 상대도 주인공과 같은 로컬 접지 규약을 쓴다: 루트는 바닥(y=0)에 두고 높이 보정은 골반
 * 오프셋에 싣는다. 그래야 프리셋 적용 접지·자동 접지·IK 가 두 인형에서 똑같이 동작한다.
 * 씬 핸들의 2인 구도 메서드는 선택 기능이라(테스트 스텁·구형 호스트) 없으면 건너뛴다.
 */

import { useCallback, useMemo, useRef, useState } from "react";

import { canApplyStudioMannequinImportedPose } from "./imported-rig/studio-mannequin-imported-persistence";

import {
  solveStudioMannequinDuoPlacement,
  solveStudioMannequinMutualGaze,
  type StudioMannequinDuoPlacement,
  type StudioMannequinGazeLead,
} from "./studio-mannequin-duo-composition";
import {
  buildStudioMannequinSpec,
  type StudioMannequinBodyParams,
  type StudioMannequinSpec,
} from "./studio-mannequin-model";
import {
  canonicalizeStudioMannequinPartner,
  haveSameStudioMannequinBodyParams,
  normalizeStudioMannequinPose,
  type StudioMannequinPersistentPartner,
  type StudioMannequinPersistentState,
  type StudioMannequinPose,
} from "./studio-mannequin-poses";
import {
  applyStudioMannequinHandPresetToTargets,
  type StudioMannequinHandTargetId,
} from "./studio-mannequin-multi-hand";
import {
  clampStudioMannequinFingerPose,
  clampStudioMannequinJointRotation,
  studioMannequinFingerPoseFromCurls,
} from "./studio-mannequin-model";
import {
  clampStudioHandCurlValue,
  type StudioHandFingerName,
  type StudioMannequinHandPreset,
  type StudioMannequinHandSide,
} from "./studio-mannequin-hand-presets";
import {
  createStudioPoseHistory,
  describeStudioPoseHistory,
  nextLinkedPoseEdit,
  recordStudioPoseHistory,
  redoStudioPoseHistory,
  undoStudioPoseHistory,
  type StudioPoseHistory,
} from "./studio-pose-history";
import { highFiveHands, resolveStudioMannequinLibraryHandState } from "./use-studio-mannequin-hand-pose";
import type { StudioMannequinHandState } from "./studio-mannequin-ecorche-anatomy";
import type { StudioFingerLockControls } from "./studio-mannequin-finger-locks";
import { studioMannequinPosesNearlyEqual } from "./use-studio-mannequin-viewport-gestures";

import type {
  StudioMannequinFigureId,
  StudioMannequinSceneHandle,
  StudioMannequinScenePartnerListener,
} from "./studio-mannequin-scene";

/** 패널 영속 스냅샷에 상대를 얹는다. 상대·리그 설정이 없으면 키 자체를 빼 v1 문서 그대로 저장되게 한다. */
export function composeStudioMannequinDuoState(
  state: Pick<StudioMannequinPersistentState, "params" | "pose" | "hands" | "rig" | "imported">,
  partner: StudioMannequinPersistentPartner | null,
): StudioMannequinPersistentState {
  const imported = partner ? state.imported : state.imported?.lead ? { lead: state.imported.lead } : undefined;
  return {
    params: state.params,
    ...(imported ? { imported } : {}),
    pose: state.pose,
    ...(state.hands ? { hands: state.hands } : {}),
    ...(partner ? { partner } : {}),
    ...(state.rig ? { rig: state.rig } : {}),
  };
}

/**
 * 2인 구도 배치 결과를 상대 인형 저장 정본으로 바꾼다. 솔버가 루트 높이(partnerOffset[1])에
 * 실은 접지 보정을 골반 오프셋으로 옮겨, 상대 루트는 항상 바닥 위(y=0)에 선다.
 */
export function createStudioMannequinDuoPartner(
  placement: StudioMannequinDuoPlacement,
  params: StudioMannequinBodyParams,
): StudioMannequinPersistentPartner {
  const pose = placement.partnerPose;
  return canonicalizeStudioMannequinPartner({
    params,
    hands: highFiveHands(placement, "partner"),
    pose: normalizeStudioMannequinPose({
      joints: pose.joints,
      pelvisOffset: [
        pose.pelvisOffset[0],
        pose.pelvisOffset[1] + placement.partnerOffset[1],
        pose.pelvisOffset[2],
      ],
    }),
    offset: [placement.partnerOffset[0], 0, placement.partnerOffset[2]],
    yawRad: placement.partnerYawRad,
  });
}

/** 상대의 현재 손 상태. 명시적 상태가 없으면 라이브러리 프리셋, 둘 다 없으면 기본 손. */
export function resolvePartnerHands(partner: StudioMannequinPersistentPartner): StudioMannequinHandState {
  return (
    partner.hands ??
    (partner.handPresetId
      ? resolveStudioMannequinLibraryHandState(partner.handPresetId)
      : undefined) ?? {
      fingerPose: clampStudioMannequinFingerPose(undefined),
      leftSplayDeg: {},
      rightSplayDeg: {},
    }
  );
}

export interface StudioMannequinDuoPartnerOptions {
  readonly sceneRef: { readonly current: StudioMannequinSceneHandle | null };
  readonly fingerLocks?: Pick<StudioFingerLockControls, "clear" | "protect">;
  /**
   * 상대가 바뀐 같은 틱에 호출된다. 패널은 여기서 영속 스냅샷(상대 포함)과 상태 개정 번호를
   * 맞춘다 — userEdit 이면 사용자 변경이라 개정 번호를 올리고, 불러오기 복원이면 올리지 않는다.
   */
  readonly onSelectJoint?: StudioMannequinScenePartnerListener["onSelectJoint"];
  readonly onPartnerCommitted: (partner: StudioMannequinPersistentPartner | null, userEdit: boolean) => void;
  /** 상대의 새 편집만 전달한다. 기존 이력을 오갈 때는 주인공의 다시 실행을 유지한다. */
  readonly onPartnerEdit?: () => void;
  /** 주인공과 같은 자동 접지 경로(토글 포함). 없으면 상대 포즈를 그대로 쓴다. */
  readonly groundPose?: (
    pose: StudioMannequinPose,
    params: StudioMannequinBodyParams,
  ) => { readonly pose: StudioMannequinPose };
}

export interface StudioMannequinDuoPlaceInput {
  readonly presetId: string;
  /** 지금 체형으로 접지까지 끝낸 주인공 포즈. */
  readonly leadPose: StudioMannequinPose;
  readonly leadParams: StudioMannequinBodyParams;
}

interface PartnerEditOptions {
  readonly linkedEdit?: symbol;
  readonly gazeOnly?: boolean;
  readonly gesture?: boolean;
  /** 시선·상체·팔만 바꾸는 편집은 발과 골반 높이를 그대로 둔다. */
  readonly preservePlacement?: boolean;
}

type PartnerHistory = StudioPoseHistory<StudioMannequinPersistentPartner>;
type RestorePartnerOptions = { readonly userEdit?: boolean; readonly history?: PartnerHistory };

export interface StudioMannequinDuoPartnerController {
  readonly partner: StudioMannequinPersistentPartner | null;
  /** 마지막 2인 프리셋 배치 결과(불러오기·가져오기로 되살린 상대에는 없다). */
  readonly placement: StudioMannequinDuoPlacement | null;
  readonly activeFigure: StudioMannequinFigureId;
  readonly history: ReturnType<typeof describeStudioPoseHistory>;
  readonly readHistory: () => PartnerHistory;
  readonly nextLinkedEdit: (direction: "undo" | "redo") => symbol | undefined;
  readonly setActiveFigure: (figure: StudioMannequinFigureId) => void;
  /** 2인 프리셋 — 상대 인형을 계산된 배치로 넣고, 주인공에 적용할 포즈가 담긴 배치를 돌려준다. */
  readonly placeDuo: (input: StudioMannequinDuoPlaceInput) => StudioMannequinDuoPlacement;
  readonly matchGaze: (
    lead: StudioMannequinGazeLead,
    commitLead: (pose: StudioMannequinPose, linkedEdit: symbol) => void,
  ) => "applied" | "blocked" | "aligned";
  /** 선택한 상대의 자세와 손을 한 번의 실행 취소로 되돌린다. 동기화만 주인공 선택 중에도 적용한다. */
  readonly editPartner: (
    transform: (partner: StudioMannequinPersistentPartner, hands: StudioMannequinHandState) =>
      { pose: StudioMannequinPose; hands?: StudioMannequinHandState },
    options?: PartnerEditOptions,
  ) => boolean;
  /** 상대를 조작 중이면 포즈를 상대에게 적용하고 true. 아니면 아무것도 하지 않고 false. */
  readonly applyPoseToPartner: (
    resolvePose: (partner: StudioMannequinPersistentPartner) => StudioMannequinPose,
    handPresetId?: string,
  ) => boolean;
  /**
   * 상대 손에 프리셋을 한 번에 적용한다(다중 손 동시 조절). 손가락 컬·벌림은
   * 상대 손 상태에, 손목 각도는 상대 포즈 관절에 싣고 1단계로 기록한다.
   * 상대가 없으면 false.
   */
  readonly applyHandPresetToPartner: (
    preset: StudioMannequinHandPreset,
    sides: readonly StudioMannequinHandSide[],
    mirrored: boolean,
    linkedEdit?: symbol,
  ) => boolean;
  /**
   * 상대 손가락 하나의 컬을 바꾼다(슬라이더). 드래그 1회는 1단계로 기록한다.
   * 상대가 없으면 false.
   */
  readonly setPartnerFingerCurl: (
    side: StudioMannequinHandSide,
    finger: StudioHandFingerName,
    value: number,
    linkedEdit?: symbol,
  ) => boolean;
  /** 손가락 컬 드래그가 끝나면 다음 드래그의 되돌리기 기록을 새로 시작한다. */
  readonly resetPartnerHandHistoryGesture: () => void;
  /** 문서 또는 2인 배치를 되돌릴 때 이전 상대 이력을 함께 복원한다. */
  readonly restorePartner: (
    partner: StudioMannequinPersistentPartner | null,
    options?: RestorePartnerOptions,
  ) => void;
  /** 같은 포저에서 콘티를 미리 볼 때는 두 인물의 연동 기록과 손가락 잠금을 유지한다. */
  readonly capturePartnerUndo: () => () => void;
  readonly removePartner: () => void;
  readonly undoPartner: () => void;
  readonly redoPartner: () => void;
  readonly frameBoth: () => void;
  /** 씬을 (다시) 만든 직후 호출 — 리스너를 걸고 상대·조작 대상을 새 씬에 옮긴다. */
  readonly attachScene: (handle: StudioMannequinSceneHandle) => void;
}

export function useStudioMannequinDuoPartner(
  options: StudioMannequinDuoPartnerOptions,
): StudioMannequinDuoPartnerController {
  const { sceneRef, onPartnerCommitted, onPartnerEdit, groundPose, onSelectJoint } = options;
  const clearLocks = options.fingerLocks?.clear;
  const protect = options.fingerLocks?.protect;
  const [partner, setPartner] = useState<StudioMannequinPersistentPartner | null>(null);
  const partnerRef = useRef<StudioMannequinPersistentPartner | null>(null);
  const [placement, setPlacement] = useState<StudioMannequinDuoPlacement | null>(null);
  const [activeFigure, setActiveFigureState] = useState<StudioMannequinFigureId>("lead");
  const activeFigureRef = useRef<StudioMannequinFigureId>("lead");
  const historyRef = useRef(createStudioPoseHistory<StudioMannequinPersistentPartner>());
  const [historySnapshot, setHistorySnapshot] = useState(historyRef.current);
  /** 손가락 컬 드래그 1회를 1단계로 묶는 플래그. 호스트가 제스처 시작에 리셋한다. */
  const partnerHistoryGestureRef = useRef(false);
  const specCacheRef = useRef<{
    readonly params: StudioMannequinBodyParams;
    readonly spec: StudioMannequinSpec;
    readonly handPresetId?: string;
    /** 명시적 손 상태(다중 손 조절). 참조가 바뀌면 스펙을 다시 만든다. */
    readonly explicitHands?: StudioMannequinHandState;
    readonly hands?: StudioMannequinHandState;
  } | null>(null);

  const pushToScene = useCallback(
    (handle: StudioMannequinSceneHandle | null, next: StudioMannequinPersistentPartner | null, gazeOnly = false) => {
      if (!handle?.setPartner) return;
      if (!next) {
        handle.setPartner(null);
        return;
      }
      let cached = specCacheRef.current;
      if (!cached || !haveSameStudioMannequinBodyParams(cached.params, next.params) || cached.handPresetId !== next.handPresetId || cached.explicitHands !== next.hands) {
        // 명시적 손 상태가 있으면 라이브러리 프리셋보다 우선한다.
        const hands = next.hands ?? (next.handPresetId ? resolveStudioMannequinLibraryHandState(next.handPresetId) : undefined);
        cached = {
          params: next.params, handPresetId: next.handPresetId, explicitHands: next.hands, hands,
          spec: buildStudioMannequinSpec(next.params, hands?.fingerPose),
        };
        specCacheRef.current = cached;
      }
      const figure = { spec: cached.spec, hands: cached.hands, pose: next.pose, offset: next.offset, yawRad: next.yawRad };
      if (gazeOnly) handle.setPartner(figure, { preserveCamera: true });
      else handle.setPartner(figure);
    }, [],
  );

  const resetHistory = useCallback((history?: PartnerHistory) => {
    clearLocks?.("partner");
    partnerHistoryGestureRef.current = false;
    historyRef.current = history ?? createStudioPoseHistory<StudioMannequinPersistentPartner>();
    setHistorySnapshot(historyRef.current);
  }, [clearLocks]);

  const commitPartner = useCallback(
    (next: StudioMannequinPersistentPartner | null, userEdit: boolean, gazeOnly = false) => {
      partnerRef.current = next;
      onPartnerCommitted(next, userEdit);
      setPartner(next);
      pushToScene(sceneRef.current, next, gazeOnly);
      if (!next && activeFigureRef.current !== "lead") {
        activeFigureRef.current = "lead";
        setActiveFigureState("lead");
      }
    },
    [onPartnerCommitted, pushToScene, sceneRef],
  );

  /** 사용자 결정(뷰포트 드래그·프리셋)으로 상대 포즈를 바꾼다 — 접지 후 바뀐 경우에만 1단계 기록. */
  const editPartnerPose = useCallback(
    (pose: StudioMannequinPose, handPresetId?: string, hands?: StudioMannequinHandState, edit?: PartnerEditOptions) => {
      const current = partnerRef.current;
      if (!current) return;
      const actor = sceneRef.current?.importedModels?.getState()?.partner;
      const nextPose = hands && pose === current.pose ? pose
        : normalizeStudioMannequinPose(groundPose && !actor && !edit?.preservePlacement ? groundPose(pose, current.params).pose : pose);
      if (!canApplyStudioMannequinImportedPose(actor, nextPose)) return;
      // 손가락 일부를 유지한 프리셋은 ID만으로 재현할 수 없어 실제 양손 상태를 남긴다.
      const preset = handPresetId && protect ? resolveStudioMannequinLibraryHandState(handPresetId) : undefined;
      const requested = hands ?? preset;
      const previous = requested && protect ? resolvePartnerHands(current) : undefined;
      const protectedHands = requested && previous && protect ? protect("partner", previous, requested) : requested;
      const nextHands = protectedHands === preset ? hands : protectedHands;
      const handsUnchanged = nextHands && nextHands === previous && pose === current.pose;
      if (handsUnchanged && !edit?.linkedEdit) return;
      const nextHandPresetId = nextHands ? undefined : handPresetId ?? current.handPresetId;
      const poseUnchanged = !nextHands && studioMannequinPosesNearlyEqual(nextPose, current.pose) && nextHandPresetId === current.handPresetId;
      if (poseUnchanged && !edit?.linkedEdit) {
        // 드래그가 남긴 미세한 차이는 버리고 씬을 정본 포즈로 되돌린다.
        pushToScene(sceneRef.current, current);
        return;
      }
      if (!edit?.gesture || !partnerHistoryGestureRef.current) {
        historyRef.current = recordStudioPoseHistory(historyRef.current, current, { linkedEdit: edit?.linkedEdit, gazeOnly: edit?.gazeOnly });
        setHistorySnapshot(historyRef.current);
      }
      partnerHistoryGestureRef.current = Boolean(edit?.gesture);
      // 상대 손이 잠겼거나 이미 주인공을 보는 경우에도 어느 쪽에서나 함께 취소할 수 있다.
      if (handsUnchanged || poseUnchanged) return;
      onPartnerEdit?.();
      commitPartner({
        ...current,
        pose: nextPose,
        handPresetId: nextHandPresetId,
        hands: nextHands ?? (handPresetId ? undefined : current.hands),
      }, true, edit?.gazeOnly);
    },
    [commitPartner, groundPose, onPartnerEdit, protect, pushToScene, sceneRef],
  );

  const editPartner = useCallback<StudioMannequinDuoPartnerController["editPartner"]>(
    (transform, options) => {
      const current = partnerRef.current;
      if (!current || (!options?.linkedEdit && activeFigureRef.current !== "partner")) return false;
      const next = transform(current, resolvePartnerHands(current));
      editPartnerPose(next.pose, undefined, next.hands, options);
      return true;
    },
    [editPartnerPose],
  );

  const matchGaze = useCallback<StudioMannequinDuoPartnerController["matchGaze"]>(
    (lead, commitLead) => {
      const current = partnerRef.current;
      const imported = sceneRef.current?.importedModels?.getState();
      if (!current || imported?.lead || imported?.partner) return "blocked";
      const plan = solveStudioMannequinMutualGaze(lead, current);
      if (plan.status !== "ready") return plan.status;
      const linkedEdit = Symbol("mutual-gaze");
      editPartnerPose(plan.partnerPose, undefined, undefined, { linkedEdit, preservePlacement: true, gazeOnly: true });
      commitLead(plan.leadPose, linkedEdit);
      return "applied";
    },
    [editPartnerPose, sceneRef],
  );

  const listener = useMemo<StudioMannequinScenePartnerListener>(
    () => ({
      onPoseEdited: editPartnerPose,
      onSelectJoint,
      onActiveFigureChange: (figure) => {
        activeFigureRef.current = figure;
        setActiveFigureState(figure);
      },
    }),
    [editPartnerPose, onSelectJoint],
  );

  const setActiveFigure = useCallback(
    (figure: StudioMannequinFigureId) => {
      const resolved: StudioMannequinFigureId = figure === "partner" && partnerRef.current ? "partner" : "lead";
      activeFigureRef.current = resolved;
      setActiveFigureState(resolved);
      sceneRef.current?.setActiveFigure?.(resolved);
    },
    [sceneRef],
  );

  const placeDuo = useCallback(
    (input: StudioMannequinDuoPlaceInput): StudioMannequinDuoPlacement => {
      // 상대 체형은 배치하는 순간의 주인공 체형과 같다(솔버 기본값과 같은 규칙).
      const plan = solveStudioMannequinDuoPlacement({
        presetId: input.presetId,
        leadPose: input.leadPose,
        leadBodyParams: input.leadParams,
      });
      resetHistory();
      setPlacement(plan);
      commitPartner(createStudioMannequinDuoPartner(plan, input.leadParams), true);
      return plan;
    },
    [commitPartner, resetHistory],
  );

  const applyPoseToPartner = useCallback(
    (resolvePose: (partner: StudioMannequinPersistentPartner) => StudioMannequinPose, handPresetId?: string): boolean => {
      const current = partnerRef.current;
      if (!current || activeFigureRef.current !== "partner") return false;
      editPartnerPose(resolvePose(current), handPresetId);
      return true;
    },
    [editPartnerPose],
  );

  const resetPartnerHandHistoryGesture = useCallback(() => {
    partnerHistoryGestureRef.current = false;
  }, []);

  /**
   * 상대 손에 프리셋을 한 번에 적용한다(다중 손 동시 조절). 컬·벌림은 손 상태에,
   * 손목 각도는 상대 포즈 관절에 싣고 1단계로 기록한다. 손별 상태가 생기면
   * 양손 공용 프리셋 ID는 더 이상 손을 설명하지 않으니 버린다.
   */
  const applyHandPresetToPartner = useCallback(
    (preset: StudioMannequinHandPreset, sides: readonly StudioMannequinHandSide[], mirrored: boolean, linkedEdit?: symbol): boolean => {
      const current = partnerRef.current;
      if (!current || sides.length === 0) return false;
      const targets: readonly StudioMannequinHandTargetId[] = sides.map((side) =>
        side === "left" ? "partner-left" : "partner-right",
      );
      const plan = applyStudioMannequinHandPresetToTargets(preset, targets, mirrored);
      const baseHands = resolvePartnerHands(current);
      let nextFingerPose = baseHands.fingerPose;
      let nextLeftSplay = baseHands.leftSplayDeg;
      let nextRightSplay = baseHands.rightSplayDeg;
      let nextPose = current.pose;
      for (const entry of plan) {
        const patch = studioMannequinFingerPoseFromCurls({ [entry.side]: entry.curl })[entry.side];
        nextFingerPose = {
          ...nextFingerPose,
          [entry.side]: { ...nextFingerPose[entry.side], ...patch },
        };
        // 프리셋에 지정되지 않은 손가락에는 직전 벌림을 남기지 않는다.
        if (entry.side === "left") nextLeftSplay = entry.splayDeg;
        else nextRightSplay = entry.splayDeg;
        const jointId = entry.side === "left" ? "leftHand" : "rightHand";
        const wrist = entry.angles[jointId];
        if (wrist) {
          nextPose = normalizeStudioMannequinPose({
            joints: { ...nextPose.joints, [jointId]: clampStudioMannequinJointRotation(jointId, wrist) },
            pelvisOffset: nextPose.pelvisOffset,
          });
        }
      }
      const nextHands: StudioMannequinHandState = Object.freeze({
        fingerPose: clampStudioMannequinFingerPose(nextFingerPose),
        leftSplayDeg: nextLeftSplay,
        rightSplayDeg: nextRightSplay,
      });
      editPartnerPose(nextPose, undefined, nextHands, { linkedEdit, preservePlacement: true });
      return true;
    },
    [editPartnerPose],
  );

  /** 상대 손가락 하나의 컬을 바꾼다(슬라이더). 드래그 1회는 1단계로 기록한다. */
  const setPartnerFingerCurl = useCallback(
    (side: StudioMannequinHandSide, finger: StudioHandFingerName, value: number, linkedEdit?: symbol): boolean => {
      const current = partnerRef.current;
      if (!current) return false;
      const baseHands = resolvePartnerHands(current);
      const patch = studioMannequinFingerPoseFromCurls({
        [side]: { [finger]: clampStudioHandCurlValue(value) },
      })[side];
      const nextHands: StudioMannequinHandState = Object.freeze({
        ...baseHands,
        fingerPose: clampStudioMannequinFingerPose({
          ...baseHands.fingerPose,
          [side]: { ...baseHands.fingerPose[side], ...patch },
        }),
      });
      editPartnerPose(current.pose, undefined, nextHands, { linkedEdit, gesture: true });
      return true;
    },
    [editPartnerPose],
  );

  const capturePartnerUndo = useCallback(() => {
    const saved = partnerRef.current;
    const previous = historyRef.current;
    return () => {
      partnerHistoryGestureRef.current = false;
      historyRef.current = previous;
      setHistorySnapshot(previous);
      if (partnerRef.current !== saved) commitPartner(saved, false);
    };
  }, [commitPartner]);

  const restorePartner = useCallback(
    (next: StudioMannequinPersistentPartner | null, restoreOptions?: RestorePartnerOptions) => {
      resetHistory(restoreOptions?.history);
      setPlacement(null);
      commitPartner(next ? canonicalizeStudioMannequinPartner(next) : null, restoreOptions?.userEdit === true);
    },
    [commitPartner, resetHistory],
  );

  const removePartner = useCallback(() => {
    if (partnerRef.current) onPartnerEdit?.();
    restorePartner(null, { userEdit: true });
  }, [onPartnerEdit, restorePartner]);

  const stepHistory = useCallback(
    (direction: "undo" | "redo") => {
      const current = partnerRef.current;
      if (!current) return;
      const step = direction === "undo"
        ? undoStudioPoseHistory(historyRef.current, current)
        : redoStudioPoseHistory(historyRef.current, current);
      if (!step) return;
      historyRef.current = step.history;
      setHistorySnapshot(step.history);
      commitPartner(step.pose, true, step.meta?.gazeOnly);
    },
    [commitPartner],
  );
  const undoPartner = useCallback(() => stepHistory("undo"), [stepHistory]);
  const redoPartner = useCallback(() => stepHistory("redo"), [stepHistory]);

  const frameBoth = useCallback(() => {
    sceneRef.current?.frameAll?.();
  }, [sceneRef]);

  const attachScene = useCallback(
    (handle: StudioMannequinSceneHandle) => {
      handle.setPartnerListener?.(listener);
      pushToScene(handle, partnerRef.current);
      if (activeFigureRef.current === "partner" && partnerRef.current) handle.setActiveFigure?.("partner");
    },
    [listener, pushToScene],
  );

  const history = useMemo(() => describeStudioPoseHistory(historySnapshot), [historySnapshot]);

  return useMemo(
    () => ({
      partner,
      placement,
      activeFigure,
      history,
      readHistory: () => historyRef.current,
      nextLinkedEdit: (direction: "undo" | "redo") => nextLinkedPoseEdit(historyRef.current, direction),
      setActiveFigure,
      placeDuo,
      matchGaze,
      applyPoseToPartner,
      editPartner,
      applyHandPresetToPartner,
      setPartnerFingerCurl,
      resetPartnerHandHistoryGesture,
      restorePartner,
      capturePartnerUndo,
      removePartner,
      undoPartner,
      redoPartner,
      frameBoth,
      attachScene,
    }),
    [
      activeFigure,
      applyHandPresetToPartner,
      applyPoseToPartner,
      editPartner,
      attachScene,
      frameBoth,
      history,
      matchGaze,
      partner,
      placeDuo,
      placement,
      redoPartner,
      removePartner,
      resetPartnerHandHistoryGesture,
      restorePartner,
      capturePartnerUndo,
      setActiveFigure,
      setPartnerFingerCurl,
      undoPartner,
    ],
  );
}
