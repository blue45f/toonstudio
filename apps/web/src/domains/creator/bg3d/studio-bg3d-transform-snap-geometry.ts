import type {
  StudioBg3dTransformConstraint,
  StudioBg3dTransformOrientation,
  StudioBg3dTransformSnapVec3,
} from "./studio-bg3d-transform-snap-planner";

export const STUDIO_BG3D_TRANSFORM_SNAP_MAX_WORLD_COORDINATE = 10_000;
const BASIS_LENGTH_TOLERANCE = 1e-4;
const BASIS_ORTHOGONAL_TOLERANCE = 1e-4;
const BASIS_HANDEDNESS_TOLERANCE = 2e-4;

export type SnapMutableVec3 = [number, number, number];
export type SnapAxisMask = readonly [boolean, boolean, boolean];

export interface CanonicalSnapBasis {
  readonly x: StudioBg3dTransformSnapVec3;
  readonly y: StudioBg3dTransformSnapVec3;
  readonly z: StudioBg3dTransformSnapVec3;
}

export function canonicalSnapNumber(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

export function finiteSnapInRange(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= minimum &&
    value <= maximum;
}

export function nonNegativeSafeSnapInteger(value: unknown, maximum: number): value is number {
  return Number.isSafeInteger(value) && finiteSnapInRange(value, 0, maximum);
}

export function readSnapVec3(
  value: unknown,
  maximumAbsoluteComponent = STUDIO_BG3D_TRANSFORM_SNAP_MAX_WORLD_COORDINATE,
): StudioBg3dTransformSnapVec3 | null {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !value.every((component) => (
      finiteSnapInRange(component, -maximumAbsoluteComponent, maximumAbsoluteComponent)
    ))
  ) return null;
  return Object.freeze([
    canonicalSnapNumber(value[0]),
    canonicalSnapNumber(value[1]),
    canonicalSnapNumber(value[2]),
  ] as const);
}

export function snapTuple(value: SnapMutableVec3): StudioBg3dTransformSnapVec3 {
  return Object.freeze([
    canonicalSnapNumber(value[0]),
    canonicalSnapNumber(value[1]),
    canonicalSnapNumber(value[2]),
  ] as const);
}

export function snapAdd(
  left: StudioBg3dTransformSnapVec3,
  right: StudioBg3dTransformSnapVec3,
): SnapMutableVec3 {
  return [left[0] + right[0], left[1] + right[1], left[2] + right[2]];
}

export function snapSubtract(
  left: StudioBg3dTransformSnapVec3,
  right: StudioBg3dTransformSnapVec3,
): SnapMutableVec3 {
  return [left[0] - right[0], left[1] - right[1], left[2] - right[2]];
}

export function snapMultiply(value: StudioBg3dTransformSnapVec3, scalar: number): SnapMutableVec3 {
  return [value[0] * scalar, value[1] * scalar, value[2] * scalar];
}

export function snapDot(
  left: StudioBg3dTransformSnapVec3,
  right: StudioBg3dTransformSnapVec3,
): number {
  return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
}

export function snapCross(
  left: StudioBg3dTransformSnapVec3,
  right: StudioBg3dTransformSnapVec3,
): SnapMutableVec3 {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0],
  ];
}

export function snapLength(value: StudioBg3dTransformSnapVec3): number {
  return Math.hypot(value[0], value[1], value[2]);
}

export function snapDistanceSquared(
  left: StudioBg3dTransformSnapVec3,
  right: StudioBg3dTransformSnapVec3,
): number {
  const delta = snapSubtract(left, right);
  return snapDot(delta, delta);
}

export function normalizeSnapUnitVector(value: unknown): StudioBg3dTransformSnapVec3 | null {
  const vector = readSnapVec3(value, 1_000_000);
  if (!vector) return null;
  const vectorLength = snapLength(vector);
  if (
    !Number.isFinite(vectorLength) ||
    Math.abs(vectorLength - 1) > BASIS_LENGTH_TOLERANCE
  ) return null;
  return snapTuple([
    vector[0] / vectorLength,
    vector[1] / vectorLength,
    vector[2] / vectorLength,
  ]);
}

export function readSnapSurfaceNormal(value: unknown): StudioBg3dTransformSnapVec3 | null {
  const vector = readSnapVec3(value, 1_000_000);
  if (!vector) return null;
  const vectorLength = snapLength(vector);
  if (!Number.isFinite(vectorLength) || vectorLength < 1e-8) return null;
  return snapTuple([
    vector[0] / vectorLength,
    vector[1] / vectorLength,
    vector[2] / vectorLength,
  ]);
}

