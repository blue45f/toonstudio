import { Box3, Matrix4, Object3D, Vector3 } from "three";

interface Footprint {
  readonly center: Vector3;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

const footprints = new WeakMap<Object3D, Footprint>();

/** 모델 측정에서 이미 얻은 바닥점을 재사용한다. 선택 테두리나 자식 소품은 경계에 넣지 않는다. */
export function rememberStageModelFootprint(group: Object3D, bounds: Box3): void {
  const size = bounds.getSize(new Vector3());
  const matrix = group.matrixWorld;
  const scale = new Vector3().setFromMatrixScale(matrix);
  if (bounds.isEmpty() || ![...scale, ...size].every(value => Number.isFinite(value) && value > 0)) {
    footprints.delete(group);
    return;
  }
  const center = bounds.getCenter(new Vector3());
  center.y = bounds.min.y;
  center.applyMatrix4(matrix.clone().invert());
  // 연출용 평면에는 발밑의 좁은 면이 필요하다. 회전된 물체의 긴 축은 짧은 축과 구분한다.
  const across = Math.abs(matrix.elements[0]) >= Math.abs(matrix.elements[2]);
  footprints.set(group, {
    center,
    width: (across ? size.x : size.z) / scale.x,
    depth: (across ? size.z : size.x) / scale.z,
    height: size.y / scale.y,
  });
}

/** 수직으로 세운 모델의 바닥 그림자만 계산한다. 고정된 방·인물 수에 비례하며 정점 수와 무관하다. */
export function writeStageContactMatrix(
  group: Object3D, character: boolean, matrix: Matrix4, point: Vector3,
): boolean {
  const footprint = footprints.get(group);
  if (!footprint || !group.visible) return false;
  group.updateWorldMatrix(true, false);
  const world = group.matrixWorld;
  const e = world.elements;
  const scaleX = Math.hypot(e[0], e[2]), scaleZ = Math.hypot(e[8], e[10]);
  if (!(scaleX > 0 && scaleZ > 0 && e[5] > 0) || Math.hypot(e[4], e[6]) > e[5] * 0.02) return false;
  point.copy(footprint.center).applyMatrix4(world);
  if (!Number.isFinite(point.lengthSq()) || point.y < -0.045 || point.y > 0.12) return false;
  const height = footprint.height * e[5];
  const width = character ? height * 0.52 : footprint.width * scaleX * 1.55;
  const depth = character ? height * 0.28 : footprint.depth * scaleZ * 1.75;
  if (!(width > 0 && width < 20 && depth > 0 && depth < 20)) return false;
  // 평면 변환을 위해 회전한 XZ 축을 직접 기록해 드래그하는 동안 임시 배열을 만들지 않는다.
  const x = e[0] / scaleX, z = e[2] / scaleX;
  matrix.set(
    x * width, z * depth, 0, point.x,
    0, 0, 1, -0.001,
    z * width, -x * depth, 0, point.z,
    0, 0, 0, 1,
  );
  return true;
}
