import { Box3, BoxGeometry, Group, Mesh, OrthographicCamera, PerspectiveCamera, Scene, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { WORKSHOP_STOOL } from "../contracts/studio-bg3d-attributed-props";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import {
  commitSeatedFloorShift, readStageFloorContext, resolveStageFloorShift, sameStageFloorContext, stageFloorArrow,
} from "./studio-stage-floor-frame";
import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as document } from "./studio-bg3d-scene-document";
import { planStudioBg3dSelectionNudge } from "./studio-bg3d-selection-nudge";
import { createStudioBg3dThreeStaticInstanceBatch } from "./studio-bg3d-three-instancing";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { resolveStageCameraSubjects, resolveStageCast } from "./studio-stage-dialogue-pair";
import { arrangeStageDialogueOnHost, turnStageDialoguePairOnHost } from "./studio-stage-actor-spawner";
import { planStageCastSeparation } from "./studio-stage-cast-separation";
import { readStagePlanObjects } from "./studio-stage-overhead-objects";
import { applyUnifiedSceneLayoutAction } from "./studio-unified-scene-graph-controller";
import { planStageFormationModels, type StageFormation } from "./studio-stage-formation";
import { readStageCafeFurniture, seatedShift, stageFloorMovingIds, stageFootHeight, stageSeatedCompanion } from "./studio-stage-floor-contact";
import { stageFloorStep, type StagePlanShift } from "./studio-stage-floor-axis";
import { resolveStageFloorSurfaceTarget } from "./studio-stage-floor-surface";
import { resolveStageFloorTarget } from "./studio-stage-floor-target";
import { registerStudioStageFramingBatch } from "./studio-stage-instanced-framing";
import { readStageVerticalExtent, rememberStageModelFootprint } from "./studio-stage-model-contact";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { planStageCafeSeating } from "./studio-stage-cafe-seating";
import { placedWorkshopSeat } from "./studio-stage-seat.test-fixture";
import { stageSupportRooms } from "./studio-stage-support-surface";
import { measureStageSeatSupport } from "./studio-stage-seat-support";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

async function pose(poseId: string, rotationYRadians = 0) {
  const { root, entry } = await loadStageActor("seoyun", "desktop");
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    { root, normalizationScale, joints: collectStudioBg3dThreeJoints(root) }, undefined, {
      classification: "character", heightMeters: entry.defaultHeightMeters ?? undefined,
      poseId, position: [0, 0.16, 0], rotationYRadians,
    });
  const group = new Group().add(root);
  group.position.set(...model.position);
  group.scale.set(...model.scale);
  group.rotation.set(...model.rotation);
  group.updateMatrixWorld(true);
  // 화면에서도 먼저 기본 외곽을 기록한 뒤 원고에 저장한 관절을 입힌다.
  rememberStageModelFootprint(group, measureStudioBg3dModelBounds(root), root);
  createStudioBg3dThreePoseController(root).applyFromRestPose(model.pose);
  group.updateMatrixWorld(true);
  const host = {
    customModels: [model], genericModelClassifications: new Map([[model.modelId, "character"]]),
    primitiveObjectsRef: { current: new Map([[model.id, group]]) },
  };
  const [actor] = resolveStageCameraSubjects(host).actors;
  if (!actor) throw new Error("인물 배치 실패");
  return { root, model, group, host, actor };
}

async function seatedFixture() {
  const { group, root, host, model } = await pose("chair-seated");
  const seat = measureStageSeatSupport(root);
  if (!seat) throw new Error("좌판 높이 누락");
  const entry = webtoonStageModel("linden-stool", "desktop");
  const stool = createBgCustomModelInstance(entry.id, 1);
  const [x, y, z] = seat.center;
  const height = y - seat.floorY;
  const leg = new Group().add(new Mesh(new BoxGeometry(0.3, height, 0.3)));
  leg.position.set(x, y - height / 2, z);
  leg.updateMatrixWorld(true);
  host.primitiveObjectsRef.current.set(stool.id, leg);
  const h = { ...host, customModels: [model, stool],
    modelLibrary: [{ id: entry.id, name: entry.labelKo, canUse: true, thumbnail: null, contentHash: "sha256:" + entry.sha256 }],
  };
  return { group, root, h, height, leg, model, seat, stool, x, z };
}

async function workshopFixture(yaw: number, actorYaw = 0) {
  const { host, group, model, root } = await pose("chair-seated", actorYaw);
  const support = measureStageSeatSupport(root);
  if (!support) throw new Error("좌판 높이 누락");
  const seat = { ...support, rotationY: yaw };
  const { entry, group: leg, model: stool } = await placedWorkshopSeat(seat);
  host.primitiveObjectsRef.current.set(stool.id, leg);
  const h = { ...host, customModels: [model, stool],
    modelLibrary: [{ id: entry.id, name: entry.labelKo, canUse: true, thumbnail: null, contentHash: WORKSHOP_STOOL.sha256 }],
  };
  return { h, group, root, model, seat, stool, leg, x: seat.center[0], z: seat.center[2], height: seat.center[1] - seat.floorY };
}

function context(h: ReturnType<typeof createHost>) {
  const current = readStageFloorContext(h);
  if (!current || current === "manual") throw new Error("선택한 인물의 발점을 찾지 못했습니다.");
  return current;
}

function steppedRoom() {
  const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === "seoul_subway_platform.glb");
  if (!asset) throw new Error("장소 정보가 없습니다.");
  const base = new Mesh(new BoxGeometry(4, 0.16, 4));
  base.position.y = 0.08;
  const curb = new Mesh(new BoxGeometry(1.6, 0.12, 4));
  curb.position.set(-1.2, 0.22, 0);
  const root = new Group().add(base, curb);
  const group = new Group().add(root);
  group.updateMatrixWorld(true);
  rememberStageModelFootprint(group, new Box3(new Vector3(-2, 0, -2), new Vector3(2, asset.bounds[1], 2)), root);
  return { group, curb, model: { id: "room", modelId: asset.id } };
}

