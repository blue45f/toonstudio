import { Box3, Group, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { expect, it } from "vitest";

import {
  computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import {
  collectStudioBg3dThreeJoints, collectStudioBg3dThreeMorphTargets, createStudioBg3dThreeMorphController, createStudioBg3dThreePoseController,
} from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { nameNewStudioBg3dCustomModel } from "./studio-bg3d-instance-naming";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { editableStageCharacter } from "./studio-stage-character-controls";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { recastStageActor } from "./studio-stage-recast-anchor";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { WEBTOON_STAGE_CAST, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";

type Model = BgCustomModelInstance;
type Actor = Awaited<ReturnType<typeof imported>>;

async function imported(name: WebtoonStageActor, profile: "desktop" | "mobile", poseId = "relaxed-stand") {
  const { root, entry } = await loadStageActor(name, profile);
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const joints = collectStudioBg3dThreeJoints(root);
  const bounds = new Box3().setFromObject(root, true);
  const seed = createBgCustomModelInstance(entry.id, 0);
  const placed = placeStudioBg3dImportedModel(seed, { root, normalizationScale, joints }, undefined, {
    classification: "character", poseId, heightMeters: entry.defaultHeightMeters ?? undefined,
    position: [-0.21, 0.16, 0.25], rotationYRadians: 0.46,
  });
  const model = nameNewStudioBg3dCustomModel(placed, entry.labelKo, { customModels: [], primitives: [] });
  return { root, entry, model, bounds, joints };
}

/** 새 장면 그룹에 관절을 실제 적용해 원고의 위치와 밑창 높이를 독립적으로 측정한다. */
function measurements({ root, bounds }: Actor, model: Model) {
  const copy = clone(root);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(model.pose);
  if (model.morph) {
    const controller = createStudioBg3dThreeMorphController(copy);
    const supported = new Set(controller.targets.map(item => item.key));
    for (const target of model.morph.targets) expect(supported.has(target.targetKey)).toBe(true);
    controller.applyFromRestWeights(model.morph);
  }
  const group = new Group().add(copy);
  group.position.set(...model.position);
  group.rotation.set(...model.rotation);
  group.scale.set(...model.scale);
  group.updateMatrixWorld(true);
  const point = bounds.getCenter(new Vector3()).setY(bounds.min.y).applyMatrix4(group.matrixWorld);
  const skin = findStageWebtoonSkin(copy);
  if (!skin) throw new Error("발밑을 측정할 수 없습니다.");
  return { x: point.x, y: measureStageWebtoonSoleY(skin), z: point.z, height: (bounds.max.y - bounds.min.y) * model.scale[1] };
}

function recast(actor: Model, from: Actor, to: Actor, incoming = to.model) {
  const next = recastStageActor(actor, incoming, from.root, to.root, from.entry.labelKo, to.entry.labelKo);
  if (!next) throw new Error("배역 교체 실패 " + from.entry.id + " → " + to.entry.id);
  return next;
}

// 22명 모두를 데스크톱 원본과 모바일 대상으로 한 번씩 읽으며 시안 → 은하도 포함한다.
const offset = WEBTOON_STAGE_CAST.indexOf("eunha") - WEBTOON_STAGE_CAST.indexOf("sian") + WEBTOON_STAGE_CAST.length;
const pairs = WEBTOON_STAGE_CAST.map((name, index) => ({
  name, target: WEBTOON_STAGE_CAST[(index + offset) % WEBTOON_STAGE_CAST.length],
  poseId: STUDIO_STAGE_ACTING_POSE_PRESETS[index % STUDIO_STAGE_ACTING_POSE_PRESETS.length].id,
}));

it.each(pairs)("$name → $target → $name 교체 시 $poseId 연기의 표정과 실제 바닥 접점, 기본 키를 보존한다",
  async ({ name, target, poseId }) => {
    const [from, to] = await Promise.all([imported(name, "desktop", poseId), imported(target, "mobile")]);
    for (const { root, entry } of [from, to]) prepareStageFaceOffsets(root, "sha256:" + entry.sha256);
    expect(from.joints).toHaveLength(65);
    expect(to.joints).toHaveLength(65);
    const withBrows = [from, to].every(({ root }) =>
      collectStudioBg3dThreeMorphTargets(root).some(({ key }) => key === "mesh-0:target-2"));
    const [x, y, z] = from.model.scale;
    const actor: Model = {
      ...from.model, scale: [x * 0.94, y * 1.12, z * 1.08], rotation: [-0.04, 0.52, 0.03],
      morph: { enabled: true, weight: 0.8, targets: [
        { targetKey: "mesh-0:target-0", weightOffset: 0.85 },
        ...(withBrows ? [{ targetKey: "mesh-0:target-2", weightOffset: 0.4 }] : []),
      ] },
      tags: ["등장인물"], componentRef: { id: "cast", name: "주연" }, parentId: null,
    };
    const before = measurements(from, actor);
    const next = recast(actor, from, to);
    expect(next).toMatchObject({
      id: actor.id, modelId: to.model.modelId, name: to.model.name, tags: actor.tags,
      componentRef: actor.componentRef, parentId: null, rotation: actor.rotation,
    });
    const after = measurements(to, next);
    expect(next.morph).toEqual(actor.morph);
    expect(after.height).toBeCloseTo(before.height, 8);
    expect(after.x).toBeCloseTo(before.x, 8);
    expect(after.y).toBeCloseTo(before.y, 7);
    expect(after.z).toBeCloseTo(before.z, 8);
    expect(next.scale[0] / next.scale[1]).toBeCloseTo(x * 0.94 / (y * 1.12), 8);
    expect(next.scale[2] / next.scale[1]).toBeCloseTo(z * 1.08 / (y * 1.12), 8);
    const restored = recast(next, to, from);
    expect(restored.name).toBe(actor.name);
    expect(restored.pose).toEqual(actor.pose);
    expect(restored.morph).toEqual(actor.morph);
    for (const axis of [0, 1, 2]) {
      expect(restored.position[axis]).toBeCloseTo(actor.position[axis], 8);
      expect(restored.scale[axis]).toBeCloseTo(actor.scale[axis], 8);
    }
    expect(collectStudioBg3dThreeJoints(from.root)).toEqual(from.joints);
    expect(collectStudioBg3dThreeJoints(to.root)).toEqual(to.joints);
  });

it("창가 시안의 자동 이름은 이미 있는 은하와 겹치지 않게 바꾸고 별칭과 비어 있는 포즈는 유지한다", async () => {
  const [from, to] = await Promise.all([imported("sian", "desktop", "contrapposto-idle"), imported("eunha", "mobile")]);
  const incoming = nameNewStudioBg3dCustomModel({ ...to.model, name: undefined }, to.entry.labelKo, {
    customModels: [to.model], primitives: [],
  });
  const actor = { ...from.model, name: "시안 3" };
  const next = recast(actor, from, to, incoming);
  expect(next.name).toBe("은하 2");
  const [saved] = reopenStageActors([next], [to.entry]);
  expect(saved).toMatchObject({ id: actor.id, name: next.name, position: next.position, scale: next.scale });
  for (const name of ["도서관 조연", "시안 03", "시안 친구 1"]) {
    const named = recast({ ...actor, name, pose: undefined }, from, to, incoming);
    expect(named.name).toBe(name);
    expect(named.pose).toBeUndefined();
    const [loaded] = reopenStageActors([named], [to.entry]);
    const host = {
      selectedCustomModel: loaded, customModels: [loaded],
      genericModelClassifications: new Map([[loaded.modelId, "character"]]),
      modelLibrary: [{ id: loaded.modelId, name: to.entry.labelKo, contentHash: "sha256:" + to.entry.sha256 }],
    };
    expect(editableStageCharacter(host)).toBe(loaded);
    // 바꾼 별칭과 달리 원본 보관함의 이름과 해시가 서로 다른 배역을 가리키면 막는다.
    const conflict = { ...host.modelLibrary[0], name: from.entry.labelKo };
    expect(editableStageCharacter({ ...host, modelLibrary: [conflict] })).toBeNull();
  }
});

it("불완전한 원본, 누락된 관절, 부모 변환, 원고 범위 밖의 배율에서는 양쪽 인물을 건드리지 않는다", async () => {
  const [from, to] = await Promise.all([imported("sian", "mobile"), imported("eunha", "desktop")]);
  const before = structuredClone([from.model, to.model]);
  const attempt = (changes: Partial<Model>) =>
    recastStageActor({ ...from.model, ...changes }, to.model, from.root, to.root, "시안", "은하");
  expect(attempt({ parentId: "group" })).toBeNull();
  const morph = { enabled: true, weight: 1, targets: [{ targetKey: "mesh-0:target-1", weightOffset: 0.6 }] };
  prepareStageFaceOffsets(to.root, "sha256:" + to.entry.sha256);
  expect(attempt({ morph })).toBeNull();
  prepareStageFaceOffsets(from.root, "sha256:" + from.entry.sha256);
  expect(attempt({ morph: { ...morph, targets: [] } })).toBeNull();
  expect(attempt({ morph: { ...morph, targets: [...morph.targets, { targetKey: "coat", weightOffset: 0.3 }] } })).toBeNull();
  expect(attempt({ rotation: [NaN, 0, 0] })).toBeNull();
  expect(attempt({ scale: [0, 1, 1] })).toBeNull();
  expect(attempt({ position: [0, 10001, 0] })).toBeNull();
  expect(attempt({ pose: { enabled: true, weight: 1, joints: [{ jointKey: "missing", rotationOffset: [0, 0, 0, 1] }] } })).toBeNull();
  expect(recastStageActor({ ...from.model, pose: undefined }, to.model, from.root, new Group(), "시안", "은하")).toBeNull();
  expect([from.model, to.model]).toEqual(before);
});

it("눈썹 표정을 쓴 원고는 입만 움직이는 배역으로 바꿔 표정을 잃지 않는다", async () => {
  const [from, to] = await Promise.all([imported("sian", "desktop"), imported("hyeon", "mobile")]);
  for (const { entry, root } of [from, to]) prepareStageFaceOffsets(root, "sha256:" + entry.sha256);
  const targets = [{ targetKey: "mesh-0:target-0", weightOffset: 0.85 }, { targetKey: "mesh-0:target-2", weightOffset: 0.4 }];
  const morph = { enabled: true, weight: 1, targets };
  expect(recastStageActor({ ...from.model, morph }, to.model, from.root, to.root, "시안", "현")).toBeNull();
  const mouth = { ...morph, targets: targets.slice(0, 1) };
  expect(recast({ ...from.model, morph: mouth }, from, to).morph).toEqual(mouth);
});
