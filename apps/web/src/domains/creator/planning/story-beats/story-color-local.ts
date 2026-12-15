import { compositeUnderpaintingLayers, planVerticalOverlapTiles, runThreeLayerUnderpainting, type UnderpaintingCharacterPalette, type UnderpaintingImageLike } from "../../fill/studio-underpainting-three-layer-engine";
import { assertStoryColorSize, STORY_COLOR_LIMITS, validateStoryColorInput, type StoryColorInput, type StoryColorLabel, type StoryColorRgbaResult } from "./story-color-model";
import { storyImageText as t } from "./story-image-copy";

/** 기존 엔진의 임계값과 같은 흰 바탕 명도를 사용한다. 병적인 연결 영역 수를 엔진 할당 전에 제한한다. */
export function countStoryColorRegions(image: UnderpaintingImageLike, threshold: number): number {
  assertStoryColorSize(image.width, image.height); const size = image.width * image.height;
  if (image.data.length !== size * 4) throw new Error(t("원본 RGBA 길이가 달라요.", "The source RGBA length is invalid."));
  const barrier = new Uint8Array(size); const queue = new Int32Array(size);
  for (let pixel = 0; pixel < size; pixel++) {
    const offset = pixel * 4, alpha = image.data[offset + 3] / 255;
    const luminance = .2126 * image.data[offset] + .7152 * image.data[offset + 1] + .0722 * image.data[offset + 2];
    barrier[pixel] = 255 - alpha * (255 - luminance) <= threshold ? 1 : 0;
  }
  let regions = 0;
  for (let start = 0; start < size; start++) {
    if (barrier[start]) continue;
    if (++regions > STORY_COLOR_LIMITS.maxRegions) throw new RangeError(t("닫힌 영역이 8192개를 넘어요. 선화 노이즈를 정리하거나 더 작은 원고로 나눠 주세요.", "There are more than 8192 closed regions. Clean line-art noise or divide the source."));
    let head = 0, tail = 1; queue[0] = start; barrier[start] = 1;
    const visit = (index: number) => { if (!barrier[index]) { barrier[index] = 1; queue[tail++] = index; } };
    while (head < tail) {
      const pixel = queue[head++], x = pixel % image.width;
      if (x) visit(pixel - 1); if (x + 1 < image.width) visit(pixel + 1);
      if (pixel >= image.width) visit(pixel - image.width); if (pixel + image.width < size) visit(pixel + image.width);
    }
  }
  return regions;
}
export function colorStoryRgba(image: UnderpaintingImageLike, input: StoryColorInput): StoryColorRgbaResult {
  validateStoryColorInput(input);
  if (image.width !== input.source.width || image.height !== input.source.height) throw new Error(t("원본 해상도가 바뀌어 채색을 중단했어요.", "Coloring stopped because the source dimensions changed."));
  if (image.width * image.height * 96 + input.source.blob.size * 2 > STORY_COLOR_LIMITS.maxWorkingBytes) throw new RangeError(t("채색 작업 메모리 한도를 넘어요.", "The coloring working-memory limit was exceeded."));
  // 타일 경계에서 하나의 영역이 나뉘는 경우도 각 타일의 실제 영역 수로 제한한다.
  const tiles = planVerticalOverlapTiles(image.width, image.height);
  for (const tile of tiles.tiles) countStoryColorRegions({ width: image.width, height: tile.yEnd - tile.yStart, data: image.data.subarray(tile.yStart * image.width * 4, tile.yEnd * image.width * 4) }, input.settings.inkThreshold);
  const palettes: Partial<Record<StoryColorLabel, UnderpaintingCharacterPalette>> = {};
  for (const palette of input.palettes) palettes[palette.label] = palette;
  const result = runThreeLayerUnderpainting(image, {
    cutId: input.source.id, lineartLayerId: input.source.id + "-source", characterPalettes: palettes,
    markingStrokes: input.marks.map(mark => ({ cutId: input.source.id, label: mark.label, normalizedXY: [mark.x, mark.y] })),
    outputMode: "base_shadow_highlight", shadingLevel: input.settings.shading, propagateFromFirstCut: false,
    inkLuminanceThreshold: input.settings.inkThreshold,
  });
  if (!result.paintedPixelCount) throw new Error(t("색을 칠할 닫힌 영역을 찾지 못했어요. 마킹 위치와 선화 임계값을 확인해 주세요.", "No closed region was painted. Check the marks and line-art threshold."));
  return { layers: result.layers, composite: compositeUnderpaintingLayers(image.width, image.height, result.layers), statistics: { painted: result.paintedPixelCount, shadow: result.shadowPixelCount, highlight: result.highlightPixelCount, tiles: result.tilePlan.tiles.length } };
}
