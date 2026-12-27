import { Euler, Quaternion, SkinnedMesh, Vector3 } from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { findStudioStageActorCatalogEntry, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
import { commitStageHighFive } from "./studio-stage-high-five";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { stageLegSupport } from "./studio-stage-leg-support";
import { planStagePairedPalms, stagePalmRig, type StagePalmSide } from "./studio-stage-paired-palm";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { WEBTOON_STAGE_CAST, webtoonStageModel } from "./studio-stage-webtoon-scenes";

async function loadActor(entry: StudioStageActorCatalogEntry | null | undefined, index: 0 | 1) {
  if (!entry?.defaultHeightMeters) throw new Error("내장 인물의 키가 필요합니다.");
  const { root } = await loadStageMesh(entry.assetUrl);
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const joints = collectStudioBg3dThreeJoints(root);
  const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, index),
    { root, normalizationScale, joints }, undefined, {
      classification: "character", heightMeters: entry.defaultHeightMeters, relaxedPose: true,
      position: [index ? 0.65 : -0.65, 0, 0], rotationYRadians: (index ? -1 : 1) * Math.PI * 0.5,
      ...(entry.kind === "rigged-character" && { poseId: "relaxed-stand" }),
    });
  return { root, joints, model, contentHash: `sha256:${entry.sha256}` as const };
}

type Actor = Awaited<ReturnType<typeof loadActor>>;
const sides = ["left", "right"] as const;

function sample(actor: Actor, model: BgCustomModelInstance, side: StagePalmSide) {
  const rig = stagePalmRig(actor.root);
  if (!rig) throw new Error("손의 피부를 찾지 못했습니다.");
  rig.apply(model.pose);
  const scale = new Vector3(...model.scale), rotation = new Euler(...model.rotation), position = new Vector3(...model.position);
  const world = (p: Vector3) => p.multiply(scale).applyEuler(rotation).add(position);
  const bone = (key: string) => world(rig.bone(key).getWorldPosition(new Vector3()));
  const hand = side === "left" ? "LeftHand" : "RightHand";
  const wrist = bone(hand);
  const middle = bone(hand + "Middle1").sub(wrist);
  const across = bone(hand + "Index1").sub(bone(hand + "Pinky1"));
  const normal = middle.clone().cross(across).normalize().multiplyScalar(side === "left" ? 1 : -1);
  const palm: Vector3[] = [];
  const vertex = new Vector3();
  for (const i of rig.vertices[side]) {
    world(rig.skin.getVertexPosition(i, vertex).applyMatrix4(rig.skin.matrixWorld));
    if (vertex.y >= wrist.y + 0.02 && vertex.y <= wrist.y + middle.length()) palm.push(vertex.clone());
  }
  return { palm, normal, head: bone("Head"), rise: bone(hand + "Middle4").y - wrist.y };
}

function checkContact(a: ReturnType<typeof sample>, b: ReturnType<typeof sample>) {
  expect(a.normal.dot(b.normal)).toBeLessThan(-0.89);
  expect(Math.min(a.rise, b.rise)).toBeGreaterThan(0.12);
  expect(a.head.distanceTo(b.head)).toBeGreaterThan(0.5);
  let closest = Infinity;
  for (const p of a.palm) for (const q of b.palm) closest = Math.min(closest, p.distanceToSquared(q));
  expect(Math.sqrt(closest)).toBeLessThan(0.01);
}

