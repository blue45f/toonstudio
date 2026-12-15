export const STORY_LONG_IMAGE_LIMITS = Object.freeze({ windowHeight: 6_000, overlap: 600, maxSourcePixels: 50_000_000, maxSourceSide: 100_000,
  maxCrops: 200, maxCropPixels: 16_777_216, maxCropSide: 16_384, maxFileBytes: 48 * 1024 * 1024, maxCropBytes: 12 * 1024 * 1024,
  maxTotalCropBytes: 64 * 1024 * 1024, analysisEdge: 1_536, maxAnalysisBytes: 256 * 1024 });
export interface StoryImageRect { readonly left: number; readonly top: number; readonly width: number; readonly height: number }
export interface StoryLongImageWindow extends StoryImageRect { readonly index: number }
export interface StoryLongImageSource { readonly sha256: string; readonly fileName: string; readonly width: number; readonly height: number }
export interface StoryLongImagePanel { readonly id: string; readonly windowIndex: number; readonly rect: StoryImageRect; readonly description: string; readonly overlaps: readonly string[] }

export function assertStoryLongImageSize(width: number, height: number): void {
  if (![width, height].every((value) => Number.isSafeInteger(value) && value > 0 && value <= STORY_LONG_IMAGE_LIMITS.maxSourceSide) || width * height > STORY_LONG_IMAGE_LIMITS.maxSourcePixels) throw new RangeError("Long image size exceeds the supported limit");
}
export function assertStoryImageRect(rect: StoryImageRect, width: number, height: number): void {
  if (![rect.left, rect.top, rect.width, rect.height].every(Number.isSafeInteger) || rect.left < 0 || rect.top < 0 || rect.width < 1 || rect.height < 1 || rect.left + rect.width > width || rect.top + rect.height > height) throw new RangeError("Image crop is outside the original image");
}
export function planStoryLongImageWindows(width: number, height: number): readonly StoryLongImageWindow[] {
  assertStoryLongImageSize(width, height);
  const result: StoryLongImageWindow[] = [];
  for (let top = 0; top < height; top += STORY_LONG_IMAGE_LIMITS.windowHeight - STORY_LONG_IMAGE_LIMITS.overlap) {
    const window = { index: result.length, left: 0, top, width, height: Math.min(STORY_LONG_IMAGE_LIMITS.windowHeight, height - top) };
    result.push(window);
    if (top + window.height === height) break;
  }
  return result;
}
export function storyAnalysisSize(rect: StoryImageRect): { readonly width: number; readonly height: number } {
  const scale = Math.min(1, STORY_LONG_IMAGE_LIMITS.analysisEdge / Math.max(rect.width, rect.height));
  return { width: Math.max(1, Math.round(rect.width * scale)), height: Math.max(1, Math.round(rect.height * scale)) };
}
export function mapStoryLongImageRect(window: StoryLongImageWindow, normalized: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): StoryImageRect {
  if (![normalized.x, normalized.y, normalized.width, normalized.height].every(Number.isFinite) || normalized.x < 0 || normalized.y < 0 || normalized.width <= 0 || normalized.height <= 0 || normalized.x + normalized.width > 1 || normalized.y + normalized.height > 1) throw new RangeError("Invalid normalized panel rectangle");
  const left = Math.floor(normalized.x * window.width);
  const top = Math.floor(normalized.y * window.height);
  const right = Math.ceil((normalized.x + normalized.width) * window.width);
  const bottom = Math.ceil((normalized.y + normalized.height) * window.height);
  return { left: window.left + left, top: window.top + top, width: right - left, height: bottom - top };
}

/** 겹친 창의 중복 가능성을 보존해 검토시킨다. 임의 병합·삭제하지 않는다. */
export function compareStoryLongImageOverlaps(panels: readonly Omit<StoryLongImagePanel, "overlaps">[]): readonly StoryLongImagePanel[] {
  const overlaps = new Map(panels.map((panel) => [panel.id, new Set<string>()]));
  for (let left = 0; left < panels.length; left++) {
    const a = panels[left]; if (!a) continue;
    for (let right = left + 1; right < panels.length; right++) {
      const b = panels[right]; if (!b || a.windowIndex === b.windowIndex) continue;
      const width = Math.max(0, Math.min(a.rect.left + a.rect.width, b.rect.left + b.rect.width) - Math.max(a.rect.left, b.rect.left));
      const height = Math.max(0, Math.min(a.rect.top + a.rect.height, b.rect.top + b.rect.height) - Math.max(a.rect.top, b.rect.top));
      const intersection = width * height;
      if (intersection > 0 && intersection / Math.min(a.rect.width * a.rect.height, b.rect.width * b.rect.height) >= 0.5) {
        overlaps.get(a.id)?.add(b.id); overlaps.get(b.id)?.add(a.id);
      }
    }
  }
  return panels.map((panel) => ({ ...panel, overlaps: [...(overlaps.get(panel.id) ?? [])] }));
}
