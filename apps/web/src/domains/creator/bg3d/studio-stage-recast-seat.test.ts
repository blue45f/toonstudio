import { Group, Quaternion, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { expect, it } from "vitest";

import {
  computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import {
  collectStudioBg3dThreeJoints, createStudioBg3dThreeMorphController, createStudioBg3dThreePoseController,
} from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { loadStageActor, loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { planStageBackrestSeat } from "./studio-stage-backrest-seat";
import { planStageCafeSeating } from "./studio-stage-cafe-seating";
import { mirrorStageBodyPose } from "./studio-stage-character-controls";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { recastStageActor } from "./studio-stage-recast-anchor";
import { fitStageRecastSeat, restoreStageSeatPose } from "./studio-stage-recast-seat";
import { placedWorkshopSeat } from "./studio-stage-seat.test-fixture";
import {
  findStageWebtoonSkin, measureStageSeatSupport, measureStageWebtoonSoleY, type StageSeatSupport,
} from "./studio-stage-seat-support";
import { WEBTOON_STAGE_CAST, WEBTOON_STAGE_SCENES, webtoonStageModel, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";

type Model = BgCustomModelInstance;
type Profile = "desktop" | "mobile";
type Actor = Awaited<ReturnType<typeof seated>>;

function cache(root: Object3D) {
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  return { root, normalizationScale, joints: collectStudioBg3dThreeJoints(root) };
}

/** 보정에 쓰지 않은 복제본에 원고를 다시 적용해 실제 몸과 양발을 검사한다. */
function measure(model: Model, root: Object3D) {
  const copy = clone(root);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(model.pose);
  if (model.morph) createStudioBg3dThreeMorphController(copy).applyFromRestWeights(model.morph);
  const frame = new Group().add(copy);
  frame.position.set(...model.position);
  frame.rotation.set(...model.rotation);
  frame.scale.set(...model.scale);
  frame.updateMatrixWorld(true);
  const skin = findStageWebtoonSkin(copy);
  if (!skin) throw new Error("인물의 피부가 없습니다.");
  const feet = [skin.left, skin.right].map(leg => leg.ankle.getWorldQuaternion(new Quaternion()).normalize());
  return { frame, feet, seat: measureStageSeatSupport(frame), floor: measureStageWebtoonSoleY(skin) };
}

async function seated(name: WebtoonStageActor, profile: Profile, cafe?: 0 | 1) {
  const { entry, root } = await loadStageActor(name, profile);
  const source = cache(root);
  const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "coffee-break");
  const member = cafe !== undefined ? scene?.members.filter(item => item.poseId)[cafe] : undefined;
  if (cafe !== undefined && !member) throw new Error("커피숍의 인물 배치가 없습니다.");
  const place = (poseId: string) => placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    source, undefined, {
      classification: "character", heightMeters: entry.defaultHeightMeters ?? undefined, poseId,
      position: member?.positionOffset ?? [-0.61, 0.164, 0.29], rotationYRadians: member?.rotationYRadians ?? 0.63,
    });
  const model = place("chair-seated");
  const { seat } = measure(model, root);
  if (!seat) throw new Error("착석 위치를 찾지 못했습니다.");
  return { model, source, entry, seat, place };
}

function recast(a: Actor, b: Actor, actor = a.model) {
  const from = a.source.root, to = b.source.root;
  const next = recastStageActor(restoreStageSeatPose(actor, from), b.model, from, to, a.entry.labelKo, b.entry.labelKo);
  if (!next) throw new Error("배역을 교체하지 못했습니다. " + a.entry.id + " → " + b.entry.id);
  return next;
}

async function stool(profile: Profile) {
  const entry = webtoonStageModel("linden-stool", profile);
  const { root } = await loadStageMesh(entry.assetUrl);
  const source = cache(root);
  // 정규화 배율과 원고 배율이 각각 한 번만 적용돼야 한다.
  root.position.set(0.28, -0.17, 0.21);
  return (seat: StageSeatSupport, floor = seat.floorY, heightMeters = seat.center[1] - seat.floorY) => {
    const [x, , z] = seat.center;
    const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0), source, undefined, {
      classification: "prop", position: [x, floor, z], heightMeters, rotationYRadians: seat.rotationY,
    });
    return { model, root, kind: "linden-stool" as const };
  };
}

