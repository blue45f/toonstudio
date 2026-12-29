import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, SkinnedMesh, Vector3, type Object3D } from "three";
import { expect, it, vi } from "vitest";

import {
  computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { planStageCastSeparation } from "./studio-stage-cast-separation";
import { resolveStageCast } from "./studio-stage-dialogue-pair";
import { stageDialogueSeating } from "./studio-stage-dialogue-seating";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as document } from "./studio-bg3d-scene-document";
import { planStudioBg3dSelectionNudge } from "./studio-bg3d-selection-nudge";
import { loadStageActor, loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import {
  measureStageBackrestSeat, planStageBackrestSeat, stageBackrestSeatId, type StageBackrestChairId,
} from "./studio-stage-backrest-seat";
import { stageFloorMovingIds, stageSeatOrigin, stageSeatedCompanion, stageSeatedTurnPosition } from "./studio-stage-floor-contact";
import { readStageFloorContext, resolveStageFloorShift } from "./studio-stage-floor-frame";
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
  const [person, restored] = reopenStageActors([actor.model, model], [actor.entry, entry]);
  const group = show(root, restored);
  const chair = measureStageBackrestSeat(group, id);
  if (!chair) throw new Error("다시 연 의자에 좌판이 없습니다.");
  const host = {
    customModels: [person, restored], selectedIds: new Set([person.id]),
    genericModelClassifications: new Map([[person.modelId, "character"], [restored.modelId, "prop"]]),
    primitiveObjectsRef: { current: new Map([[person.id, actor.body], [restored.id, group]]) },
    attachmentByStorageModelIdRef: { current: new Map([
      [person.modelId, { hash: "sha256:" + actor.entry.sha256 }], [restored.modelId, { hash: "sha256:" + entry.sha256 }],
    ]) },
  };
  return { group, chair, spec, host, person, restored };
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

const shift = { kind: "plan", right: { x: 1, z: 0 }, toward: { x: 0, z: 1 }, across: 6, depth: 0 } as const;

it.each(ids)("%s 복원 후 인물만 선택해도 의자와 함께 이동하고 몸만 돌리거나 잠긴 의자를 끌지 않는다", async id => {
  const actor = await seated("dojin", "mobile");
  const { host, person, restored, group } = await placed(actor, id);
  const { selectedIds, customModels, primitiveObjectsRef } = host;
  const current = readStageFloorContext(createHost(host));
  if (!current || current === "manual") throw new Error("복원한 인물의 위치를 읽지 못했습니다.");
  const movement = resolveStageFloorShift(current, shift);
  if (!movement || typeof movement === "string") throw new Error("인물과 의자의 이동 실패");
  expect(movement.seatId).toBe(restored.id);
  const live = { document, primitives: [], customModels };
  expect(planStudioBg3dSelectionNudge(live, selectedIds, "turn", 1, primitiveObjectsRef.current, host)).toBeNull();
  expect(stageSeatedTurnPosition(actor.body, person.position, -Math.PI / 12, { host })).toBeNull();
  const locked = [person, { ...restored, locked: true }];
  expect(stageFloorMovingIds(host, locked, selectedIds, movement, 1).size).toBe(0);
  const targets = stageFloorMovingIds(host, customModels, selectedIds, movement, 1);
  expect(targets).toEqual(new Set([person.id, restored.id]));
  expect(selectedIds).toEqual(new Set([person.id]));
  const next = planStudioBg3dSelectionNudge(live, targets, movement, 1, primitiveObjectsRef.current, host);
  if (!next) throw new Error("이동할 모델 누락");
  for (const [i, model] of next.customModels.entries()) {
    expect(model.position[0]).toBeCloseTo(customModels[i].position[0] + 0.6, 6);
    expect(model.rotation).toEqual(customModels[i].rotation);
    expect(model.pose).toBe(customModels[i].pose);
    primitiveObjectsRef.current.get(model.id)?.position.set(...model.position);
  }
  expect(stageSeatedCompanion(host, actor.body, next.customModels)).toMatchObject({ id: restored.id, fixture: { kind: id } });
  group.position.x += 0.1;
  expect(stageSeatedCompanion(host, actor.body, next.customModels)).toBe("blocked");
});

it("대화 배역의 간격을 벌릴 때 등받이 의자와 몸을 일반 가구 안으로 옮기지 않는다", async () => {
  const actor = await seated("dojin", "mobile");
  const { host, person, restored, chair } = await placed(actor, original);
  const guest = { ...person, id: "guest", position: [actor.seat.center[0] + 0.3, person.position[1], actor.seat.center[2]] as [number, number, number] };
  const guestBody = new Group();
  guestBody.position.fromArray(guest.position);
  guestBody.rotation.set(...guest.rotation);
  guestBody.scale.fromArray(guest.scale);
  host.primitiveObjectsRef.current.set(guest.id, guestBody);
  const models = [...host.customModels, guest];
  const commit = vi.fn(() => true);
  const stage = { ...host, open: true, customModels: models, commitStageFormation: commit } satisfies StudioUnifiedStageHostLike;
  const [lead, other] = resolveStageCast(stage).pair;
  if (!lead || !other) throw new Error("대화 배역 누락");
  const selection = [lead.key, other.key] as const;
  const open = planStageCastSeparation(stage, selection, models);
  const target = open.patches?.find(patch => patch.nodeId === restored.id);
  if (!target) throw new Error("등받이 의자의 평행이동 누락");
  const dx = target.position[0] - restored.position[0], dz = target.position[2] - restored.position[2];
  const length = Math.hypot(dx, dz);
  expect(length).toBeGreaterThan(0.1);
  const entry = findStageCatalogProp("original-3d-neom-bench-prop");
  if (!entry) throw new Error("일반 가구 정보 누락");
  const margin = chair.radius + 0.04;
  const obstacle = {
    ...createBgCustomModelInstance("obstacle-source", 3), id: "obstacle",
    rotation: [0, 0, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number],
    position: [chair.base[0] + dx + dx / length * margin, chair.base[1] + 0.4,
      chair.base[2] + dz + dz / length * margin] as [number, number, number],
  };
  const obstacleBody = new Group().add(new Mesh(new BoxGeometry(0.14, 0.8, 0.14)));
  obstacleBody.position.fromArray(obstacle.position);
  obstacleBody.rotation.set(...obstacle.rotation);
  obstacleBody.scale.fromArray(obstacle.scale);
  host.primitiveObjectsRef.current.set(obstacle.id, obstacleBody);
  host.attachmentByStorageModelIdRef.current.set(obstacle.modelId, { hash: "sha256:" + entry.sha256 });
  host.genericModelClassifications.set(obstacle.modelId, "prop");
  const blockedModels = [...models, obstacle];
  const before = JSON.stringify(blockedModels);
  expect(planStageCastSeparation({ ...stage, customModels: blockedModels }, selection, blockedModels)).toEqual({ reason: "unavailable" });
  expect(JSON.stringify(blockedModels)).toBe(before);
  expect(commit).not.toHaveBeenCalled();
  expect(host.selectedIds).toEqual(new Set([person.id]));
  const far = { ...obstacle, position: [obstacle.position[0] + 5, obstacle.position[1], obstacle.position[2]] as [number, number, number] };
  obstacleBody.position.fromArray(far.position);
  const clearModels = [...models, far];
  expect(planStageCastSeparation({ ...stage, customModels: clearModels }, selection, clearModels)).toEqual(open);
  obstacleBody.position.fromArray(obstacle.position);
  obstacleBody.visible = false;
  expect(planStageCastSeparation({ ...stage, customModels: blockedModels }, selection, blockedModels)).toEqual(open);
});

it("등받이 의자에 앉은 두 배역이 함께 평행이동할 때 상대가 비운 의자 자리는 통과하고 최종 겹침·고정 의자는 차단한다", async () => {
  const actorA = await seated("dojin", "mobile");
  const actorB = await seated("dojin", "mobile");
  const placedA = await placed(actorA, original);
  const placedB = await placed(actorB, original);
  const gap = 0.6;
  const personB = {
    ...placedB.person, id: "person-b",
    position: [placedB.person.position[0] + gap, placedB.person.position[1], placedB.person.position[2]] as [number, number, number],
  };
  const chairB = {
    ...placedB.restored, id: "chair-b",
    position: [placedB.restored.position[0] + gap, placedB.restored.position[1], placedB.restored.position[2]] as [number, number, number],
  };
  actorB.body.position.set(...personB.position);
  actorB.body.updateMatrixWorld(true);
  placedB.group.position.set(...chairB.position);
  placedB.group.updateMatrixWorld(true);
  const models = [...placedA.host.customModels, personB, chairB];
  const primitiveObjectsRef = {
    current: new Map([
      ...placedA.host.primitiveObjectsRef.current,
      [personB.id, actorB.body],
      [chairB.id, placedB.group],
    ]),
  };
  const genericModelClassifications = new Map([
    ...placedA.host.genericModelClassifications,
    [personB.modelId, "character"],
    [chairB.modelId, "prop"],
  ]);
  const attachmentByStorageModelIdRef = {
    current: new Map([
      ...placedA.host.attachmentByStorageModelIdRef.current,
      ...placedB.host.attachmentByStorageModelIdRef.current,
    ]),
  };
  const stage = createHost({
    customModels: models,
    selectedIds: new Set([placedA.person.id, personB.id]),
    genericModelClassifications,
    primitiveObjectsRef,
    attachmentByStorageModelIdRef,
  });
  const seating = stageDialogueSeating(stage, resolveStageCast(stage), models);
  const seatB = measureStageBackrestSeat(placedB.group, original);
  if (!seatB) throw new Error("두 번째 의자 좌판 누락");

  // chairA가 chairB가 비운 자리(+0.6m)로 함께 이동하면 허용된다.
  const slide = seating.place([
    { sourceType: "customModel", nodeId: placedA.person.id, position: [actorA.seat.center[0] + gap, placedA.person.position[1], actorA.seat.center[2]], rotationY: actorA.seat.rotationY },
    { sourceType: "customModel", nodeId: personB.id, position: [seatB.position[0] + gap, personB.position[1], seatB.position[2]], rotationY: seatB.rotationYRadians },
  ], []);
  expect(slide).not.toBeNull();
  expect(slide?.map(patch => patch.nodeId)).toEqual([placedA.person.id, personB.id, placedA.restored.id, chairB.id]);

  // chairB가 움직이지 않은 채 chairA가 최종적으로 겹치면 차단된다.
  const collide = seating.place([
    { sourceType: "customModel", nodeId: placedA.person.id, position: [actorA.seat.center[0] + gap, placedA.person.position[1], actorA.seat.center[2]], rotationY: actorA.seat.rotationY },
    { sourceType: "customModel", nodeId: personB.id, position: [seatB.position[0], personB.position[1], seatB.position[2]], rotationY: seatB.rotationYRadians },
  ], []);
  expect(collide).toBeNull();

  // 두 배역이 함께 움직이더라도 동행하지 않는 고정 등받이 의자가 목적지에 있으면 차단된다.
  const chairC = {
    ...placedB.restored, id: "chair-c",
    position: [placedA.restored.position[0] + gap * 2, placedA.restored.position[1], placedA.restored.position[2]] as [number, number, number],
  };
  const groupC = placedB.group.clone();
  groupC.position.set(...chairC.position);
  groupC.updateMatrixWorld(true);
  const modelsWithFixed = [...models, chairC];
  const stageWithFixed = createHost({
    ...stage,
    customModels: modelsWithFixed,
    primitiveObjectsRef: { current: new Map([...primitiveObjectsRef.current, [chairC.id, groupC]]) },
  });
  const blockedByFixed = stageDialogueSeating(stageWithFixed, resolveStageCast(stageWithFixed), modelsWithFixed).place([
    { sourceType: "customModel", nodeId: placedA.person.id, position: [actorA.seat.center[0] + gap, placedA.person.position[1], actorA.seat.center[2]], rotationY: actorA.seat.rotationY },
    { sourceType: "customModel", nodeId: personB.id, position: [seatB.position[0] + gap, personB.position[1], seatB.position[2]], rotationY: seatB.rotationYRadians },
  ], []);
  expect(blockedByFixed).toBeNull();
});

it("의자의 접점이 같아도 등받이 방향이 다르거나 옷이 등판에 걸리면 동행하지 않는다", async () => {
  const actor = await seated("dojin", "mobile");
  const { host, group, restored, person, chair } = await placed(actor, original);
  const angle = Math.PI / 6;
  const position = stageSeatOrigin(restored.position, chair.position, angle);
  group.position.set(...position);
  group.rotation.y += angle;
  const rotated = { ...restored, position, rotation: [0, group.rotation.y, 0] as const };
  expect(stageSeatedCompanion(host, actor.body, [person, rotated])).toBe("blocked");
  group.position.set(...restored.position);
  group.rotation.set(...restored.rotation);
  const cloth = new Mesh(new BoxGeometry(0.04, 0.04, 0.04), new MeshBasicMaterial());
  const { center: [x, y, z], rotationY } = actor.seat;
  cloth.position.copy(actor.root.worldToLocal(new Vector3(x - Math.sin(rotationY) * 0.26, y + 0.14, z - Math.cos(rotationY) * 0.26)));
  actor.root.add(cloth);
  expect(stageSeatedCompanion(host, actor.body)).toBe("blocked");
  cloth.material.visible = false;
  expect(stageSeatedCompanion(host, actor.body)).toMatchObject({ id: restored.id });
  cloth.material.visible = true;
  expect(stageSeatedCompanion(host, actor.body)).toBe("blocked");
  cloth.visible = false;
  expect(stageSeatedCompanion(host, actor.body)).toMatchObject({ id: restored.id });
});

it.each(ids)("%s 뒷다리 하나만 12cm 단차에 올라가도 첫 배치와 동행 이동을 막는다", async id => {
  const actor = await seated("dojin", "mobile");
  const { chair, restored, host } = await placed(actor, id);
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
  const models = [...host.customModels, { id: "room", modelId: asset.id }];
  host.primitiveObjectsRef.current.set("room", room);
  const move = () => stageFloorMovingIds(host, models, host.selectedIds, { ...shift, seatId: restored.id }, 1);
  expect(move()).toEqual(new Set([...host.selectedIds, restored.id]));
  room.position.z += 0.1;
  expect(move().size).toBe(0);
  room.position.z = 0;
  curb.position.set(x + heel.x + 0.6, y + 0.06, z + heel.z);
  expect(move().size).toBe(0);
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
  const cloth = new Mesh(new BoxGeometry(0.04, 0.04, 0.04), new MeshBasicMaterial());
  root.add(cloth);
  const [x, y, z] = seat.center;
  for (const [lift, behind] of [[0.14, 0.26], [-0.035, 0]]) {
    cloth.position.copy(root.worldToLocal(new Vector3(
      x - Math.sin(seat.rotationY) * behind, y + lift, z - Math.cos(seat.rotationY) * behind,
    )));
    expect(plan()).toBeNull();
  }
  cloth.material.visible = false;
  expect(plan()).not.toBeNull();
  cloth.material.visible = true;
  expect(plan()).toBeNull();
  cloth.geometry.setDrawRange(0, 0);
  expect(plan()).not.toBeNull();
  cloth.geometry.setDrawRange(0, Infinity);
  expect(plan()).toBeNull();
  cloth.visible = false;
  expect(plan()).not.toBeNull();
  cloth.visible = true;
  registerStudioBg3dCaptureExcludedObject(cloth);
  expect(plan()).not.toBeNull();
  const incomplete = new SkinnedMesh(new BoxGeometry(0.04, 0.04, 0.04));
  root.add(incomplete);
  expect(plan()).toBeNull();
  incomplete.visible = false;
  expect(plan()).not.toBeNull();
});
