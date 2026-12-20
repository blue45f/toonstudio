import { BufferGeometry, DoubleSide, Float32BufferAttribute, Ray, SkinnedMesh, Vector3 } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";

import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { illustratedFingerTurns } from "./studio-stage-illustrated-hands";
import { STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";

// 같은 손가락의 접히는 두 마디와 손가락 뿌리의 공유 피부는 검사 대상에서 뺀다.
function clenchedHand(skin: SkinnedMesh, side: string) {
  const { position, skinIndex, skinWeight } = skin.geometry.attributes;
  if (!skin.geometry.index) throw new Error("손의 삼각형을 찾지 못했습니다.");
  const indices = skin.geometry.index.array;
  const joints = skin.skeleton.bones.map(bone => {
    const name = bone.name.replace(/^mixamorig:?/u, "").toLowerCase();
    if (!name.startsWith(side + "hand")) return 0;
    if (name.endsWith("hand")) return 1;
    if (name.includes("thumb")) return 2;
    return name.endsWith("1") ? 3 : 4;
  });
  const groups = new Uint8Array(position.count);
  const hand: number[] = [], tips: number[] = [], faces: number[] = [];
  for (let i = 0; i < position.count; i++) {
    let j = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, j)) j = k;
    groups[i] = joints[skinIndex.getComponent(i, j)];
    if (groups[i]) hand.push(i);
    if (groups[i] === 4) tips.push(i);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    if (groups[a] === groups[b] && groups[b] === groups[c] && (groups[a] === 1 || groups[a] === 2)) faces.push(a, b, c);
  }
  expect(tips.length).toBeGreaterThan(0);
  expect(faces.length).toBeGreaterThan(0);
  const surface = new BufferGeometry();
  const vertices = new Float32BufferAttribute(new Float32Array(position.count * 3), 3);
  surface.setAttribute("position", vertices);
  surface.setIndex(faces);
  const point = new Vector3(), direction = new Vector3(), ray = new Ray();
  return () => {
    for (const i of hand) skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld).toArray(vertices.array, i * 3);
    const bvh = new MeshBVH(surface);
    for (const i of tips) {
      point.fromBufferAttribute(vertices, i);
      // 단순 접촉은 허용한다. 양쪽에서 바깥으로 나가는 축이 둘 이상일 때만 내부로 본다.
      if (bvh.closestPointToPoint(point, undefined, 0, 0.002)) continue;
      let inside = 0;
      for (let axis = 0; axis < 3; axis++) {
        if ([-1, 1].every(sign => {
          ray.set(point, direction.set(0, 0, 0).setComponent(axis, sign));
          const hit = bvh.raycastFirst(ray, DoubleSide, 0, 0.08);
          return hit?.face && hit.face.normal.dot(ray.direction) > 0;
        })) inside++;
      }
      if (inside >= 2) return true;
    }
    return false;
  };
}

describe.each(["desktop", "mobile"] as const)("주먹의 접촉 · %s", profile => {
  it.each([["taeoh", "left"], ["chaeon-ink", "right"], ["hyeon", "left"]] as const)(
    "%s의 %s 손을 끝까지 쥐어도 엄지와 손바닥에 깊이 파고들지 않는다", async (actor, side) => {
      const { root } = await loadStageActor(actor, profile);
      const control = createStudioBg3dThreePoseController(root);
      const rig = stageHandRig(control.joints, side);
      const skin = root.getObjectByProperty("isSkinnedMesh", true);
      if (!(skin instanceof SkinnedMesh) || !rig) throw new Error("손의 스킨과 관절이 필요합니다.");
      const penetrates = clenchedHand(skin, side);
      for (const { spec } of STUDIO_STAGE_HAND_POSE_PRESETS) {
        expect(rig.pose(spec)).toEqual(illustratedFingerTurns(control.joints, { side, ...spec }, 0));
      }
      for (const { spec } of STUDIO_STAGE_HAND_POSE_PRESETS.slice(0, 2)) {
        const values = { ...spec, curl01: 1 };
        const free = illustratedFingerTurns(control.joints, { side, ...values }, 0);
        if (!free) throw new Error("직접 회전 기준이 필요합니다.");
        for (const pose of [free, rig.pose(values)]) {
          const joints = pose.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
          expect(readStageHand(rig, joints).values).toMatchObject(values);
          control.applyFromRestPose({ enabled: true, weight: 1, joints });
          root.updateMatrixWorld(true);
        }
        expect(penetrates()).toBe(false);
      }
    },
  );
});
