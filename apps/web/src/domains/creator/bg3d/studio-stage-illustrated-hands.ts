import { MathUtils, Quaternion, Vector3 } from "three";

import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";
import type { StageHandFingerPoseSpec } from "./studio-stage-proportion-ik-rig";

type Side = "left" | "right";
type Rotation = readonly [number, number, number, number];
type FingerTurn = { jointKey: string; rotation: Rotation };
type RestJoint = StageJointDescriptorLike & {
  restPosition: readonly [number, number, number];
  restWorldRotation: Rotation;
};

const digits = [
  { name: "index", spread: 0.65, flex: -4 },
  { name: "middle", spread: 0.1, flex: 0 },
  { name: "ring", spread: -0.45, flex: 1 },
  { name: "pinky", spread: -1, flex: 3 },
  { name: "thumb", spread: 1, flex: 0 },
] as const;
const fistDegrees = [82, 168, 213] as const;
// 손끝이 손바닥에 닿은 뒤에는 첫 마디가 주로 굽고 끝마디는 살짝 펴진다. 각도는 손바닥 기준 누적값이다.
const contactDegrees = [1, 10, 13] as const;
// 허리에 얹는 손은 손끝을 완만한 부채꼴로 모으고 엄지를 검지 쪽으로 내린다.
const gatheredFlex = [0, 5, 9] as const;
const gatheredThumb = [[34, 12], [18, 10], [11, 9]] as const;
// 엄지 기저부는 손바닥에서 띄우고, 끝이 검지·중지의 바깥쪽을 비스듬히 덮도록 한다.
const thumbTargets = [[0.42, 0.65, 0.62], [0.46, 0.04, 0.93], [0.61, -0.78, 0.38]] as const;

function hasFrame(joint: StageJointDescriptorLike | undefined): joint is RestJoint {
  return Boolean(joint?.restPosition?.every(Number.isFinite) && joint.restWorldRotation?.every(Number.isFinite)
    && Math.hypot(...joint.restWorldRotation) > 1e-6);
}

function position(joint: RestJoint) {
  return new Vector3(...joint.restPosition);
}

/** 모델별 손목 기울기를 유지하고, 검지와 소지의 뿌리로 실제 손바닥 면을 찾는다. */
export function stagePalmBasis(joints: ReadonlyMap<string, StageJointDescriptorLike>, side: Side) {
  const prefix = `mixamorig${side}hand`;
  const wrist = joints.get(prefix);
  const index = joints.get(prefix + "index1");
  const middle = joints.get(prefix + "middle1");
  const little = joints.get(prefix + "pinky1");
  if (!hasFrame(wrist) || !hasFrame(index) || !hasFrame(middle) || !hasFrame(little)) return null;
  const sign = side === "left" ? 1 : -1;
  const forward = joints.has("ts_headcrown")
    ? new Vector3(sign, 0, 0)
    : position(middle).sub(position(wrist)).normalize();
  const across = position(index).sub(position(little)).normalize();
  const splayAxis = new Vector3().crossVectors(forward, across);
  if (splayAxis.lengthSq() < 1e-6) return null;
  splayAxis.normalize();
  across.crossVectors(splayAxis, forward);
  const palm = splayAxis.clone().multiplyScalar(sign);
  const bendAxis = new Vector3().crossVectors(forward, palm);
  return { forward, across, palm, splayAxis, bendAxis };
}

type Palm = NonNullable<ReturnType<typeof stagePalmBasis>>;

function angles(direction: Vector3, basis: Palm) {
  const x = direction.dot(basis.forward);
  const y = direction.dot(basis.across);
  return { az: Math.atan2(y, x), pitch: Math.atan2(direction.dot(basis.palm), Math.hypot(x, y)) };
}

function turn(basis: Palm, az: number, pitch: number) {
  return new Quaternion().setFromAxisAngle(basis.splayAxis, az)
    .multiply(new Quaternion().setFromAxisAngle(basis.bendAxis, pitch));
}

