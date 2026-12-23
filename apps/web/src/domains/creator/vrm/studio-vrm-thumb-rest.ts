import { Euler, MathUtils, Quaternion, Vector3 } from "three";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import type { Vec3 } from "./studio-vrm-poser-utils";

/*
 * 저작한 엄지 각도는 쉬는 엄지가 손가락에서 40° 벌어지고 손바닥과 거의 나란한 손을 기준으로 한다.
 * VRM 0.x 캐릭터의 절반은 쉬는 엄지가 이미 손바닥 쪽으로 27° 내려가 있다. 같은 각도를 그대로 얹으면
 * 손을 펴거나 엄지를 세워도 엄지가 손바닥에 붙으므로, 엄지를 기준 자리로 옮긴 다음 저작한 각도를 얹는다.
 */
const REST_SPREAD = MathUtils.degToRad(40);
const REST_LEAN = MathUtils.degToRad(6);
/** 이보다 작은 차이는 그 손의 생김새로 보고 그대로 둔다. 손 모양은 그런 손들에서 맞췄다. */
const SAME_REST = MathUtils.degToRad(15);

type Humanoid = Pick<VRM["humanoid"], "getNormalizedBoneNode">;
/** 앞 마디와 이 마디를 기준 자리로 옮기는 회전. */
interface ThumbTurn {
  readonly parent: Quaternion;
  readonly own: Quaternion;
}

const turnsByHumanoid = new WeakMap<Humanoid, ReadonlyMap<string, ThumbTurn>>();

function measureThumbTurns(humanoid: Humanoid, side: "left" | "right"): Array<[string, ThumbTurn]> {
  // 정규화한 본은 쉬는 자세에서 회전이 없다. 자식의 위치가 곧 그 마디가 뻗은 방향이다.
  const placed = (name: string) =>
    humanoid.getNormalizedBoneNode(`${side}${name}` as VRMHumanBoneName)?.position.clone();
  const along = placed("MiddleProximal");
  const index = placed("IndexProximal");
  const little = placed("LittleProximal");
  const metacarpal = placed("ThumbProximal");
  const proximal = placed("ThumbDistal");
  if (!along || !index || !little || !metacarpal || !proximal) return [];
  along.normalize();
  const across = index.sub(little);
  across.addScaledVector(along, -across.dot(along)).normalize();
  const palm = side === "left" ? along.clone().cross(across) : across.clone().cross(along);
  const rest = along.multiplyScalar(Math.cos(REST_SPREAD) * Math.cos(REST_LEAN))
    .addScaledVector(across, Math.sin(REST_SPREAD) * Math.cos(REST_LEAN))
    .addScaledVector(palm, Math.sin(REST_LEAN));
  if (![rest, metacarpal, proximal].every((direction) => direction.lengthSq() > 1e-12)) return [];
  const turn = (from: Vector3) => from.angleTo(rest) < SAME_REST
    ? new Quaternion()
    : new Quaternion().setFromUnitVectors(from.normalize(), rest);
  const base = turn(metacarpal);
  const middle = turn(proximal);
  if (base.w === 1 && middle.w === 1) return [];
  // 끝마디에는 방향을 잴 다음 본이 없다. 가운데 마디와 나란하다고 본다.
  return [
    [`${side}ThumbMetacarpal`, { parent: new Quaternion(), own: base }],
    [`${side}ThumbProximal`, { parent: base, own: middle }],
    [`${side}ThumbDistal`, { parent: middle, own: middle }],
  ];
}

function thumbTurnOf(humanoid: Humanoid, boneName: string): ThumbTurn | undefined {
  let turns = turnsByHumanoid.get(humanoid);
  if (!turns) {
    turns = new Map([...measureThumbTurns(humanoid, "left"), ...measureThumbTurns(humanoid, "right")]);
    turnsByHumanoid.set(humanoid, turns);
  }
  return turns.get(boneName);
}

const euler = new Euler();
const rotation = new Quaternion();
const inverse = new Quaternion();
const readRotation = (angles: Vec3) => rotation.setFromEuler(euler.set(...angles, "XYZ"));
const readAngles = (): Vec3 => {
  euler.setFromQuaternion(rotation, "XYZ");
  return [euler.x, euler.y, euler.z];
};

/** 기준 자리에 얹은 엄지 회전 → 이 모델의 쉬는 자세에서 잰 회전. 다른 손가락은 그대로다. */
export function studioVrmThumbFromReference(humanoid: Humanoid, boneName: string, angles: Vec3): Vec3 {
  const turn = thumbTurnOf(humanoid, boneName);
  if (!turn) return angles;
  readRotation(angles).multiply(turn.own).premultiply(inverse.copy(turn.parent).invert());
  return readAngles();
}

/** {@link studioVrmThumbFromReference}를 되돌린다. */
export function studioVrmThumbToReference(humanoid: Humanoid, boneName: string, angles: Vec3): Vec3 {
  const turn = thumbTurnOf(humanoid, boneName);
  if (!turn) return angles;
  readRotation(angles).multiply(inverse.copy(turn.own).invert()).premultiply(turn.parent);
  return readAngles();
}
