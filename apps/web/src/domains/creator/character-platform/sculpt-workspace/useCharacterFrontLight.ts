import { useLayoutEffect, useState } from "react";

import { applyFrontLightLockToScene } from "./character-camera-optics-metrics";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

/** 가로 화면의 보기 탭을 닫아도 같은 작업실에서 조명 고정을 유지한다. */
export function useCharacterFrontLight(h: StudioVrmPoserHost) {
  const [locked, setLocked] = useState(false);
  const scene: Parameters<typeof applyFrontLightLockToScene>[0] = h.captureRef?.current?.scene;
  const camera: { position?: Parameters<typeof applyFrontLightLockToScene>[1] } | null | undefined = h.captureRef?.current?.camera;
  const invalidate: (() => void) | undefined = h.invalidateViewport;
  useLayoutEffect(() => {
    if (!locked || !scene || !camera?.position) return;
    if (applyFrontLightLockToScene(scene, camera.position, true)) invalidate?.();
    return () => {
      if (applyFrontLightLockToScene(scene, null, false)) invalidate?.();
    };
  }, [locked, scene, camera, invalidate]);
  return { locked, toggle: () => setLocked((value) => !value) };
}
