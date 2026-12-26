import { Group, Quaternion } from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { transferStageActorPose } from "./studio-stage-actor-pose-transfer";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { mirrorStageBodyPose } from "./studio-stage-character-controls";
import { readStageHand, stageHandRig, STAGE_OPEN_HAND } from "./studio-stage-hand-values";
import { handContactPressure, illustratedFingerTurns, STAGE_VICTORY_HAND } from "./studio-stage-illustrated-hands";
import {
  buildStagePoseJointOverrides, stageEulerDegreesToQuaternion, STUDIO_STAGE_ACTING_POSE_PRESETS,
} from "./studio-stage-pose-presets";
import { buildStageHandFingerJointOverrides, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";

type Actor = Awaited<ReturnType<typeof loadStageActor>>;
type Turns = ReturnType<typeof buildStagePoseJointOverrides>;
const adjusted = { curl01: 0.72, spread01: 0.37, thumbOpposition01: 0.54, keepIndexExtended: true };
const rotation = stageEulerDegreesToQuaternion(10, -20, 15);

function layer(turns: Turns, enabled = true, weight = 1) {
  const joints = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
  const pose = normalizeStudioBg3dPoseLayer({ enabled, weight, joints });
  if (!pose || pose.joints.length !== turns.length) throw new Error("관절 저장에 실패했습니다.");
  return pose;
}

function findBone(actor: Actor, name: string) {
  const joint = collectStudioBg3dThreeJoints(actor.root).find(item => item.name.replace(/^mixamorig:?/u, "") === name);
  if (!joint?.restWorldRotation) throw new Error("기준 관절을 찾지 못했습니다. " + name);
  return { key: joint.key, basis: new Quaternion(...joint.restWorldRotation) };
}

function mirror(actor: Actor, pose: StudioBg3dPoseLayer) {
  const joints = mirrorStageBodyPose(collectStudioBg3dThreeJoints(actor.root), pose.joints);
  const result = normalizeStudioBg3dPoseLayer({ ...pose, joints });
  if (!result || result.joints.length !== pose.joints.length) throw new Error("좌우 반전 중 관절이 사라졌습니다.");
  return result;
}

describe("시안과 은하의 서로 다른 기본 자세 사이에서 배역 교체", () => {
  let sian: Actor, eunha: Actor;
  beforeAll(async () => {
    [sian, eunha] = await Promise.all([loadStageActor("sian", "desktop"), loadStageActor("eunha", "mobile")]);
  });

  it.each(STUDIO_STAGE_ACTING_POSE_PRESETS)("$id 연기를 교체한 인물의 관절로 다시 계산하고 역방향도 복원한다", preset => {
    const before = layer(buildStagePoseJointOverrides(collectStudioBg3dThreeJoints(sian.root), preset));
    const after = layer(buildStagePoseJointOverrides(collectStudioBg3dThreeJoints(eunha.root), preset));
    expect(after.joints).not.toEqual(before.joints);
    expect(transferStageActorPose(before, sian.root, eunha.root)).toEqual(after);
    expect(transferStageActorPose(after, eunha.root, sian.root)).toEqual(before);
  });

  it.each(STUDIO_STAGE_ACTING_POSE_PRESETS)("$id의 반전 방향을 두 리그에서 유지하며 두 번 반전하면 원래 동작으로 돌아온다", preset => {
    const before = layer(buildStagePoseJointOverrides(collectStudioBg3dThreeJoints(sian.root), preset));
    const after = layer(buildStagePoseJointOverrides(collectStudioBg3dThreeJoints(eunha.root), preset));
    const left = mirror(sian, before), right = mirror(eunha, after);
    const moved = transferStageActorPose(left, sian.root, eunha.root);
    expect(moved).toEqual(right);
    if (!moved) throw new Error("반전한 자세가 사라졌습니다.");
    expect(transferStageActorPose(moved, eunha.root, sian.root)).toEqual(left);
    expect(transferStageActorPose(mirror(eunha, moved), eunha.root, sian.root)).toEqual(before);
  });

  it("대칭 동작이나 시선 편집으로 방향이 모호하면 서로 다른 결과 중 하나를 임의로 고르지 않는다", async () => {
    const catalog = await import("./studio-stage-pose-presets");
    const build = catalog.buildStagePoseJointOverrides;
    const preset = STUDIO_STAGE_ACTING_POSE_PRESETS[0];
    const head = findBone(sian, "Head");
    // 로컬 X축은 관절마다 다르다. 팔다리는 기본 자세에 두고 모델 기준 X축으로만 상체를 숙인다.
    const spine = findBone(sian, "Spine");
    const bend = spine.basis.clone().invert().multiply(new Quaternion(...stageEulerDegreesToQuaternion(5, 0, 0)))
      .multiply(spine.basis).normalize().toArray();
    const symmetric: Turns = build(collectStudioBg3dThreeJoints(sian.root), preset)
      .map(turn => ({ ...turn, rotation: turn.jointKey === spine.key ? bend : [0, 0, 0, 1] }));
    const neutral = layer(symmetric);
    let acting = symmetric;
    const spy = vi.spyOn(catalog, "buildStagePoseJointOverrides").mockImplementation((joints, item, size) =>
      item === preset && joints.some(j => j.name === "TS_PortraitCrown") ? acting : build(joints, item, size));
    try {
      expect(transferStageActorPose(neutral, sian.root, sian.root)).toEqual(neutral);
      expect(transferStageActorPose(neutral, sian.root, eunha.root)).toBeNull();
      const asymmetric = layer(build(collectStudioBg3dThreeJoints(eunha.root), preset));
      expect(transferStageActorPose(asymmetric, eunha.root, sian.root)).toBeNull();
      // 고개만 수동으로 정면으로 돌리면 원래 동작과 반전 동작이 모두 부분 일치한다.
      acting = symmetric.map(turn => turn.jointKey === head.key ? { ...turn, rotation } : turn);
      expect(transferStageActorPose(neutral, sian.root, eunha.root)).toBeNull();
      // 완전히 일치하는 방향이 있으면 반대편의 부분 일치 후보보다 우선한다.
      const reflected = mirror(sian, layer(acting));
      expect(transferStageActorPose(reflected, sian.root, eunha.root)).toEqual(mirror(eunha, asymmetric));
    } finally {
      spy.mockRestore();
    }
  });

  it("엄지를 비키며 쥔 손과 직접 압력을 준 손을 배역 교체 뒤에도 그대로 복원한다", () => {
    const spec = { side: "left", curl01: 0.97, spread01: 0.12, thumbOpposition01: 0.18 } as const;
    for (const pressure of [undefined, 0, handContactPressure(spec)]) {
      const poseFor = (actor: Actor) => {
        const turns = illustratedFingerTurns(collectStudioBg3dThreeJoints(actor.root), spec, pressure);
        if (!turns) throw new Error("왼손 관절이 필요합니다.");
        return layer(turns, false, 0.67);
      };
      const before = poseFor(sian), after = poseFor(eunha);
      expect(transferStageActorPose(before, sian.root, eunha.root)).toEqual(after);
      expect(transferStageActorPose(after, eunha.root, sian.root)).toEqual(before);
    }
  });

  it("브이와 활짝 편 손의 마디를 새 배역에 맞추고 원고에서 다시 열어도 미세 조절값을 유지한다", () => {
    const victory = { ...STAGE_VICTORY_HAND, spread01: 0.61, thumbOpposition01: 0.89 };
    const open = { ...STAGE_OPEN_HAND, curl01: 0.08 };
    const hands = (actor: Actor) => {
      const joints = collectStudioBg3dThreeJoints(actor.root);
      const left = stageHandRig(joints, "left", true), right = stageHandRig(joints, "right", true);
      if (!left || !right) throw new Error("양손 관절이 없습니다.");
      return layer([...left.pose(victory), ...right.pose(open)], false, 0.85);
    };
    const before = hands(sian);
    const pose = transferStageActorPose(before, sian.root, eunha.root);
    if (!pose) throw new Error("교체한 손이 없습니다.");
    expect(pose).toEqual(hands(eunha));
    expect(pose.joints).not.toEqual(before.joints);
    const [saved] = reopenStageActors([{ ...createBgCustomModelInstance(eunha.entry.id, 0), pose }], [eunha.entry]);
    expect(transferStageActorPose(saved.pose, eunha.root, sian.root)).toEqual(before);
  });

  it.each([false, true])("왼손 수치, 오른손 주먹, 꺼 둔 자세와 가중치를 저장하고 다시 연다 · 몸 반전 %s", mirrored => {
    const idle = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === "contrapposto-idle");
    const fist = STUDIO_STAGE_HAND_POSE_PRESETS.find(item => item.id === "closed-fist");
    if (!idle || !fist) throw new Error("창가에 선 인물의 동작을 찾지 못했습니다.");
    const poseFor = (actor: Actor) => {
      const joints = collectStudioBg3dThreeJoints(actor.root);
      const pose = layer([
        ...buildStagePoseJointOverrides(joints, idle),
        ...buildStageHandFingerJointOverrides(joints, { ...adjusted, side: "left" }),
        ...buildStageHandFingerJointOverrides(joints, { ...fist.spec, side: "right" }),
      ], false, 0.42);
      return mirrored ? mirror(actor, pose) : pose;
    };
    const source = poseFor(sian);
    const shuffled: StudioBg3dPoseLayer = {
      ...source,
      joints: [...source.joints].reverse().map(({ jointKey, rotationOffset: [x, y, z, w] }) => ({
        jointKey, rotationOffset: [-x, -y, -z, -w],
      })),
    };
    const expected = poseFor(eunha);
    const pose = transferStageActorPose(shuffled, sian.root, eunha.root);
    expect(pose).toEqual(expected);
    if (!pose) throw new Error("교체한 인물의 자세가 없습니다.");
    const [saved] = reopenStageActors([{ ...createBgCustomModelInstance(eunha.entry.id, 0), pose }], [eunha.entry]);
    const joints = collectStudioBg3dThreeJoints(eunha.root);
    const left = stageHandRig(joints, "left"), right = stageHandRig(joints, "right");
    if (!left || !right || !saved.pose) throw new Error("저장한 손동작을 읽을 수 없습니다.");
    expect(readStageHand(left, saved.pose.joints).values).toMatchObject(adjusted);
    expect(readStageHand(right, saved.pose.joints).values).toMatchObject(fist.spec);
    expect(transferStageActorPose(saved.pose, eunha.root, sian.root)).toEqual(source);
    expect(poseFor(sian)).toEqual(source);
    expect(poseFor(eunha)).toEqual(expected);
  });

  it.each([false, true])("시선을 조절한 목과 고개를 유지하고 나머지는 새 인물에 맞춘다 · 몸 반전 %s", mirrored => {
    const preset = STUDIO_STAGE_ACTING_POSE_PRESETS[0];
    const gaze = new Map([
      [findBone(sian, "Head").key, rotation],
      [findBone(sian, "Neck").key, stageEulerDegreesToQuaternion(-3, 4, 0)],
    ]);
    const other = new Set([findBone(eunha, "Head").key, findBone(eunha, "Neck").key]);
    const turns = buildStagePoseJointOverrides(collectStudioBg3dThreeJoints(sian.root), preset);
    const manual = layer(turns.map(turn => ({ ...turn, rotation: gaze.get(turn.jointKey) ?? turn.rotation })));
    const expected = layer(buildStagePoseJointOverrides(collectStudioBg3dThreeJoints(eunha.root), preset));
    const pose = transferStageActorPose(mirrored ? mirror(sian, manual) : manual, sian.root, eunha.root);
    if (!pose) throw new Error("고개를 돌린 자세를 옮기지 못했습니다.");
    const body = mirrored ? mirror(eunha, expected) : expected;
    expect(pose.joints.filter(j => !other.has(j.jointKey))).toEqual(body.joints.filter(j => !other.has(j.jointKey)));
    const back = transferStageActorPose(pose, eunha.root, sian.root);
    if (!back) throw new Error("원래 인물의 자세를 복원하지 못했습니다.");
    const original = mirrored ? mirror(sian, back) : back;
    for (const [key, offset] of gaze) {
      const restored = original.joints.find(j => j.jointKey === key);
      if (!restored) throw new Error("수정한 시선이 사라졌습니다.");
      expect(Math.abs(new Quaternion(...restored.rotationOffset).dot(new Quaternion(...offset)))).toBeCloseTo(1, 8);
    }
  });

  it("자유롭게 돌린 머리의 회전축과 가중치 0을 보존하고 방향이 다른 팔의 수동 변환은 거부한다", () => {
    const from = findBone(sian, "Head"), to = findBone(eunha, "Head");
    const pose = layer([{ jointKey: from.key, rotation }], true, 0);
    const moved = transferStageActorPose(pose, sian.root, eunha.root);
    if (!moved) throw new Error("머리 회전이 사라졌습니다.");
    expect(moved.weight).toBe(0);
    expect(moved.joints.map(j => j.jointKey)).toEqual([to.key]);
    const before = from.basis.clone().multiply(new Quaternion(...rotation)).multiply(from.basis.invert());
    const after = to.basis.clone().multiply(new Quaternion(...moved.joints[0].rotationOffset)).multiply(to.basis.invert());
    expect(Math.abs(before.dot(after))).toBeCloseTo(1, 8);
    const arm = layer([{ jointKey: findBone(sian, "LeftArm").key, rotation }]);
    expect(transferStageActorPose(arm, sian.root, eunha.root)).toBeNull();
  });

  it("저장한 자세가 없을 때와 일부 관절이 손실되는 교체를 구분한다", () => {
    expect(transferStageActorPose(undefined, sian.root, eunha.root)).toBeUndefined();
    const original = layer([{ jointKey: findBone(sian, "Head").key, rotation }]);
    const [head] = original.joints;
    const transfer = (pose: StudioBg3dPoseLayer) => transferStageActorPose(pose, sian.root, eunha.root);
    expect(transfer({ ...original, joints: [head, { ...head, jointKey: "skin-0:joint-89" }] })).toBeNull();
    expect(transfer({ ...original, joints: [{ ...head, jointKey: " " + head.jointKey }] })).toBeNull();
    expect(transfer({ ...original, joints: [{ ...head, jointKey: findBone(sian, "TS_PortraitCrown").key }] })).toBeNull();
    expect(transfer({ ...original, joints: [head, head] })).toBeNull();
    expect(transfer({ ...original, joints: [{ ...head, rotationOffset: [0, 0, 0, 0] }] })).toBeNull();
    expect(transfer({ ...original, weight: 2 })).toBeNull();
    expect(transferStageActorPose(original, sian.root, new Group())).toBeNull();
  });
});
