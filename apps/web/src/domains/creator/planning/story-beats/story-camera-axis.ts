import type { PlotrCameraSide, StoryThreeDBlockingState } from "./story-beat-types";

const radians = Math.PI / 180;
function geometry(blocking: StoryThreeDBlockingState) {
  const [a, b] = blocking.actors;
  const dx = b.x - a.x, dz = b.z - a.z;
  const angle = blocking.cameraAzimuthDeg * radians;
  return { dx, dz, side: dx * Math.cos(angle) - dz * Math.sin(angle) };
}

/** 배우 축을 기준으로 한 카메라 반구. 각도 부호나 화면 좌우로 추정하지 않는다. */
export function storyCameraSide(blocking: StoryThreeDBlockingState): PlotrCameraSide {
  const { dx, dz, side } = geometry(blocking);
  const axisLength = Math.hypot(dx, dz);
  if (axisLength <= 0.01 || Math.abs(side / axisLength) <= 1 / 64) return "center";
  return side > 0 ? "right" : "left";
}

export type StoryCameraAxisComparison = "unavailable" | "safe" | "crossed";

export function compareStoryCameraAxis(
  previous: StoryThreeDBlockingState | null | undefined,
  current: StoryThreeDBlockingState,
): StoryCameraAxisComparison {
  if (!previous || previous.actors.some((actor, index) => {
    const other = current.actors[index];
    return !other || actor.id !== other.id || Math.abs(actor.x - other.x) > 0.0001 || Math.abs(actor.z - other.z) > 0.0001;
  })) return "unavailable";
  const before = storyCameraSide(previous);
  const after = storyCameraSide(current);
  if (before === "center" || after === "center") return "unavailable";
  return before === after ? "safe" : "crossed";
}

export function crossesStoryCameraAxis(previous: StoryThreeDBlockingState, current: StoryThreeDBlockingState): boolean {
  return compareStoryCameraAxis(previous, current) === "crossed";
}

export function reflectStoryCameraAxis(blocking: StoryThreeDBlockingState): StoryThreeDBlockingState {
  const { dx, dz } = geometry(blocking);
  const length = dx * dx + dz * dz;
  if (length < 0.0001) return blocking;
  const angle = blocking.cameraAzimuthDeg * radians;
  const x = Math.sin(angle), z = Math.cos(angle);
  const projection = (x * dx + z * dz) / length;
  const reflected = Math.atan2(2 * projection * dx - x, 2 * projection * dz - z) / radians;
  return { ...blocking, cameraAzimuthDeg: (reflected + 360) % 360 };
}
