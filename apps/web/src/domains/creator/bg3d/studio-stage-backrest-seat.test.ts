import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Box3, BoxGeometry, Group, Mesh, Raycaster, Vector3, type Object3D } from "three";
import { expect, it } from "vitest";

import {
  computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { loadStageActor, loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import {
  measureStageBackrestSeat, planStageBackrestSeat, stageBackrestSeatId, type StageBackrestChairId,
} from "./studio-stage-backrest-seat";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { measureStageSeatSupport } from "./studio-stage-seat-support";
import { stageSupportRooms, stageSupportYAt } from "./studio-stage-support-surface";
import type { WebtoonStageActor } from "./studio-stage-webtoon-scenes";

const original = "original-3d-chair", refined = "refined-v8-chair";
const ids = [original, refined] as const;

function normalize(root: Object3D) {
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  return { root, normalizationScale };
}

function show(root: Object3D, model: BgCustomModelInstance) {
  const group = new Group().add(root);
  group.position.set(...model.position);
  group.rotation.set(...model.rotation);
  group.scale.set(...model.scale);
  group.updateMatrixWorld(true);
  rememberStageModelFootprint(group, measureStudioBg3dModelBounds(root), root);
  return group;
}

async function seated(name: WebtoonStageActor, profile: "desktop" | "mobile") {
  const { root, entry } = await loadStageActor(name, profile);
  const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    { ...normalize(root), joints: collectStudioBg3dThreeJoints(root) }, undefined, {
      classification: "character", heightMeters: entry.defaultHeightMeters ?? undefined, poseId: "chair-seated",
      position: [-0.61, 0.16, 0.29], rotationYRadians: 0.63,
    });
  const body = show(root, model);
  createStudioBg3dThreePoseController(root).applyFromRestPose(model.pose);
  const seat = measureStageSeatSupport(root);
  if (!seat) throw new Error("인물의 착석 위치가 없습니다.");
  return { root, body, seat, model, entry };
}

async function placed(actor: Awaited<ReturnType<typeof seated>>, id: StageBackrestChairId) {
  const spec = planStageBackrestSeat(actor.body, actor.seat, id);
  if (!spec) throw new Error("의자를 놓을 수 없습니다.");
  const { entry, positionOffset, rotationYRadians, surfaceHeightMeters } = spec;
  const { root } = await loadStageMesh(entry.assetUrl);
  const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 1),
    { ...normalize(root), joints: [] }, entry.mount, {
      classification: "prop", position: positionOffset, rotationYRadians, heightMeters: surfaceHeightMeters,
    });
  const [, restored] = reopenStageActors([actor.model, model], [actor.entry, entry]);
  const group = show(root, restored);
  const chair = measureStageBackrestSeat(group, id);
  if (!chair) throw new Error("다시 연 의자에 좌판이 없습니다.");
  return { group, chair, spec };
}

const cases = [
  { name: "seoyun", fits: [original] },
  { name: "dojin", fits: ids },
  { name: "eunha", fits: ids },
  { name: "taeoh", fits: ids },
  { name: "hyeonju", fits: [original] },
  { name: "dahye", fits: [] },
] as const;

for (const profile of ["desktop", "mobile"] as const) {
  it.each(cases)("$name의 " + profile + " 착석 자세와 옷에 맞는 의자만 허용한다", async ({ name, fits }) => {
    const { body, root, seat } = await seated(name, profile);
    const matches = ids.filter(id => planStageBackrestSeat(body, seat, id));
    expect(matches).toEqual(fits);
    expect(measureStageSeatSupport(root)).toEqual(seat);
  });
}

