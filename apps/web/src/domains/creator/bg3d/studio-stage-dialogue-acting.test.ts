import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Euler, Matrix4, Quaternion, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { isStageDialogueActorHash, planStageDialogueActing } from "./studio-stage-dialogue-acting";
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
  return { model, root, joints: rig.joints, contentHash: "sha256:" + entry.sha256, sample };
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
