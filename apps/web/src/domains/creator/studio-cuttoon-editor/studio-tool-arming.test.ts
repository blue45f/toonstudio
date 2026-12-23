import { describe, expect, it } from "vitest";

import {
  deriveStudioImageToolArming,
  deriveStudioPixelToolArming,
  deriveStudioSelectionMutationLocks,
  type StudioImageToolArmingInput,
  type StudioPixelToolArmingInput,
} from "./studio-tool-arming";

const pixelBase: StudioPixelToolArmingInput = {
  pixelToolActive: true,
  pixelBusy: false,
  selectedIsImage: true,
  selectedImageMutationLocked: false,
  rasterPreparationPending: false,
  activeSurfaceReviewLocked: false,
};

const imageBase: StudioImageToolArmingInput = {
  selectedIsImage: true,
  selectedImageMutationLocked: false,
  smudgeActive: false,
  dodgeBurnActive: false,
  wetMixActive: false,
  liquifyActive: false,
  healCloneToolActive: false,
  layerMaskPaintActive: false,
  filterMaskPaintActive: false,
  quickMaskActive: false,
  historyBrushActive: false,
  puppetWarpActive: false,
};

describe("deriveStudioSelectionMutationLocks", () => {
  it("combines review lock and group lock into the content lock", () => {
    expect(
      deriveStudioSelectionMutationLocks({
        activeSurfaceReviewLocked: false,
        selectedContentLockedByGroup: false,
        selectedWorkAssetDestructiveEditReason: null,
      }),
    ).toEqual({
      selectedContentMutationLocked: false,
      selectedWorkAssetMutationLocked: false,
      selectedImageMutationLocked: false,
    });
    expect(
      deriveStudioSelectionMutationLocks({
        activeSurfaceReviewLocked: true,
        selectedContentLockedByGroup: false,
        selectedWorkAssetDestructiveEditReason: null,
      }).selectedImageMutationLocked,
    ).toBe(true);
    expect(
      deriveStudioSelectionMutationLocks({
        activeSurfaceReviewLocked: false,
        selectedContentLockedByGroup: true,
        selectedWorkAssetDestructiveEditReason: null,
      }).selectedContentMutationLocked,
    ).toBe(true);
  });

  it("treats any destructive-edit reason as the work-asset lock", () => {
    const locks = deriveStudioSelectionMutationLocks({
      activeSurfaceReviewLocked: false,
      selectedContentLockedByGroup: false,
      selectedWorkAssetDestructiveEditReason: "protected",
    });
    expect(locks.selectedWorkAssetMutationLocked).toBe(true);
    expect(locks.selectedImageMutationLocked).toBe(true);
    expect(locks.selectedContentMutationLocked).toBe(false);
  });
});

describe("deriveStudioPixelToolArming", () => {
  it("arms the direct tool only for an unlocked image while idle", () => {
    expect(deriveStudioPixelToolArming(pixelBase).pixelToolArmed).toBe(true);
    expect(
      deriveStudioPixelToolArming({ ...pixelBase, pixelBusy: true }).pixelToolArmed,
    ).toBe(false);
    expect(
      deriveStudioPixelToolArming({ ...pixelBase, selectedImageMutationLocked: true })
        .pixelToolArmed,
    ).toBe(false);
    expect(
      deriveStudioPixelToolArming({ ...pixelBase, pixelToolActive: false })
        .pixelToolGestureArmed,
    ).toBe(false);
  });

  it("keeps the gesture armed during raster preparation on a non-image selection", () => {
    const arming = deriveStudioPixelToolArming({
      ...pixelBase,
      pixelBusy: true,
      selectedIsImage: false,
      rasterPreparationPending: true,
    });
    expect(arming.pixelToolRasterPreparationArmed).toBe(true);
    expect(arming.pixelToolGestureArmed).toBe(true);
    expect(
      deriveStudioPixelToolArming({ ...pixelBase, pixelBusy: true, selectedIsImage: false })
        .pixelToolRasterPreparationArmed,
    ).toBe(false);
  });

  it("auto-target arms without an image but never under a review lock", () => {
    const arming = deriveStudioPixelToolArming({ ...pixelBase, selectedIsImage: false });
    expect(arming.pixelToolAutoTargetArmed).toBe(true);
    expect(arming.pixelToolArmed).toBe(false);
    expect(
      deriveStudioPixelToolArming({
        ...pixelBase,
        selectedIsImage: false,
        activeSurfaceReviewLocked: true,
      }).pixelToolGestureArmed,
    ).toBe(false);
  });
});

describe("deriveStudioImageToolArming", () => {
  const TOOLS = [
    ["smudgeActive", "smudgeArmed"], ["dodgeBurnActive", "dodgeBurnArmed"], ["wetMixActive", "wetMixArmed"],
    ["liquifyActive", "liquifyArmed"], ["healCloneToolActive", "healCloneArmed"], ["layerMaskPaintActive", "layerMaskPaintArmed"],
    ["filterMaskPaintActive", "filterMaskPaintArmed"], ["quickMaskActive", "quickMaskArmed"],
    ["historyBrushActive", "historyBrushArmed"], ["puppetWarpActive", "puppetWarpArmed"],
  ] as const;

  // 저장하는 동안 무장을 풀면 그때 그은 획이 그림을 끌어 옮긴다. 그래서 무장은 도구와 고른 그림만 보고 정한다.
  it.each(TOOLS)("%s 는 켜져 있고 고른 것이 잠기지 않은 그림이면 %s", (active, armed) => {
    const on = { ...imageBase, [active]: true };
    const arming = deriveStudioImageToolArming(on);
    expect(Object.entries(arming).filter(([, value]) => value)).toEqual([[armed, true]]);
    expect(deriveStudioImageToolArming({ ...on, selectedIsImage: false })[armed]).toBe(false);
    expect(deriveStudioImageToolArming({ ...on, selectedImageMutationLocked: true })[armed]).toBe(false);
  });
});
