import { STUDIO_HOKUSAI_NATURAL_MEDIA_LIMITS } from "./studio-hokusai-natural-media-contract";

export interface PackedHokusaiDirtyFrame {
  readonly bounds: readonly [number, number, number, number];
  readonly pixels: Uint8Array;
  readonly pixelHash: `sha256:${string}`;
}

export function safeHokusaiErrorDetail(error: unknown, fallback: string): string {
  return (error instanceof Error && error.message ? error.message : fallback).slice(0, 512);
}

export function hexToHsv(color: `#${string}`): readonly [number, number, number] {
  const red = Number.parseInt(color.slice(1, 3), 16) / 255;
  const green = Number.parseInt(color.slice(3, 5), 16) / 255;
  const blue = Number.parseInt(color.slice(5, 7), 16) / 255;
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const delta = maximum - minimum;
  let hue = 0;
  if (delta > 0) {
    if (maximum === red) hue = ((green - blue) / delta) % 6;
    else if (maximum === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
    hue /= 6;
    if (hue < 0) hue += 1;
  }
  return [hue, maximum === 0 ? 0 : delta / maximum, maximum];
}

function bytesToHex(bytes: Uint8Array): string {
  let result = "";
  for (const byte of bytes) result += byte.toString(16).padStart(2, "0");
  return result;
}

export async function sha256HokusaiBytes(bytes: Uint8Array): Promise<`sha256:${string}`> {
  const source = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer
    : bytes.slice().buffer;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", source as ArrayBuffer);
  return `sha256:${bytesToHex(new Uint8Array(digest))}`;
}

export function normalizedDirtyBounds(
  bounds: Int32Array,
  width: number,
  height: number,
): readonly [number, number, number, number] | null {
  if (!(bounds instanceof Int32Array) || bounds.length !== 4) return null;
  const [x, y, dirtyWidth, dirtyHeight] = bounds;
  if (
    x === undefined
    || y === undefined
    || dirtyWidth === undefined
    || dirtyHeight === undefined
    || x < 0
    || y < 0
    || dirtyWidth <= 0
    || dirtyHeight <= 0
    || x + dirtyWidth > width
    || y + dirtyHeight > height
  ) return null;
  return [x, y, dirtyWidth, dirtyHeight];
}

export function applyOpacity(pixels: Uint8Array, opacity: number): void {
  if (opacity >= 1) return;
  for (let index = 3; index < pixels.length; index += 4) {
    pixels[index] = Math.round((pixels[index] ?? 0) * opacity);
  }
}

export function hasVisiblePixel(pixels: Uint8Array): boolean {
  for (let index = 3; index < pixels.length; index += 4) {
    if ((pixels[index] ?? 0) > 0) return true;
  }
  return false;
}

export function unionBounds(
  left: readonly [number, number, number, number] | null,
  right: readonly [number, number, number, number],
): readonly [number, number, number, number] {
  if (!left) return right;
  const x = Math.min(left[0], right[0]);
  const y = Math.min(left[1], right[1]);
  const maximumX = Math.max(left[0] + left[2], right[0] + right[2]);
  const maximumY = Math.max(left[1] + left[3], right[1] + right[3]);
  return [x, y, maximumX - x, maximumY - y];
}

export function writePackedPatch(
  destination: Uint8Array,
  surfaceWidth: number,
  bounds: readonly [number, number, number, number],
  patch: Uint8Array,
): void {
  const [x, y, width, height] = bounds;
  for (let row = 0; row < height; row += 1) {
    const sourceStart = row * width * 4;
    const destinationStart = ((y + row) * surfaceWidth + x) * 4;
    destination.set(
      patch.subarray(sourceStart, sourceStart + width * 4),
      destinationStart,
    );
  }
}

export function cropPackedFrame(
  source: Uint8Array,
  surfaceWidth: number,
  bounds: readonly [number, number, number, number],
): Uint8Array {
  const [x, y, width, height] = bounds;
  const crop = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    const sourceStart = ((y + row) * surfaceWidth + x) * 4;
    crop.set(
      source.subarray(sourceStart, sourceStart + width * 4),
      row * width * 4,
    );
  }
  return crop;
}

export function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

export function ownedBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer as ArrayBuffer
    : bytes.slice().buffer as ArrayBuffer;
}

export async function encodeHokusaiPng(
  pixels: Uint8Array,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", {
    alpha: true,
    desynchronized: true,
    willReadFrequently: false,
  });
  if (!context) throw new Error("OffscreenCanvas 2D is unavailable.");
  const image = context.createImageData(width, height);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  canvas.width = 1;
  canvas.height = 1;
  if (
    blob.type !== "image/png"
    || blob.size <= 0
    || blob.size > STUDIO_HOKUSAI_NATURAL_MEDIA_LIMITS.maxPngBytes
  ) throw new Error("Hokusai canonical PNG is invalid or over budget.");
  return new Uint8Array(await blob.arrayBuffer());
}
