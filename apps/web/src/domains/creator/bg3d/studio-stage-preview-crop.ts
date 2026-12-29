import { Box3, type Camera, Matrix4, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";

import { snapshotStudioBg3dCaptureCamera } from "./studio-bg3d-tile-camera";

/** 원래 화면의 NDC 좌표다. 화면에 걸친 물체의 중심은 화면 밖일 수도 있다. */
export interface StagePreviewCrop {
  readonly zoom: number;
  readonly centerX: number;
  readonly centerY: number;
}

const MIN_SPAN = 1e-10;

// 기울어진 상자가 화면 모서리를 비껴 가면 가로·세로 범위만 겹치기도 한다.
// 화면의 두 축은 호출부에서 검사하고, 여기서는 투영된 모서리의 법선으로 분리축을 확인한다.
function overlapsScreen(points: readonly Vector3[]): boolean {
  for (const [index, a] of points.entries()) {
    for (const bit of [1, 2, 4]) {
      if (index & bit) continue;
      const b = points[index | bit];
      if (!b) return false;
      const x = b.y - a.y, y = a.x - b.x;
      const radius = Math.abs(x) + Math.abs(y);
      if (!radius) continue;
      let min = Infinity, max = -Infinity;
      for (const point of points) {
        const distance = point.x * x + point.y * y;
        min = Math.min(min, distance);
        max = Math.max(max, distance);
      }
      if (min >= radius || max <= -radius || max - min <= MIN_SPAN * radius) return false;
    }
  }
  return true;
}

/** 직전 화면의 행렬만 읽는다. 카메라와 부모의 월드 행렬을 갱신하지 않는다. */
export function resolveStagePreviewCrop(camera: Camera, bounds: Box3): StagePreviewCrop | null {
  if (!(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera)
    || camera.reversedDepth || bounds.isEmpty() || !Number.isFinite(camera.near) || !Number.isFinite(camera.far)
    || (camera instanceof PerspectiveCamera && camera.near <= 0)) return null;
  for (const matrix of [camera.projectionMatrix, camera.matrixWorld, camera.matrixWorldInverse]) {
    const determinant = matrix.determinant();
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-20) return null;
  }

  const projected = new Box3();
  const points: Vector3[] = [];
  for (let index = 0; index < 8; index++) {
    const point = new Vector3(
      (index & 1 ? bounds.max : bounds.min).x,
      (index & 2 ? bounds.max : bounds.min).y,
      (index & 4 ? bounds.max : bounds.min).z,
    ).applyMatrix4(camera.matrixWorldInverse);
    if (!(-point.z > Math.max(0, camera.near) && -point.z < camera.far)) return null;
    point.applyMatrix4(camera.projectionMatrix);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) return null;
    projected.expandByPoint(point);
    points.push(point);
  }

  const { min, max } = projected;
  if (min.x >= 1 || max.x <= -1 || min.y >= 1 || max.y <= -1) return null;
  const width = max.x - min.x, height = max.y - min.y;
  // NDC 전체 폭과 높이는 각각 2다. 최소 배율로도 여백을 지킬 수 없으면 확대하지 않는다.
  const zoom = Math.min(6, 2 * 0.8 / Math.max(width, height));
  if (width <= MIN_SPAN || height <= MIN_SPAN || zoom < 1.15 || !overlapsScreen(points)) return null;
  return Object.freeze({ zoom, centerX: (min.x + max.x) / 2, centerY: (min.y + max.y) / 2 });
}

const previews = new WeakMap<Camera, { crop: StagePreviewCrop; projection: Matrix4; display: Camera }>();

/** 렌더와 표면 선택에 같은 사본을 쓴다. 구도가 바뀌면 원본에서 다시 시작한다. */
export function stagePreviewCamera(camera: Camera, crop: StagePreviewCrop): Camera {
  const saved = previews.get(camera);
  if (saved?.crop === crop && saved.projection.equals(camera.projectionMatrix)
    && saved.display.matrixWorld.equals(camera.matrixWorld)
    && saved.display.matrixWorldInverse.equals(camera.matrixWorldInverse)
    && saved.display.layers.mask === camera.layers.mask
    && saved.display.coordinateSystem === camera.coordinateSystem) return saved.display;

  const display = snapshotStudioBg3dCaptureCamera(camera);
  const { zoom, centerX, centerY } = crop;
  // 출력 타일은 원본 내부의 정수 픽셀만 허용한다. 화면 확대는 모서리 밖의 여백과 소수점 중심도 보존한다.
  const transform = new Matrix4().makeScale(zoom, zoom, 1).setPosition(-centerX * zoom, -centerY * zoom, 0);
  display.projectionMatrix.premultiply(transform);
  display.projectionMatrixInverse.copy(display.projectionMatrix).invert();
  previews.set(camera, { crop, projection: camera.projectionMatrix.clone(), display });
  return display;
}
