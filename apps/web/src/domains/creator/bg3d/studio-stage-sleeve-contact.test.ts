import { BufferAttribute, BufferGeometry, Matrix4, Quaternion, SkinnedMesh, Vector3, type Object3D } from "three";
import { computeBoundsTree, MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { WEBTOON_STAGE_CAST } from "./studio-stage-webtoon-scenes";

function region(name: string) {
  if (/LeftHand/u.test(name)) return "leftHand";
  if (/RightHand/u.test(name)) return "rightHand";
  if (/Left(?:ForeArm|Arm|Shoulder)/u.test(name)) return "leftSleeve";
  if (/Right(?:ForeArm|Arm|Shoulder)/u.test(name)) return "rightSleeve";
  return "body";
}

function checkArmDirections(skin: SkinnedMesh) {
  function point(name: string) {
    const bone = skin.skeleton.bones.find(candidate => candidate.name.endsWith(name));
    if (!bone) throw new Error(name + " 관절이 필요합니다.");
    return bone.getWorldPosition(new Vector3());
  }
  function arm(side: "Left" | "Right") {
    const elbow = point(side + "ForeArm"), wrist = point(side + "Hand"), middle = point(side + "HandMiddle1");
    const forearm = wrist.clone().sub(elbow), palm = middle.clone().sub(wrist);
    expect(forearm.angleTo(palm), side + " 손목 굽힘").toBeLessThan(Math.PI / 4);
    return { elbow, middle };
  }
  const left = arm("Left"), right = arm("Right"), centre = point("Hips");
  expect(left.middle.x).toBeLessThan(centre.x);
  expect(right.middle.x).toBeGreaterThan(centre.x);
  expect(left.middle.y).toBeGreaterThan(right.elbow.y);
  expect(right.middle.y).toBeLessThan(left.elbow.y);
}

function crossedSurfaces(root: Object3D, millimetres: number) {
  const skin = root.getObjectByProperty("isSkinnedMesh", true);
  if (!(skin instanceof SkinnedMesh) || !skin.geometry.index) throw new Error("배역의 스킨이 필요합니다.");
  checkArmDirections(skin);
  const { position, skinIndex, skinWeight } = skin.geometry.attributes;
  const index = skin.geometry.index.array;
  const regions = skin.skeleton.bones.map(bone => region(bone.name));
  type Part = ReturnType<typeof region>;
  const triangles: Record<Part, number[]> = { leftHand: [], rightHand: [], leftSleeve: [], rightSleeve: [], body: [] };
  const parts: Part[] = [];
  const vertices = new BufferAttribute(new Float32Array(position.count * 3), 3);
  const vertex = new Vector3();
  for (let i = 0; i < position.count; i++) {
    let main = 0;
    for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, main)) main = j;
    parts.push(regions[skinIndex.getComponent(i, main)]);
    skin.getVertexPosition(i, vertex).applyMatrix4(skin.matrixWorld).multiplyScalar(millimetres);
    vertices.setXYZ(i, vertex.x, vertex.y, vertex.z);
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    // 손목 경계는 손에 포함한다. 양팔과 연결된 등판의 혼합 면은 몸통으로 검사한다.
    const part = parts[a] === parts[b] && parts[a] === parts[c] ? parts[a]
      : [parts[a], parts[b], parts[c]].find(key => key === "leftHand" || key === "rightHand") ?? "body";
    triangles[part].push(a, b, c);
  }
  function surface(part: Part) {
    expect(triangles[part].length, part).toBeGreaterThan(0);
    const geometry = new BufferGeometry().setAttribute("position", vertices).setIndex(triangles[part]);
    const tree = computeBoundsTree.call(geometry);
    if (!(tree instanceof MeshBVH)) throw new Error("접촉 면에 삼각형 트리가 필요합니다.");
    return tree;
  }
  return {
    body: surface("body"), left: surface("leftHand"), right: surface("rightHand"),
    leftSleeve: surface("leftSleeve"), rightSleeve: surface("rightSleeve"),
  };
}

