import * as THREE from "three";

import { STUDIO_VRM_MATH_SCRATCH_LANES } from "../vrm/studio-vrm-math-scratch-pool";

const LENGTH_EPSILON = 1e-6;
const _ikScratchVec3 = STUDIO_VRM_MATH_SCRATCH_LANES.rigTwoBoneIk.vec3;
const _unitScratch = new THREE.Vector3();

export type TwoBoneLengths = readonly [upper: number, lower: number];

export interface TwoBoneTargetSolution {
  /** Inputs are defensively copied; callers retain ownership of every supplied vector. */
  readonly start: THREE.Vector3;
  readonly target: THREE.Vector3;
  /** Joint positions satisfying the authored lengths and a stable bend plane. */
  readonly elbow: THREE.Vector3;
  readonly end: THREE.Vector3;
  /** Equal to `end`; makes an unreachable target's clamped destination explicit. */
  readonly effectiveTarget: THREE.Vector3;
  readonly poleDirection: THREE.Vector3;
  readonly lengths: TwoBoneLengths;
  readonly inputDistance: number;
  readonly solvedDistance: number;
  readonly reachable: boolean;
  readonly clamped: boolean;
}

function isFiniteVector(vector: THREE.Vector3 | null | undefined): vector is THREE.Vector3 {
  return Boolean(vector)
    && Number.isFinite(vector!.x)
    && Number.isFinite(vector!.y)
    && Number.isFinite(vector!.z);
}

function validLength(value: number): boolean {
  return Number.isFinite(value) && value > LENGTH_EPSILON;
}

/** Normalizes without squaring the original magnitude, avoiding overflow for large finite inputs. */
function safeUnitDirection(
  candidate: THREE.Vector3,
  target: THREE.Vector3 = _ikScratchVec3[2]!,
): THREE.Vector3 | null {
  if (!isFiniteVector(candidate)) return null;
  const largestComponent = Math.max(
    Math.abs(candidate.x),
    Math.abs(candidate.y),
    Math.abs(candidate.z),
  );
  if (!Number.isFinite(largestComponent) || largestComponent === 0) return null;
  target.copy(candidate).multiplyScalar(1 / largestComponent);
  const length = Math.hypot(target.x, target.y, target.z);
  if (!Number.isFinite(length) || length === 0) return null;
  return target.multiplyScalar(1 / length);
}

function perpendicularUnitDirection(
  candidate: THREE.Vector3,
  axis: THREE.Vector3,
  target: THREE.Vector3 = _ikScratchVec3[2]!,
): THREE.Vector3 | null {
  const scaled = safeUnitDirection(candidate, _unitScratch);
  if (!scaled) return null;
  target.copy(scaled).addScaledVector(axis, -scaled.dot(axis));
  const perpendicularLength = Math.hypot(target.x, target.y, target.z);
  if (!Number.isFinite(perpendicularLength) || perpendicularLength <= 1e-10) return null;
  return target.multiplyScalar(1 / perpendicularLength);
}

/** Chooses a deterministic world axis least parallel to the target direction. */
function deterministicPerpendicular(
  axis: THREE.Vector3,
  target: THREE.Vector3 = _ikScratchVec3[2]!,
): THREE.Vector3 {
  const ax = Math.abs(axis.x);
  const ay = Math.abs(axis.y);
  const az = Math.abs(axis.z);
  if (ax <= ay && ax <= az) _unitScratch.set(1, 0, 0);
  else if (ay <= az) _unitScratch.set(0, 1, 0);
  else _unitScratch.set(0, 0, 1);
  return perpendicularUnitDirection(_unitScratch, axis, target) ?? target.set(0, 1, 0);
}

/**
 * Builds a stable model-local pole point for authoring a new chain. Existing rest-pose bend wins;
 * a straight chain falls back to a deterministic perpendicular instead of an axis-aligned `z + 1`
 * hint that can become collinear for common character rigs.
 */
export function createTwoBoneDefaultPoleTarget(
  start: readonly [number, number, number],
  middle: readonly [number, number, number],
  end: readonly [number, number, number],
): [number, number, number] {
  const startPoint = _ikScratchVec3[0]!.set(start[0], start[1], start[2]);
  const middlePoint = _ikScratchVec3[1]!.set(middle[0], middle[1], middle[2]);
  const endPoint = _ikScratchVec3[2]!.set(end[0], end[1], end[2]);
  if (![startPoint, middlePoint, endPoint].every(isFiniteVector)) return [0, 0, 1];
  const upperLength = startPoint.distanceTo(middlePoint);
  const lowerLength = middlePoint.distanceTo(endPoint);
  const axisDelta = endPoint.sub(startPoint);
  const bendInput = _unitScratch.copy(middlePoint).sub(startPoint);
  const axis = safeUnitDirection(axisDelta, _ikScratchVec3[0]!)
    ?? safeUnitDirection(bendInput, _ikScratchVec3[0]!)
    ?? _ikScratchVec3[0]!.set(1, 0, 0);
  const bendDirection = perpendicularUnitDirection(bendInput, axis, _ikScratchVec3[2]!)
    ?? deterministicPerpendicular(axis, _ikScratchVec3[2]!);
  const offset = Math.max(
    1,
    Number.isFinite(upperLength) ? upperLength : 0,
    Number.isFinite(lowerLength) ? lowerLength : 0,
  );
  return [
    middlePoint.x + bendDirection.x * offset,
    middlePoint.y + bendDirection.y * offset,
    middlePoint.z + bendDirection.z * offset,
  ];
}

