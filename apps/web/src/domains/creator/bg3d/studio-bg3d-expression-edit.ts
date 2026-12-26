import { planBgCustomModelMorphUpdate } from "./studio-bg3d-custom-model-updaters";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";

type Host = Pick<StudioBg3dEditorHostBag,
  "physicsRuntimeSourceRef" | "replaceCanonicalDocumentState" | "commitImmediateHistoryTransition" |
  "stageFaceGesture" | "finishStageFaceGesture" | "updateCustomModelMorph">;

/** 프리셋과 키보드 입력은 즉시 기록하고 드래그 중에는 첫 장면과 마지막 장면만 남긴다. */
export function bindStudioBg3dExpressionEdit(h: Host, canEdit: () => boolean, stageBlocked: () => boolean) {
  h.finishStageFaceGesture = id => {
    const gesture = h.stageFaceGesture;
    if (!gesture || (id !== undefined && gesture.id !== id)) return;
    h.stageFaceGesture = null;
    // 원고 복구나 다른 명령으로 장면이 교체됐으면 이전 슬라이더의 이력을 재생하지 않는다.
    const live = h.physicsRuntimeSourceRef.current;
    if (gesture.current !== live) return;
    h.commitImmediateHistoryTransition(live.primitives, live.customModels, live.document, gesture.before, {
      commandId: "bg3d.stage-expression", label: "인물 표정 변경", source: "inspector",
    });
  };
  h.updateCustomModelMorph = (id, update, edit) => {
    if (!canEdit() || (edit && stageBlocked())) return false;
    const live = h.physicsRuntimeSourceRef.current;
    const previous = h.stageFaceGesture;
    if (previous && (edit !== "expression-drag" || id !== previous.id || previous.current !== live)) {
      h.finishStageFaceGesture?.();
    }
    const models = planBgCustomModelMorphUpdate(live.customModels, id, update);
    if (!models) return false;
    if (!edit) {
      h.replaceCanonicalDocumentState({ customModels: models });
      return true;
    }
    const before = h.stageFaceGesture?.before ?? createStudioBg3dHistorySnapshot(live);
    const current = h.replaceCanonicalDocumentState({ customModels: models });
    h.stageFaceGesture = { id, before, current };
    if (edit === "expression") h.finishStageFaceGesture?.(id);
    return true;
  };
}
