"use no memo";
// 선택과 문서 잠금은 이벤트 직전의 호스트에서 다시 확인한다.
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  commitSeatedFloorShift, readStageFloorContext, resolveStageFloorShift, sameStageFloorContext, selectedFloorActor,
  type StageFloorContext,
} from "./studio-stage-floor-frame";
import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import { hasLockedStageGrip, stageActorTransformCurrent } from "./studio-stage-floor-contact";
import type { StagePlanAxes, StagePlanShift } from "./studio-stage-floor-axis";
import type { StageNudgeAxis } from "./studio-bg3d-selection-nudge";
import { readStagePlanAxes } from "./studio-stage-overhead-objects";
import { stageHeldPropNudgeIssue, stageSelectionIssue, stageSelectionNotice } from "./studio-stage-selection";
import { useStageLinkedMovement } from "./useStageLinkedMovement";

const world: StagePlanAxes = { right: { x: 1, z: 0 }, toward: { x: 0, z: 1 } };
type Floor = StageFloorContext | "manual";
type Obstruction = "seat" | "body" | "ground" | "changed";

function blockMovement(h: Host) {
  return Boolean(!h.open || h.frozenCut || h.isTransforming || h.physicsInteractionLocked || h.immersiveSceneActive
    || h.captureInFlightRef?.current || h.isCapturing || h.isBatchRenderingShots || h.isRestoringScene || h.placementActive);
}

/** 버튼과 끌기는 같은 선택을 대상으로 같은 이력 명령을 한 번만 실행한다. */
export function useStagePlanMovement(h: Host, busy: boolean) {
  const bt = useBilingual("StagePlanMovement");
  const [failure, setFailure] = useState<{ scope: string; issue: Obstruction } | null>(null);
  const selection = h.selectedIds;
  const actor = selection?.size ? null : h.effectiveSelectedSharedCharacter ?? null;
  const linked = useStageLinkedMovement(h, actor, busy);
  const issue = () => stageSelectionIssue([...(h.customModels ?? []), ...(h.primitives ?? [])], selection, h.effectivelyVisibleLayerIds)
    ?? stageHeldPropNudgeIssue(h.customModels, selection)
    ?? (selection?.size && hasLockedStageGrip(h.customModels, selection) ? "locked" as const : null);
  const reason = actor ? null : issue();
  const disabled = busy || blockMovement(h)
    || (actor ? linked.disabled : !selection?.size || !h.nudgeSceneSelection || Boolean(reason));
  const scope = JSON.stringify([h.cutWorkId, h.cutDocumentKey, h.sharedStageSessionScopeKey, actor?.runtimeKey,
    actor?.placementHash, selection && Array.from(selection)]);
  const warn = (issue: Obstruction) => setFailure({ scope, issue });
  const describe = (issue: Obstruction) => {
    if (issue === "body") return bt("몸이 벽이나 가구에 걸려요.", "A wall or prop is in the way.");
    if (issue === "seat") return bt("의자 위치와 잠금을 확인해 주세요.", "Check the seat position and lock.");
    if (issue === "ground") return bt("발을 디딜 바닥을 확인해 주세요.", "Check the ground under the feet.");
    return bt("배치가 바뀌었어요. 위치를 다시 정해 주세요.", "The scene changed. Choose the position again.");
  };
  const nudge = (axis: StageNudgeAxis, sign: -1 | 1) => {
    if (disabled || blockMovement(h)) return;
    if (actor && typeof axis === "object" && "kind" in axis && axis.seatId !== undefined) {
      const moved = sign === 1 && commitSeatedFloorShift(h, actor, axis);
      setFailure(moved ? null : { scope, issue: "seat" });
      return;
    }
    const turn = axis === "turn" ? selectedFloorActor(h)?.actor : null;
    const body = turn && stageSubjectObject(h, turn);
    if (axis === "turn" && (!turn || !stageActorTransformCurrent(turn, body, h))) return warn("changed");
    setFailure(null);
    if (actor) linked.nudge(axis, sign, body);
    else if (selection?.size && h.selectedIds === selection && !issue()) h.nudgeSceneSelection?.(axis, sign);
  };
  const begin = () => {
    if (disabled || blockMovement(h)) return null;
    const floor = readStageFloorContext(h);
    if (!floor) warn("changed");
    else if (floor !== "manual" && floor.companion === "blocked") {
      warn("seat");
      return null;
    } else setFailure(null);
    return floor;
  };
  const evaluate = (floor: Floor, raw: StagePlanShift) => {
    const shift = floor === "manual" ? raw : resolveStageFloorShift(floor, raw);
    if (shift && typeof shift !== "string") return { shift };
    return { issue: shift ?? "ground" } as const;
  };
  const place = (floor: Floor, raw: StagePlanShift, single?: { axis: StageNudgeAxis; sign: -1 | 1 }) => {
    if (disabled || blockMovement(h)) return;
    // 번호를 놓을 때는 바닥·의자·잠금과 도착 자세를 다시 확인한다.
    const current = single ? floor : readStageFloorContext(h);
    if (!current || (floor === "manual" ? current !== floor : !sameStageFloorContext(floor, current))) return warn("changed");
    const destination = evaluate(current, raw);
    if (!destination.shift) return warn(destination.issue);
    if (single && (current === "manual" || (!current.companion && !current.ground))) nudge(single.axis, single.sign);
    else nudge(destination.shift, 1);
  };
  const step = (axes: StagePlanAxes, depth: boolean, sign: -1 | 1, axis: StageNudgeAxis) => {
    const floor = begin();
    if (floor) place(floor, { ...axes, kind: "plan", across: depth ? 0 : sign, depth: depth ? sign : 0 }, { axis, sign });
  };
  const move = (depth: boolean, sign: -1 | 1) => {
    const axes = readStagePlanAxes(h);
    if (axes) step(axes, depth, sign, depth ? axes.toward : axes.right);
  };
  const moveWorld = (axis: StageNudgeAxis, sign: -1 | 1, actorOnly = false) => {
    if (axis !== "x" && axis !== "z") return nudge(axis, sign);
    if (!actorOnly) return step(world, axis === "z", sign, axis);
    // 의자에서 벗어날 때에도 원고 연결, 잠금과 현재 선택은 확인한다.
    if (disabled || blockMovement(h)) return;
    if (!readStageFloorContext(h)) return warn("changed");
    nudge(axis, sign);
  };
  return {
    disabled, move, moveWorld, nudge, clearWarning: () => setFailure(null), begin, evaluate, place, describe, count: selection?.size || (actor ? 1 : 0),
    message: reason ? stageSelectionNotice(reason) : (failure?.scope === scope ? describe(failure.issue) : linked.message),
  };
}
