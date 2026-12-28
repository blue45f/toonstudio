import type { VRM } from "@pixiv/three-vrm";
import type { StudioVrmBodyMtoonProfile } from "./studio-vrm-custom-part-material";

// 스마트 소품은 본체와 같은 부모 아래에 있다. 부모 전체를 순회하면 다른 인물까지 바뀐다.
type PropPaintUpdate = (skin?: { profile?: StudioVrmBodyMtoonProfile }) => void;
const updatesByScene = new WeakMap<VRM["scene"], Set<PropPaintUpdate>>();

/** 해당 복제본의 재질을 만들 때 한 번, 이후 본체의 피부색이나 효과가 바뀔 때 갱신한다. */
export function bindStudioVrmPropMaterialFx({ scene }: VRM, update: PropPaintUpdate): () => void {
  update();
  const updates = updatesByScene.get(scene) ?? new Set<PropPaintUpdate>();
  updates.add(update);
  updatesByScene.set(scene, updates);
  return () => {
    updates.delete(update);
    if (!updates.size && updatesByScene.get(scene) === updates) updatesByScene.delete(scene);
  };
}

export function refreshStudioVrmPropMaterialFx({ scene }: Pick<VRM, "scene">, change: "skin" | "fx" = "fx"): void {
  // 피부색 변경마다 한 번만 샘플링하고 장착 중인 모든 소품에 같은 기준을 쓴다.
  const skin = change === "skin" ? {} : undefined;
  updatesByScene.get(scene)?.forEach(update => update(skin));
}
