import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";

import { createStudioVrmGripContactPasses } from "./studio-vrm-grip-contact-passes";
import { markStudioVrmShadowMapDirty } from "./studio-vrm-shadow-dirty";
import { useStudioVrmIdleGripClearance } from "./use-studio-vrm-idle-grip-clearance";

import type { VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import type { PropInstance } from "./studio-vrm-props";
import type { StudioVrmGripFrameIntent } from "./use-studio-vrm-grip-intent";
import type { VRM } from "@pixiv/three-vrm";

// Base pose (-3), prop IK (-2), contact (-1.5), then raw-skeleton commit (-1).
const STUDIO_VRM_GRIP_CONTACT_PRIORITY = -1.5;
const NO_LOCKS: readonly string[] = [];

export function StudioVrmGripContactRefine({ vrm, items, metrics, rigRevision, lockedBones = NO_LOCKS, disabled = false, capturePaused = false, idleGripPoseId, gripIntent }: {
  vrm: VRM;
  items: readonly PropInstance[];
  metrics: VrmPropRigMetrics;
  rigRevision?: number;
  lockedBones?: readonly string[];
  disabled?: boolean;
  capturePaused?: boolean;
  idleGripPoseId?: string;
  gripIntent?: StudioVrmGripFrameIntent;
}) {
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const gripFrame = useStudioVrmIdleGripClearance(vrm, items, metrics, lockedBones, disabled ? undefined : idleGripPoseId, rigRevision, capturePaused, gripIntent);
  const passes = useMemo(() => {
    void rigRevision;
    return disabled ? [] : createStudioVrmGripContactPasses(vrm, items, metrics, lockedBones);
  }, [disabled, items, lockedBones, metrics, rigRevision, vrm]);
  // Release old passes before the new frame callbacks run, including StrictMode replay.
  useLayoutEffect(() => {
    invalidate();
    return () => {
      let changed = false;
      passes.forEach((pass) => { changed = pass.release() || changed; });
      if (changed) {
        vrm.humanoid?.update();
        vrm.scene.updateMatrixWorld(true);
        markStudioVrmShadowMapDirty(gl);
        invalidate();
      }
    };
  }, [gl, invalidate, passes, vrm]);
  const nextFinger = useRef(0);
  const scheduled = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLayoutEffect(() => {
    nextFinger.current = 0;
    return () => {
      if (scheduled.current !== null) clearTimeout(scheduled.current);
      scheduled.current = null;
    };
  }, [capturePaused, idleGripPoseId, passes]);

  function advanceFingers() {
    // 소품의 첫 표면 맞춤은 손가락 단위로 나누고, 완료된 손은 같은 프레임에 소품과 함께 표시한다.
    const deadline = gripFrame.deadline() ?? Infinity;
    let index = nextFinger.current;
    while (index < passes.length) {
      const pass = passes[index]!;
      if (deadline !== Infinity && pass.runUntil) {
        if (!pass.runUntil(deadline)) break;
      } else pass.run();
      index++;
      // runUntil은 기한이 지나면 새 탐색을 멈추고 캐시만 확인한다. 느린 프레임에서도 이미 맞춘 손가락은 끝까지 확인한다.
      if (!passes[index]?.runUntil && performance.now() >= deadline) break;
    }
    const done = index === passes.length;
    nextFinger.current = done ? 0 : index;
    return done;
  }

  function scheduleWork() {
    if (scheduled.current !== null) return;
    // 계산 도중에는 화면이 바뀌지 않는다. 포인터 이벤트 사이에서 계속 계산하고 완성된 자세만 그린다.
    scheduled.current = setTimeout(() => {
      scheduled.current = null;
      gripFrame.advanceArms();
      const done = advanceFingers();
      gripFrame.finishFrame(done, false);
      if (gripFrame.hasWork(done)) scheduleWork(); else { markStudioVrmShadowMapDirty(gl); invalidate(); }
    }, 0);
  }

  useFrame(() => {
    if (capturePaused) return;
    const done = advanceFingers();
    gripFrame.finishFrame(done, true);
    if (gripFrame.hasWork(done)) scheduleWork();
  }, STUDIO_VRM_GRIP_CONTACT_PRIORITY);
  return null;
}
