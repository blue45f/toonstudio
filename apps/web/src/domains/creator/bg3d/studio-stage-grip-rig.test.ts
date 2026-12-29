import { BufferAttribute, SkinnedMesh, Vector3 } from "three";
import { expect, it, vi } from "vitest";

import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { readStageGripRig } from "./studio-stage-grip-rig";

it.each(["desktop", "mobile"] as const)("%s에서 손을 움직일 때마다 Three.js의 실제 피부와 같은 접촉점을 읽는다", async profile => {
  const { root, entry } = await loadStageActor("hajun", profile);
  const hash = "sha256:" + entry.sha256;
  prepareStageHandSurface(root, hash);
  prepareStageFaceOffsets(root, hash);
  const rig = readStageGripRig(root);
  if (!rig) throw new Error("손 관절 누락");
  const { copy, skin } = rig;
  expect(skin.morphTargetInfluences).toHaveLength(4);
  skin.morphTargetInfluences?.fill(0.5);
  const standard = vi.spyOn(skin, "getVertexPosition");
  let comparisons = 0;
  const expected = new Vector3(), result = new Vector3();
  copy.position.set(1.2, -0.2, 0.1);
  copy.scale.setScalar(1.17);
  let largest = 0;
  for (const angle of [0, 0.7, -0.45]) {
    copy.rotation.y = angle;
    for (const hand of [rig.left, rig.right]) {
      hand.wrist.bone.rotation.z = hand.sign * angle;
      hand.fingers[4][1].bone.rotation.x = angle;
    }
    copy.updateMatrixWorld(true);
    for (const hand of [rig.left, rig.right]) {
      const read = hand.sampleSurface();
      expect(hand.vertices.length).toBeGreaterThan(100);
      for (const [index, { vertex }] of hand.vertices.entries()) {
        skin.getVertexPosition(vertex, expected).applyMatrix4(skin.matrixWorld);
        comparisons++;
        largest = Math.max(largest, read(index, result).distanceTo(expected));
      }
    }
  }
  expect(standard).toHaveBeenCalledTimes(comparisons);
  standard.mockRestore();
  expect(largest).toBeLessThan(1e-9);
  expect(readStageGripRig(root)).toBe(rig);
  expect(root.position.toArray()).toEqual([0, 0, 0]);
});

it("위치를 바꾸는 모프가 있으면 움직인 피부를 그대로 읽는다", async () => {
  const { root } = await loadStageActor("seoyun", "mobile");
  const mesh = root.getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh)) throw new Error("피부 누락");
  const { geometry } = mesh;
  const shift = new Float32Array(geometry.getAttribute("position").count * 3);
  for (let index = 0; index < shift.length; index += 3) shift[index] = 0.02;
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = [new BufferAttribute(shift, 3)];
  mesh.updateMorphTargets();
  const rig = readStageGripRig(root);
  if (!rig?.skin.morphTargetInfluences) throw new Error("모프 누락");
  const vertex = rig.left.vertices[0].vertex;
  const before = rig.left.sampleSurface()(0, new Vector3());
  rig.skin.morphTargetInfluences[0] = 0.9;
  const after = rig.left.sampleSurface()(0, new Vector3());
  const expected = rig.skin.getVertexPosition(vertex, new Vector3()).applyMatrix4(rig.skin.matrixWorld);
  expect(before.distanceTo(after)).toBeGreaterThan(1e-5);
  expect(after.distanceTo(expected)).toBeLessThan(1e-9);
});
