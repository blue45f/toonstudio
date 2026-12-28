import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  buildStudioVrmSkinnedGarment, disposeStudioVrmSkinnedGarment, planStudioVrmGarmentSkinInfluences,
  type StudioVrmGarmentSkinBone,
} from "./studio-vrm-skinned-garment";
import {
  buildGarmentParts, FALLBACK_WARDROBE_METRICS, type GarmentPart, type WardrobeMetrics,
} from "./studio-vrm-wardrobe";

// 루미의 좌우 뼈 길이와 길이가 다른 위아래 조각을 그대로 사용한다.
const metrics: WardrobeMetrics = {
  ...FALLBACK_WARDROBE_METRICS,
  shoulderW: 0.21711, hipW: 0.15431,
  upperArm: { left: { len: 0.21985, axis: [1, 0, 0] }, right: { len: 0.21985, axis: [-1, 0, 0] } },
  lowerArm: { left: { len: 0.21469, axis: [1, 0, 0] }, right: { len: 0.21469, axis: [-1, 0, 0] } },
  upperLeg: { left: { len: 0.35298, axis: [0, -1, 0] }, right: { len: 0.35298, axis: [0, -1, 0] } },
  lowerLeg: { left: { len: 0.41549, axis: [0, -1, 0] }, right: { len: 0.41549, axis: [0, -1, 0] } },
};

const outfits = [
  ["cardigan", "Arm", "left"], ["pants", "Leg", "right"],
  ["sweater", "Arm", "right"], ["wide", "Leg", "left"],
  ["hoodie", "Arm", "left"], ["jeans", "Leg", "right"],
] as const;

function weight(part: GarmentPart, t: number, available: Set<StudioVrmGarmentSkinBone>, bone: StudioVrmGarmentSkinBone) {
  const range = part.skinJointRange;
  if (!range) throw new Error("관절 측정 구간을 찾지 못했어요.");
  const y = THREE.MathUtils.lerp(range[0], range[1], t);
  const entries = planStudioVrmGarmentSkinInfluences(part, y, available);
  expect(entries.reduce((sum, entry) => sum + entry.weight, 0)).toBeCloseTo(1, 8);
  return entries.find(entry => entry.bone === bone)?.weight ?? 0;
}

function vertices(geometry: THREE.BufferGeometry, material: number) {
  const group = geometry.groups.find(entry => entry.materialIndex === material);
  const index = geometry.index;
  if (!index || !group) throw new Error("재질별 면을 찾지 못했어요.");
  const result = new Set<number>();
  for (let i = group.start; i < group.start + group.count; i++) result.add(index.getX(i));
  return result;
}

describe("팔꿈치와 무릎을 덮는 옷의 이음새", () => {
  it.each(outfits)("%s의 %s 관절을 구부려도 양쪽 옷감이 같은 단면을 유지한다", (item, limb, side) => {
    const upperName = `${side}Upper${limb}` as const;
    const lowerName = `${side}Lower${limb}` as const;
    const parts = buildGarmentParts(item, metrics, 1);
    const upper = parts.find(part => part.bone === upperName && part.skinJointRange);
    const lower = parts.find(part => part.bone === lowerName && part.skinJointRange);
    if (!upper || !lower) throw new Error("관절 양쪽의 옷감을 찾지 못했어요.");

    const available = new Set<StudioVrmGarmentSkinBone>([upperName, lowerName, `${side}Shoulder`, `${side}Foot`, `${side}Hand`]);
    expect(weight(upper, 0, available, upperName)).toBe(1);
    expect(weight(upper, 0.75, available, lowerName)).toBeCloseTo(0, 7);
    expect(weight(upper, 0.875, available, lowerName)).toBeCloseTo(0.15625, 7);
    expect(weight(upper, 1, available, lowerName)).toBeCloseTo(0.5, 7);
    expect(weight(lower, 0, available, lowerName)).toBeCloseTo(0.5, 7);
    expect(weight(lower, 0.125, available, lowerName)).toBeCloseTo(0.84375, 7);
    expect(weight(lower, 0.25, available, lowerName)).toBeCloseTo(1, 7);
    expect(weight(lower, 1, available, lowerName)).toBe(1);
    expect(weight(upper, 1, new Set([upperName]), upperName)).toBe(1);

    const root = new THREE.Group();
    const parent = new THREE.Bone();
    const child = new THREE.Bone();
    const segment = limb === "Arm" ? metrics.upperArm[side] : metrics.upperLeg[side];
    child.position.set(...segment.axis).multiplyScalar(segment.len);
    // 로컬 좌표축이 다른 모델도 한 링을 사용해야 한다.
    child.rotation.z = side === "left" ? 0.065 : -0.065;
    const bind = child.quaternion.clone();
    root.add(parent);
    parent.add(child);
    const materials = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
    const built = buildStudioVrmSkinnedGarment({
      name: `wardrobe:${limb === "Leg" ? "bottom" : "outer"}:${item}`,
      root, parts: side === "left" ? [upper, lower] : [lower, upper], materials,
      resolveBone: name => name === upperName ? parent : name === lowerName ? child : null,
    });
    const surface = built.surface;
    try {
      if (!surface) throw new Error(built.receipt.unavailableReason ?? "옷을 연결하지 못했어요.");
      const { mesh } = surface;
      root.add(mesh);
      expect(surface.receipt.connectedComponentCount).toBe(1);
      expect(surface.receipt.continuousSleeveCount).toBe(limb === "Arm" ? 1 : 0);
      const other = vertices(mesh.geometry, 1);
      const seam = [...vertices(mesh.geometry, 0)].filter(index => other.has(index));
      expect(seam.length).toBeGreaterThanOrEqual(24);
      const position = mesh.geometry.getAttribute("position");
      const weights = mesh.geometry.getAttribute("skinWeight");
      const center = new THREE.Vector3();
      for (const index of seam) {
        expect(weights.getX(index)).toBeCloseTo(0.5, 6);
        expect(weights.getY(index)).toBeCloseTo(0.5, 6);
        center.add(new THREE.Vector3().fromBufferAttribute(position, index));
      }
      // UV 경계에 중복되는 정점 하나를 제외하면 단면의 중심은 실제 관절이다.
      const last = Math.max(...seam);
      center.sub(new THREE.Vector3().fromBufferAttribute(position, last)).divideScalar(seam.length - 1);
      expect(center.distanceTo(child.position)).toBeLessThan(1e-6);

      for (const angle of [0, Math.PI / 4, Math.PI / 2, 2.1]) {
        const axis = limb === "Arm" ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        const delta = new THREE.Quaternion().setFromAxisAngle(axis, angle);
        child.quaternion.copy(delta).multiply(bind);
        root.updateMatrixWorld(true);
        mesh.skeleton.update();
        let drift = 0;
        for (const index of seam) {
          const rest = new THREE.Vector3().fromBufferAttribute(position, index);
          const expected = rest.clone().sub(child.position).applyQuaternion(delta).add(child.position).lerp(rest, 0.5);
          const actual = mesh.applyBoneTransform(index, rest);
          drift = Math.max(drift, actual.distanceTo(expected));
        }
        expect(drift).toBeLessThan(1e-6);
      }
    } finally {
      if (surface) disposeStudioVrmSkinnedGarment(surface);
      materials.forEach(material => material.dispose());
    }
  });
});
