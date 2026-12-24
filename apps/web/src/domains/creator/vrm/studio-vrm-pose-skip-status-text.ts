import {
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  translateNow,
} from "@/shared/lib/i18n";

import type { StudioVrmPoseApplyPlan } from "./studio-vrm-pose-apply";

registerI18nLocaleEntries("ko", {
  "studio.vrmPoseSkip.lockedKept": "잠긴 관절 {count}개는 유지하고 포즈를 적용했어요.",
  "studio.vrmPoseSkip.lockedHeightOnly": "잠긴 관절 {count}개는 유지하고, 적용할 관절이 없어 높이만 반영했어요.",
  "studio.vrmPoseSkip.heightOnly": "적용할 수 있는 관절이 없어 높이만 반영했어요.",
});

registerI18nEnglishSourceEntries({
  "studio.vrmPoseSkip.lockedKept": "The pose was applied. Locked joints left as they were: {count}.",
  "studio.vrmPoseSkip.lockedHeightOnly": "Locked joints left as they were: {count}. No other joints could be posed, so only the height changed.",
  "studio.vrmPoseSkip.heightOnly": "None of the joints could be posed, so only the height changed.",
});

/** 자세를 입히며 건너뛴 관절의 안내. 알릴 것이 없으면 `undefined`다. */
export function skippedPoseBonesText(plan: StudioVrmPoseApplyPlan): string | undefined {
  const applied = plan.appliedBodyBones.length + plan.appliedFingerBones.length > 0;
  const count = plan.skippedLocked.length;
  if (count > 0) {
    return translateNow(applied ? "studio.vrmPoseSkip.lockedKept" : "studio.vrmPoseSkip.lockedHeightOnly", { count });
  }
  return !applied && plan.skippedMissing.length + plan.skippedInvalid.length > 0
    ? translateNow("studio.vrmPoseSkip.heightOnly")
    : undefined;
}