it.each(["desktop", "mobile"] as const)("%s에서 가까이 선 서하와 현이 고개를 돌린 뒤의 눈높이를 따라간다", async profile => {
  const a = await loadActor(webtoonStageModel("seoha", profile), 0);
  const b = await loadActor(webtoonStageModel("hyeon", profile), 1);
  function sight(actor: Actor, model: BgCustomModelInstance, iris: Vector3) {
    const rig = stagePalmRig(actor.root);
    if (!rig) throw new Error("인물의 골격이 필요합니다.");
    const head = rig.bone("Head");
    rig.apply(undefined);
    const rest = head.getWorldQuaternion(new Quaternion()).invert();
    rig.apply(model.pose);
    const facing = head.getWorldQuaternion(new Quaternion()).multiply(rest);
    const yaw = new Euler(...model.rotation);
    const eye = head.getWorldPosition(new Vector3()).add(iris.multiplyScalar(actor.root.scale.x).applyQuaternion(facing))
      .multiply(new Vector3(...model.scale)).applyEuler(yaw).add(new Vector3(...model.position));
    return { eye, direction: new Vector3(0, 0, 1).applyQuaternion(facing).applyEuler(yaw) };
  }
  for (const hand of sides) {
    const other = hand === "left" ? "right" : "left";
    const pair = planStagePairedPalms([{ ...a, hand }, { ...b, hand: other }], [2, -1], 0.86);
    if (!pair) throw new Error("키 차이가 큰 두 인물을 맞댈 수 없습니다.");
    checkContact(sample(a, pair[0], hand), sample(b, pair[1], other));
    const one = sight(a, pair[0], new Vector3(-0.0047, 0.092, 0.1126));
    const two = sight(b, pair[1], new Vector3(-0.003, 0.0327, 0.078));
    const delta = two.eye.sub(one.eye);
    expect(one.direction.angleTo(delta)).toBeLessThan(1e-5);
    expect(two.direction.angleTo(delta.negate())).toBeLessThan(1e-5);
    for (const { direction } of [one, two]) expect(Math.abs(direction.y)).toBeLessThan(Math.sin(38 * Math.PI / 180));
  }
});

function checkShoulder(actor: Actor, model: BgCustomModelInstance, side: StagePalmSide) {
  const rig = stagePalmRig(actor.root);
  if (!rig || !model.pose) throw new Error("손맞춤 자세가 필요합니다.");
  const key = rig[side].clavicle.key;
  expect(highFiveShoulder(actor.joints, model.pose.joints)?.key).toBe(key);
  expect(highFiveShoulder(rig.joints, model.pose.joints)?.key).toBe(key);
  expect(rig.joints).toHaveLength(actor.joints.length);
}

it.each(["desktop", "mobile"] as const)("%s에서 모찌의 손을 바꿔도 다시 뛴 높이가 누적되지 않고 서윤은 같은 바닥에 무릎을 내린다", async profile => {
  const a = await loadActor(webtoonStageModel("seoyun", profile), 0);
  const b = await loadActor(findStudioStageActorCatalogEntry("ts-vrm-hero-v1-chibi-mascot"), 1);
  const center = [-1.8, 2.5] as const;
  const adult = { ...a, hand: "right" as const }, mascot = { ...b, hand: "left" as const };
  const first = planStagePairedPalms([adult, mascot], center, 0.6, "jump");
  if (!first) throw new Error("점프 자세를 만들 수 없습니다.");
  const lift = first[1].pose?.soleLift;
  expect(lift).toBeGreaterThan(0);
  const second = planStagePairedPalms([
    { ...mascot, model: first[1], hand: "right" }, { ...adult, model: first[0] },
  ], center, 0.6 - Math.PI, "jump");
  if (!second) throw new Error("맞댄 손을 바꿀 수 없습니다.");
  expect(second[0].position[1]).toBeCloseTo(first[1].position[1], 7);
  expect(second[0].pose?.soleLift).toBeCloseTo(lift ?? 0, 7);
  const floor = planStagePairedPalms([
    { ...adult, model: second[1] }, { ...mascot, model: second[0] },
  ], center, 0.6, "kneel");
  if (!floor) throw new Error("무릎을 내릴 수 없습니다.");
  for (const actor of floor) expect(actor.pose?.soleLift).toBeUndefined();
  // 처음의 편한 자세와 선 자세에서 발목 각도가 달라지므로 기준점은 신발 밑창으로 잰다.
  const feet = stagePalmRig(b.root);
  if (!feet) throw new Error("마스코트의 밑창이 필요합니다.");
  const base = (model: BgCustomModelInstance) => model.position[1] + feet.sole(model.pose) * model.scale[1];
  expect(base(floor[1])).toBeCloseTo(base(b.model), 7);
  const rig = stagePalmRig(a.root);
  if (!rig) throw new Error("발과 무릎이 필요합니다.");
  rig.apply(floor[0].pose);
  const shin = rig.bone("LeftLeg").getWorldPosition(new Vector3());
  const length = shin.distanceTo(rig.bone("LeftFoot").getWorldPosition(new Vector3()));
  const support = [stageLegSupport(rig.skin, 1), stageLegSupport(rig.skin, -1), stageLegSupport(rig.skin, 1, { center: shin, shin: length })];
  const y = a.model.position[1] + rig.sole(a.model.pose) * a.model.scale[1];
  for (const point of support) expect(Math.abs(point * floor[0].scale[1] + floor[0].position[1] - y)).toBeLessThan(0.001);
  const left = sample(a, floor[0], "right"), right = sample(b, floor[1], "left");
  expect(left.normal.dot(right.normal)).toBeLessThan(-0.89);
  expect(left.palm.some(p => right.palm.some(q => p.distanceTo(q) < 0.01))).toBe(true);
  expect(planStagePairedPalms([adult, { ...mascot, contentHash: undefined }], center, 0.6)).toBeNull();
  expect(planStagePairedPalms([
    { ...adult, model: { ...a.model, position: [0, 2, 0] } }, mascot,
  ], center, 0.6)).toBeNull();
}, 30_000);

