import {
  Box3, Camera, Group, OrthographicCamera, PerspectiveCamera, Raycaster, Vector2, Vector3, WebGPUCoordinateSystem,
} from "three";
import { describe, expect, it } from "vitest";

import { resolveStagePreviewCrop, stagePreviewCamera } from "./studio-stage-preview-crop";

function resolve(camera: Camera, box: Box3) {
  const crop = resolveStagePreviewCrop(camera, box);
  if (!crop) throw new Error("화면에 보이는 대상의 확대 범위가 없어요.");
  return crop;
}

function state(camera: PerspectiveCamera | OrthographicCamera) {
  return {
    position: camera.position.toArray(), orientation: camera.quaternion.toArray(),
    local: camera.matrix.toArray(), world: camera.matrixWorld.toArray(), view: camera.matrixWorldInverse.toArray(),
    projection: camera.projectionMatrix.toArray(), inverse: camera.projectionMatrixInverse.toArray(),
    lens: camera.view && { ...camera.view }, zoom: camera.zoom, layers: camera.layers.mask,
    auto: [camera.matrixAutoUpdate, camera.matrixWorldAutoUpdate, camera.matrixWorldNeedsUpdate],
  };
}

function corners({ min, max }: Box3) {
  return [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y => [min.z, max.z].map(z => new Vector3(x, y, z))));
}

