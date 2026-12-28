import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Box3, Euler, Group, Matrix4, Quaternion, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { isStageDialogueActorHash, planStageDialogueActing } from "./studio-stage-dialogue-acting";
import { planStageGuestGaze } from "./studio-stage-guest-gaze";
import { buildStagePoseJointOverrides, stageEulerDegreesToQuaternion, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";

async function actor(name: string, side: -1 | 1, angle: number) {
  const entry = findStudioStageActorCatalogEntry("ts-vrm-hero-v1-" + name);
  if (!entry?.defaultHeightMeters) throw new Error(name);
  const bytes = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../../public", entry.assetUrl));
  // 재질만 생략하고 장면 도우미가 불러오는 원본 스킨과 배치·기본 서기 경로를 그대로 쓴다.
  const loader = new GLTFLoader().register(() => ({ name: "rig", loadTexture: async () => new Texture() }));
  const { scene: root } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  const rig = createStudioBg3dThreePoseController(root);
  const model = placeStudioBg3dImportedModel({
    id: name, modelId: entry.id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
  }, { root, joints: rig.joints }, undefined, {
    classification: "character", position: [side * 0.525, 0, 0], heightMeters: entry.defaultHeightMeters,
    rotationYRadians: -side * angle * Math.PI / 180, relaxedPose: true,
  });
  const bone = (key: string) => {
    const node = root.getObjectByName(key);
    if (!node) throw new Error(key);
    return node;
  };
  function sample(next: BgCustomModelInstance) {
    rig.applyFromRestPose(next.pose);
    const point = (key: string) => bone(key).getWorldPosition(new Vector3());
    const world = new Matrix4().compose(new Vector3(...next.position),
      new Quaternion().setFromEuler(new Euler(...next.rotation)), new Vector3(...next.scale));
    const eyes = point("TS_EyeL").lerp(point("TS_EyeR"), 0.5).applyMatrix4(world);
    const gaze = new Vector3(0, 0, 1).applyQuaternion(bone("mixamorigHead").getWorldQuaternion(new Quaternion())).transformDirection(world);
    const wrist = point(side < 0 ? "mixamorigRightHand" : "mixamorigLeftHand");
    const floor = point("mixamorigRightFoot").y;
    rig.restoreRestPose();
    return { eyes, gaze, wrist, floor };
  }
  function bounds(next: BgCustomModelInstance) {
    const group = new Group().add(root);
    group.position.fromArray(next.position);
    group.rotation.set(...next.rotation);
    group.scale.fromArray(next.scale);
    rig.applyFromRestPose(next.pose);
    group.updateMatrixWorld(true);
    // 스킨의 실제 정점을 사용해 손가락 외에 옷자락과 머리카락도 포함한다.
    const box = new Box3().setFromObject(group, true);
    group.remove(root);
    rig.restoreRestPose();
    return box;
  }
  return { model, root, joints: rig.joints, contentHash: "sha256:" + entry.sha256, sample, bounds };
}

type Actor = Awaited<ReturnType<typeof actor>>;

function play(a: Actor, b: Actor) {
  const models = planStageDialogueActing(a, b);
  if (typeof models === "string") throw new Error(models);
  return models;
}

describe("두 배역의 대화 연기", () => {
  let lead: Actor, partner: Actor;
  beforeAll(async () => {
    lead = await actor("romance-female", -1, 90);
    partner = await actor("romance-male", 1, 90);
  });

  it("점프한 배역이 말하고 시선을 바꿔도 그 배역의 높이만 유지한다", () => {
    const { model } = lead;
    if (!model.pose) throw new Error("시작 자세가 없습니다.");
    const position = new Vector3(...model.position).setY(model.position[1] + 0.14 * model.scale[1]).toArray();
    const pose = { ...model.pose, soleLift: 0.14 };
    const [speaker, listener] = play({ ...lead, model: { ...model, position, pose } }, partner);
    expect(speaker.pose?.soleLift).toBe(pose.soleLift);
    expect(speaker.position).toEqual(position);
    expect(listener.pose).not.toHaveProperty("soleLift");
    const target = partner.sample(listener).eyes.add(new Vector3(0, -0.1, 0.2));
    const gaze = planStageGuestGaze({ ...lead, model: speaker }, target.toArray());
    if (typeof gaze === "string") throw new Error(gaze);
    expect(gaze.pose?.joints).not.toEqual(speaker.pose?.joints);
    expect(gaze.pose?.soleLift).toBe(pose.soleLift);
    expect(gaze.position).toEqual(position);
  });

  it("설명과 듣기를 바꿔도 두 눈이 상대를 향하고 발과 원고 배치는 움직이지 않는다", () => {
    const [first, second] = play(lead, partner);
    const [reply, listen] = play({ ...partner, model: second }, { ...lead, model: first });
    const [again, same] = play({ ...partner, model: reply }, { ...lead, model: listen });
    expect(again).toBe(reply);
    expect(same).toBe(listen);
    for (const [a, b] of [[first, second], [listen, reply]]) {
      const left = lead.sample(a), right = partner.sample(b);
      expect(left.gaze.angleTo(right.eyes.clone().sub(left.eyes))).toBeLessThan(0.0001);
      expect(right.gaze.angleTo(left.eyes.clone().sub(right.eyes))).toBeLessThan(0.0001);
      expect(left.floor).toEqual(lead.sample(lead.model).floor);
      expect(right.floor).toEqual(partner.sample(partner.model).floor);
      expect(a.position).toBe(lead.model.position);
      expect(b.rotation).toBe(partner.model.rotation);
      expect(a.pose?.joints.filter(j => /Hand\w+[123]$/u.test(lead.joints.find(bone => bone.key === j.jointKey)?.name ?? ""))).toHaveLength(30);
    }
    expect(lead.sample(first).wrist.z).toBeGreaterThan(lead.sample(listen).wrist.z);
    expect(partner.sample(reply).wrist.z).toBeGreaterThan(partner.sample(second).wrist.z);
  });

  it.each([90, 52])("60cm 거리의 %i도 구도에서 답할 때도 손과 옷이 닿지 않고, 자리를 넓히면 큰 손짓으로 돌아간다", angle => {
    const near = (person: Actor, side: number): Actor => ({
      ...person, model: { ...person.model, position: [side * 0.3, 0, 0], rotation: [0, -side * angle * Math.PI / 180, 0] },
    });
    const a = near(lead, -1), b = near(partner, 1);
    const [talk, listen] = play(a, b);
    const [reply, wait] = play({ ...b, model: listen }, { ...a, model: talk });
    expect(play({ ...b, model: reply }, { ...a, model: wait })[0]).toBe(reply);
    for (const [left, right] of [[talk, listen], [wait, reply]]) {
      expect(b.bounds(right).min.x - a.bounds(left).max.x).toBeGreaterThan(0.03);
      const first = a.sample(left), second = b.sample(right);
      expect(first.gaze.angleTo(second.eyes.clone().sub(first.eyes))).toBeLessThan(0.0001);
      expect(second.gaze.angleTo(first.eyes.clone().sub(second.eyes))).toBeLessThan(0.0001);
    }
    const moved = (person: Actor, model: BgCustomModelInstance) => ({ ...person, model: { ...person.model, pose: model.pose } });
    expect(play(moved(lead, wait), moved(partner, reply))).toEqual(play(lead, partner));
  });

  it("맞닿는 수동 손목은 강제로 꺾지 않고, 자리를 넓힌 뒤 편집한 값 그대로 연기한다", () => {
    const face = (person: Actor, side: number, gap: number): Actor => ({
      ...person, model: { ...person.model, position: [side * gap / 2, 0, 0], rotation: [0, -side * Math.PI / 2, 0] },
    });
    const bend = (person: Actor, hand: string, y: number, z: number) => {
      const wrist = person.joints.find(joint => joint.name.endsWith(hand));
      if (!wrist || !person.model.pose) throw new Error(hand);
      const edit = { jointKey: wrist.key, rotationOffset: stageEulerDegreesToQuaternion(0, y, z) };
      const joints = person.model.pose.joints.map(joint => joint.jointKey === wrist.key ? edit : joint);
      return { ...person, edit, model: { ...person.model, pose: { ...person.model.pose, joints } } };
    };
    const a = face(partner, -1, 0.584), b = face(lead, 1, 0.584);
    expect(play(a, b)).toHaveLength(2);
    const left = bend(a, "RightHand", 5, -25), right = bend(b, "LeftHand", -5, 5);
    expect(planStageDialogueActing(left, right)).toBe("distance");
    const [first, second] = play(face(left, -1, 0.7), face(right, 1, 0.7));
    expect(first.pose?.joints).toContainEqual(left.edit);
    expect(second.pose?.joints).toContainEqual(right.edit);
  });

  it("비스듬한 구도에서 고개·손목·손가락 편집과 표정을 보존한다", async () => {
    const jihoo = await actor("academy-male", 1, 52);
    const manual = jihoo.joints.filter(j => /(?:Head|LeftHand|LeftHandIndex2)$/u.test(j.name))
      .map(j => ({ jointKey: j.key, rotationOffset: stageEulerDegreesToQuaternion(8, 6, 3) }));
    expect(manual).toHaveLength(3);
    const rest = jihoo.model.pose?.joints.filter(j => !manual.some(edit => edit.jointKey === j.jointKey)) ?? [];
    const model = { ...jihoo.model, pose: { enabled: true, weight: 1, joints: [...rest, ...manual] },
      morph: { enabled: true, weight: 1, targets: [] } };
    const [speaker, listener] = play({ ...jihoo, model }, lead);
    expect(speaker.morph).toBe(model.morph);
    expect(speaker.pose?.joints).toEqual(expect.arrayContaining(manual));
    expect(jihoo.sample(speaker).wrist.z).toBeGreaterThan(0.2);
    const [, next] = play({ ...lead, model: listener }, { ...jihoo, model: speaker });
    expect(next.pose?.joints).toEqual(expect.arrayContaining(manual));
  });

  it("개별 대화에서도 손을 몸 앞으로 내밀고 두 명 연기로 이어진다", () => {
    const gesture = STUDIO_STAGE_ACTING_POSE_PRESETS.find(preset => preset.id === "dialogue-explain");
    if (!gesture) throw new Error("대화 프리셋 누락");
    // 조작 패널은 치수 없이, 넓은 치마를 입은 인물 반입은 외곽 치수를 전달한다.
    for (const size of [undefined, [1.65, 1.68, 1.01]] as const) {
      const joints = buildStagePoseJointOverrides(lead.joints, gesture, size)
        .map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
      const model = { ...lead.model, pose: { enabled: true, weight: 1, joints } };
      const solo = lead.sample(model);
      expect(solo.wrist.z).toBeGreaterThan(0.25);
      expect(solo.wrist.y).toBeGreaterThan(1.1);
      expect(solo.floor).toEqual(lead.sample(lead.model).floor);
      const [paired] = play({ ...lead, model }, partner);
      expect(lead.sample(paired).wrist.distanceTo(solo.wrist)).toBeLessThan(1e-6);
    }
  });

  it("편집할 수 없는 배역과 위험한 거리에서는 두 원고를 함께 보호한다", () => {
    const plan = (patch: Partial<BgCustomModelInstance>) =>
      planStageDialogueActing({ ...lead, model: { ...lead.model, ...patch } }, partner);
    expect(isStageDialogueActorHash(lead.contentHash)).toBe(true);
    expect(isStageDialogueActorHash(lead.model.modelId)).toBe(false);
    expect(plan({ linkedSourceId: "page" })).toBe("blocked");
    expect(plan({ parentId: "group" })).toBe("blocked");
    expect(plan({ rotation: [0, 0, 0] })).toBe("turn");
    expect(plan({ position: [0.1, 0, 0] })).toBe("distance");
    expect(plan({ pose: { enabled: true, weight: 0.5, joints: [] } })).toBe("pose");
    expect(plan({ pose: { enabled: true, weight: 1, joints: lead.model.pose?.joints.slice(0, 1) ?? [] } })).toBe("pose");
  });
});
