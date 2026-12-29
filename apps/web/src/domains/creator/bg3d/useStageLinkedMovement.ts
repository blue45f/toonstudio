"use no memo";
// 호스트는 같은 객체에서 선택과 편집 잠금을 바꾼다.
import { useState } from "react";
import type { Object3D } from "three";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StageNudgeAxis } from "./studio-bg3d-selection-nudge";
import { stageCharacterIssue } from "./studio-stage-character-readiness";
import { stageFloorStep } from "./studio-stage-floor-axis";
import { stageSeatedTurnPosition, type FurnitureHost } from "./studio-stage-floor-contact";

type LinkedMovementHost = FurnitureHost & Pick<StudioBg3dSceneAssistantHost, "getCustomModels" | "physicsRuntimeSourceRef"
  | "sharedCharacterStatuses" | "sharedCharacterCaptureElementIds"
  | "commitSharedCharacterTransform" | "selectedIds" | "isTransforming" | "effectiveSelectedSharedCharacterElementId"
  | "includeSharedCharactersInCapture" | "sharedStageUpdateBlockedReason" | "frozenCut" | "physicsInteractionLocked" | "immersiveSceneActive">;
type Actor = NonNullable<StudioBg3dSceneAssistantHost["effectiveSelectedSharedCharacter"]>;

function movementIssue(h: LinkedMovementHost, actor: Actor, bt: (ko: string, en: string) => string) {
  const status = h.sharedCharacterStatuses?.[actor.runtimeKey];
  const included = h.includeSharedCharactersInCapture !== false && h.sharedCharacterCaptureElementIds?.includes(actor.elementId);
  const issue = stageCharacterIssue(actor, h.sharedCharacterStatuses, bt);
  return actor.locked ? bt("잠긴 인물이에요.", "This character is locked.")
    : issue ?? (status !== "ready" ? bt("인물을 불러오고 있어요.", "Loading the character.")
      : !included ? bt("참고용 인물이에요. 위에서 배경과의 연결을 확인해 주세요.",
        "Reference only. Check the link to the scene above.") : h.sharedStageUpdateBlockedReason ?? null);
}

export function useStageLinkedMovement(h: LinkedMovementHost, actor: Actor | null, busy: boolean) {
  const bt = useBilingual("StudioStageLinkedPlacement");
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const reason = actor && movementIssue(h, actor, bt);
  const disabled = busy || !actor || Boolean(reason || h.frozenCut || h.physicsInteractionLocked || h.immersiveSceneActive
    || h.isTransforming || !h.commitSharedCharacterTransform);
  const nudge = (axis: StageNudgeAxis, sign: -1 | 1, body?: Object3D | null) => {
    if (!actor || disabled || !h.commitSharedCharacterTransform || h.selectedIds?.size
      || h.effectiveSelectedSharedCharacterElementId !== actor.elementId || h.isTransforming || h.frozenCut
      || h.physicsInteractionLocked || h.immersiveSceneActive || movementIssue(h, actor, bt)) return;
    const { position, rotationY } = actor.stageTransform;
    const angle = sign * Math.PI / 12;
    const pivoted = axis === "turn" ? stageSeatedTurnPosition(body, position, angle, {
      host: h, models: h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels,
    }) : undefined;
    if (pivoted === null) {
      setError({ key: actor.runtimeKey, message: bt("등받이 의자를 벗어난 뒤 인물의 방향을 바꿔 주세요.",
        "Move the character off the chair before turning.") });
      return;
    }
    const next: [number, number, number] = pivoted ?? [...position];
    if (axis !== "turn") {
      const step = stageFloorStep(axis, sign);
      if (!step) return;
      if (step.x) next[0] = Number((next[0] + step.x).toFixed(7));
      if (step.y) next[1] = Number((next[1] + step.y).toFixed(7));
      if (step.z) next[2] = Number((next[2] + step.z).toFixed(7));
    }
    const yaw = rotationY + angle;
    const result = h.commitSharedCharacterTransform({
      elementId: actor.elementId, expectedRuntimeKey: actor.runtimeKey, expectedPlacementHash: actor.placementHash,
      transform: { position: next, rotationY: axis === "turn" ? Math.atan2(Math.sin(yaw), Math.cos(yaw)) : rotationY },
    });
    setError(result.ok ? null : { key: actor.runtimeKey, message: result.message });
  };
  const message = reason ?? (actor && error?.key === actor.runtimeKey ? error.message : null);
  return { disabled, nudge, message };
}
