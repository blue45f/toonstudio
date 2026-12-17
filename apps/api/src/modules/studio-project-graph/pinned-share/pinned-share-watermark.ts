import { createHash } from "node:crypto";

import { decode, encodePng } from "image-js";

/**
 * 워터마크·다운로드 차단 링크에는 원본 바이트를 내지 않는다.
 * 대각선 띠와 하단 띠를 화소에 직접 섞은 PNG 파생본만 돌려준다.
 * 디코딩할 수 없는 형식(WebP 등)은 원본으로 폴백하지 않고 실패한다.
 */
const MAX_WATERMARK_BYTES = 25 * 1024 * 1024;
const MAX_WATERMARK_PIXELS = 40_000_000;
const MAX_WATERMARK_CACHE = 16;
const watermarkCache = new Map<string, Buffer>();

export function burnPinnedShareWatermark(input: {
  readonly bytes: Uint8Array;
  readonly mediaType: "image/png" | "image/jpeg" | "image/webp";
  readonly width?: number;
  readonly height?: number;
}): Buffer {
  if (input.mediaType === "image/webp") {
    throw new Error("webp watermark derivative is not available");
  }
  if (input.bytes.byteLength === 0 || input.bytes.byteLength > MAX_WATERMARK_BYTES) {
    throw new Error("watermark source size is out of range");
  }
  // 같은 원본을 반복 요청해도 화소 순회를 다시 하지 않는다.
  const cacheKey = createHash("sha256")
    .update(input.bytes)
    .update(`${input.mediaType}:${input.width ?? ""}x${input.height ?? ""}`)
    .digest("hex");
  const cached = watermarkCache.get(cacheKey);
  if (cached) return Buffer.from(cached);
  const decoded = decode(input.bytes);
  if (decoded.width * decoded.height > MAX_WATERMARK_PIXELS) {
    throw new Error("watermark source pixel count is out of range");
  }
  if (
    (input.width !== undefined && decoded.width !== input.width) ||
    (input.height !== undefined && decoded.height !== input.height)
  ) {
    throw new Error("decoded page size does not match the pinned page");
  }
  const rgba = decoded.convertColor("RGBA");
  const { width, height } = rgba;
  const bandHeight = Math.max(12, Math.round(height * 0.045));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const diagonal = (x + y) % 180 < 26;
      const bottomBand = y >= height - bandHeight;
      if (!diagonal && !bottomBand) continue;
      const strength = bottomBand ? 0.42 : 0.2;
      // 밝은 원고와 어두운 원고 모두에서 보이도록 중간 회색 쪽으로 섞는다.
      for (let channel = 0; channel < 3; channel += 1) {
        const value = rgba.getValue(x, y, channel);
        rgba.setValue(x, y, channel, Math.round(value * (1 - strength) + 96 * strength));
      }
      rgba.setValue(x, y, 3, 255);
    }
  }
  const derivative = Buffer.from(encodePng(rgba));
  if (watermarkCache.size >= MAX_WATERMARK_CACHE) {
    const oldest = watermarkCache.keys().next().value;
    if (oldest !== undefined) watermarkCache.delete(oldest);
  }
  watermarkCache.set(cacheKey, derivative);
  return Buffer.from(derivative);
}