it.each(ids)("%s 원고를 다시 열어도 실제 좌판·등받이 방향·네 발이 인물과 맞는다", async id => {
  const actor = await seated("dojin", "mobile");
  const { group, chair, spec } = await placed(actor, id);
  const bytes = readFileSync(new URL("../../../../public" + spec.entry.assetUrl, import.meta.url));
  const hash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  expect(stageBackrestSeatId(hash)).toBe(id);
  expect(stageBackrestSeatId(spec.entry.assetUrl)).toBeUndefined();
  expect(spec.entry).toMatchObject({ id, mount: "floor", rightsLicenseTier: "CC0-1.0", byteLength: bytes.length });
  const { center: [x, y, z], floorY, rotationY } = actor.seat;
  expect(chair.rotationYRadians).toBeCloseTo(rotationY, 5);
  expect(chair.heightMeters).toBeCloseTo(y - floorY, 5);
  expect(chair.totalHeightMeters).toBeCloseTo(spec.surfaceHeightMeters, 5);
  chair.base.forEach((value, i) => expect(value).toBeCloseTo(spec.positionOffset[i], 5));
  chair.position.forEach((value, i) => expect(value).toBeCloseTo([x, floorY, z][i], 5));
  const down = new Raycaster(new Vector3(x, y + 0.1, z), new Vector3(0, -1, 0));
  expect(down.intersectObject(group)[0]?.point.y).toBeCloseTo(y, 4);
  const backY = floorY + chair.totalHeightMeters * (id === original ? 0.64 : 0.865);
  const back = new Vector3(-Math.sin(rotationY), 0, -Math.cos(rotationY));
  const rear = new Raycaster(new Vector3(x, backY, z), back, 0, 0.35);
  expect(rear.intersectObject(group)[0]?.distance).toBeGreaterThan(0.17);
  expect(chair.feet).toHaveLength(4);
  for (const foot of chair.feet) {
    const up = new Raycaster(new Vector3(x + foot.x, floorY - 0.03, z + foot.z), new Vector3(0, 1, 0));
    expect(up.intersectObject(group)[0]?.point.y).toBeCloseTo(floorY, 4);
  }
  group.position.x += 1.2;
  expect(measureStageBackrestSeat(group, id)?.position[0]).toBeCloseTo(x + 1.2, 5);
  expect(measureStageBackrestSeat(group, id === original ? refined : original)).toBeNull();
  group.rotation.z += 0.01;
  expect(measureStageBackrestSeat(group, id)).toBeNull();
});

it.each(ids)("%s 뒷다리 하나만 12cm 단차에 올라가도 원고에 추가하지 않는다", async id => {
  const actor = await seated("dojin", "mobile");
  const { chair } = await placed(actor, id);
  const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === "seoul_subway_platform.glb");
  if (!asset) throw new Error("발판 정보가 없습니다.");
  const [x, y, z] = chair.position;
  const base = new Mesh(new BoxGeometry(4, 0.16, 4));
  base.position.set(x, y - 0.08, z);
  const curb = new Mesh(new BoxGeometry(0.1, 0.12, 0.1));
  curb.position.set(x + 1, y + 0.06, z);
  const root = new Group().add(base, curb), room = new Group().add(root);
  room.updateMatrixWorld(true);
  rememberStageModelFootprint(room, new Box3(new Vector3(x - 2, y - 0.16, z - 2),
    new Vector3(x + 2, y - 0.16 + asset.bounds[1], z + 2)), root);
  const rooms = () => stageSupportRooms({
    customModels: [{ id: "room", modelId: asset.id }], primitiveObjectsRef: { current: new Map([["room", room]]) },
  });
  const place = () => planStageBackrestSeat(actor.body, actor.seat, id, rooms());
  expect(place()).not.toBeNull();
  const [heel] = chair.feet;
  curb.position.set(x + heel.x, y + 0.06, z + heel.z);
  const levels = rooms();
  expect(stageSupportYAt(levels, chair.position)).toBeCloseTo(y, 5);
  expect(stageSupportYAt(levels, [x + heel.x, y, z + heel.z])).toBeCloseTo(y + 0.12, 5);
  expect(place()).toBeNull();
});

it("다혜를 키워 좌판 높이가 맞아도 실제 옷자락이 걸리면 놓지 않는다", async () => {
  const { body, root } = await seated("dahye", "desktop");
  body.scale.multiplyScalar(1.12);
  const seat = measureStageSeatSupport(root);
  if (!seat) throw new Error("크기를 바꾼 인물의 접점이 없습니다.");
  expect(seat.center[1] - seat.floorY).toBeCloseTo(0.434, 2);
  expect(planStageBackrestSeat(body, seat, original)).toBeNull();
});

it("불완전한 접점과 뒤늦게 움직인 배역, 등받이나 좌판을 뚫는 옷자락을 거른다", async () => {
  const { body, root, seat } = await seated("dojin", "mobile");
  const plan = () => planStageBackrestSeat(body, seat, original);
  expect(plan()).not.toBeNull();
  expect(planStageBackrestSeat(body, { ...seat, floorY: NaN }, original)).toBeNull();
  expect(planStageBackrestSeat(body, { ...seat, rotationY: seat.rotationY + 0.1 }, original)).toBeNull();
  body.position.z += 0.1;
  expect(plan()).toBeNull();
  body.position.z -= 0.1;
  const cloth = new Mesh(new BoxGeometry(0.04, 0.04, 0.04));
  root.add(cloth);
  const [x, y, z] = seat.center;
  for (const [lift, behind] of [[0.14, 0.26], [-0.035, 0]]) {
    cloth.position.copy(root.worldToLocal(new Vector3(
      x - Math.sin(seat.rotationY) * behind, y + lift, z - Math.cos(seat.rotationY) * behind,
    )));
    expect(plan()).toBeNull();
  }
  cloth.visible = false;
  expect(plan()).not.toBeNull();
});
