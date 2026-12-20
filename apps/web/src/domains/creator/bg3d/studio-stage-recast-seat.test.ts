import { Group, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { expect, it } from "vitest";

import {
  computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { fitsStageRecastSeat } from "./studio-stage-recast-seat";
import { measureStageSeatSupport } from "./studio-stage-seat-support";
import { webtoonStageModel, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";

type Model = BgCustomModelInstance;
type Profile = "desktop" | "mobile";

function cache(root: Object3D) {
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  return { root, normalizationScale, joints: collectStudioBg3dThreeJoints(root) };
}

async function seated(name: WebtoonStageActor, profile: Profile) {
  const { entry, root } = await loadStageActor(name, profile);
  const source = cache(root);
  const place = (poseId: string) => placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    source, undefined, {
      classification: "character", heightMeters: 1.7, position: [-0.61, 0.164, 0.29], rotationYRadians: 0.63, poseId,
    });
  const model = place("chair-seated");
  const copy = clone(root);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(model.pose);
  const frame = new Group().add(copy);
  frame.position.set(...model.position);
  frame.rotation.set(...model.rotation);
  frame.scale.set(...model.scale);
  const seat = measureStageSeatSupport(frame);
  if (!seat) throw new Error("착석 위치를 찾지 못했습니다.");
  return { model, source, seat, place };
}

function move(model: Model, dx: number, dy = 0): Model {
  const [x, y, z] = model.position;
  return { ...model, position: [x + dx, y + dy, z] };
}

it.each(["desktop", "mobile"] as const)("실제 %s 의자에서 배역이 바뀌어도 같은 좌판만 허용한다", async profile => {
  const entry = webtoonStageModel("linden-stool", profile);
  const [a, b, chair] = await Promise.all([
    seated("seoyun", profile), seated("dahye", profile === "mobile" ? "desktop" : "mobile"), loadStageMesh(entry.assetUrl),
  ]);
  const { model: actor, source: { root: from }, seat } = a;
  const to = b.source.root;
  const source = cache(chair.root);
  // 원점에서 벗어난 의자에 정규화 배율과 원고 배율이 각각 한 번만 적용돼야 한다.
  chair.root.position.set(0.28, -0.17, 0.21);
  const [x, y, z] = seat.center;
  const height = y - seat.floorY;
  const placeChair = (floor: number, heightMeters: number) =>
    placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0), source, undefined, {
      classification: "prop", position: [x, floor, z], heightMeters, rotationYRadians: Math.PI / 2,
    });
  const chairModel = placeChair(seat.floorY, height);
  const own = { model: chairModel, root: chair.root };
  const other = { model: { ...move(chairModel, 1.3), id: "partner" }, root: chair.root };
  // 다른 체형의 좌판과 밑창을 기준점에 맞춰 수평·수직 허용 오차를 독립적으로 검사한다.
  const ratio = height / (b.seat.center[1] - b.seat.floorY);
  const [px, py, pz] = b.model.position, [cx, cy, cz] = b.seat.center, [sx, sy, sz] = b.model.scale;
  const next: Model = {
    ...b.model, id: actor.id, scale: [sx * ratio, sy * ratio, sz * ratio],
    position: [x + (px - cx) * ratio, y + (py - cy) * ratio, z + (pz - cz) * ratio],
  };
  const before = structuredClone([actor, next, chairModel, other.model]);
  const fits = (candidate: Model) => fitsStageRecastSeat(actor, candidate, from, to, [other, own]);
  expect(fits(next)).toBe(true);
  expect(fits(move(next, 0.044, 0.019))).toBe(true);
  expect(fits(move(next, 0.046))).toBe(false);
  expect(fits(move(next, 0, -0.021))).toBe(false);
  const raised = placeChair(seat.floorY + 0.012, height + 0.012);
  expect(fitsStageRecastSeat(actor, next, from, to, [{ ...own, model: raised }])).toBe(false);
  expect(fits(move(next, 1.3))).toBe(false);
  expect(fitsStageRecastSeat(actor, next, from, to, [other])).toBe(true);
  expect(fitsStageRecastSeat(actor, move(next, 1.15), from, to, [other])).toBe(false);
  expect(fits({ ...next, pose: undefined })).toBe(false);
  expect(fitsStageRecastSeat(actor, next, from, new Group(), [own])).toBe(false);
  expect(fitsStageRecastSeat(actor, next, from, to, [{ ...own, root: new Group() }])).toBe(false);
  expect(fitsStageRecastSeat(actor, next, from, to, [{ ...own, model: { ...chairModel, parentId: "group" } }])).toBe(false);
  expect([actor, next, chairModel, other.model]).toEqual(before);
  expect([from.parent, to.parent, chair.root.parent]).toEqual([null, null, null]);
  expect(collectStudioBg3dThreeJoints(from)).toEqual(a.source.joints);
  expect(collectStudioBg3dThreeJoints(to)).toEqual(b.source.joints);
});

it("서 있거나 보이는 의자가 없으면 가구를 측정하지 않는다", async () => {
  const { model, source, place } = await seated("seoyun", "mobile");
  const empty = new Group();
  const stool = { model: createBgCustomModelInstance("chair", 0), root: empty };
  const standing = place("relaxed-stand");
  expect(fitsStageRecastSeat(standing, standing, source.root, source.root, [stool])).toBe(true);
  expect(fitsStageRecastSeat(model, model, empty, empty, [])).toBe(true);
  expect(fitsStageRecastSeat(model, model, empty, empty, [{ ...stool, model: { ...stool.model, visible: false } }])).toBe(true);
});