const GLOBAL_BASIS: CanonicalSnapBasis = Object.freeze({
  x: Object.freeze([1, 0, 0] as const),
  y: Object.freeze([0, 1, 0] as const),
  z: Object.freeze([0, 0, 1] as const),
});

export function readSnapOrientation(value: unknown): {
  readonly space: "global" | "local";
  readonly basis: CanonicalSnapBasis;
} | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const candidate = value as Partial<StudioBg3dTransformOrientation>;
  if (candidate.space === "global") {
    return Object.freeze({ space: "global" as const, basis: GLOBAL_BASIS });
  }
  if (candidate.space !== "local" || !("axes" in candidate)) return null;
  const axes = candidate.axes;
  if (typeof axes !== "object" || axes === null || Array.isArray(axes)) return null;
  const x = normalizeSnapUnitVector(axes.x);
  const y = normalizeSnapUnitVector(axes.y);
  const z = normalizeSnapUnitVector(axes.z);
  if (!x || !y || !z) return null;
  if (
    Math.abs(snapDot(x, y)) > BASIS_ORTHOGONAL_TOLERANCE ||
    Math.abs(snapDot(x, z)) > BASIS_ORTHOGONAL_TOLERANCE ||
    Math.abs(snapDot(y, z)) > BASIS_ORTHOGONAL_TOLERANCE
  ) return null;
  const handedness = snapDot(snapCross(x, y), z);
  if (
    !Number.isFinite(handedness) ||
    Math.abs(handedness - 1) > BASIS_HANDEDNESS_TOLERANCE
  ) return null;
  return Object.freeze({
    space: "local" as const,
    basis: Object.freeze({ x, y, z }),
  });
}

export function readSnapConstraint(value: unknown): StudioBg3dTransformConstraint | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const candidate = value as Partial<StudioBg3dTransformConstraint>;
  if (candidate.kind === "free") return Object.freeze({ kind: "free" as const });
  if (
    candidate.kind === "axis" &&
    (candidate.axis === "x" || candidate.axis === "y" || candidate.axis === "z")
  ) {
    return Object.freeze({ kind: "axis" as const, axis: candidate.axis });
  }
  if (
    candidate.kind === "plane" &&
    (
      candidate.excludedAxis === "x" ||
      candidate.excludedAxis === "y" ||
      candidate.excludedAxis === "z"
    )
  ) {
    return Object.freeze({
      kind: "plane" as const,
      excludedAxis: candidate.excludedAxis,
    });
  }
  return null;
}

export function snapConstraintMask(constraint: StudioBg3dTransformConstraint): SnapAxisMask {
  if (constraint.kind === "free") return [true, true, true];
  if (constraint.kind === "axis") {
    return [
      constraint.axis === "x",
      constraint.axis === "y",
      constraint.axis === "z",
    ];
  }
  return [
    constraint.excludedAxis !== "x",
    constraint.excludedAxis !== "y",
    constraint.excludedAxis !== "z",
  ];
}

export function toSnapBasisCoordinates(
  value: StudioBg3dTransformSnapVec3,
  basis: CanonicalSnapBasis,
): SnapMutableVec3 {
  return [snapDot(value, basis.x), snapDot(value, basis.y), snapDot(value, basis.z)];
}

export function fromSnapBasisCoordinates(
  value: StudioBg3dTransformSnapVec3,
  basis: CanonicalSnapBasis,
): SnapMutableVec3 {
  const x = snapMultiply(basis.x, value[0]);
  const y = snapMultiply(basis.y, value[1]);
  const z = snapMultiply(basis.z, value[2]);
  return [x[0] + y[0] + z[0], x[1] + y[1] + z[1], x[2] + y[2] + z[2]];
}

export function constrainSnapDelta(
  deltaWorld: StudioBg3dTransformSnapVec3,
  basis: CanonicalSnapBasis,
  mask: SnapAxisMask,
): StudioBg3dTransformSnapVec3 {
  const coordinates = toSnapBasisCoordinates(deltaWorld, basis);
  return snapTuple(fromSnapBasisCoordinates([
    mask[0] ? coordinates[0] : 0,
    mask[1] ? coordinates[1] : 0,
    mask[2] ? coordinates[2] : 0,
  ], basis));
}

export function snapWithinWorldBounds(value: StudioBg3dTransformSnapVec3): boolean {
  return value.every((component) => (
    finiteSnapInRange(
      component,
      -STUDIO_BG3D_TRANSFORM_SNAP_MAX_WORLD_COORDINATE,
      STUDIO_BG3D_TRANSFORM_SNAP_MAX_WORLD_COORDINATE,
    )
  ));
}
