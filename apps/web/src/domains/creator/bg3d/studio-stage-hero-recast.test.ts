import { Quaternion, Vector3 } from "three";
import { beforeAll, expect, it } from "vitest";

import {
  computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import { collectStudioBg3dThreeMorphTargets, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { STUDIO_STAGE_VRM_CHARACTER_CATALOG, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { resolveStageFaceSupport, stageBodyPosePatch } from "./studio-stage-character-controls";
import { buildCharacterGazeJointOverrides, solveCharacterGazeTrackingAngles } from "./studio-stage-comic-cut-director";
import { planStageDialogueActing } from "./studio-stage-dialogue-acting";
import { planStagePairGaze } from "./studio-stage-guest-gaze";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { recastStageActor } from "./studio-stage-recast-anchor";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

async function load(entry: StudioStageActorCatalogEntry) {
  const { root } = await loadStageMesh(entry.assetUrl);
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const controller = createStudioBg3dThreePoseController(root);
  const joints = controller.joints, skin = findStageWebtoonSkin(root);
  if (!skin) throw new Error(entry.id);
  const place = (poseId = "relaxed-stand", relaxedHands = false, index = 0) =>
    placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, index), { root, normalizationScale, joints }, undefined, {
      classification: "character", heightMeters: entry.defaultHeightMeters ?? undefined,
      position: [index ? 0.8 : -0.8, 0.12, 0], rotationYRadians: (index ? -1 : 1) * Math.PI / 2,
      poseId, relaxedPose: true, relaxedHands,
    });
  const floor = (model: BgCustomModelInstance) => {
    controller.applyFromRestPose(model.pose);
    root.updateMatrixWorld(true);
    const y = model.position[1] + model.scale[1] * measureStageWebtoonSoleY(skin);
    controller.restoreRestPose();
    root.updateMatrixWorld(true);
    return y;
  };
  function forward(model: BgCustomModelInstance) {
    const head = root.getObjectByName("mixamorigHead") ?? root.getObjectByName("mixamorig:Head");
    if (!head) throw new Error("머리뼈를 찾을 수 없습니다.");
    root.updateMatrixWorld(true);
    const inverse = head.matrixWorld.clone().invert();
    controller.applyFromRestPose(model.pose);
    root.updateMatrixWorld(true);
    const direction = new Vector3(0, 0, 1).transformDirection(head.matrixWorld.clone().multiply(inverse));
    controller.restoreRestPose();
    root.updateMatrixWorld(true);
    return direction;
  }
  return { entry, root, joints, place, floor, forward, model: place(), contentHash: "sha256:" + entry.sha256 };
}
type Actor = Awaited<ReturnType<typeof load>>;

function adjusted(actor: Actor, model: BgCustomModelInstance) {
  const keys = new Set(actor.joints.filter(j => /^mixamorig:?(?:Neck|Spine)$/u.test(j.name)).map(j => j.key));
  return applyBgCustomModelPoseUpdate(model, { joints: [
    ...(model.pose?.joints ?? []).filter(j => !keys.has(j.jointKey)),
    ...Array.from(keys, jointKey => ({ jointKey, rotationOffset: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.08).toArray() })),
  ] });
}

function recast(a: Actor, b: Actor, model: BgCustomModelInstance) {
  return recastStageActor(model, b.model, a.root, b.root, a.entry.labelKo, b.entry.labelKo);
}

function delta(actor: Actor, name: "Neck" | "Spine", before: BgCustomModelInstance, after: BgCustomModelInstance) {
  const joint = actor.joints.find(j => j.name.replace(/^mixamorig:?/u, "") === name);
  if (!joint?.restWorldRotation) throw new Error(name);
  const basis = new Quaternion(...joint.restWorldRotation);
  const rotation = (model: BgCustomModelInstance) => {
    const turn = model.pose?.joints.find(j => j.jointKey === joint.key);
    return turn ? new Quaternion(...turn.rotationOffset) : new Quaternion();
  };
  return basis.clone().multiply(rotation(after)).multiply(rotation(before).invert()).multiply(basis.invert());
}

