import { inflateSync } from "node:zlib";
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";

import {
  StudioBg3dStreamingPng,
  computePngCrc32Slice4,
  encodePngSubFilterScanlines,
} from "./studio-bg3d-streaming-png";

const REF_CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let n = i;
  for (let bit = 0; bit < 8; bit++) {
    n = (n & 1) !== 0 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  }
  REF_CRC_TABLE[i] = n >>> 0;
}

function referenceCrc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) {
    crc = REF_CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function referenceSubFilter(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  rowOffset: number,
  rowCount: number,
): Uint8Array {
  const stride = width * 4;
  const out = new Uint8Array((stride + 1) * rowCount);
  for (let row = 0; row < rowCount; row++) {
    const dst = row * (stride + 1);
    out[dst] = 1;
    for (let x = 0; x < stride; x++) {
      const cur = rgba[(rowOffset + row) * stride + x]!;
      const left = x >= 4 ? rgba[(rowOffset + row) * stride + x - 4]! : 0;
      out[dst + 1 + x] = (cur - left) & 255;
    }
  }
  return out;
}

function makeDeterministicBytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = (state >>> 24) & 0xff;
  }
  return out;
}

function refChunk(type: string, payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(payload.length + 12);
  const view = new DataView(result.buffer);
  view.setUint32(0, payload.length);
  for (let i = 0; i < 4; i++) result[4 + i] = type.charCodeAt(i);
  result.set(payload, 8);
  view.setUint32(result.length - 4, referenceCrc32(result, 4, result.length - 4));
  return result;
}

async function encodeReferencePngBytes(
  width: number,
  height: number,
  rgba: Uint8Array | Uint8ClampedArray,
  bandRows: readonly number[],
): Promise<Uint8Array> {
  const stream = new CompressionStream("deflate");
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = 6;
  chunks.push(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  chunks.push(refChunk("IHDR", header));
  chunks.push(refChunk("sRGB", new Uint8Array([0])));
  const reading = (async () => {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      if (next.value.length) chunks.push(refChunk("IDAT", next.value));
    }
  })();
  let cursor = 0;
  for (const bandCount of bandRows) {
    const bandSlice = rgba.subarray(cursor * width * 4, (cursor + bandCount) * width * 4);
    for (let y = 0; y < bandCount; y += 32) {
      const rows = Math.min(32, bandCount - y);
      await writer.write(referenceSubFilter(bandSlice, width, y, rows) as BufferSource);
    }
    cursor += bandCount;
  }
  await writer.close();
  await reading;
  chunks.push(refChunk("IEND", new Uint8Array()));
  return new Uint8Array(await new Blob(chunks, { type: "image/png" }).arrayBuffer());
}

