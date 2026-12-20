"use no memo";
// 선택과 문서 잠금은 이벤트 직전의 호스트에서 다시 확인한다.
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { commitSeatedFloorShift } from "./studio-stage-floor-frame";
import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import type { StageGroundAxis, StagePlanShift } from "./studio-stage-floor-axis";
import { readStagePlanAxes } from "./studio-stage-overhead-objects";
import { stageHeldPropNudgeIssue, stageSelectionIssue, stageSelectionNotice } from "./studio-stage-selection";
import { useStageLinkedMovement } from "./useStageLinkedMovement";

function blockMovement(h: Host) {
  return Boolean(!h.open || h.frozenCut || h.isTransforming || h.physicsInteractionLocked || h.immersiveSceneActive
    || h.isCapturing || h.isBatchRenderingShots || h.isRestoringScene || h.placementActive);
}

/** 버튼과 끌기는 같은 선택을 대상으로 같은 이력 명령을 한 번만 실행한다. */
export function useStagePlanMovement(h: Host, busy: boolean) {
  const bt = useBilingual("StagePlanMovement");
  const [seatError, setSeatError] = useState<string | null>(null);
  const selection = h.selectedIds;
  const actor = selection?.size ? null : h.effectiveSelectedSharedCharacter ?? null;
  const linked = useStageLinkedMovement(h, actor, busy);
  const issue = () => stageSelectionIssue([...(h.customModels ?? []), ...(h.primitives ?? [])], selection, h.effectivelyVisibleLayerIds)
    ?? stageHeldPropNudgeIssue(h.customModels, selection);
  const reason = actor ? null : issue();
  const disabled = busy || blockMovement(h)
    || (actor ? linked.disabled : !selection?.size || !h.nudgeSceneSelection || Boolean(reason));
  const nudge = (axis: StageGroundAxis | StagePlanShift, sign: -1 | 1) => {
    if (disabled || blockMovement(h)) return;
    if (actor && "kind" in axis && axis.seatId !== undefined) {
      const moved = sign === 1 && commitSeatedFloorShift(h, actor, axis);
      setSeatError(moved ? null : actor.runtimeKey);
      return;
    }
    setSeatError(null);
    if (actor) linked.nudge(axis, sign);
    else if (selection?.size && h.selectedIds === selection && !issue()) h.nudgeSceneSelection?.(axis, sign);
  };
  const move = (depth: boolean, sign: -1 | 1) => {
    const axes = readStagePlanAxes(h);
    if (axes) nudge(depth ? axes.toward : axes.right, sign);
  };
  return {
    disabled, move, nudge, count: selection?.size || (actor ? 1 : 0),
    message: reason ? stageSelectionNotice(reason) : linked.message ?? (actor && seatError === actor.runtimeKey
      ? bt("앉은 인물과 의자 위치를 확인한 뒤 다시 눌러 주세요.", "Check the character and seat, then try again.") : null),
  };
}
