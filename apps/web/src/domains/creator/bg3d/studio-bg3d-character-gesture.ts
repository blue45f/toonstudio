import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";

export type StageCharacterGestureHost = Pick<StudioBg3dEditorHostBag,
  "physicsRuntimeSourceRef" | "replaceCanonicalDocumentState" | "commitImmediateHistoryTransition" | "stageCharacterGesture">;
type Kind = NonNullable<StageCharacterGestureHost["stageCharacterGesture"]>["kind"];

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
  const current = h.replaceCanonicalDocumentState({ customModels });
  h.stageCharacterGesture = { kind, id, before, current };
}
