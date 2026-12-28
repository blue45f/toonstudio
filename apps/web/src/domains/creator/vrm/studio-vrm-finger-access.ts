import type { VRM } from "@pixiv/three-vrm";

import { isStudioHumanoidBoneName } from "./humanoid-bones";
import type { StudioVrmFingerName } from "./studio-vrm-finger-curl";
import { createStudioVrmFingerCurlPose } from "./studio-vrm-hand-poses";

/** 엄지는 중간 마디 대신 손허리뼈가 있다. 기본·고급 편집 모두 실제로 굽히는 마디를 기준으로 센다. */
export function studioVrmFingerAccess(
  rig: VRM["humanoid"] | undefined,
  side: "left" | "right",
  finger: StudioVrmFingerName,
  locked?: readonly string[],
  fixed?: readonly string[],
) {
  const bones = Object.keys(createStudioVrmFingerCurlPose(side, 0, finger)).filter(isStudioHumanoidBoneName);
  const present = typeof rig?.getNormalizedBoneNode === "function"
    ? bones.filter(name => rig.getNormalizedBoneNode(name)) : bones;
  const editable = present.filter(name => !fixed?.includes(name));
  const free = editable.filter(name => !locked?.includes(name));
  return {
    present, editable, free,
    canRead: free.some(name => name.endsWith("Proximal")),
  };
}
