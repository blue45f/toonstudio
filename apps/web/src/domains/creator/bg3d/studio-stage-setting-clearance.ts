import { Box3, Matrix4, Mesh, Ray, Triangle, Vector3, type Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

export interface SettingSubject {
  readonly feet: Vector3;
  /** 점프한 인물의 배경을 맞출 지면. 몸과 시야의 충돌은 실제 발 위치로 검사한다. */
  readonly floorY?: number;
  readonly head: Vector3;
  readonly chest: Vector3;
  readonly hips: Vector3;
  readonly hands: readonly Vector3[];
}

function protect(subject: SettingSubject, camera: StudioBg3dCameraSettings) {
  const { feet, floorY = feet.y, head, hips, chest, hands } = subject;
  const eye = new Vector3(...camera.position);
  const forward = new Vector3(...camera.target).sub(eye).normalize();
  const side = new Vector3(-forward.z, 0, forward.x).normalize();
  const size = head.y - feet.y;
  const box = new Box3().setFromPoints([feet, hips, chest, head]).expandByScalar(0.105 * size);
  box.min.y = feet.y + 0.045;
  const handsBounds = hands.map(p => new Box3().setFromCenterAndSize(p, new Vector3(0.12, 0.12, 0.12)));
  const floor = new Ray(feet.clone().setY(feet.y + 0.2), new Vector3(0, -1, 0));
  const sight = [head, chest].flatMap((point, i) => [-1, 0, 1].map(offset => {
    const target = point.clone().addScaledVector(side, offset * size * (i ? 0.095 : 0.055));
    const depth = target.clone().sub(eye).dot(forward);
    const origin = camera.projection === "orthographic" ? target.clone().addScaledVector(forward, -depth) : eye;
    const ray = new Ray(origin, target.clone().sub(origin).normalize());
    const interval = new Box3().setFromPoints([origin, target]);
    return { ray, interval, distanceSq: target.distanceToSquared(origin), depth };
  }));
  const range = new Box3().copy(box);
  for (const item of handsBounds) range.union(item);
  for (const item of sight) range.union(item.interval);
  range.min.y = Math.min(range.min.y, floorY - 0.5);
  return { box, handsBounds, sight, range, floor, floorY, ground: -Infinity };
}

/** 캐시의 정점과 행렬을 그대로 두고 배치 예정 위치의 삼각형만 검사한다. */
export function stageSettingHasClearance(
  subjects: readonly SettingSubject[],
  camera: StudioBg3dCameraSettings,
  settings: readonly { root: Object3D; model: Pick<BgCustomModelInstance, "position" | "scale" | "rotation"> }[],
): boolean {
  const guards = subjects.map(subject => protect(subject, camera));
  if (!guards.length || guards.some(g => g.sight.some(item => !(item.depth > 0)))) return false;
  const triangle = new Triangle(), bounds = new Box3(), hit = new Vector3();
  const range = guards.reduce((area, item) => area.union(item.range), new Box3());
  function blocks() {
    const { a, b, c } = triangle;
    bounds.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
    for (const guard of guards) {
      if (!guard.range.intersectsBox(bounds)) continue;
      if (guard.box.intersectsBox(bounds) && guard.box.intersectsTriangle(triangle)) return true;
      for (const hand of guard.handsBounds) {
        if (hand.intersectsBox(bounds) && hand.intersectsTriangle(triangle)) return true;
      }
      for (const { interval, ray, distanceSq } of guard.sight) {
        if (interval.intersectsBox(bounds) && ray.intersectTriangle(a, b, c, false, hit)
          && hit.distanceToSquared(ray.origin) < distanceSq) return true;
      }
      if (guard.floor.intersectTriangle(a, b, c, false, hit)) guard.ground = Math.max(guard.ground, hit.y);
    }
    return false;
  }
  for (const { root, model } of settings) {
    const matrix = new Matrix4().makeRotationY(model.rotation[1])
      .scale(new Vector3(...model.scale)).setPosition(...model.position);
    const parts: Mesh[] = [];
    root.traverseVisible(node => {
      if (node instanceof Mesh) parts.push(node);
    });
    if (!parts.length || root.parent) return false;
    root.updateWorldMatrix(false, true);
    for (const mesh of parts) {
      const { geometry } = mesh;
      const attribute = geometry.getAttribute("position"), index = geometry.index;
      const count = index?.count ?? attribute?.count;
      if (!attribute || !count || count % 3 || "isInstancedMesh" in mesh || "isSkinnedMesh" in mesh) return false;
      const world = new Matrix4().multiplyMatrices(matrix, mesh.matrixWorld);
      if (geometry.boundingBox && !geometry.boundingBox.clone().applyMatrix4(world).intersectsBox(range)) continue;
      // 대부분의 배경은 인물 뒤에 있다. 같은 경계 밖에 있는 세 꼭짓점은 정밀 검사에서 제외한다.
      const { min, max } = range;
      const masks = new Uint8Array(attribute.count);
      const vertices = new Float64Array(attribute.count * 3);
      const point = new Vector3();
      for (let i = 0; i < attribute.count; i++) {
        point.fromBufferAttribute(attribute, i).applyMatrix4(world);
        if (!Number.isFinite(point.x + point.y + point.z)) return false;
        masks[i] = (point.x < min.x ? 1 : point.x > max.x ? 2 : 0)
          | (point.y < min.y ? 4 : point.y > max.y ? 8 : 0)
          | (point.z < min.z ? 16 : point.z > max.z ? 32 : 0);
        point.toArray(vertices, i * 3);
      }
      for (let i = 0; i < count; i += 3) {
        const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
        if (a >= attribute.count || b >= attribute.count || c >= attribute.count) return false;
        if (masks[a] & masks[b] & masks[c]) continue;
        triangle.a.fromArray(vertices, a * 3);
        triangle.b.fromArray(vertices, b * 3);
        triangle.c.fromArray(vertices, c * 3);
        if (blocks()) return false;
      }
    }
  }
  // 앞에 바닥판이 없는 파사드라면 작업 공간의 기본 지면이 발판이다.
  return guards.every(({ floorY, ground }) => Math.abs(floorY - (ground === -Infinity ? 0 : ground)) <= 0.045);
}
