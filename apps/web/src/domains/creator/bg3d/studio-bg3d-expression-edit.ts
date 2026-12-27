import { planBgCustomModelMorphUpdate } from "./studio-bg3d-custom-model-updaters";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { finishStageCharacterGesture, previewStageCharacterGesture, type StageCharacterGestureHost } from "./studio-bg3d-character-gesture";

type Host = StageCharacterGestureHost & Pick<StudioBg3dEditorHostBag, "finishStageFaceGesture" | "updateCustomModelMorph">;

/** 프리셋과 키보드 입력은 즉시 기록하고 드래그 중에는 첫 장면과 마지막 장면만 남긴다. */
export function bindStudioBg3dExpressionEdit(h: Host, canEdit: () => boolean, stageBlocked: () => boolean) {
  h.finishStageFaceGesture = id => finishStageCharacterGesture(h, "face", id);
  h.updateCustomModelMorph = (id, update, edit) => {
    if (!canEdit() || (edit && stageBlocked())) return false;
    if (edit !== "expression-drag") finishStageCharacterGesture(h);
    const live = h.physicsRuntimeSourceRef.current;
    const models = planBgCustomModelMorphUpdate(live.customModels, id, update);
    if (!models) return false;
    if (!edit) {
      h.replaceCanonicalDocumentState({ customModels: models });
      return true;
    }
    previewStageCharacterGesture(h, "face", id, models);
    if (edit === "expression") h.finishStageFaceGesture?.(id);
    return true;
  };
}