const left: StagePlanShift = { kind: "plan", right: { x: 1, z: 0 }, toward: { x: 0, z: 1 }, across: -1, depth: 0 };
const shift: StagePlanShift = { kind: "plan", right: { x: 1, z: 0 }, toward: { x: 0, z: 1 }, across: 5, depth: -3, rise: 0.12 };

describe("현재 발 높이와 의자 접촉을 유지하는 화면 이동", () => {
  it.each(["chair-seated", "dramatic-point", "relaxed-stand"])("%s 자세로 16cm 높은 바닥에 서서 1m 옆을 찍으면 깊이가 유지된다", async id => {
    const { group, host, actor } = await pose(id);
    const y = stageFootHeight(host, actor, group);
    expect(y).toBeCloseTo(0.16, 4);
    if (id === "chair-seated") expect(readStageVerticalExtent(group)?.base.y).toBeLessThan(-0.1);
    const camera = new PerspectiveCamera(54, 16 / 9, 0.1, 100);
    camera.position.set(0, 1.5, 6);
    camera.lookAt(0, 0.5, 0);
    camera.updateMatrixWorld(true);
    const target = new Vector3(1, 0.16, 0).project(camera);
    expect(resolveStageFloorTarget(camera, [0, y, 0], (1 + target.x) / 2, (1 - target.y) / 2)?.shift)
      .toMatchObject({ across: 10, depth: 0 });
  });

  it("점프한 채 바닥에서 다음 발판을 고르면 점프 높이를 유지하고 단차만 더한다", async () => {
    const { host, actor, model, group } = await pose("relaxed-stand");
    if (!model.pose) throw new Error("기본 포즈가 없습니다.");
    const height = 0.18;
    model.pose = { ...model.pose, soleLift: height / model.scale[1] };
    model.position[1] += height;
    group.position.fromArray(model.position);
    group.updateMatrixWorld(true);
    const room = steppedRoom();
    host.primitiveObjectsRef.current.set(room.model.id, room.group);
    const start = context(createHost({ ...host, customModels: [model, room.model], selectedIds: new Set([model.id]) }));
    expect(stageFootHeight(host, actor, group)).toBeCloseTo(0.16, 4);
    expect(start.origin[1]).toBeCloseTo(0.16, 4);
    const move = resolveStageFloorShift(start, { ...left, across: -10 });
    if (!move || typeof move === "string") throw new Error("계단 위로 옮기지 못했습니다.");
    expect(move.rise).toBeCloseTo(0.12, 5);
    expect(model.pose.soleLift).toBe(height / model.scale[1]);
  });

  it("발을 벌렸을 때 중심만 단차를 넘는 위치는 평면도와 촬영 화면에서 모두 거른다", async () => {
    const { host, model } = await pose("dramatic-point");
    const room = steppedRoom();
    room.curb.position.x = -1.26;
    host.primitiveObjectsRef.current.set(room.model.id, room.group);
    const start = context(createHost({ ...host, customModels: [model, room.model], selectedIds: new Set([model.id]) }));
    const camera = new OrthographicCamera(-2, 2, 2, -2, 0.01, 10);
    camera.position.set(0, 5, 0);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const point = (dx: number) => {
      const [x, y, z] = start.origin;
      const hit = new Vector3(x + dx, y, z).project(camera);
      return resolveStageFloorSurfaceTarget(camera, start.origin, (1 + hit.x) / 2, (1 - hit.y) / 2, start.ground, start.soles);
    };
    // 단차 경계는 -46cm다. -60cm에서는 왼발이 아래에 남고 -70cm에서 양발이 올라선다.
    expect(resolveStageFloorShift(start, { ...left, across: -6 })).toBeNull();
    expect(point(-0.6)).toBeNull();
    const valid = resolveStageFloorShift(start, { ...left, across: -7 });
    if (!valid || typeof valid === "string") throw new Error("양발을 올릴 수 있는 단차 이동 실패");
    expect(valid.rise).toBeCloseTo(0.12, 5);
    expect(point(-0.7)?.rise).toBeCloseTo(0.12, 5);
    expect(resolveStageFloorShift(start, left)).toEqual(left);
  });

  it("원고 인물의 양발 중심이 같아도 지지하는 발이 바뀌면 다시 확인하고, 든 발은 제외한다", () => {
    const { characters: [lead] } = createStudioShared3dSceneSession([{
      elementId: "hero", scene: createStudioVrmSceneDocument(), label: "서윤",
      stageTransform: { position: [0, 0.16, 0], rotationY: 0 },
    }]);
    if (!lead) throw new Error("원고 인물 누락");
    const room = steppedRoom();
    room.curb.position.x = -1.26;
    const a = new Group(), b = new Group();
    a.position.set(0.2, 0.12, 0);
    b.position.set(-0.2, 0.12, 0);
    const root = new Group().add(a, b);
    root.position.set(...lead.stageTransform.position);
    root.userData.studioShared3dCharacterElementId = lead.elementId;
    rememberStagePortraitRig(root, { getRawBoneNode: name => name === "leftFoot" ? a : name === "rightFoot" ? b : null });
    const camera = new PerspectiveCamera();
    new Scene().add(camera, root);
    const remove = registerStudioSixPassActor(root, lead);
    try {
      const actor = createHost({
        customModels: [room.model], primitiveObjectsRef: { current: new Map([[room.model.id, room.group]]) },
        captureRef: { current: { camera } }, sharedCharacters: [lead],
        sharedCharacterCaptureElementIds: [lead.elementId], sharedCharacterStatuses: { [lead.runtimeKey]: "ready" },
        effectiveSelectedSharedCharacter: lead, effectiveSelectedSharedCharacterElementId: lead.elementId,
      });
      const move = { ...left, across: -6 };
      const both = context(actor);
      expect(resolveStageFloorShift(both, move)).toBeNull();
      a.position.y += 0.18;
      const lifted = context(actor);
      expect(lifted.origin).toEqual(both.origin);
      expect(sameStageFloorContext(both, lifted)).toBe(false);
      const valid = resolveStageFloorShift(lifted, move);
      if (!valid || typeof valid === "string") throw new Error("한 발로 디딜 수 있는 위치로 이동 실패");
      expect(valid.rise).toBeCloseTo(0.12, 5);
    } finally {
      remove?.();
    }
  });

  it("비스듬히 놓은 작업 의자의 실제 방석과 세 다리에 접점을 맞추고 의자만 돌려도 중심을 보존한다", async () => {
    const { h, group, model, seat, stool, leg } = await workshopFixture(0.72);
    const [x, y, z] = seat.center;
    const contact = stageSeatedCompanion(h, group);
    if (!contact || contact === "blocked") throw new Error("작업 의자 접점 누락");
    expect(contact.id).toBe(stool.id);
    expect(contact.fixture.kind).toBe("caster-wheel-bench");
    expect(contact.fixture.feet).toHaveLength(3);
    const points = [new Vector3(x, y, z), ...contact.fixture.feet!.map(foot =>
      new Vector3(x + foot.x, seat.floorY, z + foot.z))];
    const distance = points.map(() => Infinity);
    leg.traverse(node => {
      if (!(node instanceof Mesh)) return;
      const positions = node.geometry.getAttribute("position");
      const vertex = new Vector3();
      for (let i = 0; i < positions.count; i++) {
        vertex.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld);
        points.forEach((point, index) => { distance[index] = Math.min(distance[index], vertex.distanceTo(point)); });
      }
    });
    expect(Math.max(...distance)).toBeLessThan(0.0001);
    let live = { document, customModels: h.customModels, primitives: [] };
    for (const [target, body] of [[stool, leg], [model, group]] as const) {
      for (let i = 0; i < 24; i++) {
        const next = planStudioBg3dSelectionNudge(live, new Set([target.id]), "turn", 1, h.primitiveObjectsRef.current, h);
        const turned = next?.customModels.find(item => item.id === target.id);
        if (!next || !turned) throw new Error("작업 의자 또는 인물 회전 실패");
        live = { ...live, customModels: next.customModels };
        body.position.set(...turned.position);
        body.rotation.set(...turned.rotation);
        const match = stageSeatedCompanion(h, group, live.customModels);
        if (!match || match === "blocked") throw new Error("작업 의자 이탈");
        expect(match.fixture.position[0]).toBeCloseTo(x, 6);
        expect(match.fixture.position[2]).toBeCloseTo(z, 6);
        expect(match.seat.center[0]).toBeCloseTo(x, 5);
        expect(match.seat.center[2]).toBeCloseTo(z, 5);
      }
    }
    expect(stageSeatedCompanion(h, group, [model, { ...stool, locked: true }])).toBe("blocked");
    leg.rotation.x = 0.2;
    expect(stageSeatedCompanion(h, group, [model, { ...stool, rotation: [0.2, leg.rotation.y, 0] }])).toBe("blocked");
  });

  it("의자 가운데와 발이 평평해도 뒷다리만 단차에 걸치면 첫 배치와 동반 이동을 막는다", async () => {
    // 인물과 의자를 모두 오른쪽으로 돌려 단차 쪽으로 의자 뒷다리만 나오게 한다.
    const { h, model, seat, stool } = await workshopFixture(Math.PI / 2, Math.PI / 2);
    const room = steppedRoom();
    h.primitiveObjectsRef.current.set(room.model.id, room.group);
    const host = createHost({ ...h, customModels: [...h.customModels, room.model], selectedIds: new Set([model.id]) });
    const place = () => planStageCafeSeating({
      seats: [seat], existing: [], profile: "mobile", table: false, stool: "caster-wheel-bench", rooms: stageSupportRooms(host),
    });
    const feet = readStageCafeFurniture(h)?.[0].feet;
    if (!feet) throw new Error("의자 다리 위치 누락");
    room.curb.position.x = seat.center[0] + 0.8 + Math.max(...feet.map(foot => foot.x)) + 0.01;
    expect(place().models).toHaveLength(1);
    expect(planStudioBg3dSelectionNudge({ document, primitives: [], customModels: h.customModels },
      new Set([stool.id]), "turn", 1, h.primitiveObjectsRef.current, host)).toBeNull();
    room.curb.position.x = seat.center[0] - 0.8 - 0.13;
    expect(place().reason).toBe("floor");
    room.curb.position.x -= 0.1;
    expect(place().models).toHaveLength(1);
    const start = context(host);
    expect(start.soles.length).toBeGreaterThan(0);
    expect(resolveStageFloorShift({ ...start, companion: null }, left)).toEqual(left);
    expect(resolveStageFloorShift(start, left)).toBe("seat");
    const move = resolveStageFloorShift(start, { ...left, across: -10 });
    if (!move || typeof move === "string") throw new Error("세 다리를 함께 단상에 올리지 못했습니다.");
    expect(move.seatId).toBe(stool.id);
    expect(move.rise).toBeCloseTo(0.12, 5);
    expect(stageFloorMovingIds(host, h.customModels, new Set([model.id]), move, 1)).toEqual(new Set([model.id, stool.id]));
  });

  it("앉은 인물을 15도씩 한 바퀴 돌려도 좌판 중심과 의자를 놓치지 않는다", async () => {
    const { group, h, model, stool, seat } = await seatedFixture();
    const ids = new Set([model.id]);
    let live = { document, primitives: [], customModels: h.customModels };
    for (let i = 1; i <= 24; i++) {
      const result = planStudioBg3dSelectionNudge(live, ids, "turn", 1, h.primitiveObjectsRef.current);
      if (!result) throw new Error("앉은 인물의 회전 실패");
      const [actor, chair] = result.customModels;
      expect(chair).toBe(stool);
      expect(Math.sin(actor.rotation[1])).toBeCloseTo(Math.sin(model.rotation[1] + i * Math.PI / 12), 6);
      group.rotation.set(...actor.rotation);
      group.position.set(...actor.position);
      live = { ...live, customModels: result.customModels };
      const match = stageSeatedCompanion(h, group, live.customModels);
      if (!match || match === "blocked") throw new Error(i * 15 + "도에서 의자 이탈");
      expect(match.id).toBe(stool.id);
      match.seat.center.forEach((value, index) => expect(value).toBeCloseTo(seat.center[index], 5));
    }
    live.customModels[0].position.forEach((value, index) => expect(value).toBeCloseTo(model.position[index], 5));
  });

  it("앉은 인물과 의자 한 개만 같은 명령으로 단차를 건너고, 다른 의자와 잠금은 보호한다", async () => {
    const { group, h, height, leg, model, seat, stool, x, z } = await seatedFixture();
    const attached = stageSeatedCompanion(h, group);
    if (!attached || attached === "blocked") throw new Error("같이 옮길 의자가 없습니다.");
    const command = seatedShift(attached, shift);
    if (!command) throw new Error("의자 이동 불가");
    expect(command.seatId).toBe(stool.id);
    const ids = new Set([model.id]);
    const targets = stageFloorMovingIds(h, h.customModels, ids, command, 1);
    expect(targets).toEqual(new Set([model.id, stool.id]));
    expect(ids.size).toBe(1);
    const next = planStudioBg3dSelectionNudge({ document, primitives: [], customModels: h.customModels }, targets, command, 1);
    if (!next) throw new Error("위치 변경 실패");
    expect(next.customModels).toHaveLength(2);
    for (const [index, moved] of next.customModels.entries()) {
      const original = h.customModels[index];
      for (const [axis, amount] of [0.5, 0.12, -0.3].entries()) {
        expect(moved.position[axis] - original.position[axis]).toBeCloseTo(amount, 5);
      }
      expect(moved.rotation).toEqual(original.rotation);
      expect(moved.pose).toBe(original.pose);
    }
    expect(seatedShift({ ...attached, others: [{
      kind: "linden-stool", position: [x + 0.5, seat.floorY + 0.12, z - 0.3], heightMeters: height, id: "other", fixed: false,
    }] }, shift)).toBeNull();
    expect(stageFloorMovingIds(h, [model, { ...stool, locked: true }], ids, command, 1).size).toBe(0);
    expect(stageFloorMovingIds(h, h.customModels, ids, { ...command, seatId: "other" }, 1).size).toBe(0);
    leg.position.x += 1;
    leg.updateMatrixWorld(true);
    expect(stageFloorMovingIds(h, h.customModels, ids, command, 1).size).toBe(0);
  });

  it("카메라 없이 왼쪽 한 칸과 같은 방향으로 끌 때 의자가 동행하고 단차에서는 함께 올라간다", async () => {
    const { h, leg, model, stool } = await seatedFixture();
    const room = steppedRoom();
    h.primitiveObjectsRef.current.set(room.model.id, room.group);
    const host = createHost({ ...h, customModels: [...h.customModels, room.model], selectedIds: new Set([model.id]) });
    const start = context(host);
    expect(start.ground?.level).toBeCloseTo(0.16, 5);
    expect(sameStageFloorContext(start, readStageFloorContext(host, start.scope))).toBe(true);
    expect(resolveStageFloorShift(start, left)).toEqual({ ...left, seatId: stool.id });
    const side = { ...document.camera, position: [4, 1, 0] as const, target: [0, 1, 0] as const };
    const button = stageFloorArrow({ ...host, sceneBaseDocument: { ...document, camera: side } }, start, true, -1);
    if (!button || typeof button === "string") throw new Error("카메라 방향의 한 칸 이동 실패");
    expect(button.seatId).toBe(stool.id);
    expect(stageFloorStep(button, 1)?.x).toBeCloseTo(-0.1, 6);
    expect(stageFloorStep(button, 1)?.z).toBeCloseTo(0, 6);
    const drag = resolveStageFloorShift(start, { ...left, across: -10 });
    if (!drag || typeof drag === "string") throw new Error("단차 이동 실패");
    expect(drag.seatId).toBe(stool.id);
    expect(drag.rise).toBeCloseTo(0.12, 5);
    expect(stageFloorStep(drag, 1)?.x).toBe(-1);
    expect(resolveStageFloorShift(start, { ...left, across: -30 })).toBeNull();
    expect(resolveStageFloorShift(start, { ...left, rise: 0.1 })).toBeNull();
    expect(resolveStageFloorShift(start, { ...left, seatId: "other" })).toBeNull();
    expect(resolveStageFloorShift({ ...start, clearance: () => false }, left)).toBe("body");

    leg.position.x += 0.01;
    leg.updateMatrixWorld(true);
    expect(sameStageFloorContext(start, context(host))).toBe(false);
    leg.position.x -= 0.01;
    leg.updateMatrixWorld(true);
    const again = context(host);
    room.curb.position.z += 0.1;
    expect(sameStageFloorContext(again, context(host))).toBe(false);
    const locked = context({ ...host, getCustomModels: () => [model, { ...stool, locked: true }, room.model] });
    expect(resolveStageFloorShift(locked, left)).toBe("seat");
    expect(sameStageFloorContext(again, locked)).toBe(false);
    const hidden = context({ ...host, effectivelyVisibleLayerIds: new Set([model.id, room.model.id]) });
    expect(resolveStageFloorShift(hidden, left)).toBe("seat");
  });

  it("같은 층의 찻상 쪽으로는 의자를 밀어 넣지 않고 이미 겹친 의자는 빼낼 수 있다", async () => {
    const { h, model, stool, seat, x, z, height } = await seatedFixture();
    const entry = webtoonStageModel("linden-tea", "desktop");
    const table = createBgCustomModelInstance(entry.id, 2);
    const tea = new Group().add(new Mesh(new BoxGeometry(0.55, 0.75, 0.55)));
    h.primitiveObjectsRef.current.set(table.id, tea);
    const host = createHost({ ...h, customModels: [...h.customModels, table], selectedIds: new Set([model.id]),
      modelLibrary: [...h.modelLibrary, { id: entry.id, name: entry.labelKo, canUse: true, thumbnail: null, contentHash: "sha256:" + entry.sha256 }],
    });
    const place = (gap: number, lift = 0) => {
      tea.position.set(x - gap, seat.floorY + 0.375 + lift, z);
      tea.updateMatrixWorld(true);
    };
    const limit = 0.52 * height + 0.445 * 0.75;
    place(limit + 0.05);
    expect(resolveStageFloorShift(context(host), left)).toBe("seat");
    expect(resolveStageFloorShift(context({ ...host, effectivelyVisibleLayerIds: new Set([model.id, stool.id]) }), left))
      .toEqual({ ...left, seatId: stool.id });
    place(limit - 0.15);
    expect(resolveStageFloorShift(context(host), left)).toBe("seat");
    expect(resolveStageFloorShift(context(host), { ...left, across: 1 })).toEqual({ ...left, across: 1, seatId: stool.id });
    place(limit - 0.15, height + 0.1);
    expect(resolveStageFloorShift(context(host), left)).toEqual({ ...left, seatId: stool.id });
  });

  it("자판기 안으로 의자를 밀거나 옷만 닿는 이동을 막고 이미 겹친 의자는 빼낸다", async () => {
    const { h, group, model, stool, seat, x, z } = await seatedFixture();
    const entry = findStageCatalogProp("original-3d-vending-machine");
    if (!entry) throw new Error("자판기 누락");
    const { root } = await loadStageMesh(entry.assetUrl);
    const { min, max } = measureStudioBg3dModelBounds(root);
    root.position.sub(new Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2));
    const machine = new Group().add(root);
    const prop = createBgCustomModelInstance(entry.id, 2);
    const models = [...h.customModels, prop], ids = new Set([model.id]);
    h.primitiveObjectsRef.current.set(prop.id, machine);
    const host = createHost({ ...h, customModels: models, selectedIds: ids,
      modelLibrary: [...h.modelLibrary, { id: entry.id, name: "매점", canUse: true, thumbnail: null, contentHash: "sha256:" + entry.sha256 }],
    });
    const place = (distance: number, lift = 0) => {
      machine.position.set(x + distance, seat.floorY + lift, z);
      machine.updateMatrixWorld(true);
      prop.position = machine.position.toArray();
    };
    const target = { ...left, across: 24 }, command = { ...target, seatId: stool.id };
    place(4);
    expect(resolveStageFloorShift(context(host), target)).toEqual(command);
    place(2.4);
    expect(stageFloorMovingIds(host, models, ids, command, 1).size).toBe(0);
    expect(resolveStageFloorShift(context(host), target)).toBe("seat");
    expect(resolveStageFloorShift(context({ ...host, effectivelyVisibleLayerIds: new Set([model.id, stool.id]) }), target)).toEqual(command);
    const near = { ...left, across: 12 };
    expect(resolveStageFloorShift(context(host), near)).toEqual({ ...near, seatId: stool.id });
    const sleeve = new Mesh(new BoxGeometry(0.2, 0.2, 0.2));
    sleeve.position.copy(group.worldToLocal(new Vector3(x + 1.2, seat.floorY + 0.85, z)));
    group.add(sleeve);
    const read = vi.spyOn(sleeve, "getVertexPosition");
    const frame = context(host);
    expect(resolveStageFloorShift(frame, near)).toBe("seat");
    const calls = read.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    expect(resolveStageFloorShift(frame, left)).toEqual({ ...left, seatId: stool.id });
    expect(read.mock.calls).toHaveLength(calls);
    group.remove(sleeve);
    place(2.4, 3);
    expect(resolveStageFloorShift(context(host), target)).toEqual(command);
    place((max.x - min.x) / 2 + 0.05);
    const touching = context(host);
    expect(resolveStageFloorShift(touching, { ...left, across: 1 })).toBe("seat");
    expect(resolveStageFloorShift(touching, left)).toEqual({ ...left, seatId: stool.id });
  });

  it("회전해 묶어 그린 벤치의 각 자리와 사이의 빈틈을 구별하고 적용 전에 위치를 다시 확인한다", async () => {
    const { h, group, model, seat, stool, x, z } = await seatedFixture();
    const entry = findStageCatalogProp("original-3d-neom-bench-prop");
    if (!entry) throw new Error("벤치 누락");
    const items = [2, 6, 10].map((distance, index) => ({
      ...createBgCustomModelInstance(entry.id, index + 2), position: [x + distance, seat.floorY + 0.2, z],
      rotation: [0, Math.PI / 4, 0], scale: [1, 1, 1],
    } as const));
    const batch = createStudioBg3dThreeStaticInstanceBatch(new Group().add(new Mesh(new BoxGeometry(2, 0.4, 0.4))), items);
    if (!batch.ok) throw new Error(batch.code);
    new Scene().add(batch.root);
    const unregister = registerStudioStageFramingBatch(h.primitiveObjectsRef, batch, items);
    try {
      const models = [...h.customModels, ...items];
      const host = { ...h, customModels: models,
        modelLibrary: [...h.modelLibrary, { id: entry.id, name: entry.labelKo, canUse: true, thumbnail: null, contentHash: "sha256:" + entry.sha256 }],
      };
      const attached = stageSeatedCompanion(host, group);
      for (const across of [20, 60, 100]) {
        expect(seatedShift(attached, { ...left, across: across + 6, depth: -6 })).toBeNull();
        expect(seatedShift(attached, { ...left, across: across + 6, depth: 6 })?.seatId).toBe(stool.id);
      }
      const command = { ...left, across: 40, seatId: stool.id };
      const ids = new Set([model.id]);
      expect(stageFloorMovingIds(host, models, ids, command, 1)).toEqual(new Set([model.id, stool.id]));
      // 묶음은 정적 행렬을 쓴다. 실제 화면의 배치가 바뀐 상태를 재현한다.
      batch.root.position.x += 2;
      batch.root.updateMatrix();
      expect(stageFloorMovingIds(host, models, ids, command, 1).size).toBe(0);
      // 같은 자리에 경계가 5cm만 남으면 평지 이동은 막되 단차를 따라 올라갈 수 있다.
      batch.root.position.y -= 0.35;
      batch.root.updateMatrix();
      const low = stageSeatedCompanion(host, group);
      expect(seatedShift(low, command)).toBeNull();
      expect(seatedShift(low, { ...command, rise: 0.2 })?.seatId).toBe(stool.id);
    } finally {
      unregister();
      batch.dispose();
    }
  });

  it("찻상을 불러오는 동안에도 준비된 의자는 옮기고 좌판이 없을 때는 짐작하지 않는다", async () => {
    const { h, model, stool } = await seatedFixture();
    const tea = webtoonStageModel("linden-tea", "mobile");
    const table = createBgCustomModelInstance(tea.id, 2);
    const host = createHost({ ...h, customModels: [...h.customModels, table], selectedIds: new Set([model.id]),
      modelLibrary: [...h.modelLibrary, { id: tea.id, name: tea.labelKo, canUse: true, thumbnail: null, contentHash: "sha256:" + tea.sha256 }],
    });
    expect(readStageCafeFurniture(host)).toBeNull();
    expect(readStageFloorContext({ ...host, selectedIds: new Set([table.id]) })).toBe("manual");
    expect(resolveStageFloorShift(context(host), left)).toEqual({ ...left, seatId: stool.id });
    h.primitiveObjectsRef.current.delete(stool.id);
    expect(resolveStageFloorShift(context(host), left)).toBe("seat");
  });

  it("의도적으로 띄운 인물은 높이를 유지하고 소품과 다중 선택은 기존 수동 경로를 쓴다", () => {
    const room = steppedRoom();
    const model = { id: "actor", modelId: "hero", position: [0, 0.166, 0] as const };
    const actor = new Group();
    actor.position.set(...model.position);
    const host = createHost({
      selectedIds: new Set([model.id]), customModels: [model, room.model], primitives: [{ id: "box" }],
      genericModelClassifications: new Map([[model.modelId, "character"]]),
      primitiveObjectsRef: { current: new Map([[room.model.id, room.group], [model.id, actor]]) },
    });
    const start = context(host);
    expect(start.origin[1]).toBeCloseTo(0.166, 6);
    expect(start.ground).toBeNull();
    const move = { ...left, across: -10 };
    expect(resolveStageFloorShift(start, move)).toEqual(move);
    for (const ids of [["box"], [room.model.id], [model.id, "box"]]) {
      const other = { ...host, selectedIds: new Set(ids) };
      expect(readStageFloorContext(other)).toBe("manual");
      expect(readStageFloorContext(other, start.scope)).toBeNull();
      expect(sameStageFloorContext(start, readStageFloorContext(other))).toBe(false);
    }
    expect(readStageFloorContext({ ...host, cutDocumentKey: "다른 컷" }, start.scope)).toBeNull();
    expect(readStageFloorContext({ ...host, selectedIdsRef: { current: new Set(["box"]) } })).toBeNull();
    const held = { id: "cup", modelId: "mug", parentId: model.id, handGrip: { side: "left" as const } };
    const withCup = { ...host, customModels: [model, held] };
    expect(readStageFloorContext({ ...withCup, selectedIds: new Set([held.id]) })).toBeNull();
    const carrying = context({ ...withCup, selectedIds: new Set([model.id, held.id]) });
    expect(carrying.origin).toEqual(start.origin);
    expect(resolveStageFloorShift(carrying, move)).toEqual(move);
    expect(sameStageFloorContext(start, carrying)).toBe(false);
    const loose = { id: held.id, modelId: held.modelId };
    expect(readStageFloorContext({ ...host, customModels: [model, loose], selectedIds: new Set([model.id, loose.id]) })).toBe("manual");
    expect(readStageFloorContext({ ...host, frozenCut: true })).toBeNull();
    expect(readStageFloorContext({ ...host, readyCloneIds: new Set() })).toBeNull();
    expect(readStageFloorContext({ ...host, effectivelyVisibleLayerIds: new Set() })).toBeNull();
    expect(readStageFloorContext({ ...host, getCustomModels: () => [{ ...model, locked: true }] })).toBeNull();
  });

  it("의자에 앉은 사람과 서 있는 상대역이 겹치면 좌판을 함께 띄우고 잠겼을 때는 둘 다 제자리에 둔다", async () => {
    const { h, model, stool, x, z } = await seatedFixture();
    const guest = { ...model, id: "guest", position: [x + 0.3, 0, z] as [number, number, number] };
    const body = new Group();
    body.position.fromArray(guest.position);
    body.rotation.set(...guest.rotation);
    body.scale.fromArray(guest.scale);
    h.primitiveObjectsRef.current.set(guest.id, body);
    const models = [model, stool, guest];
    const host = { ...h, customModels: models, commitStageFormation: vi.fn(() => true) };
    const [a, b] = resolveStageCast(host).pair;
    const pair = [a.key, b.key] as const;
    const locked = [model, { ...stool, locked: true }, guest];
    expect(planStageCastSeparation(host, pair, locked)).toEqual({ reason: "unavailable" });
    const { patches } = planStageCastSeparation(host, pair, models);
    expect(patches?.map(p => p.nodeId).sort()).toEqual(models.map(item => item.id).sort());
    expect(patches?.find(p => p.nodeId === model.id)?.position[0]).toBeCloseTo(model.position[0] - 0.25, 5);
    expect(patches?.find(p => p.nodeId === stool.id)?.position[0]).toBeCloseTo(stool.position[0] - 0.25, 5);
    expect(patches?.find(p => p.nodeId === guest.id)?.position[0]).toBeCloseTo(guest.position[0] + 0.25, 5);
    expect(host.commitStageFormation).not.toHaveBeenCalled();
  });

  it.each([false, true])("원고 인물과 상대역을 좌판에서 돌리고, 인물과 두 의자를 한 번에 되돌린다 · 작업 의자 혼용 %s", async mixed => {
    const lead = mixed ? await workshopFixture(0) : await seatedFixture();
    const guest = await seatedFixture();
    const distance = 1.6;
    guest.group.position.x += distance;
    guest.leg.position.x += distance;
    guest.group.updateMatrixWorld(true);
    guest.leg.updateMatrixWorld(true);
    const actor = { ...guest.model, id: "guest", position: guest.group.position.toArray() };
    const chair = (source: typeof lead, id: string) => {
      const position = source.leg.position.toArray();
      if (!mixed || source !== lead) position[1] -= source.height / 2;
      return { ...source.stool, id, position };
    };
    const leftSeat = chair(lead, "left"), rightSeat = chair(guest, "right");
    const models = [actor, leftSeat, rightSeat];
    const { characters: [hero] } = createStudioShared3dSceneSession([{
      elementId: "hero", scene: createStudioVrmSceneDocument(), label: "주연",
      stageTransform: { position: lead.model.position, rotationY: lead.model.rotation[1] },
    }]);
    if (!hero) throw new Error("원고 인물 누락");
    const camera = new PerspectiveCamera();
    lead.root.userData.studioShared3dCharacterElementId = hero.elementId;
    new Scene().add(camera, lead.group, guest.group, lead.leg, guest.leg);
    const remove = registerStudioSixPassActor(lead.group, hero);
    try {
      const commit = vi.fn((_formation: StageFormation) => true);
      const host = { ...lead.h, customModels: models, captureRef: { current: { camera } },
        modelLibrary: mixed ? [...lead.h.modelLibrary, ...guest.h.modelLibrary] : lead.h.modelLibrary,
        primitiveObjectsRef: { current: new Map([[actor.id, guest.group], [leftSeat.id, lead.leg], [rightSeat.id, guest.leg]]) },
        sharedCharacters: [hero], sharedCharacterCaptureElementIds: [hero.elementId],
        sharedCharacterStatuses: { [hero.runtimeKey]: "ready" as const }, commitStageFormation: commit };
      const [first, second] = resolveStageCast(host).pair;
      const pair = [first.key, second.key] as const;
      const spacing = { metres: 1.3, turn: 90 };
      const view = createHost(host);
      const markers = () => readStagePlanObjects(view, [
        { id: "main", linkedId: hero.elementId, name: "주연" }, { id: actor.id, name: "상대역" },
      ]);
      expect(markers().map(point => point.seated)).toEqual([true, true]);
      expect(markers()[1].x - markers()[0].x).toBeCloseTo(distance, 5);
      expect(arrangeStageDialogueOnHost({ ...host, customModels: [actor, leftSeat, { ...rightSeat, locked: true }] }, spacing, pair)).toBe(false);
      guest.group.position.x += 0.1;
      expect(turnStageDialoguePairOnHost(host, pair)).toBe(false);
      guest.group.position.x = actor.position[0];
      expect(commit).not.toHaveBeenCalled();
      expect(turnStageDialoguePairOnHost(host, pair)).toBe(true);
      expect(arrangeStageDialogueOnHost(host, spacing, pair)).toBe(true);
      expect(applyUnifiedSceneLayoutAction(host, "face-each-other").ok).toBe(true);
      expect(applyUnifiedSceneLayoutAction(host, "side-by-side").ok).toBe(true);
      expect(commit).toHaveBeenCalledTimes(4);
      const [[turn], [move], [precise], [line]] = commit.mock.calls;
      expect(turn.models.map(item => item.id)).toEqual([actor.id]);
      expect(move.models.map(item => item.id).sort()).toEqual(["guest", "left", "right"]);
      for (const command of [turn, move, precise, line]) {
        const changed = planStageFormationModels(models, command.models, "redo", host);
        if (!changed) throw new Error("의자 배치 실패");
        expect(planStageFormationModels(changed, command.models, "undo", host)).toEqual(models);
        for (const [source, transform, stool] of [
          [lead, command.linked[0].after, changed[1]],
          [guest, { position: changed[0].position, rotationY: changed[0].rotation[1] }, changed[2]],
        ] as const) {
          source.group.position.fromArray(transform.position);
          source.group.rotation.set(0, transform.rotationY, 0);
          const seat = measureStageSeatSupport(source.root);
          if (!seat) throw new Error("좌판 접점 누락");
          expect(seat.center[0]).toBeCloseTo(stool.position[0], 5);
          expect(seat.center[1]).toBeCloseTo(stool.position[1] + source.height, 5);
          const offset = source.z - source.leg.position.z;
          expect(seat.center[2]).toBeCloseTo(stool.position[2] + offset, 5);
          expect(Math.sin(seat.rotationY)).toBeCloseTo(command === line ? 0 : source === lead ? 1 : -1, 5);
        }
        const gap = command === move ? spacing.metres : command === line ? 0.95 : distance;
        expect(changed[2].position[0] - changed[1].position[0]).toBeCloseTo(gap, 4);
        const [from, to] = markers();
        expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeCloseTo(gap, 4);
      }
    } finally {
      remove?.();
    }
  });

  it("원고 지정을 바꾸거나 다른 좌판을 전달하면 인물과 가구를 모두 보존한다", async () => {
    const { group, h, model, root, stool } = await seatedFixture();
    const { characters: [lead] } = createStudioShared3dSceneSession([{
      elementId: "hero", scene: createStudioVrmSceneDocument(), label: "서윤",
      stageTransform: { position: model.position, rotationY: model.rotation[1] },
    }]);
    if (!lead) throw new Error("원고 인물 누락");
    const commit = vi.fn(() => true);
    const camera = new PerspectiveCamera();
    root.userData.studioShared3dCharacterElementId = lead.elementId;
    new Scene().add(camera, group);
    const remove = registerStudioSixPassActor(group, lead);
    try {
      const actor = createHost({
        ...h, customModels: [stool], captureRef: { current: { camera } },
        selectedIdsRef: { current: new Set() }, sharedCharacters: [lead],
        sharedCharacterCaptureElementIds: [lead.elementId], sharedCharacterStatuses: { [lead.runtimeKey]: "ready" },
        effectiveSelectedSharedCharacter: lead, effectiveSelectedSharedCharacterElementId: lead.elementId,
        commitStageFormation: commit,
      });
      const start = context(actor);
      expect(resolveStageFloorShift(start, left)).toEqual({ ...left, seatId: stool.id });
      expect(readStageFloorContext({ ...actor, includeSharedCharactersInCapture: false })).toBeNull();
      expect(readStageFloorContext({ ...actor, sharedStageUpdateBlockedReason: "편집 잠금" })).toBeNull();
      expect(readStageFloorContext({ ...actor, sharedCharacterStatuses: { [lead.runtimeKey]: "loading" } })).toBeNull();
      expect(readStageFloorContext({ ...actor, effectiveSelectedSharedCharacter: { ...lead, placementHash: "sha256:moved" } })).toBeNull();
      const plan = { ...shift, seatId: stool.id };
      expect(commitSeatedFloorShift(actor, lead, { ...plan, seatId: "other" })).toBe(false);
      expect(commitSeatedFloorShift(actor, { ...lead, placementHash: "sha256:moved" }, plan)).toBe(false);
      expect(commitSeatedFloorShift({ ...actor, sharedCharacterCaptureElementIds: [] }, lead, plan)).toBe(false);
      expect(commitSeatedFloorShift({ ...actor, customModels: [{ ...stool, locked: true }] }, lead, plan)).toBe(false);
      expect(commit).not.toHaveBeenCalled();
      expect(commitSeatedFloorShift(actor, lead, plan)).toBe(true);
      const moved = ([x, y, z]: readonly number[]) => [x + 0.5, y + 0.12, z - 0.3];
      expect(commit).toHaveBeenCalledExactlyOnceWith({
        linked: [expect.objectContaining({ elementId: lead.elementId, before: lead.stageTransform,
          after: { position: moved(lead.stageTransform.position), rotationY: lead.stageTransform.rotationY } })],
        models: [expect.objectContaining({ id: stool.id,
          after: { position: moved(stool.position), rotationY: stool.rotation[1] } })],
      });
    } finally {
      remove?.();
    }
  });

  it("단차는 ±20cm 범위에서만 허용하고 방향을 반대로 하면 높이 차도 뒤집는다", () => {
    expect(stageFloorStep(shift, -1)).toEqual({ x: -0.5, z: 0.3, y: -0.12 });
    for (const rise of [Number.NaN, Infinity, -0.21, 0.201]) expect(stageFloorStep({ ...shift, rise }, 1)).toBeNull();
  });

  it("양손의 소품까지 선택해도 의자와 인물만 단차를 오르고 소품의 손 기준 좌표는 그대로다", async () => {
    const { h, model, stool } = await seatedFixture();
    const room = steppedRoom();
    h.primitiveObjectsRef.current.set(room.model.id, room.group);
    const props = (["left", "right"] as const).map((side, index) => ({
      ...createBgCustomModelInstance("prop-" + side, index + 2), parentId: model.id, handGrip: { side, before: [] },
    }));
    const models = [...h.customModels, ...props];
    const ids = new Set([props[0].id, model.id, props[1].id]);
    const host = createHost({ ...h, customModels: [...models, room.model], selectedIds: ids });
    const command = resolveStageFloorShift(context(host), { ...left, across: -10 });
    if (!command || typeof command === "string") throw new Error("손 소품을 든 배역의 단차 이동 실패");
    expect(command.rise).toBeCloseTo(0.12, 5);
    expect(command.seatId).toBe(stool.id);
    const targets = stageFloorMovingIds(host, models, ids, command, 1);
    expect(targets).toEqual(new Set([...ids, stool.id]));
    expect(ids.has(stool.id)).toBe(false);
    const move = planStudioBg3dSelectionNudge({ document, primitives: [], customModels: models }, targets, command, 1);
    if (!move) throw new Error("단차 이동 명령 누락");
    for (const [i, original] of h.customModels.entries()) {
      expect(move.customModels[i].position[0] - original.position[0]).toBeCloseTo(-1);
      expect(move.customModels[i].position[1] - original.position[1]).toBeCloseTo(0.12);
    }
    for (const prop of props) expect(move.customModels.find(item => item.id === prop.id)).toBe(prop);
    for (const flag of [{ locked: true }, { visible: false }, { parentId: stool.id }]) {
      const stale = models.map(item => item === props[0] ? { ...item, ...flag } : item);
      expect(stageFloorMovingIds(host, stale, ids, command, 1).size).toBe(0);
      expect(readStageFloorContext({ ...host, getCustomModels: () => stale })).toBeNull();
    }
    expect(readStageFloorContext({ ...host, selectedIds: new Set([...ids, stool.id]) })).toBe("manual");
    const partner = { ...model, id: "another" };
    expect(readStageFloorContext({ ...host, customModels: [...models, partner],
      selectedIds: new Set([...ids, partner.id]) })).toBe("manual");
  });
});