function relaxedHands(actor: Actor, model: BgCustomModelInstance) {
  const relaxed = STUDIO_STAGE_HAND_POSE_PRESETS.find(item => item.id === "relaxed-natural");
  if (!relaxed) throw new Error("자연 이완 손 모양이 필요합니다.");
  for (const side of ["left", "right"] as const) {
    const hand = stageHandRig(actor.joints, side, true);
    if (!hand) throw new Error(side);
    const saved = model.pose?.joints.filter(j => hand.keys.includes(j.jointKey));
    expect(saved).toHaveLength(15);
    expect(readStageHand(hand, saved ?? []).values).toEqual(relaxed.spec);
  }
}

async function source(name: string) {
  const entry = STUDIO_STAGE_VRM_CHARACTER_CATALOG.find(item => item.id === "ts-vrm-hero-v1-" + name);
  if (!entry) throw new Error(name);
  return load(entry);
}

let seoyeon: Actor, doyun: Actor, aria: Actor, eunha: Actor, seoyun: Actor;
beforeAll(async () => {
  seoyeon = await source("romance-female");
  doyun = await source("romance-male");
  aria = await source("rofan-empress");
  eunha = await load(webtoonStageModel("eunha", "mobile"));
  seoyun = await load(webtoonStageModel("seoyun", "desktop"));
});

it("서연을 처음 배치한 자세와 편안한 양손을 모두 은하에게 옮긴다", () => {
  expect(recast(seoyeon, eunha, seoyeon.model)).not.toBeNull();
  const next = recast(seoyeon, eunha, seoyeon.place("relaxed-stand", true));
  if (!next) throw new Error("서연의 자연 서기 자세를 교체하지 못했습니다.");
  relaxedHands(eunha, next);
});

it("대화 자세에서 조절한 서연의 목·허리 회전과 편안한 양손을 은하에게 옮긴다", () => {
  const a = seoyeon, b = eunha;
  const original = a.place("dialogue-explain", true);
  const custom = adjusted(a, original);
  const base = recast(a, b, original), next = recast(a, b, custom);
  if (!base || !next) throw new Error("서연을 은하로 교체하지 못했습니다.");
  relaxedHands(a, original);
  relaxedHands(b, next);
  for (const name of ["Neck", "Spine"] as const) {
    const previous = delta(a, name, original, custom);
    expect(previous.angleTo(new Quaternion())).toBeGreaterThan(0.05);
    expect(delta(b, name, base, next).angleTo(previous)).toBeLessThan(1e-6);
  }
});

it("상대와 카메라를 보도록 돌린 고개에 새 배역의 기본 각도를 더하지 않는다", async () => {
  const sian = await load(webtoonStageModel("sian", "desktop"));
  const model = seoyeon.place("dialogue-explain", true);
  const partner = { ...doyun, model: doyun.place("relaxed-stand", true, 1) };
  const pair = planStagePairGaze({ ...seoyeon, model }, partner, "gaze");
  if (typeof pair === "string") throw new Error(pair);
  const aim = solveCharacterGazeTrackingAngles({
    actorHeadWorld: [0, 0, 0], actorYawRadians: 0, targetWorld: [0.42, 0.25, 1],
  });
  const look = buildCharacterGazeJointOverrides(seoyeon.joints, aim);
  const camera = applyBgCustomModelPoseUpdate(model, { joints: [
    ...(model.pose?.joints ?? []).filter(turn => !look.some(joint => joint.jointKey === turn.jointKey)), ...look,
  ] });
  for (const first of [pair[0], camera]) {
    const second = recast(seoyeon, sian, first);
    if (!second) throw new Error("시안을 배치할 수 없습니다.");
    const third = recast(sian, eunha, second);
    if (!third) throw new Error("은하를 배치할 수 없습니다.");
    const facing = seoyeon.forward(first);
    expect(sian.forward(second).angleTo(facing)).toBeLessThan(1e-5);
    expect(eunha.forward(third).angleTo(facing)).toBeLessThan(1e-5);
    relaxedHands(eunha, third);
  }
});

it("기본 인물에만 있는 턱뼈를 직접 편집했으면 교체를 거부한다", () => {
  const a = seoyeon;
  const jaw = a.joints.find(j => j.name === "TS_Jaw");
  if (!jaw) throw new Error("서연의 턱뼈가 필요합니다.");
  const unsupported = applyBgCustomModelPoseUpdate(a.model, { joints: [
    ...(a.model.pose?.joints ?? []), { jointKey: jaw.key, rotationOffset: [0, Math.sin(0.1), 0, Math.cos(0.1)] },
  ] });
  expect(recast(a, eunha, unsupported)).toBeNull();
});