it("대화 투샷의 두 인물을 선택하면 원본과 측정용 복제본이 같은 손의 하이파이브를 인식한다", async () => {
  const a = await loadActor(findStudioStageActorCatalogEntry("ts-vrm-hero-v1-romance-female"), 0);
  const b = await loadActor(findStudioStageActorCatalogEntry("ts-vrm-hero-v1-romance-male"), 1);
  const cache = new Map([a, b].map(({ root, model: { modelId }, contentHash }) => [studioBg3dModelCacheKey(modelId, "webgl"), {
    root, record: { id: modelId, contentHash }, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
  }]));
  const original = { customModels: [a.model, b.model], primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT };
  const physicsRuntimeSourceRef = { current: original };
  const host = {
    blocked: false, physicsRuntimeSourceRef, modelRootCacheRef: { current: cache },
    commitImmediateHistoryTransition: vi.fn(),
    replaceCanonicalDocumentState: vi.fn(({ customModels }: { customModels: BgCustomModelInstance[] }) => {
      physicsRuntimeSourceRef.current = { ...original, customModels };
    }),
  };
  for (const first of sides) for (const second of sides) {
    expect(commitStageHighFive(host, {
      actors: [{ id: a.model.id, modelId: a.model.modelId, hand: first }, { id: b.model.id, modelId: b.model.modelId, hand: second }],
      center: [2, -1], yaw: 0.73,
    })).toBe(true);
    const [left, right] = physicsRuntimeSourceRef.current.customModels;
    checkShoulder(a, left, first);
    checkShoulder(b, right, second);
    checkContact(sample(a, left, first), sample(b, right, second));
  }
  expect(host.commitImmediateHistoryTransition).toHaveBeenCalledTimes(4);
});

describe("대화 투샷과 웹툰 배역의 하이파이브", () => {
  let pair: Actor[];
  beforeAll(async () => {
    pair = [await dialogueActor("romance-female", 0), await dialogueActor("romance-male", 1)];
  });

  for (const profile of ["desktop", "mobile"] as const) {
    it.each(WEBTOON_STAGE_CAST)(profile + " %s의 양손과 서연·도윤의 양손을 교차해 맞댄다", async name => {
      const b = await loadActor(webtoonStageModel(name, profile), 1);
      for (const a of pair) for (const first of sides) for (const second of sides) {
        const solved = planStagePairedPalms([{ ...a, hand: first }, { ...b, hand: second }], [2, -1], -0.97);
        if (!solved) throw new Error([a.model.modelId, first, name, second].join(" "));
        checkShoulder(a, solved[0], first);
        checkShoulder(b, solved[1], second);
        checkContact(sample(a, solved[0], first), sample(b, solved[1], second));
      }
    });
  }
});

