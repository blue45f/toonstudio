import type { Object3D } from "three";

import type { StudioMannequinJointId } from "../studio-mannequin-model";

/**
 * 현재 장면 소유 관절의 원래 scale을 한 번 보관한다. 자식의 목표 월드 배율을
 * 부모 배율로 나눠 보정하므로 깊은 계층에서 과장이 중복 곱해지지 않는다.
 */
export function createStudioMannequinJointScaleProjection(joints: ReadonlyMap<StudioMannequinJointId, Object3D>) {
  const ids = new Map<Object3D, StudioMannequinJointId>();
  for (const [id, joint] of joints) ids.set(joint, id);
  const entries = [...joints].map(([id, joint]) => {
    let parent = joint.parent;
    while (parent && !ids.has(parent)) parent = parent.parent;
    return { id, joint, parentId: parent ? ids.get(parent) : undefined, scale: joint.scale.clone() };
  });
  const parents = new Map(entries.map(entry => [entry.id, entry.parentId]));

  return {
    apply(gains: ReadonlyMap<StudioMannequinJointId, number>): void {
      const resolved = new Map<StudioMannequinJointId, number>();
      const gain = (id: StudioMannequinJointId | undefined): number => {
        if (!id) return 1;
        const cached = resolved.get(id);
        if (cached !== undefined) return cached;
        const value = gains.get(id) ?? gain(parents.get(id));
        if (!Number.isFinite(value) || value < 0.4 || value > 2.5) throw new RangeError("Invalid mannequin perspective scale");
        resolved.set(id, value);
        return value;
      };
      // 모두 검증한 뒤 반영한다. 잘못된 배율 하나가 기존 장면을 일부만 바꾸지 않는다.
      const planned = entries.map(entry => ({
        entry, scale: entry.scale.clone().multiplyScalar(gain(entry.id) / gain(entry.parentId)),
      }));
      for (const item of planned) item.entry.joint.scale.copy(item.scale);
    },
  };
}
