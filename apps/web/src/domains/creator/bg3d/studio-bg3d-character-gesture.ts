import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";

export type StageCharacterGestureHost = Pick<StudioBg3dEditorHostBag,
  "physicsRuntimeSourceRef" | "replaceCanonicalDocumentState" | "commitImmediateHistoryTransition" | "stageCharacterGesture">;
type Kind = NonNullable<StageCharacterGestureHost["stageCharacterGesture"]>["kind"];

// 처음 만진 손은 기본 회전이 저장돼 있지 않다. 양손과 몸의 기존 마디까지 모두 같아야 원상복귀로 본다.
function sameHandPose(before: BgCustomModelInstance, after: BgCustomModelInstance) {
  const a = before.pose, b = after.pose;
  if (before.modelId !== after.modelId || (a?.enabled ?? true) !== (b?.enabled ?? true)
    || (a?.weight ?? 1) !== (b?.weight ?? 1)) return false;
  const original = new Map(a?.joints.map(joint => [joint.jointKey, joint.rotationOffset] as const));
  for (const { jointKey, rotationOffset } of b?.joints ?? []) {
    const previous = original.get(jointKey) ?? [0, 0, 0, 1];
    if (!rotationOffset.every((value, i) => Math.abs(value - previous[i]) < 1e-12)
      && !rotationOffset.every((value, i) => Math.abs(value + previous[i]) < 1e-12)) return false;
    original.delete(jointKey);
  }
  return original.size === 0;
}

/** 다른 슬라이더에서 늦게 온 포인터 해제나 복원 전 장면은 지금 편집하는 이력에 섞지 않는다. */
export function finishStageCharacterGesture(h: StageCharacterGestureHost, kind?: Kind, id?: string) {
  const gesture = h.stageCharacterGesture;
  if (!gesture || (kind && gesture.kind !== kind) || (id !== undefined && gesture.id !== id)) return;
  h.stageCharacterGesture = null;
  const live = h.physicsRuntimeSourceRef.current;
  if (gesture.current !== live) return;
  const face = gesture.kind === "face";
  h.commitImmediateHistoryTransition(live.primitives, live.customModels, live.document, gesture.before, {
    commandId: face ? "bg3d.stage-expression" : "bg3d.stage-hand",
    label: face ? "인물 표정 변경" : "손 모양 변경", source: "inspector",
  });
}

/** 표정과 손 모두 드래그 시작 때 한 번만 복사하고 중간값은 즉시 화면에 반영한다. */
export function previewStageCharacterGesture(
  h: StageCharacterGestureHost, kind: Kind, id: string, customModels: readonly BgCustomModelInstance[],
) {
  const live = h.physicsRuntimeSourceRef.current;
  const previous = h.stageCharacterGesture;
  if (previous && (previous.kind !== kind || previous.id !== id || previous.current !== live)) finishStageCharacterGesture(h);
  const before = h.stageCharacterGesture?.before ?? createStudioBg3dHistorySnapshot(live);
  if (kind === "hand" && h.stageCharacterGesture) {
    const start = before.customModels.find(model => model.id === id);
    const next = customModels.find(model => model.id === id);
    if (start && next && sameHandPose(start, next)) {
      // 드래그로 생긴 포즈 레이어와 소품 재배치 오차까지 없애야 자동 기록도 다시 실행을 보존한다.
      h.stageCharacterGesture = null;
      const restored = live.customModels.map(model => {
        if (model.id === id) return start;
        if (model.parentId !== id || !model.handGrip) return model;
        return before.customModels.find(item => item.id === model.id) ?? model;
      });
      h.replaceCanonicalDocumentState({ customModels: restored });
      return;
    }
  }
  const current = h.replaceCanonicalDocumentState({ customModels });
  h.stageCharacterGesture = { kind, id, before, current };
}