function sole(actor: Actor, model: BgCustomModelInstance) {
  const skin = findStageWebtoonSkin(actor.root);
  if (!skin?.soles.length) throw new Error("신발 밑창을 찾지 못했습니다.");
  const controller = createStudioBg3dThreePoseController(actor.root);
  controller.applyFromRestPose(model.pose);
  actor.root.updateMatrixWorld(true);
  const height = model.position[1] + model.scale[1] * measureStageWebtoonSoleY(skin);
  controller.restoreRestPose();
  actor.root.updateMatrixWorld(true);
  return height;
}

it.each([
  ["romance-female", 0.134552, "left"],
  ["romance-male", 0.111342, "right"],
] as const)("%s의 밑창·앞머리를 재고 직접 조절한 쇄골과 반대쪽 손가락을 유지한다", async (name, front, hand) => {
  const a = await dialogueActor(name, 0, "chair-seated");
  const b = await dialogueActor("romance-male", 1);
  const skin = findStageWebtoonSkin(a.root);
  const rig = stagePalmRig(a.root);
  if (!rig || !skin || !a.model.pose) throw new Error("앉은 인물의 골격이 필요합니다.");
  const before = skin.body.skeleton.bones.map(bone => bone.quaternion.toArray());
  expect(rig.skin.name).toBe("TS_Body");
  expect(rig.skin.skeleton).not.toBe(skin.body.skeleton);
  expect(rig.bone("Head")).not.toBe(a.root.getObjectByName("mixamorigHead"));
  expect(rig.restY).toBeCloseTo(measureStageWebtoonSoleY(skin), 7);
  expect(rig.headFront).toBeCloseTo(front, 5);
  const free = hand === "left" ? rig.right : rig.left;
  const keys = [rig[hand].clavicle.key, free.clavicle.key, free.fingers[1][0].key, free.fingers[4][3].key];
  const rest = a.model.pose.joints.filter(j => !keys.includes(j.jointKey));
  const model = applyBgCustomModelPoseUpdate(a.model, { joints: [
    ...rest, ...keys.map((jointKey, i) => ({
      jointKey, rotationOffset: [0, Math.sin((i + 1) * 0.09), 0, Math.cos((i + 1) * 0.09)] as const,
    })),
  ] });
  const floor = sole(a, model);
  const result = planStagePairedPalms([{ ...a, model, hand }, { ...b, hand: "right" }], [0, 0], 0.24);
  if (!result) throw new Error("직접 조절한 쇄골에서 손을 맞출 수 없습니다.");
  expect(stagePalmRig(a.root)).toBe(rig);
  expect(skin.body.skeleton.bones.map(bone => bone.quaternion.toArray())).toEqual(before);
  expect(result[0].position[1]).toBeGreaterThan(model.position[1] + 0.15);
  expect(sole(a, result[0])).toBeCloseTo(floor, 7);
  expect(highFiveShoulder(a.joints, result[0].pose?.joints ?? [])).toBeNull();
  for (const key of keys) {
    const turn = model.pose?.joints.find(j => j.jointKey === key);
    expect(turn).toBeDefined();
    expect(result[0].pose?.joints.find(j => j.jointKey === key)).toEqual(turn);
  }
  checkContact(sample(a, result[0], hand), sample(b, result[1], "right"));
});

it.each(["몸 숨김", "머리 숨김", "별도 골격"] as const)("%s에서는 두 사람을 그대로 둔다", async condition => {
  const a = await dialogueActor("romance-female", 0), b = await dialogueActor("romance-male", 1);
  const skin = findStageWebtoonSkin(b.root), head = b.root.getObjectByName("TS_Head");
  if (!skin || !(head instanceof SkinnedMesh)) throw new Error("몸과 머리가 필요합니다.");
  if (condition === "몸 숨김") skin.body.visible = false;
  if (condition === "머리 숨김") head.visible = false;
  if (condition === "별도 골격") head.skeleton = skin.body.skeleton.clone();
  const before = structuredClone([a.model, b.model]);
  expect(planStagePairedPalms([{ ...a, hand: "left" }, { ...b, hand: "right" }], [0, 0], 0)).toBeNull();
  expect([a.model, b.model]).toEqual(before);
});