function move(model: Model, dx: number, dy = 0): Model {
  const [x, y, z] = model.position;
  return { ...model, position: [x + dx, y + dy, z] };
}

function checkContact(a: Actor, b: Actor, raw: Model, fitted: Model) {
  const before = measure(raw, b.source.root);
  const after = measure(fitted, b.source.root);
  if (!after.seat) throw new Error("착석 자세를 잃었습니다.");
  expect(fitted.rotation).toEqual(a.model.rotation);
  expect(fitted.scale).toEqual(raw.scale);
  expect(after.floor).toBeCloseTo(a.seat.floorY, 8);
  expect(after.seat.center[0]).toBeCloseTo(a.seat.center[0], 8);
  expect(after.seat.center[2]).toBeCloseTo(a.seat.center[2], 8);
  expect(Math.abs(after.seat.center[1] - a.seat.center[1])).toBeLessThan(0.008);
  for (const [i, foot] of after.feet.entries()) expect(foot.angleTo(before.feet[i])).toBeLessThan(1e-6);
  const legs = new Set(b.source.joints.filter(j => /(?:Left|Right)(?:UpLeg|Leg)$/u.test(j.name)).map(j => j.key));
  const acting = (model: Model) => model.pose?.joints.filter(turn => !legs.has(turn.jointKey));
  expect(acting(fitted)).toEqual(acting(raw));
  expect(restoreStageSeatPose(fitted, b.source.root).pose).toEqual(raw.pose);
}

it("등받이에 치마가 걸리거나 좌판이 겹치면 주변 의자로 옮기지 않고 거절한다", async () => {
  const [a, b, round] = await Promise.all([seated("dojin", "mobile"), seated("dahye", "desktop"), stool("mobile")]);
  const from = a.source.root, to = b.source.root;
  const kind = "original-3d-chair";
  const spec = planStageBackrestSeat(measure(a.model, from).frame, a.seat, kind);
  if (!spec) throw new Error("회전한 도진의 등받이 의자를 찾지 못했습니다.");
  const { root } = await loadStageMesh(spec.entry.assetUrl);
  const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(spec.entry.id, 1), cache(root), spec.entry.mount, {
    classification: "prop", heightMeters: spec.surfaceHeightMeters,
    position: spec.positionOffset, rotationYRadians: spec.rotationYRadians,
  });
  const own = { kind, model, root } as const;
  const other = round(a.seat);
  const before = structuredClone([a.model, model, other.model]);
  const same = (chair: Model) => fitStageRecastSeat(a.model, a.model, from, from, [{ ...own, model: chair }]);
  expect(same(model)).not.toBeNull();
  expect(same(move(model, 0, 0.006))).toBeNull();
  expect(same({ ...model, rotation: [0, model.rotation[1] + Math.PI, 0] })).toBeNull();
  const tilted: Model = { ...move(model, 3), rotation: [0.03, model.rotation[1], 0] };
  expect(same(tilted)).toBe(a.model);
  // 원점만 멀고 실제 메시가 인물 곁에 있는 의자와 경계를 알 수 없는 의자는 제외하지 않는다.
  const [sx, sy, sz] = tilted.scale;
  expect(same({ ...tilted, scale: [sx * 30, sy, sz * 30] })).toBeNull();
  expect(fitStageRecastSeat(a.model, move(a.model, 3), from, from, [{ ...own, model: tilted }])).toBeNull();
  expect(same({ ...tilted, parentId: "group" })).toBeNull();
  expect(fitStageRecastSeat(a.model, a.model, from, from, [{ ...own, model: tilted, root: new Group() }])).toBeNull();
  expect(fitStageRecastSeat(a.model, a.model, from, from, [other, own])).toBeNull();
  const raw = recast(a, b);
  expect(fitStageRecastSeat(a.model, raw, from, to, [own])).toBeNull();
  expect([a.model, model, other.model]).toEqual(before);
  expect([from.parent, to.parent, root.parent]).toEqual([null, null, null]);
});

