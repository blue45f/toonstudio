import type { VRM } from "@pixiv/three-vrm";

// 스마트 소품은 본체와 같은 부모 아래에 있다. 부모 전체를 순회하면 다른 인물까지 바뀐다.
const updatesByAvatar = new WeakMap<VRM, Set<() => void>>();

/** 해당 복제본의 재질을 만들 때 한 번, 이후 본체의 효과가 바뀔 때만 갱신한다. */
export function bindStudioVrmPropMaterialFx(vrm: VRM, update: () => void): () => void {
  update();
  const updates = updatesByAvatar.get(vrm) ?? new Set<() => void>();
  updates.add(update);
  updatesByAvatar.set(vrm, updates);
  return () => {
    updates.delete(update);
    if (!updates.size && updatesByAvatar.get(vrm) === updates) updatesByAvatar.delete(vrm);
  };
}

export function refreshStudioVrmPropMaterialFx(vrm: VRM): void {
  updatesByAvatar.get(vrm)?.forEach(update => update());
}
