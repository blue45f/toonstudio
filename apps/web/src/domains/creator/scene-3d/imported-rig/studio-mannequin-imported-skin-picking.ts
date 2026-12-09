import { Bone, SkinnedMesh, type BufferAttribute, type InterleavedBufferAttribute, type Intersection } from "three";

import type { StudioMannequinJointId } from "../studio-mannequin-model";

// 파일의 userData를 신뢰하지 않고 이 세션이 등록한 실제 skin만 처리한다.
const registrations = new WeakMap<SkinnedMesh, ReadonlyMap<number, StudioMannequinJointId>>();

export function registerStudioMannequinImportedSkinPicking(mesh: SkinnedMesh, mapping: ReadonlyMap<StudioMannequinJointId, Bone>) {
  const semantics = new Map<Bone, StudioMannequinJointId>([...mapping].map(([id, bone]) => [bone, id]));
  const indices = new Map<number, StudioMannequinJointId>();
  for (const [index, bone] of mesh.skeleton.bones.entries()) {
    let current: Bone | null = bone;
    while (current) {
      const id = semantics.get(current);
      if (id) { indices.set(index, id); break; }
      current = current.parent instanceof Bone ? current.parent : null;
    }
  }
  registrations.set(mesh, indices);
  return () => { if (registrations.get(mesh) === indices) registrations.delete(mesh); };
}

function values(attribute: BufferAttribute | InterleavedBufferAttribute, index: number) {
  return [attribute.getX(index), attribute.getY(index), attribute.getZ(index), attribute.getW(index)];
}

/** undefined는 외부 skin 아님, null은 등록된 skin에서 관절을 증명할 수 없는 hit이다. */
export function resolveStudioMannequinImportedSkinPickedJoint(hit?: Intersection): StudioMannequinJointId | null | undefined {
  if (!(hit?.object instanceof SkinnedMesh)) return undefined;
  const mapping = registrations.get(hit.object);
  if (!mapping) return undefined;
  const { face, barycoord } = hit;
  if (!face || !barycoord) return null;
  if (Math.abs(barycoord.x + barycoord.y + barycoord.z - 1) > 1e-6) return null;
  const weightAttribute = hit.object.geometry.getAttribute("skinWeight"), indexAttribute = hit.object.geometry.getAttribute("skinIndex");
  if (!weightAttribute || !indexAttribute || weightAttribute.itemSize !== 4 || indexAttribute.itemSize !== 4) return null;
  const accumulated = new Map<StudioMannequinJointId, number>();
  for (const [vertex, fraction] of [[face.a, barycoord.x], [face.b, barycoord.y], [face.c, barycoord.z]] as const) {
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= weightAttribute.count || vertex >= indexAttribute.count
      || !Number.isFinite(fraction) || fraction < -1e-6 || fraction > 1 + 1e-6) return null;
    const weights = values(weightAttribute, vertex), indices = values(indexAttribute, vertex);
    const totalWeight = weights.reduce((total, weight) => total + weight, 0);
    if (!Number.isFinite(totalWeight) || totalWeight <= 1e-7 || totalWeight > 1 + 1e-5) return null;
    for (let component = 0; component < 4; component += 1) {
      const index = indices[component], weight = weights[component];
      if (index === undefined || weight === undefined || !Number.isInteger(index) || index < 0
        || index >= hit.object.skeleton.bones.length || !Number.isFinite(weight) || weight < 0 || weight > 1) return null;
      const id = mapping.get(index);
      if (!id && weight > 0) return null;
      if (id && weight > 0) accumulated.set(id, (accumulated.get(id) ?? 0) + weight * Math.max(0, fraction));
    }
  }
  let best: StudioMannequinJointId | null = null, bestWeight = 0;
  for (const [id, weight] of accumulated) if (weight > bestWeight) { best = id; bestWeight = weight; }
  return best;
}
