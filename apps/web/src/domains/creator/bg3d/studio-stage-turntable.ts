import type { Object3D } from "three";

import { attachStageDisplaySurfaces } from "./studio-stage-display-surfaces";
import { canCombineStageProp } from "./studio-stage-prop-search";

/** GLB를 회전하며 볼 때만 원본을 대체한다. 카메라 맞춤과 자원 회수는 원본 기준이다. */
export function prepareStageTurntable(url: string, object: Object3D, stand: Object3D) {
  if (object.animations.length || !canCombineStageProp({ url })) return;
  return attachStageDisplaySurfaces(object, stand);
}
