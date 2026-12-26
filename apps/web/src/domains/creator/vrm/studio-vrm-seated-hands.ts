import { Euler, Matrix4, Quaternion, Vector3 } from "three";

import { createStudioVrmTriangles, depthOnStudioVrmTriangle } from "./studio-vrm-body-surface";
import { isStudioVrmLimbFree, moveStudioVrmLimbEnd } from "./studio-vrm-limb-end";
import { studioVrmPoseControlOrder } from "./studio-vrm-pose-bake";
import { createStudioVrmFrontRig } from "./studio-vrm-pose-evaluation-rig";
import { applyPoserVisualState, estimateVrmPalmNormal } from "./studio-vrm-poser-utils";
import { STUDIO_VRM_REQUIRED_HUMANOID_BONES } from "./studio-vrm-proportion-core";

import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

type Side = "left" | "right";
const topView = new Matrix4().makeRotationX(Math.PI / 2);

/** 위에서 내려다본 허벅지와 무릎. 손을 움직여도 다리의 겉면은 변하지 않는다. */
function lapSurface(vrm: VRM, rig: VRM, side: Side, knee: Vector3, size: number) {
  // 손가락마다 다리 전체를 훑지 않도록 무릎 둘레만 손 크기에 비례한 격자로 나눈다.
  const count = 16;
  const cell = size / 4;
  const column = (x: number) => Math.floor((x - knee.x) / cell) + 8;
  const row = (z: number) => Math.floor((z - knee.z) / cell) + 10;
  const cells = Array.from({ length: count * count }, (): [Vector3, Vector3, Vector3][] => []);
  const legs = createStudioVrmTriangles(vrm, new Set<VRMHumanBoneName>([`${side}UpperLeg`, `${side}LowerLeg`]));
  legs(rig, (a, b, c) => {
    const x0 = Math.max(0, column(Math.min(a.x, b.x, c.x)));
    const x1 = Math.min(count - 1, column(Math.max(a.x, b.x, c.x)));
    const z0 = Math.max(0, row(-Math.max(a.y, b.y, c.y)));
    const z1 = Math.min(count - 1, row(-Math.min(a.y, b.y, c.y)));
    const triangle: [Vector3, Vector3, Vector3] = [a, b, c];
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) cells[z * count + x]?.push(triangle);
    }
  }, topView);
  return ({ x, z }: Vector3) => {
    const i = column(x), j = row(z);
    if (i < 0 || i >= count || j < 0 || j >= count) return -Infinity;
    let height = -Infinity;
    for (const [a, b, c] of cells[j * count + i] ?? []) {
      const y = depthOnStudioVrmTriangle(a, b, c, x, -z);
      if (y !== null && y > height) height = y;
    }
    return height;
  };
}

function rotation(name: VRMHumanBoneName, q: Quaternion) {
  const { x, y, z } = new Euler().setFromQuaternion(q, studioVrmPoseControlOrder(name));
  return { rotation: [x, y, z] as const };
}

/** 손목을 비틀지 않고 아래팔을 축으로 회내한다. 손등은 무릎의 둥근 바깥 면을 따라 조금만 기울인다. */
function turnPalm(rig: VRM, side: Side, thigh: Vector3): PoseBoneMap | undefined {
  const hand = `${side}Hand` as const;
  const forearm = `${side}LowerArm` as const;
  const lower = rig.humanoid.getNormalizedBoneNode(forearm);
  const wrist = rig.humanoid.getNormalizedBoneNode(hand);
  const middle = rig.humanoid.getNormalizedBoneNode(`${side}MiddleProximal`);
  const palm = estimateVrmPalmNormal(rig, side);
  if (!lower?.parent || !wrist || !middle || !palm || wrist.parent !== lower) return;
  const origin = wrist.getWorldPosition(new Vector3());
  const axis = origin.clone().sub(lower.getWorldPosition(new Vector3())).normalize();
  const fingers = middle.getWorldPosition(new Vector3()).sub(origin).normalize();
  const along = thigh.clone().lerp(axis, 0.38).normalize();
  const normal = new Vector3(side === "left" ? -0.14 : 0.14, -1, 0).projectOnPlane(along).normalize();
  if (along.z < 0.5 || normal.y > -0.72) return;

  const swing = new Quaternion().setFromUnitVectors(fingers, along);
  const goal = new Quaternion().setFromUnitVectors(palm.applyQuaternion(swing), normal)
    .multiply(swing).multiply(wrist.getWorldQuaternion(new Quaternion()));
  const before = lower.getWorldQuaternion(new Quaternion());
  const change = goal.clone().multiply(before.clone().invert());
  // 전체 회전 중 팔꿈치에서 손목으로 가는 축 성분만 아래팔에 준다. 나머지는 손목의 굽힘이다.
  const alongAxis = axis.clone().multiplyScalar(axis.dot(new Vector3(change.x, change.y, change.z)));
  const twist = new Quaternion(alongAxis.x, alongAxis.y, alongAxis.z, change.w).normalize();
  const after = twist.clone().multiply(before);
  const flex = after.clone().invert().multiply(goal);
  if (!(Math.abs(twist.w) >= Math.cos(Math.PI / 3) && Math.abs(flex.w) >= Math.cos(Math.PI / 10))) return;
  return {
    [forearm]: rotation(forearm, lower.parent.getWorldQuaternion(new Quaternion()).invert().multiply(after)),
    [hand]: rotation(hand, flex),
  };
}

