import { OrthographicCamera, PerspectiveCamera, Vector3, type Camera } from "three";

import type { StagePlanShift } from "./studio-stage-floor-axis";

const epsilon = 1e-9;

function steps(metres: number) {
  // 조감도 끌기와 같이 양쪽을 대칭으로 반올림한다. 역투영 시 5cm 경계의 오차만 흡수한다.
  return Math.sign(metres) * Math.round(Math.abs(metres) * 10 + epsilon) || 0;
}

/** 화면 왼쪽 위가 (0, 0)이다. 최신 촬영 행렬을 읽기만 하고, 실제 이동한 발점을 다시 화면에 표시한다. */
export function resolveStageFloorTarget(
  camera: Camera, origin: readonly [number, number, number], u: number, v: number,
): { shift: StagePlanShift | null; u: number; v: number } | null {
  if (!(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera)
    || ![u, v, ...origin, camera.near, camera.far, camera.zoom].every(Number.isFinite)
    || u < 0 || u > 1 || v < 0 || v > 1 || camera.near < 0 || camera.far <= camera.near || camera.zoom <= 0) return null;
  if (camera instanceof PerspectiveCamera && (camera.near === 0 || !(camera.fov > 0 && camera.fov < 180))) return null;
  for (const matrix of [camera.matrixWorld, camera.matrixWorldInverse, camera.projectionMatrix, camera.projectionMatrixInverse]) {
    const determinant = matrix.determinant();
    if (!Number.isFinite(determinant) || determinant === 0) return null;
  }

  // Three의 뷰 행렬은 부모 배율을 제외한다. 실제 투영의 역변환도 같은 행렬을 기준으로 한다.
  const world = camera.matrixWorldInverse.clone().invert();
  const inDepth = (point: Vector3) => {
    const depth = -point.clone().applyMatrix4(camera.matrixWorldInverse).z;
    return depth > 0 && depth >= camera.near - epsilon && depth <= camera.far + epsilon;
  };
  const foot = new Vector3(...origin);
  if (!inDepth(foot)) return null;
  const pixel = new Vector3(2 * u - 1, 1 - 2 * v, 0.5).applyMatrix4(camera.projectionMatrixInverse);
  const start = camera instanceof OrthographicCamera ? new Vector3(pixel.x, pixel.y, 0) : new Vector3();
  start.applyMatrix4(world);
  const ray = pixel.applyMatrix4(world).sub(start).normalize();
  if (Math.abs(ray.y) <= epsilon) return null;
  const distance = (foot.y - start.y) / ray.y;
  if (!(distance > 0) || !Number.isFinite(distance)) return null;
  const hit = start.addScaledVector(ray, distance);
  if (!inDepth(hit)) return null;
  const dx = hit.x - foot.x, dz = hit.z - foot.z;
  if (Math.hypot(dx, dz) >= 10 - epsilon) return null;

  // 조감도의 깊이축은 카메라 쪽이다. 수직 구도에서는 화면 오른쪽으로 바닥 축을 정한다.
  const back = new Vector3().setFromMatrixColumn(world, 2);
  const screen = new Vector3().setFromMatrixColumn(world, 0);
  const level = Math.hypot(back.x, back.z);
  const acrossAxis = level < 0.001 ? screen.clone().setY(0) : new Vector3(back.z, 0, -back.x);
  if (acrossAxis.lengthSq() <= epsilon ** 2) return null;
  acrossAxis.normalize();
  const toward = { x: -acrossAxis.z || 0, z: acrossAxis.x };
  if (acrossAxis.dot(screen) < -epsilon) acrossAxis.negate();
  const right = { x: acrossAxis.x, z: acrossAxis.z || 0 };
  const across = steps(dx * right.x + dz * right.z);
  const depth = steps(dx * toward.x + dz * toward.z);
  if (Math.hypot(across, depth) >= 100) return null;

  foot.x += (across * right.x + depth * toward.x) / 10;
  foot.z += (across * right.z + depth * toward.z) / 10;
  if (!inDepth(foot)) return null;
  const point = foot.project(camera);
  if (!point.toArray().every(Number.isFinite) || Math.max(Math.abs(point.x), Math.abs(point.y)) > 1 + epsilon) return null;
  return {
    shift: across || depth ? { kind: "plan", right, toward, across, depth } : null,
    u: Math.max(0, Math.min(1, (point.x + 1) / 2)),
    v: Math.max(0, Math.min(1, (1 - point.y) / 2)),
  };
}
