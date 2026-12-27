import { MathUtils, Quaternion, Vector3 } from "three";

import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";
import type { StageHandFingerPoseSpec } from "./studio-stage-proportion-ik-rig";

type Side = "left" | "right";
type Rotation = readonly [number, number, number, number];
type FingerTurn = { jointKey: string; rotation: Rotation };
type RestJoint = StageJointDescriptorLike & {
  restPosition: readonly [number, number, number];
  restWorldRotation: Rotation;
  readonly thumbContact?: number;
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
export function stagePalmBasis(joints: ReadonlyMap<string, StageJointDescriptorLike>, side: Side, alignPalm = false) {
  const prefix = `mixamorig${side}hand`;
  const wrist = joints.get(prefix);
  const index = joints.get(prefix + "index1");
  const middle = joints.get(prefix + "middle1");
  const little = joints.get(prefix + "pinky1");
  if (!hasFrame(wrist) || !hasFrame(index) || !hasFrame(middle) || !hasFrame(little)) return null;
  const sign = side === "left" ? 1 : -1;
  const forward = !alignPalm && joints.has("ts_headcrown")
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

export type IllustratedHandValues = Omit<StageHandFingerPoseSpec, "side"> & {
  readonly gesture?: "open" | "victory" | "flat";
};
type Gesture = IllustratedHandValues;

export const STAGE_CLOSED_FIST = {
  curl01: 0.94, spread01: -0.15, thumbOpposition01: 0.88,
} as const satisfies Gesture;

export const STAGE_INDEX_POINT = {
  curl01: 0.9, spread01: 0, thumbOpposition01: 0.72, keepIndexExtended: true,
} as const satisfies Gesture;

export const STAGE_FLAT_HAND = {
  gesture: "flat", curl01: 0, spread01: 0.36, thumbOpposition01: 0,
} as const satisfies Gesture;

export const STAGE_VICTORY_HAND = {
  gesture: "victory", curl01: 0.9, spread01: 0.72, thumbOpposition01: 1,
} as const satisfies Gesture;

/** 손끝이 손바닥에 닿는 주먹 자세 이후부터 압력을 나눈다. 검지를 펼 때는 누르지 않는다. */
export function handContactPressure(spec: Gesture) {
  return spec.keepIndexExtended ? 0 : MathUtils.clamp((spec.curl01 - STAGE_CLOSED_FIST.curl01) / (1 - STAGE_CLOSED_FIST.curl01), 0, 1);
}

// 검지 끝이 앞을 지날 때만 엄지를 옆으로 빼고, 검지가 손바닥으로 접히면 자연스럽게 덮는다.
// 엄지를 편 채 쥐면 엄지 뿌리에서 더 비키고 끝마디에서는 덜 벌려 손끝이 멀어지지 않게 한다.
function thumbMotion(spec: Gesture, fixedPressure?: number) {
  const { curl01: curl, thumbOpposition01: opposition } = spec;
  const { smoothstep, lerp } = MathUtils;
  if (fixedPressure !== undefined || spec.keepIndexExtended) {
    const lift = smoothstep(fixedPressure ?? 0, 0, 1) * (1 - smoothstep(opposition, 0.18, 0.8));
    return { outward: 10 * lift, tilt: 5 * lift, base: 0 };
  }
  // 휴대폰과 펜을 쥐는 각도에서는 정해진 접점을 지킨다.
  const tucked = smoothstep(opposition, 0.56, 0.82);
  const start = lerp(0.4, 0.56, smoothstep(opposition, 0.3, 0.64));
  const end = lerp(0.94, 0.78, tucked * (1 - smoothstep(opposition, 0.82, 0.94)));
  const roll = smoothstep(opposition, 0.18, 0.5);
  const cross = lerp(lerp(0.35, 0.72, roll), 0.5, tucked);
  const settle = smoothstep(curl, 0.7, end);
  const closing = smoothstep(curl, start, 0.7);
  const lift = closing * lerp(cross, 1 - smoothstep(opposition, 0.22, 0.8), settle);
  // 검지를 모으면 엄지와 더 가까워진다. 벌림 각도를 늘려도 바깥쪽 한계를 넘지 않게 한다.
  const narrow = (1 - smoothstep(spec.spread01, -0.3, 0.2)) * roll
    * (1 - smoothstep(opposition, 0.64, 0.82));
  const dodge = 0.72 * narrow * closing * (1 - lift);
  return {
    outward: 10 * (lift + dodge),
    tilt: lerp(5, -3, tucked) * lift - 2 * dodge,
    base: lift * settle * (1 - smoothstep(opposition, 0.1, 0.5)),
  };
}

/** 손뼈에 남아 있는 굽힘과 엄지의 앞쪽 돌출을 줄여 손바닥끼리 맞댈 면을 만든다. */
function flatFinger(
  spec: Gesture, digit: typeof digits[number], part: 0 | 1 | 2, basis: Palm, source: Vector3,
) {
  const { degToRad } = MathUtils;
  const thumb = digit.name === "thumb";
  const spread = spec.spread01 - STAGE_FLAT_HAND.spread01;
  const wide = { index: 9, middle: 2, ring: -5, pinky: -12, thumb: [49, 42, 35][part] }[digit.name];
  const pitch = thumb ? [-13, -9, -5][part] : [-3, -1, 2][part];
  const rest = angles(source, basis);
  return turn(basis, degToRad(wide + digit.spread * spread * 14), degToRad(pitch))
    .multiply(turn(basis, rest.az, rest.pitch).invert());
}

function fingerTarget(
  spec: Gesture, digit: typeof digits[number], part: 0 | 1 | 2,
  basis: Palm, source: Vector3, az: number, pitch: number, pressure: number, thumb: ReturnType<typeof thumbMotion>,
) {
  // 음수 벌림의 끝 구간에서만 원본 모델의 벌어진 손끝을 정렬한다. 주먹·파지 기준각은 유지한다.
  const gather = MathUtils.clamp((-spec.spread01 - 0.15) / 0.15, 0, 1);
  if (digit.name === "thumb") {
    const target = thumbTargets[part];
    const direction = basis.forward.clone().multiplyScalar(target[0])
      .addScaledVector(basis.across, target[1]).addScaledVector(basis.palm, target[2]).normalize();
    const goal = angles(source.clone().lerp(direction, spec.thumbOpposition01 / 0.88), basis);
    const close = gatheredThumb[part];
    const relax = gather * Math.max(0, 1 - spec.thumbOpposition01 / 0.72);
    const shift = (4 - 5 * part) * thumb.base;
    const azimuth = goal.az + MathUtils.degToRad(spec.spread01 * 11);
    return turn(basis,
      MathUtils.lerp(azimuth, MathUtils.degToRad(close[0]), relax) + MathUtils.degToRad(thumb.outward + shift),
      MathUtils.lerp(goal.pitch, MathUtils.degToRad(close[1]), relax) - MathUtils.degToRad(thumb.tilt + shift * 0.5));
  }
  if (spec.gesture === "victory" && (digit.name === "index" || digit.name === "middle")) {
    // 검지와 중지는 뿌리에서만 옆으로 벌리고, 약지가 접히는 동안 중지를 살짝 비킨다.
    const opening = (spec.spread01 + 0.3) / (STAGE_VICTORY_HAND.spread01 + 0.3);
    const release = 9 * (1 - MathUtils.smoothstep(spec.curl01, 0.65, 0.9));
    const spread = digit.name === "index" ? 21 : -3 + release;
    return turn(basis, MathUtils.degToRad(spread * opening), MathUtils.degToRad([2, 4, 7][part]));
  }
  // 주먹을 쥘수록 네 손가락은 모인다. 지목할 때의 검지는 기준 자세에 남은 굽힘도 편다.
  const point = spec.keepIndexExtended && digit.name === "index";
  const flex = point ? 3 + part * 2 : fistDegrees[part] + digit.flex;
  const amount = spec.curl01;
  if (spec.gesture === "open") {
    // 기본 자세에 남아 있는 굽힘을 줄이되 배역별로 조금씩 다른 마디 기울기는 남긴다.
    const wide = { index: 14, middle: 1, ring: -11, pinky: -25 }[digit.name];
    const opening = (spec.spread01 + 0.3) / 1.3;
    return turn(basis,
      az * 0.2 * (1 - amount) + MathUtils.degToRad(wide * opening * (1 - amount * 0.82)),
      MathUtils.lerp(pitch * 0.1 + MathUtils.degToRad(digit.flex * 0.5), MathUtils.degToRad(flex), amount)
        - MathUtils.degToRad(contactDegrees[part] * pressure));
  }
  const spread = spec.spread01 * 14 * digit.spread * (1 - amount * 0.82);
  const relax = gather * (1 - amount);
  const close = MathUtils.degToRad(gatheredFlex[part] + digit.flex);
  return turn(basis,
    MathUtils.lerp(az * (1 - amount) + MathUtils.degToRad(spread), MathUtils.degToRad(digit.spread * 4.5), relax),
    MathUtils.lerp(MathUtils.lerp(pitch, close, relax), MathUtils.degToRad(flex), amount)
      - MathUtils.degToRad(contactDegrees[part] * pressure));
}

export function hasStageHeroHandRig(joints: readonly StageJointDescriptorLike[]) {
  return joints.length > 65 && joints.some(joint => joint.name === "TS_Jaw")
    && joints.some(joint => /^mixamorig:?HeadTop_End$/u.test(joint.name));
}

function hasIllustratedHands(joints: readonly StageJointDescriptorLike[]): boolean {
  return joints.some(joint => /^ts_(?:head|portrait)crown$/iu.test(joint.name));
}

interface Segment {
  key: string;
  outputIndex: number;
  digit: typeof digits[number];
  part: 0 | 1 | 2;
  basis: Palm;
  source: Vector3;
  az: number;
  pitch: number;
  inverse: Quaternion;
  rest: Quaternion;
  base: RestJoint;
  length: number;
}

/** 접힌 손가락의 두 번째 마디에 엄지를 댄다. 마디 길이를 고정한 채 각 손 모양의 접점을 미리 계산한다. */
function foldedThumb(segments: readonly Segment[], digitName: "index" | "middle" | "ring", defaultClearance: number) {
  const index = segments.find(s => s.digit.name === "index");
  const pinky = segments.find(s => s.digit.name === "pinky");
  const folded = segments.filter(s => s.digit.name === digitName);
  const [root, middle, end] = segments.filter(s => s.digit.name === "thumb");
  if (!index || !pinky || !root || !middle || !end || folded.length !== 3) return null;
  const { basis } = root;
  const { across, forward, palm } = basis;
  const width = position(index.base).distanceTo(position(pinky.base));
  const target = position(folded[0].base);
  const curled = digitName === "ring" ? { ...STAGE_VICTORY_HAND, spread01: 0 }
    : digitName === "index" ? STAGE_CLOSED_FIST : STAGE_INDEX_POINT;
  for (const { digit, part, source, az, pitch, length } of folded.slice(0, 2)) {
    const aim = fingerTarget(curled, digit, part, basis, source, az, pitch, 0, thumbMotion(curled));
    target.addScaledVector(forward.clone().applyQuaternion(aim), length);
  }
  // 검수한 손 표면의 간격을 우선하고, 실측값이 없는 배역에는 골격별 기본 두께를 쓴다.
  const clearance = root.base.thumbContact ?? defaultClearance;
  // 손 폭에 비해 엄지가 짧은 체형은 검지 안쪽까지 억지로 당기지 않는다.
  const [alongHand, lateral, depth] = digitName === "ring" ? [-0.115, 0.04, clearance]
    : digitName === "middle" ? [0.14, 0.04, 0.22]
    : root.length < width * 0.45 ? [0.04, 0.025, 0.22] : [-0.09, -0.07, 0.18];
  target.addScaledVector(forward, width * alongHand).addScaledVector(across, width * lateral)
    .addScaledVector(palm, width * depth);
  const origin = position(root.base);
  const first = forward.clone().multiplyScalar(0.56).addScaledVector(palm, 0.81).addScaledVector(across, 0.13).normalize();
  const reach = middle.length + end.length;
  const gap = origin.clone().addScaledVector(first, root.length).distanceTo(target);
  first.lerp(target.clone().sub(origin).normalize(), MathUtils.clamp((gap / reach - 0.94) * 1.75, 0, 0.85)).normalize();
  const axis = target.sub(origin).addScaledVector(first, -root.length);
  // 두 마디의 길이는 그대로 두고, 엄지를 꺾는 방향은 항상 손바닥 바깥쪽으로 고정한다.
  const span = MathUtils.clamp(axis.length(), Math.max(middle.length, end.length) * 1.4, 0.99 * reach);
  axis.normalize();
  const along = (span * span + middle.length ** 2 - end.length ** 2) / (2 * span);
  const rise = Math.sqrt(Math.max(0, middle.length ** 2 - along ** 2));
  const bow = palm.clone().multiplyScalar(0.68).addScaledVector(forward, 0.73);
  const second = bow.addScaledVector(axis, -axis.dot(bow)).normalize().multiplyScalar(rise).addScaledVector(axis, along);
  return [first, second, axis.multiplyScalar(span).sub(second)].map(direction => {
    const { az, pitch } = angles(direction, basis);
    return turn(basis, az, pitch);
  });
}

/** 손가락을 역산하는 동안에는 관절의 기준축과 길이가 바뀌지 않는다. 같은 리그 안에서만 공유한다. */
export function prepareIllustratedHand(
  joints: readonly StageJointDescriptorLike[], hand: StageHandFingerPoseSpec["side"], verifiedActor = false,
) {
  const hero = hasStageHeroHandRig(joints);
  if (!hero && !hasIllustratedHands(joints)) return null;
  const named = new Map(joints.map(joint =>
    [joint.name.trim().toLowerCase().replace(/^mixamorig[:_.-]+/u, "mixamorig"), joint] as const));
  const segments: Segment[] = [];
  for (const side of ["left", "right"] as const) {
    if (hand !== "both" && hand !== side) continue;
    const basis = stagePalmBasis(named, side);
    if (!basis) return null;
    for (const digit of digits) {
      const prefix = `mixamorig${side}hand${digit.name}`;
      for (const part of [0, 1, 2] as const) {
        const bone = named.get(prefix + (part + 1));
        const next = named.get(prefix + (part + 2));
        if (!hasFrame(bone) || !hasFrame(next)) return null;
        const source = position(next).sub(position(bone));
        const length = source.length();
        if (!Number.isFinite(length) || length < 1e-7) return null;
        source.divideScalar(length);
        const { az, pitch } = angles(source, basis);
        segments.push({
          key: bone.key, outputIndex: segments.length, digit, part, basis, source, az, pitch, base: bone, length,
          inverse: turn(basis, az, pitch).invert(), rest: new Quaternion(...bone.restWorldRotation).normalize(),
        });
      }
    }
  }

  // VRM의 새끼손가락은 약지보다 앞선다. 마디 계산은 부모부터 하되 원고에 쓸 순서는 한 번만 정한다.
  if (hero) {
    const fingers = new Map(segments.map(segment => [segment.key, segment]));
    if (fingers.size !== segments.length) return null;
    let outputIndex = 0;
    for (const { key } of joints) {
      const segment = fingers.get(key);
      if (segment) segment.outputIndex = outputIndex++;
    }
    if (outputIndex !== segments.length) return null;
  }
  // 기본 인물 8명의 양손에서 손 너비의 9%를 여유로 두면 엄지와 약지 표면이 0.9~1.6 mm 떨어진다.
  const clearance = hero ? 0.09 : named.has("ts_headcrown") ? 0.172 : 0.335;
  const contact = verifiedActor && hand !== "both" ? foldedThumb(segments, "ring", clearance) : null;
  const fist = hero && hand !== "both" ? foldedThumb(segments, "index", clearance) : null;
  const point = hero && hand !== "both" ? foldedThumb(segments, "middle", clearance) : null;
  // 하이파이브는 캐릭터의 기준 자세와 상관없이 손목에서 중지로 향하는 축을 사용한다.
  const flat = contact && hand !== "both" ? stagePalmBasis(named, hand, true) : null;
  return (spec: Gesture, fixedPressure?: number) => {
    if (spec.gesture && (!contact || spec.keepIndexExtended)) return [];
    const pressure = fixedPressure ?? handContactPressure(spec);
    const thumb = thumbMotion(spec, fixedPressure);
    const victory = spec.gesture === "victory";
    const curled = victory ? { ...spec, spread01: 0 } : spec;
    const folding = victory ? MathUtils.smoothstep(spec.curl01, 0.65, 0.9) : 0;
    const contactAmount = spec.thumbOpposition01 * folding;
    const grip = !spec.gesture && (spec.keepIndexExtended ? point : fist);
    // 휴대폰·펜을 잡는 중간 각도에서는 엄지를 닫지 않는다. 검지를 펴면 중지에 닿도록 한다.
    const reference = spec.keepIndexExtended ? STAGE_INDEX_POINT : STAGE_CLOSED_FIST;
    const limit = reference.thumbOpposition01;
    const amount = grip ? MathUtils.smoothstep(spec.curl01, 0.78, reference.curl01)
      * MathUtils.smoothstep(spec.thumbOpposition01, 0, limit) : 0;
    const result = new Array<FingerTurn>(segments.length);
    let parent = new Quaternion();
    for (const { key, outputIndex, digit, part, basis, source, az, pitch, inverse, rest } of segments) {
      if (part === 0) parent.identity();
      // 손바닥 기준의 누적 굽힘에서 부모가 이미 회전한 양을 빼고 이 마디의 기준축으로 바꾼다.
      const values = digit.name === "ring" || digit.name === "pinky" ? curled : spec;
      const target = fingerTarget(values, digit, part, basis, source, az, pitch, pressure, thumb);
      if (victory && digit.name === "thumb" && contact) {
        target.slerp(contact[part], contactAmount);
        // 약지가 손바닥으로 돌아오는 도중에는 엄지 뿌리를 조금 더 띄운다.
        if (part === 0) {
          const lift = MathUtils.degToRad(42 * contactAmount * (1 - folding));
          target.premultiply(new Quaternion().setFromAxisAngle(basis.bendAxis, lift));
        }
      }
      if (grip && digit.name === "thumb" && amount > 0) {
        target.slerp(grip[part], amount);
        // 접촉 뒤에도 맞섬 조절값을 원고에서 구별하도록 엄지를 조금 더 세운다.
        const press = Math.max(0, spec.thumbOpposition01 - limit) * amount;
        if (press) target.premultiply(new Quaternion().setFromAxisAngle(basis.bendAxis, 0.08 * press));
      }
      const delta = target.multiply(inverse);
      if (flat && spec.gesture === "flat") {
        const amount = digit.name === "thumb" ? spec.thumbOpposition01 : spec.curl01;
        delta.slerp(flatFinger(spec, digit, part, flat, source), 1 - amount);
      }
      const offset = rest.clone().invert().multiply(parent.invert()).multiply(delta).multiply(rest).normalize();
      result[outputIndex] = { jointKey: key, rotation: offset.toArray() };
      parent = delta;
    }
    return result;
  };
}

export function illustratedFingerTurns(
  joints: readonly StageJointDescriptorLike[], spec: StageHandFingerPoseSpec, fixedPressure?: number,
): FingerTurn[] | null {
  if (spec.side === "both" && hasStageHeroHandRig(joints)) {
    const left = prepareIllustratedHand(joints, "left"), right = prepareIllustratedHand(joints, "right");
    if (left && right) return [...left(spec, fixedPressure), ...right(spec, fixedPressure)];
  }
  return prepareIllustratedHand(joints, spec.side)?.(spec, fixedPressure) ?? null;
}