it("회전한 작업 의자의 방석과 양발을 유지한 채 배역을 바꾸고 모호한 좌판은 거절한다", async () => {
  const [a, b] = await Promise.all([seated("seoyun", "mobile"), seated("dahye", "desktop")]);
  const own = await placedWorkshopSeat({ ...a.seat, rotationY: -1.17 });
  const raw = recast(a, b);
  const from = a.source.root, to = b.source.root;
  const original = structuredClone(own.model);
  const next = fitStageRecastSeat(a.model, raw, from, to, [own]);
  if (!next) throw new Error("작업 의자에 앉은 배역을 교체하지 못했습니다.");
  checkContact(a, b, raw, next);
  expect(own.model).toEqual(original);
  expect(own.root.parent).toBeNull();
  const overlap = (await stool("desktop"))(a.seat);
  expect(fitStageRecastSeat(a.model, raw, from, to, [own, overlap])).toBeNull();
  expect(fitStageRecastSeat(a.model, raw, from, to, [{ ...own, model: move(own.model, 0, 0.05) }])).toBeNull();
});

it("표정이 있는 배역의 착석 위치와 실제 밑창을 보존하고 다시 연 원고에서도 일어선다", async () => {
  const [a, b, chair] = await Promise.all([seated("seoyun", "mobile"), seated("dahye", "desktop"), stool("mobile")]);
  const from = a.source.root, to = b.source.root, own = chair(a.seat);
  for (const { source, entry } of [a, b]) prepareStageFaceOffsets(source.root, "sha256:" + entry.sha256);
  const morph = { enabled: true, weight: 0.75, targets: [
    { targetKey: "mesh-0:target-1", weightOffset: 0.45 }, { targetKey: "mesh-0:target-3", weightOffset: 0.85 },
  ] };
  const actor = { ...a.model, morph };
  const raw = recast(a, b, actor);
  const next = fitStageRecastSeat(actor, raw, from, to, [own]);
  if (!next) throw new Error("표정을 유지한 채 앉을 수 없습니다.");
  checkContact(a, b, raw, next);
  expect(next.morph).toEqual(morph);
  const [saved] = reopenStageActors([next], [b.entry]);
  expect(saved.morph).toEqual(morph);
  const standing = groundBgCustomModelPose(saved, { ...saved, pose: b.place("relaxed-stand").pose }, to);
  expect(measure(standing, to).floor).toBeCloseTo(a.seat.floorY, 8);
  expect(standing.morph).toEqual(morph);
  // 같은 키를 붙인 의자나 변형 채널을 섞은 모델은 얼굴로 추측하지 않는다.
  expect(fitStageRecastSeat(actor, raw, from, to, [{ ...own, model: { ...own.model, morph } }])).toBeNull();
  expect(fitStageRecastSeat(actor, { ...raw, morph: undefined }, from, to, [own])).toBeNull();
  const mixed = { ...morph, targets: [...morph.targets, { targetKey: "shoe", weightOffset: 0.2 }] };
  expect(fitStageRecastSeat({ ...actor, morph: mixed }, { ...raw, morph: mixed }, from, to, [own])).toBeNull();
});

