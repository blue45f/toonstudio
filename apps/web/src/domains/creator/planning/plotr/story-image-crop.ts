/** 원본 픽셀은 유지하고 PNG·화면·네이티브가 함께 쓰는 배치만 계산한다. */
export interface StoryImageCrop {
  readonly fit: "contain" | "cover";
  readonly focusX: number;
  readonly focusY: number;
}

export interface StoryImagePlacement {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const STORY_PANEL_WEIGHT_LIMITS = Object.freeze({ min: 0.25, max: 4 });
export const DEFAULT_STORY_IMAGE_CROP: StoryImageCrop = Object.freeze({ fit: "contain", focusX: 0.5, focusY: 0.5 });

export function assertStoryPanelWeight(weight: number): void {
  if (!Number.isFinite(weight) || weight < STORY_PANEL_WEIGHT_LIMITS.min || weight > STORY_PANEL_WEIGHT_LIMITS.max) {
    throw new RangeError("Invalid panel height weight");
  }
}

export function assertStoryImageCrop(crop: StoryImageCrop): void {
  if ((crop.fit !== "contain" && crop.fit !== "cover") || ![crop.focusX, crop.focusY].every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) {
    throw new RangeError("Invalid image crop");
  }
}

export function storyPanelViewportHeight(width: number, sourceWidth: number, sourceHeight: number, weight = 1): number {
  if (![width, sourceWidth, sourceHeight].every((value) => Number.isFinite(value) && value > 0)) throw new RangeError("Invalid image dimensions");
  assertStoryPanelWeight(weight);
  const height = Math.max(1, Math.round(width * sourceHeight / sourceWidth * weight));
  if (!Number.isSafeInteger(height)) throw new RangeError("Invalid panel height");
  return height;
}

export function resolveStoryImagePlacement(sourceWidth: number, sourceHeight: number, viewportWidth: number, viewportHeight: number, crop: StoryImageCrop = DEFAULT_STORY_IMAGE_CROP): StoryImagePlacement {
  if (![sourceWidth, sourceHeight, viewportWidth, viewportHeight].every((value) => Number.isFinite(value) && value > 0)) throw new RangeError("Invalid image dimensions");
  assertStoryImageCrop(crop);
  const scale = crop.fit === "cover" ? Math.max(viewportWidth / sourceWidth, viewportHeight / sourceHeight) : Math.min(viewportWidth / sourceWidth, viewportHeight / sourceHeight);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  return { viewportWidth, viewportHeight, width, height, x: crop.focusX === 0 ? 0 : (viewportWidth - width) * crop.focusX, y: crop.focusY === 0 ? 0 : (viewportHeight - height) * crop.focusY };
}
