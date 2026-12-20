import { STUDIO_MANNEQUIN_HEAD_PRESETS, type StudioMannequinBodyParams } from "./studio-mannequin-model";
import {
  createStudioMannequinRestPose, extractStudioMannequinHandPose, findStudioMannequinPosePreset,
  studioMannequinPosePresetScope, type StudioMannequinPose,
} from "./studio-mannequin-poses";
import { resolveStudioMannequinLibraryPresetPose } from "./studio-mannequin-preset-application";
import { resolveStudioMannequinWorkbenchPose } from "./studio-mannequin-workbench-pose";
import type { ShaperPresetSelection } from "./studio-sculpt-model";

const faces: Readonly<Record<string, Partial<StudioMannequinBodyParams>>> = {
  "face-sharp": STUDIO_MANNEQUIN_HEAD_PRESETS.sharp.params,
  "face-round": STUDIO_MANNEQUIN_HEAD_PRESETS.round.params,
  "face-square": { faceWidth: 1.15, chinLength: 1.05 },
  "face-chibi": STUDIO_MANNEQUIN_HEAD_PRESETS.chibi.params,
  "face-oval": STUDIO_MANNEQUIN_HEAD_PRESETS.anime.params,
};
const eyes: Readonly<Record<string, number>> = {
  "eye-romance": 1.16, "eye-gentle": 1.08, "eye-action": 0.96, "eye-cat": 1.04,
};
const noses: Readonly<Record<string, number>> = { "nose-dot": 0.84, "nose-straight": 1.04, "nose-bridge": 1.14 };

/** 얼굴형이 가진 눈·코 기본값은 별도 편집 범주이므로 가져오지 않는다. */
export function shaperFacePatch(selection: Partial<ShaperPresetSelection>): Partial<StudioMannequinBodyParams> {
  const face = faces[selection.face ?? ""];
  const eyeScale = eyes[selection.eye ?? ""];
  const noseHeight = noses[selection.nose ?? ""];
  return {
    ...(face?.faceWidth !== undefined && { faceWidth: face.faceWidth }),
    ...(face?.chinLength !== undefined && { chinLength: face.chinLength }),
    ...(eyeScale !== undefined && { eyeScale }),
    ...(noseHeight !== undefined && { noseHeight }),
  };
}

function bodyPresetId(id: string | undefined) {
  switch (id) {
    case "pose-run": return "run";
    case "pose-sit": return "sit-chair";
    case "pose-sword": return "sword-ready";
    default: return null;
  }
}

/** 몸만 선택하면 기존 손목을 유지하고, 전체 레시피는 몸과 손을 한 번에 합성한다. */
export function shaperPoseEdit({ bodypose, handpose }: Partial<ShaperPresetSelection>) {
  const body = findStudioMannequinPosePreset(bodyPresetId(bodypose));
  const hand = findStudioMannequinPosePreset(handpose);
  const hip = bodypose === "pose-hip";
  const standing = bodypose === "pose-stand";
  if (hand && studioMannequinPosePresetScope(hand) !== "hand-only") return null;
  if (!body && !hip && !standing && !hand) return null;
  return {
    presetId: hand?.id ?? body?.id ?? null,
    handId: hand?.id,
    hip,
    handOnly: !body && !hip && !standing,
    resolve(params: StudioMannequinBodyParams, current: StudioMannequinPose): StudioMannequinPose {
      let pose = current;
      if (body) pose = resolveStudioMannequinLibraryPresetPose(body, params, current);
      else if (hip) pose = resolveStudioMannequinWorkbenchPose("contrapposto", params, current);
      else if (standing) pose = createStudioMannequinRestPose();
      if (hand) return resolveStudioMannequinLibraryPresetPose(hand, params, pose);
      return { ...pose, joints: { ...pose.joints, ...extractStudioMannequinHandPose(current).joints } };
    },
  };
}
