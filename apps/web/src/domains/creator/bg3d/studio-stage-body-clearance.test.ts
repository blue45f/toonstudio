import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { getStageLocationMarks } from "./studio-stage-actor-marks";
import { createStageBodyClearance } from "./studio-stage-body-clearance";
import { stageFloorStep, stageScreenRight, stageTowardCamera } from "./studio-stage-floor-axis";
import { readStageFloorSurface, resolveStageFloorSurfaceTarget } from "./studio-stage-floor-surface";
import { rememberStageModelFootprint, stageContactFootprint } from "./studio-stage-model-contact";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { stageSupportRooms } from "./studio-stage-support-surface";

type Point = readonly [number, number, number];
const busStop = "webtoon_neighborhood_bus_stop";

function location(name: string) {
  const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === name + ".glb");
  if (!asset) throw new Error("장소 정보 누락 " + name);
  return asset;
}

function setting(root: Group, modelId = location(busStop).id) {
  const host = {
    customModels: [{ id: "room", modelId }],
    primitiveObjectsRef: { current: new Map([["room", root]]) },
  };
  const [room] = stageSupportRooms(host);
  if (!room) throw new Error("배경 누락");
  return { host, room };
}

async function standing(profile: "desktop" | "mobile", position: Point, yaw: number) {
  const { root, entry } = await loadStageActor("seoyun", profile);
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    { root, normalizationScale, joints: collectStudioBg3dThreeJoints(root) }, undefined, {
      classification: "character", heightMeters: entry.defaultHeightMeters ?? undefined,
      poseId: "relaxed-stand", position, rotationYRadians: yaw,
    });
  const body = new Group().add(root);
  body.position.set(...model.position);
  body.scale.set(...model.scale);
  body.rotation.set(...model.rotation);
  body.updateMatrixWorld(true);
  rememberStageModelFootprint(body, measureStudioBg3dModelBounds(root), root);
  createStudioBg3dThreePoseController(root).applyFromRestPose(model.pose);
  body.updateMatrixWorld(true);
  const feet = stageContactFootprint(body)?.feet;
  const skin = findStageWebtoonSkin(root);
  if (!feet || !skin) throw new Error("실제 발목을 찾을 수 없습니다.");
  const center = feet.left.ankle.getWorldPosition(new Vector3()).lerp(feet.right.ankle.getWorldPosition(new Vector3()), 0.5);
  return { body, skin: skin.body, origin: [center.x, measureStageWebtoonSoleY(skin), center.z] as const };
}

const start = [0, 0.12, 0] as const;

function linkedBody(seated = false, arms = false) {
  const body = new Group();
  const joints = new Map<string, Group>();
  const joint = (name: string, x: number, y: number, z: number) => {
    const bone = new Group();
    bone.position.set(x, y, z);
    body.add(bone);
    joints.set(name, bone);
  };
  const back = seated ? -0.4 : 0, drop = seated ? 0.4 : 0;
  for (const side of ["left", "right"]) {
    const x = side === "left" ? -0.09 : 0.09;
    joint(side + "Foot", x, 0.22, 0);
    joint(side + "LowerLeg", x, 0.62, 0);
    joint(side + "UpperLeg", x, 1.02 - drop, back);
    if (arms) {
      joint(side + "UpperArm", 2 * x, 1.37 - drop, back);
      joint(side + "LowerArm", 3 * x, 1.11 - drop, back);
      joint(side + "Hand", 3 * x, 1.11 - drop, back + 0.27);
    }
  }
  joint("hips", 0, 1.09 - drop, back);
  joint("chest", 0, 1.38 - drop, back);
  joint("head", 0, 1.57 - drop, back);
  rememberStagePortraitRig(body, { getRawBoneNode: name => joints.get(name) ?? null });
  return body;
}

function obstacle(x: number, y: number, z: number, width: number, height: number, depth: number) {
  const part = new Mesh(new BoxGeometry(width, height, depth), new MeshBasicMaterial());
  part.position.set(x, y, z);
  return part;
}

