import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../../studio-pose-presets";
import { readStudioVrmPoserShaperSurface, type StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import { createStudioVrmPoseApplyPlan } from "../../vrm/studio-vrm-pose-apply";
import { clampStudioVrmJointDegrees, mirrorStudioVrmPoseBones } from "../../vrm/studio-vrm-pose-editing";
import { studioVrmPoseHeightOnFloor } from "../../vrm/studio-vrm-pose-floor";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "../../vrm/studio-vrm-pose-translations";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "../../vrm/studio-vrm-preset-retarget";

import type { VRM } from "@pixiv/three-vrm";
import { resolveStudioVrmPresetFingers } from "../../vrm/studio-vrm-poser-helpers";
import { stripFingerBones, type PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** 독립 호스트도 선택과 반전을 순서대로 호출하지 않고, 선택한 카드에서 한 번에 몸 자세를 만든다. */
export function applyMirroredHostPreset(
  host: StudioVrmPoserHost, presetId: string, previousBones: Readonly<Record<string, unknown>>,
): string | null {
  const preset = EXTRA_POSE_PRESETS.find(item => item.id === presetId) ?? NATURAL_IDLE_POSES.find(item => item.id === presetId);
  const surface = readStudioVrmPoserShaperSurface(host);
  if (!preset || !surface.setCustomBones || !surface.setActivePoseId || !surface.setCustomYOffset || !surface.setPoseTranslations) {
    return translateBilingualPair("character.preset", "이 편집기에서는 좌우 반전 포즈를 적용할 수 없어요.", "This editor cannot mirror a pose.");
  }
  const vrm: VRM | null = host.vrm;
  const locked: readonly string[] = Array.isArray(host.lockedPoseBones) ? host.lockedPoseBones : [];
  const plan = createStudioVrmPoseApplyPlan({
    currentBones: {}, currentFingerEdits: host.fingerEdits ?? {}, lockedBones: locked,
    incomingBones: mirrorStudioVrmPoseBones(stripFingerBones(preset.bones), "all"),
    incomingFingerEdits: resolveStudioVrmPresetFingers(vrm, preset, { mirrored: true, lockedBones: locked }),
    isBoneAvailable: bone => !vrm?.humanoid?.getNormalizedBoneNode || Boolean(vrm.humanoid.getNormalizedBoneNode(bone)),
    clampRotation: host.jointLimitsEnabled
      ? (bone, axis, radians) => clampStudioVrmJointDegrees(bone, axis, radians * 180 / Math.PI) * Math.PI / 180
      : undefined,
  });
  if (!plan.appliedBodyBones.length) {
    return translateBilingualPair("character.preset", "좌우 반전을 적용할 수 있는 관절이 없어요.", "No joints are available to mirror.");
  }
  const turned: Record<string, unknown> = { ...retargetStudioVrmPresetPose(vrm, plan.bones) };
  for (const name of locked) if (Object.hasOwn(previousBones, name)) turned[name] = previousBones[name];
  const bones = fitStudioVrmPresetToBody(vrm, preset, { bones: turned as PoseBoneMap, fingerEdits: plan.fingerEdits }, { lockedBones: locked, mirrored: true });
  surface.setActivePoseId(preset.id);
  surface.setCustomBones(bones);
  surface.setFingerEdits?.(plan.fingerEdits);
  surface.setCustomYOffset(studioVrmPoseHeightOnFloor(vrm, { bones, fingerEdits: plan.fingerEdits }, { clearanceM: preset.clearanceM }));
  surface.setPoseTranslations(EMPTY_STUDIO_VRM_POSE_TRANSLATIONS);
  host.invalidateViewport?.();
  return null;
}
