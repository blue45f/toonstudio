import { deflateSync } from "node:zlib";

import { describe, expect, it, vi } from "vitest";

import { decodeTiledHarnessPng } from "./studio-scene3d-tiled-png";

function png(width: number, height: number, raw: Uint8Array): Blob {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(type, 4);
    return Buffer.concat([head, data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return new Blob([signature, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

describe("tiled harness PNG geometry and streaming budget", () => {
  it("decodes valid RGBA Sub-filter rows unchanged", async () => {
    const raw = Uint8Array.from([1, 10, 20, 30, 40, 1, 2, 3, 4]);
    const decoded = await decodeTiledHarnessPng(png(2, 1, raw), { width: 2, height: 1 });
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(1);
    expect([...decoded.rgba]).toEqual([10, 20, 30, 40, 11, 22, 33, 44]);
  });
  it("rejects exact-geometry short and overlong decompression", async () => {
    const expected = { width: 1, height: 1 };
    await expect(decodeTiledHarnessPng(png(1, 1, new Uint8Array(4)), expected)).rejects.toThrow("Invalid PNG row stream.");
    await expect(decodeTiledHarnessPng(png(1, 1, new Uint8Array(12)), expected)).rejects.toThrow("PNG decompression exceeded 5 bytes.");
  });
  it("rejects transposed same-pixel-count PNG before comparing raster bytes", async () => {
    const raw = new Uint8Array((239 * 4 + 1) * 321);
    for (let y = 0; y < 321; y++) raw[y * (239 * 4 + 1)] = 1;
    await expect(decodeTiledHarnessPng(png(239, 321, raw), { width: 321, height: 239 }))
      .rejects.toThrow("Unexpected tiled PNG dimensions.");
  });
  it("rejects hostile declared dimensions before a large allocation is even attempted", async () => {
    const hostile = png(65_536, 65_536, Uint8Array.from([1, 0, 0]));
    const Native = Uint8Array;
    const requested: number[] = [];
    // Even if the guard regresses, intercept rather than allocate huge memory.
    vi.stubGlobal("Uint8Array", new Proxy(Native, {
      construct(target, args) {
        if (typeof args[0] === "number" && args[0] > 1_000_000) {
          requested.push(args[0]);
          throw new Error("fixture blocked huge allocation");
        }
        return Reflect.construct(target, args);
      },
    }));
    try {
      await expect(decodeTiledHarnessPng(hostile, { width: 321, height: 239 }))
        .rejects.toThrow("Unexpected tiled PNG dimensions.");
      expect(requested).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
