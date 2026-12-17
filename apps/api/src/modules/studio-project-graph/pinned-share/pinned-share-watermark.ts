import { createHash } from "node:crypto";

import { inspectStrictJpegDimensions } from "@toonstudio/contracts/strict-raster-image-inspector";
import { decode, encodePng, Image } from "image-js";
import { decode as decodeJpegPixels } from "jpeg-js";

import { guardPng } from "../../../platform/images/guard-png";

import { decodePinnedStaticWebp, inspectPinnedStaticWebp, PINNED_STATIC_WEBP_MAX_PIXELS } from "./pinned-share-webp";

/**
 * 워터마크·다운로드 차단 링크에는 원본 바이트를 내지 않는다.
 * 대각선 띠와 하단 띠를 화소에 직접 섞은 PNG 파생본만 돌려준다.
 * 디코딩·크기 검증에 실패하면 원본으로 폴백하지 않는다.
 */
const MAX_WATERMARK_BYTES = 25 * 1024 * 1024;
const MAX_WATERMARK_PIXELS = 40_000_000;
const MAX_WATERMARK_CACHE_ENTRIES = 16;
const MAX_WATERMARK_CACHE_BYTES = 16 * 1024 * 1024;
const watermarkCache = new Map<string, Buffer>();
let watermarkCacheBytes = 0;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10] as const;
type WatermarkInput = Parameters<typeof burnPinnedShareWatermark>[0];

export function supportsPinnedShareWatermark(source: {
  readonly mediaType: WatermarkInput["mediaType"];
  readonly byteLength: number;
  readonly width: number;
  readonly height: number;
}): boolean {
  const limit = source.mediaType === "image/webp" ? PINNED_STATIC_WEBP_MAX_PIXELS : MAX_WATERMARK_PIXELS;
  return source.byteLength > 0 && source.byteLength <= MAX_WATERMARK_BYTES
    && source.width > 0 && source.height > 0 && source.width * source.height <= limit;
}

export function inspectWatermarkRaster(input: WatermarkInput): { width: number; height: number } {
  const { bytes, mediaType } = input;
  if (mediaType === "image/webp" || bytes.byteLength === 0 || bytes.byteLength > MAX_WATERMARK_BYTES) {
    throw new Error("unsupported watermark source");
  }
  let dimensions: { width: number; height: number };
  if (mediaType === "image/png") {
    if (bytes.byteLength < 33 || !PNG_SIGNATURE.every((value, index) => bytes[index] === value)
      || bytes[12] !== 73 || bytes[13] !== 72 || bytes[14] !== 68 || bytes[15] !== 82) throw new Error("invalid PNG header");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(8) !== 13) throw new Error("invalid PNG header length");
    dimensions = { width: view.getUint32(16), height: view.getUint32(20) };
  } else {
    dimensions = inspectStrictJpegDimensions(bytes);
  }
  if (!supportsPinnedShareWatermark({ mediaType, byteLength: bytes.byteLength, ...dimensions })
    || (input.width !== undefined && dimensions.width !== input.width)
    || (input.height !== undefined && dimensions.height !== input.height)) throw new Error("watermark source dimensions are out of range");
  return dimensions;
}

export function burnPinnedShareWatermark(input: {
  readonly bytes: Uint8Array;
  readonly mediaType: "image/png" | "image/jpeg" | "image/webp";
  readonly width?: number;
  readonly height?: number;
}): Buffer {
  const expected = inspectWatermarkRaster(input);
  const key = watermarkCacheKey(input);
  const cached = watermarkCache.get(key);
  return cached ? Buffer.from(cached) : watermarkDecodedAndCache(decodeWatermarkSource(input), expected, key);
}

/** 고정 링크에 검증되어 있던 정적 WebP도 같은 워터마크 이미지로 본다. */
export async function renderPinnedShareWatermark(input: WatermarkInput): Promise<Buffer> {
  if (input.mediaType !== "image/webp") return burnPinnedShareWatermark(input);
  if (input.bytes.byteLength === 0 || input.bytes.byteLength > MAX_WATERMARK_BYTES) throw new Error("unsupported WebP source");
  const expected = inspectPinnedStaticWebp(input.bytes, input.width, input.height);
  const key = watermarkCacheKey(input);
  const cached = watermarkCache.get(key);
  return cached ? Buffer.from(cached) : watermarkDecodedAndCache(await decodePinnedStaticWebp(input.bytes, expected), expected, key);
}

function watermarkCacheKey(input: WatermarkInput): string {
  return createHash("sha256").update(input.bytes)
    .update(`${input.mediaType}:${input.width ?? ""}x${input.height ?? ""}`).digest("hex");
}

function watermarkDecodedAndCache(decoded: Image, expected: { width: number; height: number }, cacheKey: string): Buffer {
  if (decoded.width !== expected.width || decoded.height !== expected.height) {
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
  if (derivative.byteLength > MAX_WATERMARK_CACHE_BYTES) return derivative;
  while (watermarkCache.size >= MAX_WATERMARK_CACHE_ENTRIES || watermarkCacheBytes + derivative.byteLength > MAX_WATERMARK_CACHE_BYTES) {
    const oldest = watermarkCache.entries().next().value;
    if (!oldest) break;
    watermarkCache.delete(oldest[0]);
    watermarkCacheBytes -= oldest[1].byteLength;
  }
  watermarkCache.set(cacheKey, derivative);
  watermarkCacheBytes += derivative.byteLength;
  return Buffer.from(derivative);
}

/** 원본을 그대로 디코더에 넣지 않는다. PNG는 검사한 청크만, JPEG는 한도를 건 디코더를 쓴다. */
function decodeWatermarkSource(input: WatermarkInput): Image {
  const bytes = Buffer.from(input.bytes);
  if (input.mediaType === "image/png") {
    const guarded = guardPng(bytes, MAX_WATERMARK_PIXELS, MAX_WATERMARK_PIXELS * 8);
    if (!guarded) throw new Error("invalid PNG structure");
    return decode(guarded.sanitized);
  }
  const pixels = decodeJpegPixels(bytes, {
    useTArray: true,
    maxResolutionInMP: MAX_WATERMARK_PIXELS / 1_000_000,
    maxMemoryUsageInMB: 1024,
    tolerantDecoding: false,
  });
  return new Image(pixels.width, pixels.height, { data: pixels.data, colorModel: "RGBA" });
}
