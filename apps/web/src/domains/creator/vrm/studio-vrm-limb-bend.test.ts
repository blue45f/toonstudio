import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  aimStudioVrmLowerLimb,
  carryStudioVrmLimbBend,
  measureStudioVrmLimbFold,
  studioVrmLimbFoldForReach,
  studioVrmLimbReachForFold,
  type StudioVrmLimbBendInput,
} from "./studio-vrm-limb-bend";

const d = (degrees: number) => THREE.MathUtils.degToRad(degrees);
const vector = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const DOWN = vector(0, -1, 0);
const FRONT = vector(0, 0, 1);
const identity = () => new THREE.Quaternion();

/** 고관절에서 곧장 아래로 뻗은 다리. 무릎이 `knee` 쪽으로 `fold`만큼 접혀 있다. 허벅지 앞면은 +Z다. */
function leg(fold: number, knee: THREE.Vector3) {
  const start = vector(0.1, 1, 0);
  const middle = start.clone()
    .addScaledVector(DOWN, Math.cos(fold / 2) * 0.5)
    .addScaledVector(knee, Math.sin(fold / 2) * 0.5);
  const end = start.clone().addScaledVector(DOWN, Math.cos(fold / 2));
  return { start, middle, end };
}

function carry(limb: ReturnType<typeof leg>, target: THREE.Vector3, more: Partial<StudioVrmLimbBendInput> = {}) {
  const { start, middle, end } = limb;
  return carryStudioVrmLimbBend({
    kind: "foot",
    start,
    middle,
    end,
    target,
    foldAfter: studioVrmLimbFoldForReach(start.distanceTo(middle), middle.distanceTo(end), start.distanceTo(target)),
    upperRotation: identity(),
    parentRotation: identity(),
    modelFacesBack: false,
    ...more,
  })!;
}

/** 발을 고관절 쪽으로 곧장 당겨 `degrees`만큼 접히는 자리. */
const lifted = ({ start }: ReturnType<typeof leg>, degrees: number) => (
  start.clone().addScaledVector(DOWN, studioVrmLimbReachForFold(0.5, 0.5, d(degrees)))
);

describe("손·발을 끌 때 팔꿈치·무릎이 나오는 방향", () => {
  it("접는 각도와 손·발까지의 거리를 서로 바꾼다", () => {
    for (const degrees of [0, 5, 60, 120, 155]) {
      const reach = studioVrmLimbReachForFold(0.6, 0.4, d(degrees));
      expect(studioVrmLimbFoldForReach(0.6, 0.4, reach)).toBeCloseTo(d(degrees), 6);
    }
    expect(studioVrmLimbFoldForReach(0.6, 0.4, 5)).toBe(0);
    expect(studioVrmLimbFoldForReach(0.6, 0.4, 0.01)).toBe(Math.PI);
    const { start, middle, end } = leg(d(70), FRONT);
    expect(measureStudioVrmLimbFold(start, middle, end)).toBeCloseTo(d(70), 9);
  });

  it("목표가 그대로면 무릎이 어느 쪽을 보든 자세를 바꾸지 않는다", () => {
    for (const [fold, knee] of [[3, vector(1, 0, 0)], [60, vector(0, 0, -1)], [90, vector(-1, 0, 0)]] as const) {
      const limb = leg(d(fold), knee);
      const { direction, turn } = carry(limb, limb.end);
      expect(direction.angleTo(knee), `${fold}°`).toBeLessThan(1e-6);
      expect(turn.angleTo(identity()), `${fold}°`).toBeLessThan(1e-6);
    }
  });

  it("거의 곧은 다리는 옆으로 난 몇 밀리미터를 버리고 앞으로 접는다", () => {
    const limb = leg(d(3), vector(1, 0, 0));
    expect(carry(limb, lifted(limb, 40)).direction.angleTo(FRONT)).toBeLessThan(d(1));
    // 조금만 접으면 그만큼만 앞으로 돌아온다. 갑자기 튀지 않는다.
    const slightly = carry(limb, lifted(limb, 4)).direction.angleTo(FRONT);
    expect(slightly).toBeGreaterThan(d(20));
    expect(slightly).toBeLessThan(d(85));
  });

  it("뜻이 있게 벌린 무릎은 벌린 채로, 뒤로 꺾인 무릎은 더 접을 때 앞으로 돌려놓는다", () => {
    const crossLegged = leg(d(90), vector(1, 0, 0.2).normalize());
    expect(carry(crossLegged, lifted(crossLegged, 110)).direction.x).toBeGreaterThan(0.95);
    const backward = leg(d(60), vector(0, 0, -1));
    expect(carry(backward, lifted(backward, 65)).direction.z).toBeGreaterThan(0.95);
    // 펴는 동안에는 보이던 방향을 지킨다.
    expect(carry(backward, lifted(backward, 40)).direction.z).toBeLessThan(-0.95);
  });

  it("방향점을 주면 정확히 그쪽을 보고, 팔다리가 통째로 돈다", () => {
    const limb = leg(d(60), FRONT);
    const target = vector(0.3, 0.3, 0.5);
    const pole = vector(2, 0.5, 0.4);
    const { direction, turn } = carry(limb, target, { pole });
    const [axis, nextAxis] = [limb.end, target].map((point) => point.clone().sub(limb.start).normalize());
    const wanted = pole.clone().sub(limb.start);
    wanted.addScaledVector(nextAxis!, -wanted.dot(nextAxis!)).normalize();
    expect(direction.angleTo(wanted)).toBeLessThan(1e-6);
    expect(axis!.clone().applyQuaternion(turn).angleTo(nextAxis!)).toBeLessThan(1e-6);
    expect(FRONT.clone().applyQuaternion(turn).angleTo(wanted)).toBeLessThan(1e-6);
  });

  it("관절이 -Z를 앞으로 보는 캐릭터에서도 같은 방향으로 접힌다", () => {
    const flip = (point: THREE.Vector3) => vector(-point.x, point.y, -point.z);
    const limb = leg(d(3), vector(1, 0, 0));
    const turned = { start: flip(limb.start), middle: flip(limb.middle), end: flip(limb.end) };
    for (const kind of ["foot", "hand"] as const) {
      const target = vector(0.35, 0.4, 0.3);
      const seen = carry(limb, target, { kind });
      const other = carry(turned, flip(target), { kind, modelFacesBack: true });
      expect(flip(other.direction).angleTo(seen.direction), kind).toBeLessThan(1e-6);
    }
  });

  it("아래 뼈는 목표를 향하되 허락한 만큼만 접는다", () => {
    const free = aimStudioVrmLowerLimb(DOWN, vector(0, 1, -1), (fold) => fold);
    expect(free.angleTo(vector(0, 1, -1))).toBeLessThan(1e-6);
    const limited = aimStudioVrmLowerLimb(DOWN, vector(0, 1, -1), () => d(90));
    expect(limited.angleTo(vector(0, 0, -1))).toBeLessThan(1e-6);
  });
});
