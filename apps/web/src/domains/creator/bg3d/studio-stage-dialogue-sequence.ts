import { createStudioBg3dShotId } from "./studio-bg3d-editor-derivations";
import {
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS,
  type StudioBg3dCameraSettings,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";

export interface StageDialogueSequence {
  readonly cameras: readonly [StudioBg3dCameraSettings, StudioBg3dCameraSettings, StudioBg3dCameraSettings];
  readonly actorKeys: readonly [string, string];
  readonly firstOnLeft: boolean;
  readonly labels: readonly [string, string, string];
}

/** 투숏·첫 인물·상대역 구도만 더한다. 원본 카메라와 활성 컷은 그대로 둔다. */
export function appendStageDialogueSequence(document: StudioBg3dSceneDocument, sequence: StageDialogueSequence) {
  const shots = [...(document.shots ?? [])];
  if (shots.length + 3 > STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS
    || sequence.cameras.length !== 3 || sequence.labels.length !== 3) return null;
  const now = Date.now();
  const subjects = ["both", "first", "second"] as const;
  for (const [index, camera] of sequence.cameras.entries()) {
    const label = Array.from(sequence.labels[index].trim()).slice(0, 32).join("");
    if (!label || !camera) return null;
    shots.push({
      id: createStudioBg3dShotId(shots, now),
      name: `${shots.length + 1}. ${label}`,
      camera: { ...camera, twoPointLocked: camera.twoPointLocked ?? false },
      dialogue: { actorKeys: sequence.actorKeys, subject: subjects[index], firstOnLeft: sequence.firstOnLeft },
      output: { exportAspectRatio: document.output.exportAspectRatio ?? null },
    });
  }
  // 원고 전체의 바이트 한도와 카메라 유효성을 모두 만족해야 세 컷을 함께 기록한다.
  const json = serializeStudioBg3dSceneDocument({ ...document, shots });
  const result = json ? parseStudioBg3dSceneDocument(json) : null;
  if (result?.shots?.length !== shots.length || result.shots.slice(-3).some(shot => !shot.camera || !shot.dialogue)) return null;
  return result;
}