function verifyPngChunksAndDecode(pngBytes: Uint8Array): {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
} {
  const buf = Buffer.from(pngBytes);
  expect([...buf.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const idats: Buffer[] = [];
  let offset = 8;
  let ended = false;
  while (offset < buf.length) {
    const size = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const actualCrc = buf.readUInt32BE(offset + 8 + size);
    const expectedCrc = referenceCrc32(pngBytes, offset + 4, offset + 8 + size);
    expect(actualCrc, `chunk ${type}`).toBe(expectedCrc);
    if (type === "IDAT") idats.push(buf.subarray(offset + 8, offset + 8 + size));
    if (type === "IEND") ended = true;
    offset += size + 12;
  }
  expect(ended).toBe(true);
  expect(offset).toBe(buf.length);
  const raw = inflateSync(Buffer.concat(idats));
  const stride = width * 4;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    expect(raw[y * (stride + 1)]).toBe(1);
    for (let x = 0; x < stride; x++) {
      rgba[y * stride + x] =
        (raw[y * (stride + 1) + 1 + x]! + (x >= 4 ? rgba[y * stride + x - 4]! : 0)) & 255;
    }
  }
  return { width, height, rgba };
}

describe("StudioBg3dStreamingPng Slice-by-4 CRC32 & unrolled Sub filter", () => {
  it("matches reference 1-byte IEEE CRC32 bit-for-bit across 0B..4,099B and all alignment offsets", () => {
    expect(computePngCrc32Slice4(new Uint8Array(0))).toBe(0x00000000);
    expect(computePngCrc32Slice4(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(computePngCrc32Slice4(new TextEncoder().encode("IEND"))).toBe(0xae426082);

    const lengths = [
      ...Array.from({ length: 65 }, (_, i) => i),
      67, 127, 128, 129, 255, 256, 257, 511, 512, 513,
      1023, 1024, 1025, 2047, 2048, 2049, 4095, 4096, 4097, 4098, 4099,
    ];
    for (const len of lengths) {
      const backing = makeDeterministicBytes(len + 8, 0x9e3779b9 ^ len);
      for (const byteOffset of [0, 1, 2, 3]) {
        const view = backing.subarray(byteOffset, byteOffset + len);
        expect(computePngCrc32Slice4(view), `len=${len}, off=${byteOffset}`).toBe(
          referenceCrc32(view),
        );
      }
      if (len >= 9) {
        expect(computePngCrc32Slice4(backing, 3, len - 2)).toBe(
          referenceCrc32(backing, 3, len - 2),
        );
      }
    }
  });

  it("produces byte-identical Sub-filter scanlines for 1px..512px widths and Uint8ClampedArray inputs", () => {
    for (const width of [1, 2, 3, 7, 16, 63, 512]) {
      const height = width === 512 ? 64 : 11;
      const rgba = makeDeterministicBytes(width * height * 4, 0x13579bdf + width);
      expect(encodePngSubFilterScanlines(rgba, width, 0, height)).toEqual(
        referenceSubFilter(rgba, width, 0, height),
      );
      const clamped = new Uint8ClampedArray(rgba);
      const midOffset = Math.min(3, height - 1);
      const midCount = height - midOffset;
      expect(encodePngSubFilterScanlines(clamped, width, midOffset, midCount)).toEqual(
        referenceSubFilter(clamped, width, midOffset, midCount),
      );
    }
  });

  it("matches reference PNG byte output identically for small and 512x64 RGBA frames", async () => {
    const cases: readonly { readonly w: number; readonly h: number; readonly bands: readonly number[] }[] = [
      { w: 1, h: 1, bands: [1] },
      { w: 13, h: 11, bands: [4, 7] },
      { w: 64, h: 35, bands: [35] },
      { w: 512, h: 64, bands: [19, 45] },
    ];
    for (const c of cases) {
      const rgba = makeDeterministicBytes(c.w * c.h * 4, c.w * 1009 + c.h * 37);
      const writer = new StudioBg3dStreamingPng(c.w, c.h);
      let cursor = 0;
      for (const band of c.bands) {
        await writer.appendRows(rgba.subarray(cursor * c.w * 4, (cursor + band) * c.w * 4), band);
        cursor += band;
      }
      const actual = new Uint8Array(await (await writer.finish()).arrayBuffer());
      const expected = await encodeReferencePngBytes(c.w, c.h, rgba, c.bands);
      expect(actual, `${c.w}x${c.h}`).toEqual(expected);
      const decoded = verifyPngChunksAndDecode(actual);
      expect(decoded.width).toBe(c.w);
      expect(decoded.height).toBe(c.h);
      expect(decoded.rgba).toEqual(rgba);
    }
  });

  it("encodes 4K-width (2048x128) band accurately and measures Slice-by-4 CRC32 & Sub-filter throughput", async () => {
    const width = 2048;
    const height = 128;
    const rgba = makeDeterministicBytes(width * height * 4, 0x2468ace1);

    const tSubRef0 = performance.now();
    const refScanlines = referenceSubFilter(rgba, width, 0, height);
    const subRefMs = performance.now() - tSubRef0;

    const tSubOpt0 = performance.now();
    const optScanlines = encodePngSubFilterScanlines(rgba, width, 0, height);
    const subOptMs = performance.now() - tSubOpt0;
    expect(optScanlines).toEqual(refScanlines);

    const tCrcRef0 = performance.now();
    const refCrc = referenceCrc32(optScanlines);
    const crcRefMs = performance.now() - tCrcRef0;

    const tCrcOpt0 = performance.now();
    const optCrc = computePngCrc32Slice4(optScanlines);
    const crcOptMs = performance.now() - tCrcOpt0;
    expect(optCrc).toBe(refCrc);

    const tPng0 = performance.now();
    const writer = new StudioBg3dStreamingPng(width, height);
    await writer.appendRows(rgba.subarray(0, width * 64 * 4), 64);
    await writer.appendRows(rgba.subarray(width * 64 * 4), 64);
    const pngBytes = new Uint8Array(await (await writer.finish()).arrayBuffer());
    const pngMs = performance.now() - tPng0;

    const decoded = verifyPngChunksAndDecode(pngBytes);
    expect(decoded.rgba).toEqual(rgba);
    expect(subRefMs).toBeGreaterThanOrEqual(0);
    expect(subOptMs).toBeGreaterThanOrEqual(0);
    expect(crcRefMs).toBeGreaterThanOrEqual(0);
    expect(crcOptMs).toBeGreaterThanOrEqual(0);
    expect(pngMs).toBeLessThan(15_000);
  });
});
