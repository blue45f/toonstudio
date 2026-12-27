import { Quaternion, Vector3 } from "three";
import { expect, it } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { transferStageActorPose } from "./studio-stage-actor-pose-transfer";
import { mirrorStageBodyPose } from "./studio-stage-character-controls";
import { planStageDialogueActing } from "./studio-stage-dialogue-acting";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { stageEulerDegreesToQuaternion } from "./studio-stage-pose-presets";
import { STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { recastStageActor } from "./studio-stage-recast-anchor";

type Hero = Awaited<ReturnType<typeof dialogueActor>>;
type Webtoon = Awaited<ReturnType<typeof loadStageActor>>;
type Side = "left" | "right";

function play(a: Hero, b: Hero) {
  const pair = planStageDialogueActing(a, b);
  if (typeof pair === "string") throw new Error(pair);
  return pair;
}

function recast(actor: Pick<Hero, "root">, model: BgCustomModelInstance, target: Webtoon) {
  const incoming = createBgCustomModelInstance(target.entry.id, 0);
  const next = recastStageActor(model, incoming, actor.root, target.root, "주연", target.entry.labelKo);
  if (!next?.pose) throw new Error("대화 중인 인물을 교체하지 못했습니다.");
  return next;
}

async function fitted(...args: Parameters<typeof loadStageActor>) {
  const actor = await loadStageActor(...args);
  prepareStageHandSurface(actor.root, "sha256:" + actor.entry.sha256);
  return { ...actor, joints: createStudioBg3dThreePoseController(actor.root).joints };
}

function mirror(actor: Pick<Hero, "joints">, model: BgCustomModelInstance) {
  if (!model.pose) throw new Error("반전할 자세가 없습니다.");
  return applyBgCustomModelPoseUpdate(model, { joints: mirrorStageBodyPose(actor.joints, model.pose.joints) });
}

function samePose(model: BgCustomModelInstance, reference: BgCustomModelInstance) {
  const saved = new Map(model.pose?.joints.map(j => [j.jointKey, j.rotationOffset]));
  expect(saved.size).toBe(reference.pose?.joints.length);
  for (const { jointKey, rotationOffset } of reference.pose?.joints ?? []) {
    const actual = saved.get(jointKey);
    if (!actual) throw new Error(jointKey);
    expect(new Quaternion(...actual).angleTo(new Quaternion(...rotationOffset)), jointKey).toBeLessThan(1e-6);
  }
}

it("서연이 말하고 들을 때 시안으로 저장한 원고를 은하로 다시 바꾸고 좌우로 뒤집는다", async () => {
  const a = await dialogueActor("romance-female", 0), b = await dialogueActor("romance-male", 1);
  const sian = await fitted("sian", "desktop"), eunha = await fitted("eunha", "mobile");
  for (const original of [play(a, b)[0], play(b, a)[1]]) {
    const first = recast(a, original, sian);
    const [saved] = reopenStageActors([first], [sian.entry]);
    const direct = recast(a, original, eunha);
    const second = recast(sian, saved, eunha);
    samePose(second, direct);
    samePose(recast(eunha, second, sian), first);
    samePose(recast(sian, mirror(sian, saved), eunha), mirror(eunha, direct));
    samePose(recast(eunha, mirror(eunha, second), sian), mirror(sian, first));
  }
});

it("배역을 바꾼 뒤 한쪽 팔이나 손목을 따로 돌리면 양쪽 방향 모두 덮어쓰지 않는다", async () => {
  const a = await dialogueActor("romance-female", 0), b = await dialogueActor("romance-male", 1);
  const sian = await fitted("sian", "mobile"), eunha = await fitted("eunha", "desktop");
  const first = recast(b, play(a, b)[1], sian);
  for (const name of ["LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand", "RightUpLeg"]) {
    const key = sian.joints.find(joint => joint.name === "mixamorig" + name)?.key;
    const joints = first.pose?.joints.map(turn => turn.jointKey !== key ? turn : {
      jointKey: turn.jointKey, rotationOffset: new Quaternion(...turn.rotationOffset)
        .multiply(new Quaternion(...stageEulerDegreesToQuaternion(1, 0, 0))).toArray(),
    });
    if (!joints?.some(j => j.jointKey === key)) throw new Error(name);
    const adjusted = applyBgCustomModelPoseUpdate(first, { joints });
    const before = structuredClone(adjusted);
    expect(transferStageActorPose(adjusted.pose, sian.root, eunha.root), name).toBeNull();
    expect(transferStageActorPose(mirror(sian, adjusted).pose, sian.root, eunha.root), name).toBeNull();
    expect(adjusted).toEqual(before);
  }
});

// 팔을 내린 기본 각도가 달라서 로컬 회전 대신 실제 관절과 손바닥의 방향을 비교한다.
function sample({ root }: Pick<Hero, "root">, model: BgCustomModelInstance, side: Side) {
  const controller = createStudioBg3dThreePoseController(root);
  const node = (key: string) => {
    const item = root.getObjectByName("mixamorig" + key);
    if (!item) throw new Error(key);
    return item;
  };
  const head = node("Head").getWorldQuaternion(new Quaternion()).normalize().invert();
  controller.applyFromRestPose(model.pose);
  root.updateMatrixWorld(true);
  const gaze = node("Head").getWorldQuaternion(new Quaternion()).multiply(head).normalize();
  const point = (key: string) => node((side === "left" ? "Left" : "Right") + key).getWorldPosition(new Vector3());
  const arm = point("Arm"), elbow = point("ForeArm"), hand = point("Hand");
  const upper = elbow.clone().sub(arm).normalize(), lower = hand.clone().sub(elbow).normalize();
  const fingers = point("HandMiddle1").sub(hand).normalize();
  const palm = fingers.clone().cross(point("HandIndex1").sub(point("HandPinky1"))).normalize();
  const reach = hand.z - arm.z;
  controller.restoreRestPose();
  root.updateMatrixWorld(true);
  return { gaze, upper, lower, fingers, palm, reach };
}

function compare(actor: Hero, model: BgCustomModelInstance, target: Webtoon, side: Side) {
  const next = recast(actor, model, target);
  const a = sample(actor, model, side), b = sample(target, next, side);
  expect(b.gaze.angleTo(a.gaze)).toBeLessThan(1e-6);
  for (const key of ["upper", "lower", "fingers", "palm"] as const) {
    expect(b[key].angleTo(a[key])).toBeLessThan(1e-6);
  }
  const joints = createStudioBg3dThreePoseController(target.root).joints;
  const relaxed = STUDIO_STAGE_HAND_POSE_PRESETS.find(p => p.id === "relaxed-natural");
  for (const which of ["left", "right"] as const) {
    const hand = stageHandRig(joints, which, true);
    if (!hand || !relaxed) throw new Error("편안한 손 모양이 필요합니다.");
    expect(readStageHand(hand, next.pose?.joints ?? []).values).toEqual(relaxed.spec);
  }
  expect(next.rotation).toEqual(model.rotation);
  return b;
}

it.each([
  ["romance-female", "sian", "desktop", 0],
  ["romance-male", "seoyun", "mobile", 1],
  ["rofan-empress", "eunha", "mobile", 0],
  ["chibi-mascot", "hyeon", "desktop", 1],
] as const)("%s의 말하기와 듣기를 %s에 맞춰 같은 손으로 연기한다", async (source, name, profile, index) => {
  const a = await dialogueActor(source, index), b = await dialogueActor("academy-male", index ? 0 : 1);
  const target = await loadStageActor(name, profile);
  const side = index ? "left" : "right";
  const speaker = compare(a, play(a, b)[0], target, side);
  const listener = compare(a, play(b, a)[1], target, side);
  expect(speaker.reach).toBeGreaterThan(listener.reach);
});

it("60cm 거리에서는 두 사람의 작은 손짓과 양쪽 반전을 유지한다", async () => {
  const a = await dialogueActor("romance-female", 0), b = await dialogueActor("romance-male", 1);
  const target = await loadStageActor("sian", "mobile");
  const far = compare(a, play(a, b)[0], target, "right");
  a.model.position = [-0.3, 0, 0];
  b.model.position = [0.3, 0, 0];
  const [talk, listen] = play(a, b), [reply, wait] = play(b, a);
  const near = compare(a, talk, target, "right");
  compare(a, wait, target, "right");
  compare(b, reply, target, "left");
  compare(b, listen, target, "left");
  expect(near.reach).toBeLessThan(far.reach);
  const next = await fitted("seoyun", "desktop");
  for (const pose of [reply, listen]) {
    const first = recast(b, pose, next);
    samePose(recast(next, first, target), recast(b, pose, target));
  }
});

it("직접 고친 목·시선과 손 모양은 옮기고 따로 고친 팔이나 대응하지 않는 눈 관절은 보호한다", async () => {
  const a = await dialogueActor("romance-female", 0), b = await dialogueActor("romance-male", 1);
  const target = await loadStageActor("dojin", "desktop");
  const hand = stageHandRig(a.joints, "right", true);
  const nextHand = stageHandRig(createStudioBg3dThreePoseController(target.root).joints, "right", true);
  if (!hand || !nextHand) throw new Error("오른손이 필요합니다.");
  const spec = { curl01: 0.64, spread01: 0.21, thumbOpposition01: 0.42, keepIndexExtended: true };
  function edit(model: BgCustomModelInstance, name: string) {
    const bone = a.joints.find(j => j.name === name);
    if (!bone) throw new Error(name);
    return applyBgCustomModelPoseUpdate(model, { joints: [
      ...(model.pose?.joints ?? []).filter(j => j.jointKey !== bone.key),
      { jointKey: bone.key, rotationOffset: stageEulerDegreesToQuaternion(8, -7, 5) },
    ] });
  }
  const model = edit(edit(a.model, "mixamorigHead"), "mixamorigNeck");
  const custom = applyBgCustomModelPoseUpdate(model, { joints: [...(model.pose?.joints ?? []), ...hand.pose(spec)] });
  const [speaker] = play({ ...a, model: custom }, b);
  const next = recast(a, speaker, target);
  expect(sample(target, next, "right").gaze.angleTo(sample(a, speaker, "right").gaze)).toBeLessThan(1e-6);
  expect(readStageHand(nextHand, next.pose?.joints ?? []).values).toEqual(spec);
  const sian = await fitted("sian", "mobile");
  samePose(recast(target, next, sian), recast(a, speaker, sian));
  for (const key of ["mixamorigRightArm", "mixamorigLeftForeArm", "mixamorigRightHand", "TS_EyeL", "mixamorigLeftLeg"]) {
    expect(transferStageActorPose(edit(speaker, key).pose, a.root, target.root)).toBeNull();
  }
});
