import { Box3, Mesh, SkinnedMesh, Vector3, type Material, type Object3D } from "three";

import type { VRM } from "@pixiv/three-vrm";

type Side = "left" | "right";

export interface StudioBg3dVrmSoleTarget {
  readonly scene: Object3D;
  readonly humanoid?: Pick<VRM["humanoid"], "getRawBoneNode">;
}

/** 같은 신발이라도 종아리에 붙인 부츠 몸통은 밑창이 아니다. */
function projectedShoeRoot(mesh: Mesh): Side | "shaft" | null {
  for (let node: Object3D | null = mesh; node; node = node.parent) {
    if (!node.name.startsWith("wardrobe:shoes:") || node.parent?.name.startsWith("wardrobe:shoes:")) continue;
    if (node.name.endsWith(":leftFoot")) return "left";
    if (node.name.endsWith(":rightFoot")) return "right";
    return "shaft";
  }
  return null;
}

function isDrawn(material: Material | undefined) {
  return material?.visible && material.colorWrite && !(material.transparent && material.opacity <= 0);
}

/** drawRange와 재질 그룹이 겹치는 완전한 삼각형의 정점만 한 번씩 방문한다. */
export function visitStudioBg3dDrawnVertices(mesh: Mesh, visit: (vertex: number) => void) {
  const { geometry, material } = mesh;
  const positions = geometry.getAttribute("position");
  if (!positions || positions.itemSize !== 3) return;
  const { index, drawRange } = geometry;
  const count = index?.count ?? positions.count;
  const start = Math.max(0, drawRange.start);
  const end = Math.min(count, drawRange.start + drawRange.count);
  if (!(start < end)) return;
  const seen = index || Array.isArray(material) ? new Uint8Array(positions.count) : null;
  const range = (from: number, until: number) => {
    const first = Math.max(start, from);
    const stop = Math.min(end, until);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(stop)) return;
    const limit = stop - (stop - first) % 3;
    for (let offset = first; offset < limit; offset++) {
      const vertex = index ? index.getX(offset) : offset;
      if (!Number.isInteger(vertex) || vertex < 0 || vertex >= positions.count || seen?.[vertex]) continue;
      if (seen) seen[vertex] = 1;
      visit(vertex);
    }
  };
  if (Array.isArray(material)) {
    for (const group of geometry.groups) {
      if (isDrawn(material[group.materialIndex ?? 0])) range(group.start, group.start + group.count);
    }
  } else if (isDrawn(material)) range(start, end);
}

function footInfluence(mesh: SkinnedMesh, sides: ReadonlyMap<Object3D, Side>) {
  const joints = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  const count = mesh.geometry.getAttribute("position")?.count;
  const skeleton = mesh.skeleton;
  if (!skeleton || !joints || !weights || joints.itemSize !== 4 || weights.itemSize !== 4
    || joints.count !== count || weights.count !== count) return null;
  const feet = skeleton.bones.map(bone => sides.get(bone));
  return (vertex: number): Side | null | "invalid" => {
    let left = 0, right = 0, total = 0;
    for (let slot = 0; slot < 4; slot++) {
      const weight = weights.getComponent(vertex, slot);
      if (weight === 0) continue;
      const joint = joints.getComponent(vertex, slot);
      if (!(weight > 0 && weight <= 1) || !Number.isInteger(joint)
        || !skeleton.bones[joint] || !skeleton.boneInverses[joint]) return "invalid";
      if (feet[joint] === "left") left += weight;
      if (feet[joint] === "right") right += weight;
      total += weight;
    }
    // 정강이·옷자락에 조금 섞인 발 가중치는 제외한다. 발목과 발끝은 같은 쪽끼리 합산한다.
    if (Math.abs(total - 1) > 0.01) return "invalid";
    if (left > right && left >= total / 2) return "left";
    if (right > left && right >= total / 2) return "right";
    return null;
  };
}

/** 포즈·체형·배치가 적용된 월드 좌표에서 전신 경계와 양발 지지점을 한 번에 잰다. */
export function measureStudioBg3dVrmSoles(vrm: StudioBg3dVrmSoleTarget, includeProjectedShoes: boolean) {
  const sides = new Map<Object3D, Side>();
  for (const side of ["left", "right"] as const) {
    for (const joint of ["Foot", "Toes"] as const) {
      const bone = vrm.humanoid?.getRawBoneNode(`${side}${joint}`);
      if (bone) sides.set(bone, side);
    }
  }
  const bounds = new Box3();
  const wardrobe = { left: new Box3(), right: new Box3() };
  const skin: Record<Side, Vector3 | null> = { left: null, right: null };
  const point = new Vector3();
  vrm.scene.updateMatrixWorld(true);
  vrm.scene.traverseVisible(mesh => {
    if (!(mesh instanceof Mesh)) return;
    const shoe = projectedShoeRoot(mesh);
    const influence = mesh instanceof SkinnedMesh ? footInfluence(mesh, sides) : null;
    if (mesh instanceof SkinnedMesh && !influence) return;
    visitStudioBg3dDrawnVertices(mesh, vertex => {
      const side = influence?.(vertex);
      if (side === "invalid") return;
      mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld);
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) return;
      bounds.expandByPoint(point);
      if (shoe) {
        if (includeProjectedShoes && shoe !== "shaft") wardrobe[shoe].expandByPoint(point);
      } else if (side) {
        const lowest = skin[side];
        if (!lowest) skin[side] = point.clone();
        else if (point.y < lowest.y) lowest.copy(point);
      }
    });
  });
  function sole(side: Side) {
    const shoe = wardrobe[side];
    if (!shoe.isEmpty()) return { point: shoe.getCenter(new Vector3()).setY(shoe.min.y), projected: true };
    const point = skin[side];
    return point ? { point, projected: false } : null;
  }
  return { bounds, left: sole("left"), right: sole("right") };
}