function choosePoleDirection(
  start: THREE.Vector3,
  currentElbow: THREE.Vector3,
  axis: THREE.Vector3,
  pole?: THREE.Vector3,
): THREE.Vector3 {
  const offset = _ikScratchVec3[0]!;
  if (isFiniteVector(pole)) {
    const fromPole = perpendicularUnitDirection(offset.copy(pole).sub(start), axis, new THREE.Vector3());
    if (fromPole) return fromPole;
  }

  const fromCurrentBend = perpendicularUnitDirection(
    offset.copy(currentElbow).sub(start),
    axis,
    new THREE.Vector3(),
  );
  if (fromCurrentBend) return fromCurrentBend;
  return deterministicPerpendicular(axis, new THREE.Vector3());
}

/**
 * Engine-neutral analytic two-bone position solver expressed with Three's math value objects.
 *
 * `pole` is a point in the same coordinate space as the chain. Unreachable and over-folded
 * targets are clamped to the nearest stable triangle while preserving both authored lengths.
 * The function never mutates caller-owned vectors and performs no scene-graph writes.
 */
export function solveTwoBoneTarget(
  start: THREE.Vector3,
  elbow: THREE.Vector3,
  end: THREE.Vector3,
  target: THREE.Vector3,
  pole?: THREE.Vector3,
  lengths?: TwoBoneLengths,
): TwoBoneTargetSolution | null {
  if (![start, elbow, end, target].every(isFiniteVector)) return null;

  const measuredUpper = start.distanceTo(elbow);
  const measuredLower = elbow.distanceTo(end);
  const upperLength = lengths?.[0] ?? measuredUpper;
  const lowerLength = lengths?.[1] ?? measuredLower;
  if (!validLength(upperLength) || !validLength(lowerLength)) return null;

  const originalTargetOffset = _ikScratchVec3[0]!.copy(target).sub(start);
  const inputDistance = Math.hypot(
    originalTargetOffset.x,
    originalTargetOffset.y,
    originalTargetOffset.z,
  );
  if (!Number.isFinite(inputDistance)) return null;

  const fallbackDelta = _ikScratchVec3[2]!;
  const targetAxis = safeUnitDirection(originalTargetOffset, _ikScratchVec3[1]!)
    ?? safeUnitDirection(fallbackDelta.copy(end).sub(start), _ikScratchVec3[1]!)
    ?? safeUnitDirection(fallbackDelta.copy(elbow).sub(start), _ikScratchVec3[1]!)
    ?? _ikScratchVec3[1]!.set(1, 0, 0);

  const totalLength = upperLength + lowerLength;
  const rawMinimum = Math.abs(upperLength - lowerLength);
  // Perfect extension/folding removes the bend plane, so retain a scale-aware epsilon.
  const bendEpsilon = Math.min(
    Math.min(upperLength, lowerLength) * 0.25,
    Math.max(LENGTH_EPSILON, totalLength * 1e-6),
  );
  const minimumDistance = rawMinimum + bendEpsilon;
  const maximumDistance = totalLength - bendEpsilon;
  if (!(maximumDistance > minimumDistance)) return null;

  const solvedDistance = THREE.MathUtils.clamp(inputDistance, minimumDistance, maximumDistance);
  const distanceTolerance = Math.max(LENGTH_EPSILON, totalLength * 1e-7);
  const reachable = inputDistance >= rawMinimum - distanceTolerance
    && inputDistance <= totalLength + distanceTolerance;
  const clamped = Math.abs(solvedDistance - inputDistance) > distanceTolerance;
  const effectiveTarget = start.clone().addScaledVector(targetAxis, solvedDistance);
  const poleDirection = choosePoleDirection(start, elbow, targetAxis, pole);

  // Work in a normalized length domain. Directly subtracting `upper² - along²` loses most of the
  // short segment when a valid rig has a very large length ratio (for example 10,000 : 0.00001).
  // The factored projection and Heron product retain those small terms without overflowing.
  const lengthScale = Math.max(upperLength, lowerLength, solvedDistance);
  const normalizedUpper = upperLength / lengthScale;
  const normalizedLower = lowerLength / lengthScale;
  const normalizedDistance = solvedDistance / lengthScale;
  if (
    ![normalizedUpper, normalizedLower, normalizedDistance].every(Number.isFinite) ||
    normalizedDistance <= 0
  ) return null;
  const normalizedAlong = (
    normalizedDistance * normalizedDistance +
    (normalizedUpper - normalizedLower) * (normalizedUpper + normalizedLower)
  ) / (2 * normalizedDistance);
  const heronProduct = Math.max(
    0,
    (normalizedUpper + normalizedLower + normalizedDistance) *
    (-normalizedUpper + normalizedLower + normalizedDistance) *
    (normalizedUpper - normalizedLower + normalizedDistance) *
    (normalizedUpper + normalizedLower - normalizedDistance),
  );
  const along = normalizedAlong * lengthScale;
  const height = Math.sqrt(heronProduct) * lengthScale / (2 * normalizedDistance);
  if (!Number.isFinite(along) || !Number.isFinite(height)) return null;
  const solvedElbow = start.clone()
    .addScaledVector(targetAxis, along)
    .addScaledVector(poleDirection, height);

  if (!isFiniteVector(solvedElbow) || !isFiniteVector(effectiveTarget)) return null;
  return Object.freeze({
    start: start.clone(),
    target: target.clone(),
    elbow: solvedElbow,
    end: effectiveTarget.clone(),
    effectiveTarget,
    poleDirection,
    lengths: Object.freeze([upperLength, lowerLength]) as TwoBoneLengths,
    inputDistance,
    solvedDistance,
    reachable,
    clamped,
  });
}