describe.each(["desktop", "mobile"] as const)("팔짱과 실제 소매 · %s", profile => {
  it.each(WEBTOON_STAGE_CAST)("%s의 두 손은 재개방 후에도 반대편 옷에 가볍게 닿는다", async name => {
    const { root, entry } = await loadStageActor(name, profile);
    if (!entry.defaultHeightMeters) throw new Error("배역의 기준 키가 필요합니다.");
    prepareStageHandSurface(root, "sha256:" + entry.sha256);
    const controls = createStudioBg3dThreePoseController(root);
    const { joints } = controls;
    const actor = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
      { root, joints }, undefined, { classification: "character", poseId: "confident-crossed", heightMeters: entry.defaultHeightMeters });
    const [saved] = reopenStageActors([actor], [entry]);
    if (!saved.pose) throw new Error("원고에 팔짱 자세가 없습니다.");
    controls.applyFromRestPose(saved.pose);
    root.updateMatrixWorld(true);
    const { left, right, leftSleeve, rightSleeve, body } = crossedSurfaces(root, saved.scale[0] * 1000);
    const identity = new Matrix4();
    for (const [side, hand, sleeve] of [["left", left, rightSleeve], ["right", right, leftSleeve]] as const) {
      const rig = stageHandRig(joints, side, true);
      if (!rig) throw new Error("손가락 관절이 필요합니다.");
      const relaxed = STUDIO_STAGE_HAND_POSE_PRESETS.find(preset => preset.id === "relaxed-natural");
      expect(readStageHand(rig, saved.pose.joints).values).toEqual(relaxed?.spec);
      const nearest = hand.closestPointToGeometry(sleeve.geometry, identity, undefined, undefined, 1, 5.1);
      expect(nearest?.distance, side + " 손과 반대 소매 간격(mm)").toBeGreaterThanOrEqual(1);
      expect(nearest?.distance, side + " 손과 반대 소매 간격(mm)").toBeLessThanOrEqual(5);
      expect(hand.intersectsGeometry(body.geometry, identity), side + " 손과 상의").toBe(false);
    }
    expect(left.intersectsGeometry(right.geometry, identity), "양손").toBe(false);
    expect(leftSleeve.intersectsGeometry(rightSleeve.geometry, identity), "양 소매").toBe(false);
  });
});

it.each(["sian", "seoyun"] as const)("%s의 기본 팔짱에서만 팔을 옮기고 손목과 기존 원고는 유지한다", async name => {
  const { root, entry } = await loadStageActor(name, "desktop");
  root.userData.crossedSleeve = [10, 10];
  prepareStageHandSurface(root, "sha256:" + "0".repeat(64));
  const external = collectStudioBg3dThreeJoints(root);
  expect(external.some(joint => joint.crossedSleeve)).toBe(false);
  const original = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    { root, joints: external }, undefined, { classification: "character", poseId: "confident-crossed" });
  prepareStageHandSurface(root, "sha256:" + entry.sha256);
  const controls = createStudioBg3dThreePoseController(root);
  const { joints } = controls;
  const plain = joints.map(({ crossedSleeve: _offset, ...joint }) => joint);
  const offsets = joints.filter(joint => joint.crossedSleeve);
  expect(offsets.filter(joint => joint.name.endsWith("ForeArm"))).toHaveLength(2);
  for (const preset of STUDIO_STAGE_ACTING_POSE_PRESETS) {
    const before = buildStagePoseJointOverrides(plain, preset);
    const after = buildStagePoseJointOverrides(joints, preset);
    if (preset.id !== "confident-crossed") {
      expect(after).toEqual(before);
      continue;
    }
    expect(after).not.toEqual(before);
    const changed = new Set(offsets.map(joint => joint.key));
    expect(after.filter(item => !changed.has(item.jointKey))).toEqual(before.filter(item => !changed.has(item.jointKey)));
    expect(buildStagePoseJointOverrides(joints, preset)).toEqual(after);
  }
  // 상의 보정 정보를 알게 된 뒤에도 기존 원고는 기록된 관절값 그대로 재생한다.
  const [saved] = reopenStageActors([original], [entry]);
  const arms = offsets.map(joint => {
    const bone = root.getObjectByName(joint.name);
    const turn = original.pose?.joints.find(item => item.jointKey === joint.key);
    if (!bone || !turn) throw new Error("원본의 팔 관절이 필요합니다.");
    return { bone, expected: bone.quaternion.clone().multiply(new Quaternion(...turn.rotationOffset)) };
  });
  controls.applyFromRestPose(saved.pose);
  for (const { bone, expected } of arms) expect(Math.abs(expected.dot(bone.quaternion))).toBeCloseTo(1, 6);
});
