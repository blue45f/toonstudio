import { useLayoutEffect, useMemo } from "react";

import { createStudioVrmGripIntent } from "./studio-vrm-grip-settlement";
import { idleGripClearanceItems } from "./studio-vrm-idle-grip-body-clearance";

import type { VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import type { PropInstance } from "./studio-vrm-props";
import type { VRM } from "@pixiv/three-vrm";

function createGripFrameIntent(
  vrm: VRM, eligible: readonly PropInstance[], locked: readonly string[], rigRevision: number | undefined,
) {
  // 한 장착 세대가 자기 대기자를 소유한다. 같은 VRM이라도 이전 세대의 캡처를 완료할 수 없다.
  return { ...createStudioVrmGripIntent(vrm), eligible, locked, rigRevision };
}

export function useStudioVrmGripIntent(
  vrm: VRM | null, items: readonly PropInstance[], metrics: VrmPropRigMetrics,
  locked: readonly string[], poseId: string | undefined, rigRevision: number | undefined,
) {
  const intent = useMemo(() => {
    if (!vrm) return undefined;
    const eligible = idleGripClearanceItems(items, metrics, poseId);
    if (!eligible.length) return undefined;
    return createGripFrameIntent(vrm, eligible, locked, rigRevision);
  }, [vrm, items, metrics, locked, poseId, rigRevision]);
  useLayoutEffect(() => intent?.publish(), [intent]);
  return intent;
}

export type StudioVrmGripFrameIntent = NonNullable<ReturnType<typeof useStudioVrmGripIntent>>;
