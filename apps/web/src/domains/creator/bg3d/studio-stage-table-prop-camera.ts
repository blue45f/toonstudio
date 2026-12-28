import { PerspectiveCamera, Vector3 } from "three";
import type { StudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-definition";
import type { StudioStageInitialCamera } from "./studio-bg3d-stage-import";

/** 낮고 긴 소품은 정면에서 두께만 보인다. 검수한 시점에서 여덟 귀를 투영해 세로 컷에도 여백을 둔다. */
export function frameStageTableProp({ bounds, camera }: StudioBg3dEnvironmentAsset): StudioStageInitialCamera {
  const { position, target, fovDegrees } = camera;
  const lens = new PerspectiveCamera(fovDegrees, 1);
  lens.position.set(...position);
  lens.lookAt(...target);
  lens.updateMatrixWorld();
  const corner = new Vector3();
  let width = 0, height = 0, farDepth = 0;
  for (const x of [-bounds[0] / 2, bounds[0] / 2]) {
    for (const y of [0, bounds[1]]) {
      for (const z of [-bounds[2] / 2, bounds[2] / 2]) {
        corner.set(x, y, z).applyMatrix4(lens.matrixWorldInverse);
        farDepth = Math.max(farDepth, -corner.z);
        corner.applyMatrix4(lens.projectionMatrix);
        width = Math.max(width, Math.abs(corner.x));
        height = Math.max(height, Math.abs(corner.y));
      }
    }
  }
  return {
    position: [...position], target: [...target], fovDegrees,
    bundleFrame: { width: width / 0.86, height: height / 0.86, farDepth },
  };
}
