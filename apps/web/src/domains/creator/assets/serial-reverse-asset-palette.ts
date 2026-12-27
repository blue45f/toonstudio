/**
 * 연재 역자산화 온디바이스(₩0) 대표 색상 추출기.
 *
 * 투명 픽셀(alpha < 128)을 제외한 RGBA 버퍼를 결정적인 4비트 양자화 버킷으로 집계해
 * 픽셀 수 내림차순 · hex 오름차순으로 최대 6색 스와치를 돌려준다.
 */

export const SERIAL_REVERSE_ASSET_MAX_PALETTE_COLORS = 6;
export const SERIAL_REVERSE_ASSET_ALPHA_THRESHOLD = 128;
const DEFAULT_MAX_SAMPLES = 16_384;

export interface SerialReverseAssetPaletteSwatch {
  readonly hex: string;
  readonly count: number;
  readonly ratio: number;
}

export interface ExtractSerialReverseAssetPaletteOptions {
  readonly maxColors?: number;
  readonly alphaThreshold?: number;
  readonly maxSamples?: number;
}

interface PaletteBucket {
  rSum: number;
  gSum: number;
  bSum: number;
  count: number;
}

function channelToHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${channelToHex(r)}${channelToHex(g)}${channelToHex(b)}`;
}

/**
 * 결정적 4비트 채널 버킷(4,096색 공간)으로 대표 색상을 집계한다.
 * 동일 RGBA 입력은 언제나 같은 순서와 hex 값을 돌려준다.
 */
export function extractSerialReverseAssetPalette(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: ExtractSerialReverseAssetPaletteOptions = {},
): readonly SerialReverseAssetPaletteSwatch[] {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    return Object.freeze([]);
  }
  const pixelCount = width * height;
  if (rgba.length < pixelCount * 4) return Object.freeze([]);

  const maxColors = Math.max(
    1,
    Math.min(
      SERIAL_REVERSE_ASSET_MAX_PALETTE_COLORS,
      Math.floor(options.maxColors ?? SERIAL_REVERSE_ASSET_MAX_PALETTE_COLORS),
    ),
  );
  const alphaThreshold = Math.max(
    1,
    Math.min(255, Math.floor(options.alphaThreshold ?? SERIAL_REVERSE_ASSET_ALPHA_THRESHOLD)),
  );
  const maxSamples = Math.max(1, Math.floor(options.maxSamples ?? DEFAULT_MAX_SAMPLES));
  const stride = pixelCount > maxSamples ? Math.ceil(pixelCount / maxSamples) : 1;

  const buckets = new Map<number, PaletteBucket>();
  let opaqueSamples = 0;

  for (let pixel = 0; pixel < pixelCount; pixel += stride) {
    const offset = pixel * 4;
    const alpha = rgba[offset + 3] ?? 0;
    if (alpha < alphaThreshold) continue;
    const r = rgba[offset] ?? 0;
    const g = rgba[offset + 1] ?? 0;
    const b = rgba[offset + 2] ?? 0;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.rSum += r;
      bucket.gSum += g;
      bucket.bSum += b;
      bucket.count += 1;
    } else {
      buckets.set(key, { rSum: r, gSum: g, bSum: b, count: 1 });
    }
    opaqueSamples += 1;
  }

  if (opaqueSamples === 0) return Object.freeze([]);

  const mergedByHex = new Map<string, number>();
  for (const bucket of buckets.values()) {
    const hex = rgbToHex(
      bucket.rSum / bucket.count,
      bucket.gSum / bucket.count,
      bucket.bSum / bucket.count,
    );
    mergedByHex.set(hex, (mergedByHex.get(hex) ?? 0) + bucket.count);
  }

  return Object.freeze(
    [...mergedByHex.entries()]
      .sort(([hexA, countA], [hexB, countB]) => (countB - countA) || (hexA < hexB ? -1 : hexA > hexB ? 1 : 0))
      .slice(0, maxColors)
      .map(([hex, count]) => Object.freeze({
        hex,
        count,
        ratio: Number((count / opaqueSamples).toFixed(4)),
      })),
  );
}

export function extractSerialReverseAssetPaletteHexes(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: ExtractSerialReverseAssetPaletteOptions = {},
): readonly string[] {
  return Object.freeze(extractSerialReverseAssetPalette(rgba, width, height, options).map((swatch) => swatch.hex));
}

/**
 * 브라우저에서만 data/object URL을 축소 캔버스에 그려 대표 hex 스와치를 추출한다.
 * 디코드 실패나 비브라우저 환경에서는 빈 배열을 돌려준다.
 */
export async function extractSerialReverseAssetPaletteFromDataUrl(
  src: string,
  options: ExtractSerialReverseAssetPaletteOptions = {},
): Promise<readonly SerialReverseAssetPaletteSwatch[]> {
  if (!src || typeof document === "undefined" || typeof Image === "undefined") {
    return Object.freeze([]);
  }
  const image = new Image();
  image.decoding = "async";
  try {
    image.src = src;
    await image.decode();
  } catch {
    return Object.freeze([]);
  }
  const naturalWidth = image.naturalWidth;
  const naturalHeight = image.naturalHeight;
  if (naturalWidth <= 0 || naturalHeight <= 0) return Object.freeze([]);

  const maxSide = 96;
  const scale = Math.min(1, maxSide / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return Object.freeze([]);
  try {
    ctx.drawImage(image, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height);
    return extractSerialReverseAssetPalette(data.data, width, height, options);
  } catch {
    return Object.freeze([]);
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}
