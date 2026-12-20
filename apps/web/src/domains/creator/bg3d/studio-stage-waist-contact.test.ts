import { BufferGeometry, Float32BufferAttribute, SkinnedMesh, Triangle, Vector3, type Object3D } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { readStageHand, stageHandRig, type StageHandValues } from "./studio-stage-hand-values";
import { STAGE_WAIST_HAND, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { WEBTOON_STAGE_CAST } from "./studio-stage-webtoon-scenes";

// 같은 스킨 안의 몸·옷과 손을 최대 가중치 관절로 나눈다. 팔소매와 손목이 붙는 경계는 제외한다.
function waistSurface(root: Object3D) {
  const skin = root.getObjectByProperty("isSkinnedMesh", true);
  if (!(skin instanceof SkinnedMesh) || !skin.geometry.index) throw new Error("배역의 스킨이 필요합니다.");
  const { position, skinIndex, skinWeight } = skin.geometry.attributes;
  const index = skin.geometry.index.array;
  const groups = skin.skeleton.bones.map(bone => /RightHand/u.test(bone.name) ? 1
    : /Right(?:Shoulder|Arm|ForeArm)/u.test(bone.name) ? 2 : 0);
  const parts = new Uint8Array(position.count);
  const body: number[] = [], hand: number[] = [];
  const vertices = new Float32Array(position.count * 3);
  const vertex = new Vector3();
  const update = (i: number) => skin.getVertexPosition(i, vertex).applyMatrix4(skin.matrixWorld).toArray(vertices, i * 3);
  for (let i = 0; i < position.count; i++) {
    let part = 0;
    for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, part)) part = j;
    parts[i] = groups[skinIndex.getComponent(i, part)];
    update(i);
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    if (parts[a] !== parts[b] || parts[a] !== parts[c]) continue;
    if (parts[a] === 0) body.push(a, b, c);
    if (parts[a] === 1) hand.push(a, b, c);
  }
  expect(hand.length).toBeGreaterThan(0);
  const torso = new BufferGeometry();
  torso.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  torso.setIndex(body);
  const surface = new MeshBVH(torso);
  const face = new Triangle();
  const fingers = new Set(hand);
  return () => {
    for (const i of fingers) update(i);
    for (let i = 0; i < hand.length; i += 3) {
      face.a.fromArray(vertices, 3 * hand[i]);
      face.b.fromArray(vertices, 3 * hand[i + 1]);
      face.c.fromArray(vertices, 3 * hand[i + 2]);
      if (surface.shapecast({
        intersectsBounds: box => box.intersectsTriangle(face),
        intersectsTriangle: other => other.intersectsTriangle(face),
      })) return true;
    }
    return false;
  };
}

describe.each(["desktop", "mobile"] as const)("실물 의상과 빈손 · %s", profile => {
  it.each(WEBTOON_STAGE_CAST)("%s의 오른손만 모이고 옷과 겹치지 않는다", async name => {
    const { root, entry } = await loadStageActor(name, profile);
    prepareStageHandSurface(root, "sha256:" + entry.sha256);
    const controls = createStudioBg3dThreePoseController(root);
    const { joints } = controls;
    expect(joints.filter(joint => joint.waistContact).map(joint => joint.name)).toEqual([expect.stringMatching(/RightHand$/u)]);
    const actor = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
      { root, joints }, undefined, { classification: "character", poseId: "contrapposto-idle" });
    const right = stageHandRig(joints, "right"), left = stageHandRig(joints, "left");
    if (!actor.pose || !right || !left) throw new Error("양손의 관절을 찾지 못했습니다.");
    expect(readStageHand(right, actor.pose.joints).values).toEqual(STAGE_WAIST_HAND);
    expect(readStageHand(left, actor.pose.joints).values).toEqual(STUDIO_STAGE_HAND_POSE_PRESETS[0].spec);
    controls.applyFromRestPose(actor.pose);
    root.updateMatrixWorld(true);
    const intersects = waistSurface(root);
    expect(intersects()).toBe(false);
    const remaining = actor.pose.joints.filter(item => !right.keys.includes(item.jointKey));
    for (const values of [{ ...STAGE_WAIST_HAND, thumbOpposition01: 0.41 },
      { ...STAGE_WAIST_HAND, curl01: 0.7 },
      { curl01: 0.72, spread01: -0.22, thumbOpposition01: 0.54 }]) {
      const manual = right.pose(values).map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
      expect(readStageHand(right, manual).values).toMatchObject(values);
    }
    const check = (spec: StageHandValues, label: string) => {
      const fingers = right.pose(spec).map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
      controls.applyFromRestPose({ enabled: true, weight: 1, joints: [...remaining, ...fingers] });
      root.updateMatrixWorld(true);
      expect(intersects(), label).toBe(false);
    };
    // 손가락 끝은 주먹을 완전히 쥐기 전에 옷에 가장 가까워진다.
    for (const curl01 of [0.35, 0.46]) check({ ...STAGE_WAIST_HAND, curl01 }, `굽힘 ${curl01}`);
    if (name === "sian" || name === "seoyun" || name === "dahye") {
      for (const { spec, id } of STUDIO_STAGE_HAND_POSE_PRESETS) check(spec, id);
    }
  });
});

it("검수하지 않은 모델에는 적용하지 않고 왼손에 작약을 들어도 오른손과 원고를 유지한다", async () => {
  const { root, entry } = await loadStageActor("sian", "desktop");
  prepareStageHandSurface(root, "sha256:" + "0".repeat(64));
  expect(collectStudioBg3dThreeJoints(root).some(joint => joint.waistContact)).toBe(false);
  prepareStageHandSurface(root, "sha256:" + entry.sha256);
  const joints = collectStudioBg3dThreeJoints(root);
  const actor = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    { root, joints }, undefined, { classification: "character", poseId: "contrapposto-idle" });
  const prop = createBgCustomModelInstance("peony", 1);
  const held = planStageHandPropPose(root, actor, prop, "bouquet", "left");
  const hand = stageHandRig(joints, "right");
  if (!held || !hand) throw new Error("왼손 소품과 빈 오른손이 필요합니다.");
  const [saved] = reopenStageActors([held[0]], [entry]);
  expect(readStageHand(hand, saved.pose?.joints ?? []).values).toEqual(STAGE_WAIST_HAND);
  const keys = new Set(joints.filter(joint => /Right(?:Hand|Arm|ForeArm)/u.test(joint.name)).map(joint => joint.key));
  expect(saved.pose?.joints.filter(item => keys.has(item.jointKey)))
    .toEqual(actor.pose?.joints.filter(item => keys.has(item.jointKey)));
});
