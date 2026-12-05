import { describe, expect, it } from "vitest";

import {
  decodeStudioRadianceRgbe,
  encodeStudioRadianceRgbe,
  sniffStudioRadianceRgbe,
  StudioRadianceRgbeError,
} from "./studio-radiance-rgbe";

function flatFile(width: number, height: number, pixels: number[]): Uint8Array {
  const header = new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`);
  const bytes = new Uint8Array(header.length + pixels.length);
  bytes.set(header);
  bytes.set(pixels, header.length);
  return bytes;
}

describe("studio radiance rgbe", () => {
  it("reads a flat pixel whose light stays inside 0 to 1", () => {
    const bytes = flatFile(1, 1, [128, 64, 32, 128]);
    expect(sniffStudioRadianceRgbe(bytes)).toBe(true);
    const decoded = decodeStudioRadianceRgbe(bytes);
    expect(decoded.bitmap.width).toBe(1);
    expect(decoded.bitmap.height).toBe(1);
    expect(Array.from(decoded.bitmap.data)).toEqual([128, 64, 32, 255]);
  });

  it("presses a pixel brighter than 1 into the byte range", () => {
    const bytes = flatFile(1, 1, [128, 0, 0, 140]);
    const decoded = decodeStudioRadianceRgbe(bytes);
    expect(decoded.bitmap.data[0]).toBeGreaterThan(0);
    expect(decoded.bitmap.data[0]).toBeLessThanOrEqual(255);
    expect(decoded.bitmap.data[3]).toBe(255);
  });

  it("reads a run-length scanline", () => {
    const header = new TextEncoder().encode("#?RGBE\n\n-Y 1 +X 8\n");
    const body = [
      2, 2, 0, 8,
      128 + 8, 10,
      128 + 8, 20,
      128 + 8, 30,
      128 + 8, 128,
    ];
    const bytes = new Uint8Array(header.length + body.length);
    bytes.set(header);
    bytes.set(body, header.length);
    const decoded = decodeStudioRadianceRgbe(bytes);
    expect(decoded.bitmap.width).toBe(8);
    expect(decoded.bitmap.data[0]).toBe(10);
    expect(decoded.bitmap.data[1]).toBe(20);
    expect(decoded.bitmap.data[2]).toBe(30);
    expect(decoded.bitmap.data[4]).toBe(10);
  });

  it("writes a picture that sniffs as Radiance and keeps the size", () => {
    const data = new Uint8ClampedArray([
      255, 0, 0, 255,
      0, 255, 0, 128,
      0, 0, 255, 255,
      10, 20, 30, 255,
    ]);
    const bytes = encodeStudioRadianceRgbe({ width: 2, height: 2, data });
    expect(sniffStudioRadianceRgbe(bytes)).toBe(true);
    const decoded = decodeStudioRadianceRgbe(bytes);
    expect(decoded.bitmap.width).toBe(2);
    expect(decoded.bitmap.height).toBe(2);
    expect(decoded.bitmap.data[3]).toBe(255);
    expect(decoded.bitmap.data[0]).toBeGreaterThan(200);
  });

  it("rejects a file that is not Radiance", () => {
    expect(() => decodeStudioRadianceRgbe(Uint8Array.of(1, 2, 3, 4))).toThrow(StudioRadianceRgbeError);
  });
});
