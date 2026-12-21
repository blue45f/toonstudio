import { Camera, Group, OrthographicCamera, PerspectiveCamera, Vector3, WebGPUCoordinateSystem } from "three";
import { describe, expect, it, vi } from "vitest";

import { stageFloorStep } from "./studio-stage-floor-axis";
import { resolveStageFloorTarget } from "./studio-stage-floor-target";

type Point = readonly [number, number, number];
const ground: Point = [0, 0, 0];

function project(camera: Camera, point: Point) {
  const ndc = new Vector3(...point).project(camera);
  return [(1 + ndc.x) / 2, (1 - ndc.y) / 2] as const;
}

function top(radius = 2) {
  const camera = new OrthographicCamera(-radius, radius, radius, -radius, 0, 30);
  camera.position.set(0, 5, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

function target(camera: Camera, origin: Point, requested: Point, expected: Point) {
  const result = resolveStageFloorTarget(camera, origin, ...project(camera, requested));
  if (!result?.shift) throw new Error("바닥 이동 누락");
  const step = stageFloorStep(result.shift, 1);
  if (!step) throw new Error("장면 이동 명령으로 처리할 수 없는 축");
  expect(origin[0] + step.x).toBeCloseTo(expected[0], 9);
  expect(origin[2] + step.z).toBeCloseTo(expected[2], 9);
  const [u, v] = project(camera, expected);
  expect(result.u).toBeCloseTo(u, 9);
  expect(result.v).toBeCloseTo(v, 9);
  return result.shift;
}

describe("촬영 화면에서 발 위치 지정", () => {
  it("기울어진 원근 구도에서 발 높이를 유지하며 카메라 축별로 10cm씩 반올림한다", () => {
    const camera = new PerspectiveCamera(42, 1.5, 0.01, 60);
    camera.position.set(3, 2.8, 4);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const shift = target(camera, [0, 0.25, 0], [0.152, 0.25, -0.414], [0.2, 0.25, -0.4]);
    expect(shift).toMatchObject({ kind: "plan", across: 4, depth: -2 });
    expect(shift.right.x).toBeCloseTo(0.8);
    expect(shift.toward.z).toBeCloseTo(0.8);
  });

  it.each(["원근", "직교"])("%s 카메라의 부모 변환·줌·렌즈 시프트·롤을 반영하고 행렬을 갱신하지 않는다", lens => {
    const camera = lens === "원근"
      ? new PerspectiveCamera(48, 16 / 9, 0.01, 80)
      : new OrthographicCamera(-4, 5, 3, -2, 0.01, 80);
    camera.coordinateSystem = WebGPUCoordinateSystem;
    camera.zoom = 1.35;
    if (camera instanceof PerspectiveCamera) camera.filmOffset = 3;
    camera.setViewOffset(1600, 900, 120, 80, 1360, 740);
    camera.position.set(0, 2, 3);
    camera.lookAt(0, 0, 0);
    camera.rotateZ(0.6);
    const parent = new Group();
    parent.position.set(2, 0.6, 1);
    parent.rotation.y = Math.PI / 2;
    parent.scale.setScalar(2);
    parent.add(camera);
    parent.updateMatrixWorld(true);
    const matrices = [parent.matrixWorld, camera.matrixWorld, camera.matrixWorldInverse, camera.projectionMatrix, camera.projectionMatrixInverse];
    const before = matrices.map(m => m.clone());
    const update = vi.spyOn(camera, "updateWorldMatrix");
    const refresh = vi.spyOn(camera, "updateMatrixWorld");
    const shift = target(camera, [2, 0.6, 1], [2.32, 0.6, 0.63], [2.3, 0.6, 0.6]);
    expect(shift).toMatchObject({ across: 4, depth: 3 });
    expect(matrices).toEqual(before);
    expect(update).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("90°를 넘는 롤은 화면 좌우만 뒤집고 카메라 쪽 깊이는 유지한다", () => {
    const camera = new PerspectiveCamera(55, 1, 0.05, 20);
    camera.position.set(0, 2, 4);
    camera.lookAt(0, 0, 0);
    camera.rotateZ(2);
    camera.updateMatrixWorld(true);
    expect(target(camera, ground, [0.32, 0, 0.28], [0.3, 0, 0.3])).toMatchObject({ across: -3, depth: 3 });
  });

  it("수직 조감도는 화면 오른쪽 축을 기준으로 양쪽 5cm 경계를 대칭 처리한다", () => {
    const camera = top();
    camera.rotateZ(-Math.PI / 2);
    camera.updateMatrixWorld(true);
    expect(target(camera, ground, [0.15, 0, 0.05], [0.2, 0, 0.1])).toMatchObject({ across: 1, depth: -2 });
  });

  it("바닥 기준 0칸 이동은 입력 좌표 대신 현재 발점의 화면 위치를 돌려준다", () => {
    const camera = top();
    const result = resolveStageFloorTarget(camera, ground, ...project(camera, [0.049, 0, -0.048]));
    expect(result?.shift).toBeNull();
    expect(result?.u).toBeCloseTo(0.5);
    expect(result?.v).toBeCloseTo(0.5);
  });

  it("수평 광선과 수평선 너머를 거부한다", () => {
    for (const camera of [new PerspectiveCamera(), new OrthographicCamera(-1, 1, 1, -1)]) {
      camera.position.set(0, 1, 2);
      camera.updateMatrixWorld(true);
      expect(resolveStageFloorTarget(camera, ground, 0.5, 0.5)).toBeNull();
      expect(resolveStageFloorTarget(camera, ground, 0.5, 0.2)).toBeNull();
      if (camera instanceof OrthographicCamera) expect(resolveStageFloorTarget(camera, ground, 0.5, 0.8)).toBeNull();
    }
  });

  it("원래 발점이 카메라 뒤에 있거나 목표가 반올림 전후 클리핑 범위를 벗어나면 거부한다", () => {
    const camera = new PerspectiveCamera(90, 1, 0.24, 1.56);
    camera.position.set(0, 0.15, 0);
    camera.updateMatrixWorld(true);
    expect(resolveStageFloorTarget(camera, [0, 0, 1], 0.5, 0.6)).toBeNull();
    for (const z of [-0.23, -0.245, -1.555, -1.57]) {
      expect(resolveStageFloorTarget(camera, [0, 0, -1], ...project(camera, [0, 0, z]))).toBeNull();
    }
  });

  it("이동 전후 10m 이상인 대각선·직선 점프와 반올림으로 화면을 벗어나는 이동을 거부한다", () => {
    const camera = top(20);
    for (const [x, z] of [[10, 0], [9.96, 0], [6, 8], [8.04, 5.949]] as const) {
      expect(resolveStageFloorTarget(camera, ground, ...project(camera, [x, 0, z]))).toBeNull();
    }
    expect(target(camera, ground, [9.9, 0, 0], [9.9, 0, 0]).across).toBe(99);
    expect(resolveStageFloorTarget(top(1.06), ground, 1, 0.5)).toBeNull();
    expect(resolveStageFloorTarget(top(), ground, 0, 1)?.shift).toMatchObject({ across: -20, depth: 20 });
  });

  it("비유한 입력·화면 밖 좌표·퇴화하거나 지원하지 않는 카메라는 거부한다", () => {
    for (const [u, v] of [[NaN, 0], [1, Infinity], [-0.001, 1], [0, 1.001]] as const) {
      expect(resolveStageFloorTarget(top(), ground, u, v)).toBeNull();
    }
    expect(resolveStageFloorTarget(top(), [0, NaN, 0], 0.5, 0.5)).toBeNull();
    expect(resolveStageFloorTarget(new Camera(), ground, 0.5, 0.5)).toBeNull();
    const camera = top();
    camera.projectionMatrixInverse.elements[0] = NaN;
    expect(resolveStageFloorTarget(camera, ground, 0.5, 0.5)).toBeNull();
    const other = top();
    other.matrixWorld.makeScale(0, 1, 1);
    expect(resolveStageFloorTarget(other, ground, 0.5, 0.5)).toBeNull();
  });
});