/** 착석 프리셋을 고르는 순간에만 손을 얹는다. 만질 면을 못 찾거나 팔이 닿지 않으면 그쪽 팔은 원래대로 둔다. */
export function seatStudioVrmHands(
  vrm: VRM | null | undefined, bones: PoseBoneMap, fingerEdits: FingerRotationMap, locked: readonly string[],
): PoseBoneMap {
  if (!vrm?.scene || !vrm.humanoid?.normalizedRestPose
    || !STUDIO_VRM_REQUIRED_HUMANOID_BONES.every(name => vrm.humanoid.getNormalizedBoneNode(name))) return bones;
  let occupied = false;
  vrm.scene.traverse(node => {
    if (node.name.startsWith("prop:") || node.name.startsWith("wardrobe:bottom")) occupied = true;
  });
  if (occupied) return bones;
  const rig = createStudioVrmFrontRig(vrm);
  const show = (pose: PoseBoneMap) => applyPoserVisualState(rig, { bones: pose, fingerEdits, yOffset: 0 });
  const at = (name: VRMHumanBoneName) => rig.humanoid.getNormalizedBoneNode(name)?.getWorldPosition(new Vector3());

  const rest = (side: Side, original: PoseBoneMap): PoseBoneMap => {
    const hand = `${side}Hand` as const;
    if (!isStudioVrmLimbFree(hand, locked) || locked.includes(`${side}Shoulder`)) return original;
    show(original);
    const wrist = at(hand), middle = at(`${side}MiddleProximal`), hip = at(`${side}UpperLeg`), knee = at(`${side}LowerLeg`);
    if (!wrist || !middle || !hip || !knee || !at(`${side}ThumbProximal`)) return original;
    const size = wrist.distanceTo(middle);
    const thigh = knee.clone().sub(hip).normalize();
    if (!(size > 0.015 && size < 0.2 && thigh.z > 0.75 && Math.abs(thigh.y) < 0.4)) return original;
    const surface = lapSurface(vrm, rig, side, knee, size);
    const visit = createStudioVrmTriangles(vrm, new Set([hand]));
    const goal = knee.clone().addScaledVector(thigh.clone().setY(0).normalize(), -1.1 * size);
    goal.x += (side === "left" ? 1 : -1) * 0.4 * size;
    const y = surface(goal);
    if (!(y > knee.y && y < knee.y + 2.2 * size)) return original;
    goal.y = y + 0.64 * size;
    for (let pass = 0; pass < 5; pass++) {
      show(original);
      const moved = moveStudioVrmLimbEnd(rig, hand, goal);
      if (!moved[hand]) break;
      show({ ...original, ...moved });
      const turned = turnPalm(rig, side, thigh);
      if (!turned) break;
      const result = { ...original, ...moved, ...turned };
      show(result);
      const placed = at(hand);
      if (!placed || Math.hypot(placed.x - goal.x, placed.z - goal.z) > size * 0.35) break;
      // 손끝까지 실제 삼각형의 가장 가까운 수직 간격을 확인한다. 손가락 각도는 바꾸지 않는다.
      const points = new Set<Vector3>();
      visit(rig, (a, b, c) => { points.add(a).add(b).add(c); });
      let gap = Infinity;
      for (const point of points) gap = Math.min(gap, point.y - surface(point));
      if (gap >= 0 && gap < 0.006) return result;
      if (!(Math.abs(gap) < size * 0.75)) break;
      goal.y += 0.75 * (0.0025 - gap);
    }
    return original;
  };
  return rest("right", rest("left", bones));
}