describe("발을 찍은 도착지에서만 몸의 관통 확인", () => {
  it.each(["desktop", "mobile"] as const)("%s 실제 다리와 몸통이 배경을 뚫는 경우만 막는다", async profile => {
    const scenes: readonly [string, Point, Point, readonly [number, number][]][] = [
      [busStop, [0, 0.12, -0.35], [-0.785, 0.12, 0.27], [[0, -5], [5, 0]]],
      ["webtoon_one_room_furniture_cluster", [0.75, 0.08, -1.24], [0, 0.115, 0.3], [[9, 0]]],
      // 창구 뒤쪽은 카메라에서 일부 가려져도 몸이 들어갈 공간이 있다.
      ["webtoon_neighborhood_police_box", [1.63, 0.1, 0.47], [-1.51, 0.1, -0.8], [[6, 0]]],
      ["webtoon_convenience_store_fixture_cluster", [0.48, 0.08, 0.85], [-1.59, 0.08, 0.08], [[0, -2], [0, 7], [4, 0]]],
    ];
    for (const [name, blocked, clear, edges] of scenes) {
      const asset = location(name), marks = getStageLocationMarks(asset.fileName);
      if (!marks) throw new Error("기준 발점 누락");
      const { root } = await loadStageMesh(asset.url);
      const { host, room } = setting(root, asset.id);
      const { position, target, fovDegrees } = asset.camera;
      const camera = new PerspectiveCamera(fovDegrees, profile === "desktop" ? 16 / 9 : 375 / 530, 0.01, 100);
      camera.position.set(...position);
      camera.lookAt(...target);
      camera.updateMatrixWorld(true);
      const yaw = Math.atan2(position[0] - target[0], position[2] - target[2]);
      const { body, origin } = await standing(profile, marks.wide.solo, yaw);
      const surface = readStageFloorSurface(host, origin);
      if (!surface) throw new Error("출발 바닥 누락");
      const allows = createStageBodyClearance(body, origin, { room, key: surface.key });
      const points = [clear, blocked];
      if (name === "webtoon_one_room_furniture_cluster") points.push([0.65, 0.08, -0.8]);
      for (const point of points) {
        const { x, y } = new Vector3(...point).project(camera);
        const placed = resolveStageFloorSurfaceTarget(camera, origin, (1 + x) / 2, (1 - y) / 2, surface);
        const step = placed?.shift && stageFloorStep({ ...placed.shift, rise: placed.rise }, 1);
        if (!step) throw new Error("발을 놓을 수 없는 지점 " + name);
        expect(allows?.(step), name).toBe(point === clear);
      }
      const right = stageScreenRight(asset.camera);
      if (!right) throw new Error("장소 방향 누락");
      // 중심선이 닿기 전이라도 정강이·허벅지·팔이 가구 가장자리를 뚫는 한 칸은 막는다.
      for (const [across, depth] of edges) {
        const step = stageFloorStep({ kind: "plan", right, toward: stageTowardCamera(right), across, depth }, 1);
        if (!step) throw new Error("화면 이동 불가");
        expect(allows?.(step), `${name} ${across} ${depth}`).toBe(false);
      }
    }
  }, 25_000);

  it("낮은 디딤돌에 신발이 스치거나 정강이가 가구 옆을 지나는 자리는 허용한다", async () => {
    for (const [name, dx, dz] of [
      ["fantasy_ruin_courtyard", -0.3, -0.2],
      ["kr_modern_apartment_living", 0.2, 0],
    ] as const) {
      const asset = location(name), marks = getStageLocationMarks(asset.fileName);
      if (!marks) throw new Error("기준 발점 누락");
      const { root } = await loadStageMesh(asset.url);
      const { host, room } = setting(root, asset.id);
      const { position, target } = asset.camera;
      const yaw = Math.atan2(position[0] - target[0], position[2] - target[2]);
      const { body, origin } = await standing("desktop", marks.wide.solo, yaw);
      const surface = readStageFloorSurface(host, origin);
      if (!surface) throw new Error("출발 바닥 누락");
      const allows = createStageBodyClearance(body, origin, { room, key: surface.key });
      const [x, y, z] = marks.wide.solo;
      expect.soft(allows?.({ x: x + dx - origin[0], y: y - origin[1], z: z + dz - origin[2] }), name).toBe(true);
    }
  }, 25_000);

  it("스킨의 정점은 한 번만 추려 사용하고 매번 새 자세에서만 다시 잰다", async () => {
    const { body, origin, skin } = await standing("desktop", start, 0);
    const { room } = setting(new Group().add(obstacle(1, 0.75, 0, 0.5, 0.1, 0.6)));
    const ground = { room, key: "table" };
    const allows = createStageBodyClearance(body, origin, ground);
    const vertices = vi.spyOn(skin, "getVertexPosition");
    const weights = vi.spyOn(skin.geometry.getAttribute("skinWeight"), "getComponent");
    try {
      for (let i = 0; i < 12; i++) allows?.({ x: i / 10, z: 0 });
      expect(vertices).not.toHaveBeenCalled();
      expect(createStageBodyClearance(body, origin, ground)).toBeTypeOf("function");
      expect(vertices).toHaveBeenCalled();
      expect(weights).not.toHaveBeenCalled();
    } finally {
      weights.mockRestore();
      vertices.mockRestore();
    }
  });

  it("일반 원고의 팔꿈치가 파고드는 경우는 막고 손만 얹는 연출은 허용한다", () => {
    const elbow = obstacle(1.27, 1.11, 0, 0.07, 0.06, 0.08);
    const hand = obstacle(2.27, 1.11, 0.27, 0.07, 0.06, 0.05);
    const { room } = setting(new Group().add(elbow, hand));
    const allows = createStageBodyClearance(linkedBody(false, true), start, { room, key: "edge" });
    expect(allows?.({ x: 1, z: 0 })).toBe(false);
    expect(allows?.({ x: 2, z: 0 })).toBe(true);
  });

  it("원고의 실제 자세가 앉은 경우 좌판 접촉은 허용하고 몸을 가로지르는 탁자는 막는다", () => {
    const seat = obstacle(1, 0.5, -0.4, 0.5, 0.08, 0.45);
    const desk = obstacle(2, 0.91, -0.4, 0.5, 0.05, 0.45);
    const { room } = setting(new Group().add(seat, desk));
    const allows = createStageBodyClearance(linkedBody(true), start, { room, key: "seat" });
    expect(allows?.({ x: 1, z: 0 })).toBe(true);
    expect(allows?.({ x: 2, z: 0 })).toBe(false);
  });

  it("단차와 가시성 변화를 반영하고 같은 칸의 검사는 재사용한다", () => {
    const beam = obstacle(1, 1.72, 0, 0.5, 0.04, 0.5);
    const root = new Group().add(beam);
    const { room } = setting(root);
    const body = linkedBody();
    const allows = createStageBodyClearance(body, start, { room, key: "low" });
    expect(allows?.({ x: 1, z: 0 })).toBe(true);
    const rise = { x: 1, y: 0.18, z: 0 };
    expect(allows?.(rise)).toBe(false);
    const spy = vi.spyOn(beam.geometry.attributes.position, "getX");
    try {
      expect(allows?.(rise)).toBe(false);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    beam.material.visible = false;
    expect(createStageBodyClearance(body, start, { room, key: "hidden" })).toBeNull();
    expect(createStageBodyClearance(body, start, null)).toBeNull();
    expect(createStageBodyClearance(new Group(), start, { room, key: "hidden" })).toBeNull();
  });

  it("이미 끼인 원고는 한 칸씩 빠져나올 수 있지만 새로 벽 속에 놓을 수 없다", () => {
    const wall = obstacle(0, 0.95, 0, 0.25, 1.6, 0.7);
    const { room } = setting(new Group().add(wall, wall.clone().translateX(1)));
    const allows = createStageBodyClearance(linkedBody(), start, { room, key: "walls" });
    expect(allows?.({ x: 0.1, z: 0 })).toBe(true);
    expect(allows?.({ x: 1, z: 0 })).toBe(false);
    expect(allows?.({ x: 1.8, z: 0 })).toBe(true);
    expect(allows?.({ x: NaN, z: 0 })).toBe(false);
  });

  it.each([false, true])("회전한 벽으로 파고들지 않고 방을 옮기면 장애물도 따라온다 (기존 어깨 접촉 %s)", arms => {
    const root = new Group().add(obstacle(0, 0.95, 0.24, 0.4, 1.5, 0.02));
    root.rotation.y = Math.PI / 2;
    root.scale.set(1.2, 1, 0.8);
    const { room } = setting(root);
    const body = linkedBody(false, arms);
    const original = createStageBodyClearance(body, start, { room, key: "near" });
    expect(original?.({ x: 0.1, z: 0 })).toBe(false);
    expect(original?.({ x: -0.1, z: 0 })).toBe(true);
    root.position.x = 1;
    const moved = createStageBodyClearance(body, start, { room: setting(root).room, key: "far" });
    expect(moved?.({ x: 0.1, z: 0 })).toBe(true);
    expect(moved?.({ x: 1.1, z: 0 })).toBe(false);
  });
});