it.each(["desktop", "mobile"] as const)("실제 %s 의자에 맞춰 교체하고 다시 일어서거나 원래 배역으로 돌아간다", async profile => {
  const [a, b, chair] = await Promise.all([
    seated("seoyun", profile), seated("dahye", profile === "mobile" ? "desktop" : "mobile"), stool(profile),
  ]);
  const { model: actor, source: { root: from }, seat } = a;
  const to = b.source.root;
  const own = chair(seat);
  const other = { ...own, model: { ...move(own.model, 1.3), id: "partner" } };
  const raw = recast(a, b);
  const before = structuredClone([actor, raw, own.model, other.model]);
  const fit = (candidate: Model, stools = [other, own]) => fitStageRecastSeat(actor, candidate, from, to, stools);
  const next = fit(raw);
  if (!next?.pose) throw new Error("서윤의 의자에 다혜가 앉을 수 없습니다.");
  expect(next.pose).not.toEqual(raw.pose);
  checkContact(a, b, raw, next);
  const [saved] = reopenStageActors([next], [b.entry]);
  const standing = groundBgCustomModelPose(saved, { ...saved, pose: b.place("relaxed-stand").pose }, to);
  expect(measure(standing, to).floor).toBeCloseTo(seat.floorY, 8);
  expect(measureStudioBg3dPlacementAsset(to).size[1] * standing.scale[1]).toBeCloseTo(a.entry.defaultHeightMeters ?? 0, 8);
  const back = fitStageRecastSeat(saved, recast(b, a, saved), to, from, [own, other]);
  expect(back?.pose).toEqual(actor.pose);
  for (const axis of [0, 1, 2]) {
    expect(back?.position[axis]).toBeCloseTo(actor.position[axis], 8);
    expect(back?.scale[axis]).toBeCloseTo(actor.scale[axis], 8);
  }
  // 무릎 하나만 수동 편집한 자세는 양다리 자동 보정으로 오인하면 안 된다.
  const knee = b.source.joints.find(j => j.name.endsWith("RightLeg"));
  if (!knee) throw new Error("무릎 관절이 없습니다.");
  const edited = { ...next, pose: { ...next.pose, joints: next.pose.joints.map(j => j.jointKey === knee.key
    ? { ...j, rotationOffset: [0, 0, 0, 1] as const } : j) } };
  expect(restoreStageSeatPose(edited, to)).toBe(edited);
  const duplicate = { ...next, pose: { ...next.pose, joints: [...next.pose.joints, next.pose.joints[0]] } };
  expect(restoreStageSeatPose(duplicate, to)).toBe(duplicate);
  expect(fit(raw, [{ ...own, model: move(own.model, 0.044) }])).not.toBeNull();
  expect(fit(raw, [{ ...own, model: move(own.model, 0.046) }])).toBeNull();
  expect(fit(move(raw, 0, -0.021))).toBeNull();
  const raised = chair(seat, seat.floorY + 0.012, seat.center[1] - seat.floorY + 0.012);
  expect(fit(raw, [raised])).toBeNull();
  expect(fit(move(raw, 1.3))).toBeNull();
  expect(fit(raw, [other])).toBe(raw);
  expect(fit(move(raw, 1.15), [other])).toBeNull();
  expect(fit({ ...raw, pose: undefined })).toBeNull();
  expect(fitStageRecastSeat(actor, raw, from, new Group(), [own])).toBeNull();
  expect(fit(raw, [{ ...own, root: new Group() }])).toBeNull();
  expect(fit(raw, [{ ...own, model: { ...own.model, parentId: "group" } }])).toBeNull();
  expect(fit(raw, [{ ...own, model: { ...own.model, rotation: [0.01, 0, 0] } }])).toBeNull();
  expect(fit(raw, [own, { ...own, model: { ...own.model, id: "duplicate" } }])).toBeNull();
  expect([actor, raw, own.model, other.model]).toEqual(before);
  expect([from.parent, to.parent, own.root.parent]).toEqual([null, null, null]);
  expect(collectStudioBg3dThreeJoints(from)).toEqual(a.source.joints);
  expect(collectStudioBg3dThreeJoints(to)).toEqual(b.source.joints);
});

it.each([
  { target: "dahye", mirror: false },
  { target: "eunha", mirror: true },
  { target: "dahye", mirror: true },
] as const)("$target에게 편집한 팔꿈치와 손을 옮기고 같은 의자에 앉힌다 · 반전 $mirror", async ({ target, mirror }) => {
  const [a, b, chair] = await Promise.all([
    seated("seoyun", "mobile"), seated(target, "desktop"), stool("mobile"),
  ]);
  const elbow = a.source.joints.find(joint => joint.name.endsWith("LeftForeArm"));
  if (!a.model.pose || !elbow) throw new Error("왼쪽 팔꿈치 관절이 없습니다.");
  const turns = mirror ? mirrorStageBodyPose(a.source.joints, a.model.pose.joints) : a.model.pose.joints;
  const joints = turns.map(joint => {
    if (joint.jointKey !== elbow.key) return joint;
    const turn = new Quaternion(...joint.rotationOffset).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.12));
    return { ...joint, rotationOffset: turn.toArray() };
  });
  const model = groundBgCustomModelPose(a.model, { ...a.model, pose: { ...a.model.pose, joints } }, a.source.root);
  const { seat } = measure(model, a.source.root);
  if (!seat) throw new Error("반전한 자세의 접점을 찾지 못했습니다.");
  const raw = recast(a, b, model);
  const next = fitStageRecastSeat(model, raw, a.source.root, b.source.root, [chair(seat)]);
  expect(measure(raw, b.source.root).seat).not.toBeNull();
  if (!next) throw new Error("앉은 배역의 교체를 거절했습니다.");
  checkContact({ ...a, model, seat }, b, raw, next);
});

