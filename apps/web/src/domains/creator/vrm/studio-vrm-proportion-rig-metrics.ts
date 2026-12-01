import type { StudioHumanoidBoneName } from "../studio-humanoid-bones";
import type {
  StudioVrmBoneHierarchySnapshot,
  StudioVrmProportionBoneTarget,
  StudioVrmProportionMetrics,
  StudioVrmVec3,
} from "./studio-vrm-proportion-core";

type WrittenPosition = {
  readonly boneName: StudioHumanoidBoneName;
  /** Root-local position after proportion writes and before the authored pose is reapplied. */
  readonly position: StudioVrmVec3;
};

function distanceBetweenPositions(a: StudioVrmVec3, b: StudioVrmVec3) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Derives the proportion-rig receipt metrics from the transforms that were actually written, not
 * an axis-only model (extracted from studio-vrm-proportion-rig-runtime, behaviour unchanged).
 */
export function resolveActualProportionMetrics(
  worldPositions: readonly WrittenPosition[],
  targets: ReadonlyMap<StudioHumanoidBoneName, StudioVrmProportionBoneTarget>,
  snapshot: StudioVrmBoneHierarchySnapshot
): StudioVrmProportionMetrics {
  const positions = new Map(
    worldPositions.map((entry) => [entry.boneName, entry.position] as const)
  );
  const head = positions.get("head");
  const hips = positions.get("hips");
  const foot = positions.get("leftFoot") ?? positions.get("rightFoot");
  const shoulder = positions.get("leftShoulder") ?? positions.get("leftUpperArm");
  const otherShoulder = positions.get("rightShoulder") ?? positions.get("rightUpperArm");
  const upperArm = positions.get("leftUpperArm");
  const upperLeg = positions.get("leftUpperLeg") ?? positions.get("rightUpperLeg");
  const hand = positions.get("leftHand");
  const headLength = snapshot.headLength * (targets.get("head")?.scale ?? 1);
  const totalHeight = (head?.[1] ?? 0) + headLength;

  return {
    totalHeight,
    headLength,
    headUnits: headLength > 0 ? totalHeight / headLength : 0,
    footHeight: foot?.[1] ?? 0,
    hipsHeight: hips?.[1] ?? 0,
    legLength: upperLeg && foot ? distanceBetweenPositions(upperLeg, foot) : 0,
    armLength: upperArm && hand ? distanceBetweenPositions(upperArm, hand) : 0,
    shoulderSpan:
      shoulder && otherShoulder ? distanceBetweenPositions(shoulder, otherShoulder) : 0,
  };
}
