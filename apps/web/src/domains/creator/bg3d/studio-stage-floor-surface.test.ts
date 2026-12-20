import { Box3, BoxGeometry, Group, Mesh, OrthographicCamera, PerspectiveCamera, Raycaster, Vector3, type Camera } from "three";
import { describe, expect, it, vi } from "vitest";

import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { getStageLocationMarks } from "./studio-stage-actor-marks";
import { stageFloorStep } from "./studio-stage-floor-axis";
import { readStageFloorSurface, resolveStageFloorSurfaceTarget, stageSurfaceRise } from "./studio-stage-floor-surface";
import { resolveStageFloorTarget } from "./studio-stage-floor-target";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { stageFloorAt, stageSupportRooms } from "./studio-stage-support-surface";

type Point = readonly [number, number, number];

function project(camera: Camera, target: Point) {
  const { x, y } = new Vector3(...target).project(camera);
  return [(1 + x) / 2, (1 - y) / 2] as const;
}

function location(name: string) {
  const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === name + ".glb");
  if (!asset) throw new Error("장소 정보가 없습니다. " + name);
  return asset;
}

function stairs() {
  const asset = location("seoul_subway_platform");
  const root = new Group();
  const box = (w: number, rise: number, d: number, x: number, base: number, z: number) => {
    const mesh = new Mesh(new BoxGeometry(w, rise, d));
    mesh.position.set(x, base + rise / 2, z);
    root.add(mesh);
    return mesh;
  };
  box(4, 0.12, 4, 0, 0, 0);
  const curb = box(1.6, 0.12, 3, 0.8, 0.12, 0);
  box(0.7, 0.3, 0.7, -0.6, 0.12, -1);
  box(0.08, 0.12, 0.08, -0.6, 0.12, 1);
  const group = new Group().add(root);
  group.updateMatrixWorld(true);
  const bounds = new Box3(new Vector3(-2, 0, -2), new Vector3(2, asset.bounds[1], 2));
  rememberStageModelFootprint(group, bounds, root);
  const host = {
    customModels: [{ id: "room", modelId: asset.id }],
    primitiveObjectsRef: { current: new Map([["room", group]]) },
  };
  const camera = new OrthographicCamera(-3, 3, 3, -3, 0.01, 15);
  camera.position.set(0, 5, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return { host, camera, group, curb };
}

describe("촬영 구도를 유지한 단차 배치", () => {
  it.each([
    { name: "webtoon_neighborhood_police_box", rise: 0.12 },
    { name: "korean_convenience_store_night", rise: 0.06 },
    { name: "botanical_glasshouse", rise: -0.016 },
  ])("$name 실물 광각에서 지면을 따라간 발점과 화면 표식이 일치한다", async ({ name, rise }) => {
    const asset = location(name);
    const { root } = await loadStageMesh(asset.url);
    const group = new Group().add(root);
    group.updateMatrixWorld(true);
    rememberStageModelFootprint(group, new Box3().setFromObject(root, true), root);
    const h = {
      customModels: [{ id: "room", modelId: "storage" }],
      primitiveObjectsRef: { current: new Map([["room", group]]) },
      attachmentByStorageModelIdRef: { current: new Map([["storage", { hash: asset.sha256 }]]) },
    };
    const marks = getStageLocationMarks(asset.fileName)?.wide;
    const requested = marks?.extra?.find(point => Math.abs(point[1] - marks.solo[1] - rise) < 0.001);
    if (!marks || !requested) throw new Error("지정된 발점이 없습니다.");
    const { position, target, fovDegrees } = asset.camera;
    const camera = new PerspectiveCamera(fovDegrees, 16 / 9, 0.01, 100);
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.updateMatrixWorld(true);
    const surface = readStageFloorSurface(h, marks.solo);
    const result = resolveStageFloorSurfaceTarget(camera, marks.solo, ...project(camera, requested), surface);
    if (!result?.shift) throw new Error("바닥 위치를 찾지 못했습니다.");
    const step = stageFloorStep(result.shift, 1);
    if (!step) throw new Error("이동 명령을 만들 수 없습니다.");
    expect(result.rise).toBeCloseTo(rise, 5);
    const [x, y, z] = marks.solo;
    const foot: Point = [x + step.x, y + result.rise, z + step.z];
    const [room] = stageSupportRooms(h);
    expect(stageFloorAt(room, foot[0], foot[2])).toBeCloseTo(foot[1], 5);
    expect(Math.hypot(foot[0] - requested[0], foot[2] - requested[2])).toBeLessThan(0.071);
    const [u, v] = project(camera, foot);
    expect(result.u).toBeCloseTo(u, 8);
    expect(result.v).toBeCloseTo(v, 8);
  }, 20_000);

  it("접지 오차만 보존하고, 작가가 띄운 발에는 평면 배치 계산을 그대로 쓴다", () => {
    const { host, camera } = stairs();
    const start: Point = [0.6, 0.245, 0];
    const pointer = project(camera, [-0.6, 0.125, 0]);
    const surface = readStageFloorSurface(host, start);
    const down = resolveStageFloorSurfaceTarget(camera, start, ...pointer, surface);
    expect(down?.rise).toBeCloseTo(-0.12, 6);
    expect(down?.shift).toMatchObject({ across: -12, depth: 0 });
    const raised: Point = [0.6, 0.246, 0];
    expect(readStageFloorSurface(host, raised)).toBeNull();
    expect(resolveStageFloorSurfaceTarget(camera, raised, ...pointer, null))
      .toEqual({ ...resolveStageFloorTarget(camera, raised, ...pointer), rise: 0 });
    expect(resolveStageFloorSurfaceTarget(camera, start, -1, 1, null)).toBeNull();
  });

  it("낭떠러지, 계단 모서리, 높은 가구와 발보다 좁은 소품은 지면으로 선택하지 않는다", () => {
    const { host, camera } = stairs();
    const start: Point = [-1, 0.12, 0];
    const surface = readStageFloorSurface(host, start);
    expect(surface).not.toBeNull();
    for (const [x, z] of [[2.4, 0], [0, 0], [-0.6, -1], [-0.6, 1]]) {
      expect(resolveStageFloorSurfaceTarget(camera, start, ...project(camera, [x, 0, z]), surface)).toBeNull();
    }
    expect(resolveStageFloorSurfaceTarget(camera, start, ...project(camera, start), surface))
      .toMatchObject({ shift: null, rise: 0 });
  });

  it("계단의 수직 면을 짚어 위아래 칸을 번갈아 가리키면 임의의 높이로 확정하지 않는다", () => {
    const { host } = stairs();
    const camera = new PerspectiveCamera(48, 1, 0.01, 20);
    camera.position.set(-4, 1.5, 0);
    camera.lookAt(0, 0.12, 0);
    camera.updateMatrixWorld(true);
    const start: Point = [-1, 0.12, 0];
    const pointer = project(camera, [0.1, 0.12, 0]);
    expect(resolveStageFloorTarget(camera, start, ...pointer)?.shift).not.toBeNull();
    expect(resolveStageFloorSurfaceTarget(camera, start, ...pointer, readStageFloorSurface(host, start))).toBeNull();
  });

  it("첫 투영이 턱 끝에 걸쳐도 발 너비가 확보된 윗면을 정확히 짚을 수 있다", () => {
    const { host } = stairs();
    const camera = new PerspectiveCamera(48, 1, 0.01, 20);
    camera.position.set(-4, 1.5, 0);
    camera.lookAt(0, 0.12, 0);
    camera.updateMatrixWorld(true);
    const start: Point = [-1, 0.12, 0];
    const pointer = project(camera, [1.1, 0.24, 0]);
    const surface = readStageFloorSurface(host, start);
    if (!surface) throw new Error("출발 높이를 찾지 못했습니다.");
    expect(resolveStageFloorTarget(camera, start, ...pointer)?.shift?.depth).toBe(-26);
    expect(stageSurfaceRise(surface, 1.6, 0)).toBeNull();
    const result = resolveStageFloorSurfaceTarget(camera, start, ...pointer, surface);
    expect(result?.rise).toBeCloseTo(0.12, 6);
    expect(result?.shift?.depth).toBe(-21);
  });

  it("같은 칸의 검사를 재사용하고 출발 지형이나 가시성이 바뀌면 이를 구별한다", () => {
    const { host, camera, group, curb } = stairs();
    const start: Point = [-1, 0.12, 0];
    const surface = readStageFloorSurface(host, start);
    const pointer = project(camera, [0.6, 0.24, 0]);
    const next = () => resolveStageFloorSurfaceTarget(camera, start, ...pointer, surface);
    expect(next()?.rise).toBeCloseTo(0.12, 6);
    const read = () => readStageFloorSurface(host, start);
    const rays = vi.spyOn(Raycaster.prototype, "intersectObjects");
    try {
      expect(next()?.rise).toBeCloseTo(0.12, 6);
      expect(rays).not.toHaveBeenCalled();
      expect(read()?.key).toBe(surface?.key);
      rays.mockClear();
      expect(read()?.key).toBe(surface?.key);
      expect(rays).not.toHaveBeenCalled();
    } finally {
      rays.mockRestore();
    }
    curb.position.y += 0.02;
    const changed = read();
    expect(changed?.key).not.toBe(surface?.key);
    expect(resolveStageFloorSurfaceTarget(camera, start, ...pointer, changed)?.rise).toBeCloseTo(0.14, 6);
    group.position.z += 0.1;
    expect(read()?.key).not.toBe(changed?.key);
    expect(readStageFloorSurface({ ...host, readyCloneIds: new Set() }, start)).toBeNull();
    expect(readStageFloorSurface({ ...host, effectivelyVisibleLayerIds: new Set() }, start)).toBeNull();
    group.visible = false;
    expect(read()).toBeNull();
  });
});