it("서 있거나 보이는 의자가 없으면 가구를 측정하지 않는다", async () => {
  const { model, source, place } = await seated("seoyun", "mobile");
  const empty = new Group();
  const chair = { model: createBgCustomModelInstance("chair", 0), root: empty, kind: "linden-stool" as const };
  const standing = place("relaxed-stand");
  expect(fitStageRecastSeat(standing, standing, source.root, source.root, [chair])).toBe(standing);
  expect(fitStageRecastSeat(model, model, empty, empty, [])).toBe(model);
  expect(fitStageRecastSeat(model, model, empty, empty, [{ ...chair, model: { ...chair.model, visible: false } }])).toBe(model);
});

it.each(WEBTOON_STAGE_CAST.map((name, index) => ({ name, index })))(
  "$name의 실제 키에서 두 체형으로 바꿔 보고 접지와 팔의 연기를 검사한다", async ({ name, index }) => {
    const profile = index % 2 ? "desktop" : "mobile";
    const a = await seated(name, profile, 0);
    const own = (await stool(profile))(a.seat);
    let count = 0;
    for (const offset of [1, 7]) {
      const target = WEBTOON_STAGE_CAST[(index + offset) % WEBTOON_STAGE_CAST.length];
      const b = await seated(target, profile === "desktop" ? "mobile" : "desktop", 1);
      const raw = recast(a, b);
      const next = fitStageRecastSeat(a.model, raw, a.source.root, b.source.root, [own]);
      const support = measure(raw, b.source.root).seat;
      if (!support) throw new Error(target + "의 교체 결과에서 착석 자세를 잃었습니다.");
      const gap = Math.abs(a.seat.center[1] - support.center[1]);
      if (gap > 0.12) expect(next).toBeNull();
      if (gap < 0.05) expect(next).not.toBeNull();
      if (!next) continue;
      count++;
      checkContact(a, b, raw, next);
    }
    expect(count).toBeGreaterThan(0);
  });

it("오후의 커피에서 맞은편 의자와 찻상을 둔 채 배역만 교체한다", async () => {
  const [a, b, partner, chair] = await Promise.all([
    seated("eunha", "desktop", 0), seated("hyeonju", "mobile", 0), seated("taeoh", "desktop", 1), stool("desktop"),
  ]);
  const cafe = planStageCafeSeating({ seats: [a.seat, partner.seat], table: true, profile: "desktop", existing: [] });
  if (!cafe.models) throw new Error("커피숍에 의자와 찻상을 놓을 수 없습니다.");
  const existing = cafe.models.map(({ entry, positionOffset }) => {
    if (!positionOffset || !entry.furnitureHeightMeters) throw new Error("가구 배치 누락");
    return { kind: entry.id === "webtoon-linden-stool" ? "linden-stool" as const : "linden-tea" as const,
      position: positionOffset, heightMeters: entry.furnitureHeightMeters };
  });
  const second = cafe.models[0].additionalPlacements?.[0];
  if (!second?.heightMeters || !Number.isFinite(second.heightMeters) || second.heightMeters <= 0) {
    throw new Error("맞은편 의자의 착석 높이가 없습니다.");
  }
  const chairs = [chair(partner.seat), chair(a.seat)];
  const before = structuredClone(chairs.map(item => item.model));
  const raw = recast(a, b);
  const next = fitStageRecastSeat(a.model, raw, a.source.root, b.source.root, chairs);
  if (!next) throw new Error("커피숍에서 배역 교체를 거절했습니다.");
  checkContact(a, b, raw, next);
  const after = measure(next, b.source.root).seat;
  if (!after) throw new Error("착석 자세를 잃었습니다.");
  expect(planStageCafeSeating({
    seats: [after, partner.seat], table: true, profile: "desktop",
    existing: [...existing, { kind: "linden-stool", position: second.position, heightMeters: second.heightMeters }],
  }).reason).toBe("already");
  expect(chairs.map(item => item.model)).toEqual(before);
});