it("양팔이 좌우 대칭인 아리아의 자연 서기와 편안한 양손을 옮긴다", () => {
  const placed = aria.place("relaxed-stand", true);
  const next = recast(aria, seoyun, placed);
  if (!next) throw new Error("아리아의 첫 배치를 교체하지 못했습니다.");
  relaxedHands(seoyun, next);
});

it.each(["relaxed-stand", "chair-seated"])("포즈 목록에서 다시 고른 아리아의 자세도 옮긴다 (%s)", id => {
  const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(p => p.id === id);
  if (!preset) throw new Error(id);
  // 포즈 목록에서 고르면 가져올 때와 달리 치수를 넘기지 않는다.
  const turns = buildStagePoseJointOverrides(aria.joints, preset);
  const model = applyBgCustomModelPoseUpdate(aria.model, stageBodyPosePatch(aria.joints, turns));
  expect(recast(aria, seoyun, model)).not.toBeNull();
});

it("의자에 연결되지 않은 서연의 좌우 대칭 착석과 밑창 높이를 옮긴다", () => {
  const model = seoyeon.place("chair-seated", true);
  const next = recast(seoyeon, eunha, model);
  if (!next) throw new Error("서연의 착석 자세를 교체하지 못했습니다.");
  relaxedHands(eunha, next);
  expect(eunha.floor(next)).toBeCloseTo(seoyeon.floor(model), 6);
});

it.each(["walk-forward", "surprised-step-back"])("%s에서 현재 가장 낮은 밑창 높이를 보존한다", id => {
  const model = doyun.place(id);
  const next = recast(doyun, eunha, model);
  if (!next) throw new Error(id);
  expect(eunha.floor(next)).toBeCloseTo(doyun.floor(model), 6);
});

it.each(["walk-forward", "surprised-step-back"])("%s에서 미소와 단상 높이를 지키고 자세를 끄면 발을 제자리에 둔다", id => {
  const { root, model, place, floor, contentHash } = doyun;
  const { presets } = resolveStageFaceSupport(collectStudioBg3dThreeMorphTargets(root), contentHash);
  const smile = presets.find(item => item.preset.id === "joy");
  if (!smile) throw new Error("미소 표정이 없습니다.");
  const targets = smile.weights.map(({ key, weight }) => ({ targetKey: key, weightOffset: weight }));
  const before = { ...model, morph: { enabled: true, weight: 0.6, targets } };
  const moved = { ...before, pose: place(id).pose };
  const height = floor(before);
  expect(Math.abs(floor(moved) - height)).toBeGreaterThan(0.001);
  const after = groundBgCustomModelPose(before, moved, root);
  expect(floor(after)).toBeCloseTo(height, 6);
  expect(after.morph).toBe(before.morph);
  expect(groundBgCustomModelPose(model, moved, root)).toEqual(after);

  const hands = { ...after, pose: place(id, true).pose };
  expect(groundBgCustomModelPose(after, hands, root)).toBe(hands);
  const off = applyBgCustomModelPoseUpdate(hands, current => ({ ...current, enabled: false }));
  expect(floor(groundBgCustomModelPose(hands, off, root))).toBeCloseTo(height, 6);

  const other = { ...before.morph, targets: [{ targetKey: "mesh-99:target-0", weightOffset: 0.8 }] };
  const invalid = { ...moved, morph: other };
  expect(groundBgCustomModelPose(before, invalid, root)).toBe(invalid);
  expect(groundBgCustomModelPose({ ...before, morph: other }, moved, root)).toBe(moved);
});

it("두 사람의 대화 연기에서 말하기와 듣기를 각각 교체한다", () => {
  const pair = planStageDialogueActing(seoyeon, { ...doyun, model: doyun.place("relaxed-stand", false, 1) });
  if (typeof pair === "string") throw new Error(pair);
  const speaker = recast(seoyeon, eunha, pair[0]);
  const listener = recast(doyun, seoyun, pair[1]);
  expect([!!speaker, !!listener]).toEqual([true, true]);
});
