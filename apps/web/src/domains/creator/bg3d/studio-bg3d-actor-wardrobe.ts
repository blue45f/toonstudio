import { createStudioVrmGarmentFitReader, type StudioVrmGarmentFitReport } from "../vrm/studio-vrm-garment-fit";
import { selectKnitMetrics, wardrobeMetricsBySlot } from "../vrm/studio-vrm-knit-underlay";
import { restoreStudioVrmBakedPose } from "../vrm/studio-vrm-pose-bake";

import type { WardrobeMetrics, WardrobeState } from "../vrm/studio-vrm-wardrobe";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";

export interface StudioBg3dActorWardrobe {
  readonly state: WardrobeState;
  readonly slotMetrics: ReturnType<typeof wardrobeMetricsBySlot>;
  readonly fit: StudioVrmGarmentFitReport | null;
}

/** 장면의 카메라나 손만 바뀌어도 같은 모델의 치수와 옷 재단을 다시 계산하지 않는다. */
export function createStudioBg3dActorWardrobeReader() {
  const readFit = createStudioVrmGarmentFitReader();
  return (source: StudioShared3dCharacterSource, measured: WardrobeMetrics): StudioBg3dActorWardrobe => {
    const projection = source.compatibility.appearanceProjection;
    const state: WardrobeState = {};
    if (projection.wardrobe.status !== "supported" || projection.handProps.status === "unsupported") {
      return { state, slotMetrics: wardrobeMetricsBySlot(measured, measured), fit: null };
    }
    for (const { slot, itemId, color, fit, fitMode, fabricId, regions } of projection.wardrobe.slots) {
      state[slot] = { itemId, color, fit, fitMode, fabricId, ...(regions ? { regions } : {}) };
    }

    // 저장된 XYZ 회전을 작업실의 조작 축으로 복원한다. 손목과 손가락은 품을 결정하지 않는다.
    const { leftHand: _left, rightHand: _right, ...body } = source.scene.pose.bones;
    const metrics = selectKnitMetrics(measured, projection.wardrobe.autoHideOriginal, state.top?.itemId, state.outer?.itemId);
    return { state, slotMetrics: wardrobeMetricsBySlot(measured, metrics), fit: readFit(state, metrics, restoreStudioVrmBakedPose(body)) };
  };
}
