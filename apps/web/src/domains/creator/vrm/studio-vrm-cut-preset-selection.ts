import { studioVrmPresetSelection } from "@toonstudio/contracts/studio-vrm-scene-fields";

import { matchesStudioVrmCutPerformance } from "./studio-vrm-linked-cut-frame";
import { buildFullVrmStateFromSharedDataUrl } from "./studio-vrm-poser-utils";
import { STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES, type StudioVrmSceneDocument } from "./studio-vrm-scene-document";

export interface StudioVrmCutPresetSource {
  readonly scene: StudioVrmSceneDocument;
  readonly src?: string;
}

/** 예전 원고는 같은 컷의 PNG에만 선택 ID가 있다. 모델과 연기가 일치할 때 그 이름만 복원한다. */
export function readStudioVrmCutPresetSelection(
  { scene, src }: StudioVrmCutPresetSource,
  installedModelId: string,
): StudioVrmSceneDocument["presetSelection"] {
  if (scene.model.source === "bundled" && scene.model.id !== installedModelId) return undefined;
  if (scene.presetSelection) return scene.presetSelection;
  if (!src?.startsWith("data:image/png;base64,")) return undefined;
  const hash = src.indexOf("#");
  if (hash < 0 || src.length - hash - 1 > STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES * 3) return undefined;
  const metadata = buildFullVrmStateFromSharedDataUrl(src);
  if (!metadata || metadata.modelId !== installedModelId) return undefined;

  if (!matchesStudioVrmCutPerformance(scene, metadata)) return undefined;
  return studioVrmPresetSelection(metadata.poseId, metadata.expressionId);
}