function fingerTarget(
  spec: StageHandFingerPoseSpec, digit: typeof digits[number], part: number,
  basis: Palm, source: Vector3, az: number, pitch: number, pressure: number,
) {
  // 음수 벌림의 끝 구간에서만 원본 모델의 벌어진 손끝을 정렬한다. 주먹·파지 기준각은 유지한다.
  const gather = MathUtils.clamp((-spec.spread01 - 0.15) / 0.15, 0, 1);
  if (digit.name === "thumb") {
    const target = thumbTargets[part];
    if (!target) return null;
    const direction = basis.forward.clone().multiplyScalar(target[0])
      .addScaledVector(basis.across, target[1]).addScaledVector(basis.palm, target[2]).normalize();
    const goal = angles(source.lerp(direction, spec.thumbOpposition01 / 0.88), basis);
    const close = gatheredThumb[part];
    if (!close) return null;
    const relax = gather * Math.max(0, 1 - spec.thumbOpposition01 / 0.72);
    // 엄지를 안쪽으로 접지 않은 상태에서는 검지가 지나갈 여유만큼만 바깥으로 비킨다.
    const clearance = MathUtils.smoothstep(pressure, 0, 1) * (1 - MathUtils.smoothstep(spec.thumbOpposition01, 0.18, 0.8));
    const azimuth = goal.az + MathUtils.degToRad(spec.spread01 * 11);
    return turn(basis,
      MathUtils.lerp(azimuth, MathUtils.degToRad(close[0]), relax) + MathUtils.degToRad(10 * clearance),
      MathUtils.lerp(goal.pitch, MathUtils.degToRad(close[1]), relax) - MathUtils.degToRad(5 * clearance));
  }
  // 주먹을 쥘수록 네 손가락은 모인다. 지목할 때의 검지는 기준 자세에 남은 굽힘도 편다.
  const point = spec.keepIndexExtended && digit.name === "index";
  const flex = point ? 3 + part * 2 : (fistDegrees[part] ?? 0) + digit.flex;
  const amount = spec.curl01;
  const spread = spec.spread01 * 14 * digit.spread * (1 - amount * 0.82);
  const relax = gather * (1 - amount);
  const close = MathUtils.degToRad((gatheredFlex[part] ?? 0) + digit.flex);
  return turn(basis,
    MathUtils.lerp(az * (1 - amount) + MathUtils.degToRad(spread), MathUtils.degToRad(digit.spread * 4.5), relax),
    MathUtils.lerp(MathUtils.lerp(pitch, close, relax), MathUtils.degToRad(flex), amount)
      - MathUtils.degToRad((contactDegrees[part] ?? 0) * pressure));
}

export function hasIllustratedHands(joints: readonly StageJointDescriptorLike[]): boolean {
  return joints.some(joint => /^ts_(?:head|portrait)crown$/iu.test(joint.name));
}

/**
 * 손가락 각도는 손바닥을 기준으로 한 누적값이다. 각 마디에 더할 때는 부모에서 이미
 * 적용한 회전을 제거하고, 해당 마디의 기준 축으로 바꿔 포즈 레이어에 전달한다.
 * 손끝이 닿는 주먹 자세(94%) 이후에만 압력을 분산한다. 검지를 편 제스처는 그대로 둔다.
 */
export function illustratedFingerTurns(
  joints: readonly StageJointDescriptorLike[], spec: StageHandFingerPoseSpec,
  pressure = spec.keepIndexExtended ? 0 : MathUtils.clamp((spec.curl01 - 0.94) / 0.06, 0, 1),
): FingerTurn[] | null {
  if (!hasIllustratedHands(joints)) return null;
  const named = new Map(joints.map(joint =>
    [joint.name.trim().toLowerCase().replace(/^mixamorig[:_.-]+/u, "mixamorig"), joint] as const));
  const result: FingerTurn[] = [];
  for (const side of ["left", "right"] as const) {
    if (spec.side !== "both" && spec.side !== side) continue;
    const basis = stagePalmBasis(named, side);
    if (!basis) return null;
    for (const digit of digits) {
      const prefix = `mixamorig${side}hand${digit.name}`;
      let parent = new Quaternion();
      for (let part = 0; part < 3; part++) {
        const bone = named.get(prefix + (part + 1));
        const next = named.get(prefix + (part + 2));
        if (!hasFrame(bone) || !hasFrame(next)) return null;
        const source = position(next).sub(position(bone));
        if (source.lengthSq() < 1e-14) return null;
        source.normalize();
        const { az, pitch } = angles(source, basis);
        const target = fingerTarget(spec, digit, part, basis, source, az, pitch, pressure);
        if (!target) return null;
        const delta = target.multiply(turn(basis, az, pitch).invert());
        const rest = new Quaternion(...bone.restWorldRotation).normalize();
        const offset = rest.clone().invert().multiply(parent.invert()).multiply(delta).multiply(rest).normalize();
        result.push({ jointKey: bone.key, rotation: offset.toArray() });
        parent = delta;
      }
    }
  }
  return result;
}
