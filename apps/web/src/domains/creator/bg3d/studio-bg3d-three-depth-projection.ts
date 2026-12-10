import { OrthographicCamera, PerspectiveCamera } from "three";
import type { Camera } from "three";
import { isStudioBg3dDepthProjection } from "./studio-bg3d-depth-projection";
import type { StudioBg3dDepthProjection } from "./studio-bg3d-depth-projection";

/** GPU 제출 직전에 읽어 반환한다. readback을 기다리는 동안 카메라가 바뀌어도 의미가 고정된다. */
export function snapshotStudioBg3dDepthProjection(camera: Camera): StudioBg3dDepthProjection | undefined {
  if (!(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera)) return undefined;
  const projection: StudioBg3dDepthProjection = {
    kind: camera instanceof PerspectiveCamera ? "perspective" : "orthographic",
    nearMeters: camera.near,
    farMeters: camera.far,
  };
  return isStudioBg3dDepthProjection(projection) ? Object.freeze(projection) : undefined;
}
