import {
  Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Quaternion, Ray, SkinnedMesh, Triangle, Vector3, type Object3D,
} from "three";
import { computeBoundsTree, MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { readStageHand, stageHandRig, STAGE_OPEN_HAND, type StageHandValues } from "./studio-stage-hand-values";
import { STAGE_WAIST_HAND, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { WEBTOON_STAGE_CAST } from "./studio-stage-webtoon-scenes";

// 같은 스킨 안의 몸·옷과 손을 최대 가중치 관절로 나눈다. 팔소매와 손목이 붙는 경계는 제외한다.
function handSurface(root: Object3D, side: "left" | "right") {
  const skin = root.getObjectByProperty("isSkinnedMesh", true);
  if (!(skin instanceof SkinnedMesh) || !skin.geometry.index) throw new Error("배역의 스킨이 필요합니다.");
  const { position, skinIndex, skinWeight } = skin.geometry.attributes;
  const index = skin.geometry.index.array;
  const handPattern = side === "left" ? /LeftHand/u : /RightHand/u;
  const sleevePattern = side === "left" ? /Left(?:Shoulder|Arm|ForeArm)/u : /Right(?:Shoulder|Arm|ForeArm)/u;
  const groups = skin.skeleton.bones.map(bone => handPattern.test(bone.name) ? 1 : sleevePattern.test(bone.name) ? 2 : 0);
  const parts = new Uint8Array(position.count);
  const primaryBone = new Uint16Array(position.count);
  const body: number[] = [], hand: number[] = [];
  const vertices = new Float32Array(position.count * 3);
  const vertex = new Vector3();
  const update = (i: number) => skin.getVertexPosition(i, vertex).applyMatrix4(skin.matrixWorld).toArray(vertices, i * 3);
  for (let i = 0; i < position.count; i++) {
    let part = 0;
    for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, part)) part = j;
    primaryBone[i] = skinIndex.getComponent(i, part);
    parts[i] = groups[primaryBone[i]];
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
  const face = new Triangle(), bounds = new Box3();
  const fingers = new Set(hand);
  const intersects = () => {
    for (const i of fingers) update(i);
    for (let i = 0; i < hand.length; i += 3) {
      face.a.fromArray(vertices, 3 * hand[i]);
      face.b.fromArray(vertices, 3 * hand[i + 1]);
      face.c.fromArray(vertices, 3 * hand[i + 2]);
      bounds.makeEmpty().expandByPoint(face.a).expandByPoint(face.b).expandByPoint(face.c);
      if (surface.shapecast({
        intersectsBounds: box => box.intersectsBox(bounds),
        intersectsTriangle: other => other.intersectsTriangle(face),
      })) return true;
    }
    return false;
  };
  const gap = () => {
    const palm = new BufferGeometry();
    palm.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    palm.setIndex(hand);
    computeBoundsTree.call(palm);
    return surface.closestPointToGeometry(palm, new Matrix4(), undefined, undefined, 0, 0.02)?.distance ?? Infinity;
  };
  const lapSupport = (scale: number) => {
    let palmGap = Infinity;
    const supported = new Set<string>();
    for (const i of fingers) {
      const name = skin.skeleton.bones[primaryBone[i]].name;
      const digit = /Hand(Thumb|Index|Middle|Ring|Pinky)/u.exec(name)?.[1];
      if (digit && supported.has(digit)) continue;
      const closest = surface.closestPointToPoint(vertex.fromArray(vertices, 3 * i), undefined, 0, 0.015 / scale);
      if (!closest) continue;
      const distance = closest.distance * scale;
      if (!digit) palmGap = Math.min(palmGap, distance);
      else if (distance <= 0.01) supported.add(digit);
    }
    return { palmGap, fingerCount: supported.size };
  };
  const visibleFromSide = () => {
    const ray = new Ray(new Vector3(), new Vector3(side === "left" ? 1 : -1, 0, 0));
    for (const i of fingers) {
      ray.origin.fromArray(vertices, 3 * i);
      if (!surface.raycastFirst(ray, DoubleSide)) return true;
    }
    return false;
  };
  return { intersects, gap, lapSupport, visibleFromSide };
}

describe.each(["desktop", "mobile"] as const)("공개 배역의 손과 의상 · %s", profile => {
  it.each(WEBTOON_STAGE_CAST)("%s의 내린 손은 옷 밖에 있고 앉은 손은 무릎에 닿을 만큼 가깝다", async name => {
    const { root, entry } = await loadStageActor(name, profile);
    prepareStageHandSurface(root, "sha256:" + entry.sha256);
    const controls = createStudioBg3dThreePoseController(root);
    const { joints } = controls;
    expect(joints.filter(joint => joint.armClearance)).toHaveLength(1);
    for (const poseId of ["relaxed-stand", "dialogue-explain", "dramatic-point", "chair-seated"]) {
      const seated = poseId === "chair-seated";
      const both = seated || poseId === "relaxed-stand";
      const actor = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
        { root, joints }, undefined, { classification: "character", poseId });
      if (!actor.pose) throw new Error(poseId);
      controls.applyFromRestPose(actor.pose);
      root.updateMatrixWorld(true);
      for (const side of ["left", "right"] as const) {
        if (side === "right" && !both) continue;
        const label = poseId + " " + side;
        const check = handSurface(root, side);
        expect(check.intersects(), label).toBe(false);
        if (seated) {
          // 손을 과하게 들어 올려 충돌 검사만 통과하는 경우를 막는다.
          expect(check.gap() * actor.scale[0], label).toBeLessThan(0.006);
          // 손끝 하나만 옷에 닿은 채 손바닥이 공중에 뜨는 자세를 막는다.
          const support = check.lapSupport(actor.scale[0]);
          expect(support.palmGap, label).toBeLessThan(0.015);
          expect(support.fingerCount, label).toBeGreaterThanOrEqual(2);
        } else {
          // 손 전체가 한복 안에 빠지면 삼각형끼리 교차하지 않아도 바깥쪽 광선이 막힌다.
          expect(check.visibleFromSide(), label).toBe(true);
        }
      }
      controls.restoreRestPose();
    }
  });
});

