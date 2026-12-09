import { z } from "zod";
import type { UnderpaintingImageLike } from "../../fill/studio-underpainting-three-layer-engine";
import { assertStoryColorActive, assertStoryColorSize } from "./story-color-model";
import { storyImageText as t } from "./story-image-copy";

export const storyColorLineartMethodSchema = z.enum(["luminance-threshold", "sobel-edge"]);
export type StoryColorLineartMethod = z.infer<typeof storyColorLineartMethodSchema>;
/** 인물·의복을 인식하지 않는 원본 크기 로컬 연산. RGB는 검정, 검출한 선의 alpha만 기록한다. */
export function extractStoryColorLineart(input: UnderpaintingImageLike, method: StoryColorLineartMethod, threshold: number, signal?: AbortSignal): UnderpaintingImageLike {
  assertStoryColorActive(signal); assertStoryColorSize(input.width, input.height); storyColorLineartMethodSchema.parse(method);
  if (!Number.isInteger(threshold) || threshold < 16 || threshold > 245 || input.data.length !== input.width * input.height * 4) throw new Error(t("선화 추출의 픽셀 길이·임계값을 확인해 주세요.", "Check the line extraction pixel length and threshold."));
  const count = input.width * input.height, luminance = new Float32Array(count), data = new Uint8ClampedArray(count * 4);
  for (let pixel = 0; pixel < count; pixel++) {
    if (pixel % 65536 === 0) assertStoryColorActive(signal);
    const offset = pixel * 4, alpha = input.data[offset + 3] / 255;
    luminance[pixel] = (input.data[offset] * .2126 + input.data[offset + 1] * .7152 + input.data[offset + 2] * .0722) * alpha + 255 * (1 - alpha);
  }
  const at = (x: number, y: number) => luminance[Math.max(0, Math.min(input.height - 1, y)) * input.width + Math.max(0, Math.min(input.width - 1, x))];
  for (let y = 0; y < input.height; y++) {
    assertStoryColorActive(signal);
    for (let x = 0; x < input.width; x++) {
      const pixel = y * input.width + x, offset = pixel * 4; let ink = luminance[pixel] <= threshold;
      if (method === "sobel-edge") {
        const gx = -at(x - 1, y - 1) + at(x + 1, y - 1) - 2 * at(x - 1, y) + 2 * at(x + 1, y) - at(x - 1, y + 1) + at(x + 1, y + 1);
        const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
        ink = Math.hypot(gx, gy) / 4 >= threshold;
      }
      data[offset + 3] = ink ? input.data[offset + 3] : 0;
    }
  }
  return { width: input.width, height: input.height, data };
}
