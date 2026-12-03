import { Box3, BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, Ray, Triangle, Vector3 } from "three";
import { MeshBVH } from "three-mesh-bvh";

import type { Object3D } from "three";
import type { GripMeshSolid } from "./studio-vrm-grip-body-surface";

/** 손잡이 구멍과 컵 테두리를 채우지 않고, 실제 GLB의 삼각형과 옷감 사이에서만 간섭을 판정한다. */
export function* mugCollisionSolid(root: Object3D): Generator<void, GripMeshSolid[]> {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert(), solids: GripMeshSolid[] = [], parts: Mesh[] = [];
  const point = new Vector3();
  root.traverseVisible(node => { if (node instanceof Mesh) parts.push(node); });
  for (const node of parts) {
    yield;
    const positions: number[] = [];
    const geometry: BufferGeometry = node.geometry;
    const vertices = geometry.getAttribute("position");
    if (!vertices) continue;
    const transform = new Matrix4().multiplyMatrices(inverse, node.matrixWorld);
    for (let i = 0; i < vertices.count; i++) {
      if (i % 256 === 0) yield;
      point.fromBufferAttribute(vertices, i).applyMatrix4(transform);
      positions.push(point.x, point.y, point.z);
    }
    const local = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(positions, 3));
    if (geometry.index) local.setIndex(geometry.index.clone());
    yield;
    const tree = new MeshBVH(local);
    const candidate = new Triangle(), region = new Box3();
    solids.push({
      bounds: tree.getBoundingBox(new Box3()),
      intersects(triangle, offset) {
        candidate.copy(triangle);
        candidate.a.sub(offset); candidate.b.sub(offset); candidate.c.sub(offset);
        region.makeEmpty().expandByPoint(candidate.a).expandByPoint(candidate.b).expandByPoint(candidate.c);
        return tree.shapecast({
          intersectsBounds: box => region.intersectsBox(box),
          intersectsTriangle: face => face.intersectsTriangle(candidate),
        });
      },
    });
  }
  return solids;
}

/** 치마 안쪽에 완전히 들어간 컵은 외벽 교선이 없어도 정면 원고에서 가려진다. */
export function mugFrontClearance(root: Object3D, front: Vector3): GripMeshSolid | null {
  const body = root.getObjectByName("Mug_CeramicBody");
  if (!(body instanceof Mesh)) return null;
  body.updateWorldMatrix(true, false);
  const geometry: BufferGeometry = body.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const local = new Matrix4().copy(root.matrixWorld).invert().multiply(body.matrixWorld);
  const bodyBounds = geometry.boundingBox?.clone().applyMatrix4(local);
  if (!bodyBounds || bodyBounds.isEmpty()) return null;
  const center = bodyBounds.getCenter(new Vector3()), size = bodyBounds.getSize(new Vector3());
  // 중심에서 외벽까지의 반지름에 컵 지름 하나를 더한 범위 안에서 옷의 안쪽 면만 검사한다.
  const reach = 1.5 * Math.max(size.x, size.z);
  const bounds = new Box3().setFromPoints([center, center.clone().addScaledVector(front, reach)]);
  const ray = new Ray(center.clone(), front), hit = new Vector3();
  return {
    bounds,
    intersects(triangle, offset) {
      ray.origin.copy(center).add(offset);
      return ray.intersectTriangle(triangle.c, triangle.b, triangle.a, true, hit) !== null
        && ray.origin.distanceToSquared(hit) <= reach * reach;
    },
  };
}