describe.each(["desktop", "mobile"] as const)("실물 의상과 빈손 · %s", profile => {
  it.each(WEBTOON_STAGE_CAST)("%s의 오른손만 모이고 옷과 겹치지 않는다", async name => {
    const { root, entry } = await loadStageActor(name, profile);
    prepareStageHandSurface(root, "sha256:" + entry.sha256);
    const controls = createStudioBg3dThreePoseController(root);
    const { joints } = controls;
    expect(joints.filter(joint => joint.waistContact).map(joint => joint.name)).toEqual([expect.stringMatching(/RightHand$/u)]);
    const actor = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
      { root, joints }, undefined, { classification: "character", poseId: "contrapposto-idle" });
    const right = stageHandRig(joints, "right"), left = stageHandRig(joints, "left", true);
    if (!actor.pose || !right || !left) throw new Error("양손의 관절을 찾지 못했습니다.");
    expect(readStageHand(right, actor.pose.joints).values).toEqual(STAGE_WAIST_HAND);
    expect(readStageHand(left, actor.pose.joints).values).toEqual(STUDIO_STAGE_HAND_POSE_PRESETS[0].spec);
    controls.applyFromRestPose(actor.pose);
    root.updateMatrixWorld(true);
    const intersects = handSurface(root, "right").intersects;
    expect(intersects()).toBe(false);
    // 두 골격, 긴 소매와 넓은 치마, 추가 여유가 필요 없는 체형의 실제 왼손을 비교한다.
    if (["sian", "seoyun", "dahye", "hajun", "seoha", "wonjae"].includes(name)) {
      const touches = handSurface(root, "left").intersects;
      expect(touches(), "왼손 기본 자세").toBe(false);
      expect(left.gestures).toContainEqual(STAGE_OPEN_HAND);
      const body = actor.pose.joints.filter(item => !left.keys.includes(item.jointKey));
      for (const { spec, fingers } of left.presets) {
        const hand = fingers.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
        expect(hand).toHaveLength(15);
        controls.applyFromRestPose({ enabled: true, weight: 1, joints: [...body, ...hand] });
        root.updateMatrixWorld(true);
        expect(touches(), "왼손 " + JSON.stringify(spec)).toBe(false);
      }
    }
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

it.each(["seoyun", "sian"] as const)("%s의 왼팔을 벌려도 손목 방향과 다른 관절은 유지한다", async name => {
  const { root, entry } = await loadStageActor(name, "desktop");
  prepareStageHandSurface(root, "sha256:" + entry.sha256);
  const controls = createStudioBg3dThreePoseController(root);
  const { joints } = controls;
  const wrist = root.getObjectByName("mixamorigLeftHand") ?? root.getObjectByName("mixamorig:LeftHand");
  if (!wrist) throw new Error("왼손을 찾지 못했습니다.");
  const place = (rig: typeof joints) => placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    { root, joints: rig }, undefined, { classification: "character", poseId: "contrapposto-idle" });
  const original = place(joints.map(joint => ({ ...joint, freeArmDegrees: 0 })));
  const adjusted = place(joints);
  if (!original.pose || !adjusted.pose) throw new Error("짝다리 자세가 필요합니다.");
  const changed = new Set(joints.filter(joint => /Left(?:Arm|Hand)$/u.test(joint.name)).map(joint => joint.key));
  expect(adjusted.pose.joints.filter(turn => !changed.has(turn.jointKey)))
    .toEqual(original.pose.joints.filter(turn => !changed.has(turn.jointKey)));
  // 원고에 적힌 회전은 배치 시의 의상 보정을 다시 적용하지 않고 복원한다.
  controls.applyFromRestPose(reopenStageActors([original], [entry])[0].pose);
  const direction = wrist.getWorldQuaternion(new Quaternion());
  const position = wrist.getWorldPosition(new Vector3());
  controls.applyFromRestPose(reopenStageActors([adjusted], [entry])[0].pose);
  expect(wrist.getWorldPosition(new Vector3()).x).toBeGreaterThan(position.x);
  expect(Math.abs(wrist.getWorldQuaternion(new Quaternion()).dot(direction))).toBeCloseTo(1, 6);
});

it("검수하지 않은 모델에는 적용하지 않고 왼손에 작약을 들어도 오른손과 원고를 유지한다", async () => {
  const { root, entry } = await loadStageActor("sian", "desktop");
  prepareStageHandSurface(root, "sha256:" + "0".repeat(64));
  expect(collectStudioBg3dThreeJoints(root).some(joint => joint.waistContact || joint.freeArmDegrees || joint.armClearance)).toBe(false);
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
