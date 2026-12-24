/**
 * 웹툰 포즈 프리셋(휴머노이드 관절 오일러 deg) → 데생 인형 포즈(rad) 어댑터.
 *
 * - 관절 각도는 `studio-webtoon-pose-mannequin-joints.ts`가 정하고, 여기서 정규화한다.
 * - 골반 높이는 rest 그대로 둔다. 접지는 적용 시점에 현재 체형으로 다시 계산한다
 *   (`resolveWebtoonPresetGroundSpec` + `groundStudioMannequinPoseForSupport`).
 */

import {
  STUDIO_MANNEQUIN_DEFAULT_GROUND_SPEC,
  type StudioMannequinPoseGroundSpec,
} from "./studio-mannequin-pose-ground-contact";
import {
  createStudioMannequinRestPose,
  normalizeStudioMannequinPose,
  type StudioMannequinPose,
} from "./studio-mannequin-poses";
import { resolveWebtoonPresetMannequinJoints } from "./studio-webtoon-pose-mannequin-joints";
import { STUDIO_WEBTOON_POSE_MANNEQUIN_OVERRIDES } from "./studio-webtoon-pose-mannequin-overrides";

import type { CharacterFullBodyPosePreset } from "./studio-3d-advanced-poses-library";

export function convertWebtoonPresetToMannequinPose(
  preset: CharacterFullBodyPosePreset,
): StudioMannequinPose {
  // 웹툰 프리셋에는 골반 오프셋이 없으므로 rest 위치를 유지한다(접지는 적용 시점 계산).
  return normalizeStudioMannequinPose({
    ...createStudioMannequinRestPose(),
    joints: resolveWebtoonPresetMannequinJoints(preset),
  });
}

/** 웹툰 프리셋의 지지 방식. 정본이 없으면 발로 선 자세로 본다. */
export function resolveWebtoonPresetGroundSpec(
  preset: Pick<CharacterFullBodyPosePreset, "id">,
): StudioMannequinPoseGroundSpec {
  return Object.hasOwn(STUDIO_WEBTOON_POSE_MANNEQUIN_OVERRIDES, preset.id)
    ? STUDIO_WEBTOON_POSE_MANNEQUIN_OVERRIDES[preset.id]?.ground ?? STUDIO_MANNEQUIN_DEFAULT_GROUND_SPEC
    : STUDIO_MANNEQUIN_DEFAULT_GROUND_SPEC;
}