describe("선택 물체의 화면 확대", () => {
  it.each(["원근", "직교"] as const)("%s 카메라의 부모·렌즈 이동을 보존하고 확대 화면에서 같은 표면을 짚는다", kind => {
    const camera = kind === "원근"
      ? new PerspectiveCamera(50, 375 / 205, 0.1, 80)
      : new OrthographicCamera(-3, 5, 2, -2.5, 0.1, 80);
    if (kind === "직교") camera.coordinateSystem = WebGPUCoordinateSystem;
    camera.zoom = 1.1;
    camera.setViewOffset(375, 205, 18, -7, 375, 205);
    camera.position.z = 5;
    camera.layers.enable(4);
    const parent = new Group();
    parent.position.set(0.4, 0.2, 0.5);
    parent.rotation.y = 0.09;
    parent.add(camera);
    parent.updateMatrixWorld(true);
    const box = new Box3(new Vector3(-0.2, -0.6, -0.3), new Vector3(0.4, 0.8, 0.3));
    const before = state(camera), original = box.clone();
    const crop = resolve(camera, box);
    expect(crop.zoom).toBeGreaterThanOrEqual(1.15);
    expect(crop.zoom).toBeLessThanOrEqual(6);
    const display = stagePreviewCamera(camera, crop);
    expect(display).not.toBe(camera);
    expect(display.parent).toBeNull();
    expect(display.coordinateSystem).toBe(camera.coordinateSystem);
    expect(display.layers.mask).toBe(camera.layers.mask);
    display.updateMatrixWorld(true);
    const extent = new Box3();
    const ray = new Raycaster();
    for (const point of corners(box)) {
      const full = point.clone().project(camera);
      const detail = point.clone().project(display);
      extent.expandByPoint(detail);
      expect(detail.x).toBeCloseTo((full.x - crop.centerX) * crop.zoom, 11);
      expect(detail.y).toBeCloseTo((full.y - crop.centerY) * crop.zoom, 11);
      expect(detail.z).toBeCloseTo(full.z, 11);
      expect(detail.clone().unproject(display).distanceTo(point)).toBeLessThan(1e-9);
      ray.setFromCamera(new Vector2(detail.x, detail.y), display);
      expect(ray.ray.distanceToPoint(point)).toBeLessThan(1e-9);
    }
    expect(extent.min.x + extent.max.x).toBeCloseTo(0, 11);
    expect(extent.min.y + extent.max.y).toBeCloseTo(0, 11);
    expect(Math.max(extent.max.x, extent.max.y)).toBeCloseTo(0.8, 11);
    expect(stagePreviewCamera(camera, crop)).toBe(display);
    expect(state(camera)).toEqual(before);
    expect(camera.parent).toBe(parent);
    expect(box.equals(original)).toBe(true);
  });

  it("화면 모서리에 걸친 얇은 표면도 끝까지 담고 확대는 6배로 제한한다", () => {
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
    const box = new Box3(new Vector3(0.94, 0.95, -2), new Vector3(1.06, 1.13, -2));
    const crop = resolve(camera, box);
    expect(crop.zoom).toBe(6);
    expect(crop.centerX).toBeCloseTo(1);
    expect(crop.centerY).toBeCloseTo(1.04);
    const display = stagePreviewCamera(camera, crop);
    for (const point of corners(box)) {
      const screen = point.project(display);
      expect(Math.max(Math.abs(screen.x), Math.abs(screen.y))).toBeLessThanOrEqual(0.8);
    }
  });

  it("기울어진 물체가 화면 모서리를 실제로 가로지를 때만 허용한다", () => {
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
    camera.rotation.z = Math.PI / 4;
    camera.updateMatrixWorld();
    const box = new Box3(new Vector3(-0.32, 1.5, -3), new Vector3(0.32, 1.55, -2));
    expect(resolveStagePreviewCrop(camera, box)).toBeNull();
    box.translate(new Vector3(0, -0.2, 0));
    expect(resolveStagePreviewCrop(camera, box)).not.toBeNull();
  });

  it("투영이나 시점이 바뀌면 확대를 누적하지 않고 새 행렬로 표시한다", () => {
    const camera = new PerspectiveCamera(60, 1.6, 0.1, 50);
    const box = new Box3(new Vector3(0.1, 0.2, -5), new Vector3(1.7, 0.7, -4));
    const crop = resolve(camera, box);
    const initial = stagePreviewCamera(camera, crop);
    expect(box.max.clone().project(initial).x).toBeCloseTo(0.8, 11);
    const before = initial.projectionMatrix.clone();
    camera.zoom = 1.5;
    camera.updateProjectionMatrix();
    expect(stagePreviewCamera(camera, crop).projectionMatrix.equals(before)).toBe(false);
    camera.position.x = 0.1;
    camera.updateMatrixWorld(true);
    const display = stagePreviewCamera(camera, crop);
    expect(display.matrixWorld.equals(camera.matrixWorld)).toBe(true);
    const current = box.max.clone().project(camera);
    expect(box.max.clone().project(display).x).toBeCloseTo((current.x - crop.centerX) * crop.zoom, 11);
  });

  it("퇴화한 경계와 화면 밖·카메라 뒤·근평면 교차·여백 부족은 거절한다", () => {
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
    for (const box of [
      new Box3(),
      new Box3(new Vector3(-0.1, NaN, -2), new Vector3(0.1, 0.1, -1)),
      new Box3(new Vector3(0, 0, -2), new Vector3(0, 0, -1)),
      new Box3(new Vector3(1, -0.1, -2), new Vector3(1.4, 0.1, -1)),
      new Box3(new Vector3(-0.1, -0.1, 1), new Vector3(0.1, 0.1, 2)),
      new Box3(new Vector3(-0.1, -0.1, -22), new Vector3(0.1, 0.1, -21)),
      new Box3(new Vector3(-0.1, -0.1, -2), new Vector3(0.1, 0.1, -0.05)),
      new Box3(new Vector3(-0.7, -0.2, -2), new Vector3(0.7, 0.2, -1)),
    ]) expect(resolveStagePreviewCrop(camera, box)).toBeNull();
    const perspective = new PerspectiveCamera(50, 1, 0.1, 20);
    const crossing = new Box3(new Vector3(-0.01, -0.01, -1), new Vector3(0.01, 0.01, -0.08));
    expect(resolveStagePreviewCrop(perspective, crossing)).toBeNull();
    const visible = crossing.translate(new Vector3(0, 0, -1));
    expect(resolveStagePreviewCrop(new Camera(), visible)).toBeNull();
    perspective.projectionMatrix.makeScale(0, 1, 1);
    expect(resolveStagePreviewCrop(perspective, visible)).toBeNull();
  });
});
