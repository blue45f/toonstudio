import { studioBg3dFocalLengthToFovDegrees } from "../contracts/studio-bg3d-lens-math";
import { resolveStudioBg3dMinimumOrbitDistance } from "./studio-bg3d-camera-application";
import { STUDIO_BG3D_CAMERA_MAX_WORLD_COORDINATE } from "./studio-bg3d-camera-framing";
import {
  createStudioBg3dCameraUpForDutchRoll,
  readStudioBg3dCameraDutchRollDegrees,
  resolveStudioBg3dCameraDistanceLimits,
} from "./studio-bg3d-camera-orientation";

import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";

interface StoryCamera {
  readonly focalMm: number;
  readonly azimuth: number;
  readonly elevation: number;
}

/** StoryThreeDBlockingStrip의 슬라이더 범위를 벗어나거나 중복된 값은 적용하지 않는다. */
export function readStudioBg3dStoryCamera(search: string): StoryCamera | null {
  const params = new URLSearchParams(search);
  function read(key: keyof StoryCamera, min: number, max: number) {
    const values = params.getAll(key);
    const raw = values[0];
    if (values.length !== 1 || !raw || !/^-?\d{1,3}(?:\.\d{1,6})?$/.test(raw)) return null;
    const value = Number(raw);
    return value >= min && value <= max ? value : null;
  }
  const focalMm = read("focalMm", 24, 85);
  const azimuth = read("azimuth", -160, 160);
  const elevation = read("elevation", -30, 60);
  return focalMm === null || azimuth === null || elevation === null
    ? null
    : { focalMm, azimuth, elevation };
}

function inWorld(value: number) {
  return Number.isFinite(value) && Math.abs(value) <= STUDIO_BG3D_CAMERA_MAX_WORLD_COORDINATE;
}

/** 현재 주시점·거리·롤은 그대로 두고 콘티의 방위각, 고도와 초점거리만 가져온다. */
export function projectStudioBg3dStoryCamera(
  live: StudioBg3dCameraSettings,
  story: StoryCamera,
): StudioBg3dCameraSettings | null {
  if (live.projection === "orthographic" || !live.position.every(inWorld) || !live.target.every(inWorld)) {
    return null;
  }
  const [x, y, z] = live.target;
  const radius = Math.hypot(live.position[0] - x, live.position[1] - y, live.position[2] - z);
  const limits = resolveStudioBg3dCameraDistanceLimits(live.position, live.target);
  if (radius < resolveStudioBg3dMinimumOrbitDistance(live.nearClip) || radius > limits.maxOrbitDistance) {
    return null;
  }
  const yaw = story.azimuth * Math.PI / 180;
  const pitch = story.elevation * Math.PI / 180;
  const horizontal = radius * Math.cos(pitch);
  const position: StudioBg3dCameraSettings["position"] = [
    x + horizontal * Math.sin(yaw),
    y + radius * Math.sin(pitch),
    z + horizontal * Math.cos(yaw),
  ];
  if (!position.every(inWorld)) return null;
  const up = createStudioBg3dCameraUpForDutchRoll(
    { position, target: live.target },
    readStudioBg3dCameraDutchRollDegrees(live),
  );
  if (!up) return null;
  return { ...live, position, up, fovDegrees: studioBg3dFocalLengthToFovDegrees(story.focalMm) };
}
