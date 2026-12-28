import { readFileSync } from "node:fs";
import path from "node:path";
import { deflateSync } from "node:zlib";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  computePngCrc32,
  createPngCodecWasmAcceleratorFromBytes,
  decodePngToR8AlphaMask,
  registerPngCodecWasmAccelerator,
  warmPngCodecWasmAccelerator,
} from "../png-alpha-decode";

const WASM_DIR = path.resolve(process.cwd(), "apps/web/public/wasm");

function makeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i]!;
    for (let b = 0; b < 8; b += 1) crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, makeCrc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

function buildTestRgbaPng(width: number, height: number): { png: Uint8Array; expectedAlpha: Uint8Array } {
  const bpp = 4;
  const rowBytes = width * bpp;
  const rawPixels = new Uint8Array(height * rowBytes);
  const expectedAlpha = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const a = ((x * 47 + y * 63 + 17) & 0xff);
      rawPixels[i * 4] = 220;
      rawPixels[i * 4 + 1] = 140;
      rawPixels[i * 4 + 2] = 90;
      rawPixels[i * 4 + 3] = a;
      expectedAlpha[i] = a;
    }
  }

  // Filter rows across None(0), Sub(1), Up(2), Average(3), Paeth(4)
  const filtered = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y += 1) {
    const f = y % 5;
    filtered[y * (rowBytes + 1)] = f;
    const curOff = y * rowBytes;
    const prevOff = (y - 1) * rowBytes;
    for (let x = 0; x < rowBytes; x += 1) {
      const a = x >= bpp ? rawPixels[curOff + x - bpp]! : 0;
      const b = y > 0 ? rawPixels[prevOff + x]! : 0;
      const c = y > 0 && x >= bpp ? rawPixels[prevOff + x - bpp]! : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = b;
      else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      filtered[y * (rowBytes + 1) + 1 + x] = (rawPixels[curOff + x]! - pred) & 0xff;
    }
  }

  const ihdr = new Uint8Array(13);
  const ihdrDv = new DataView(ihdr.buffer);
  ihdrDv.setUint32(0, width, false);
  ihdrDv.setUint32(4, height, false);
  ihdr[8] = 8; // bitDepth
  ihdr[9] = 6; // RGBA

  const idat = new Uint8Array(deflateSync(filtered));
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const c1 = encodePngChunk("IHDR", ihdr);
  const c2 = encodePngChunk("IDAT", idat);
  const c3 = encodePngChunk("IEND", new Uint8Array(0));
  const png = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let pos = 0;
  for (const part of [sig, c1, c2, c3]) {
    png.set(part, pos);
    pos += part.length;
  }
  return { png, expectedAlpha };
}

describe("PNG alpha decode Rust WASM64 & WASM32 live accelerator", () => {
  afterEach(() => {
    registerPngCodecWasmAccelerator(null);
  });

  it("decodes 5-filter PNG & verifies chunk CRC32 identically across wasm64, wasm32, and JS", async () => {
    const { png, expectedAlpha } = buildTestRgbaPng(7, 9);
    const jsDecoded = decodePngToR8AlphaMask(png, "alpha-only", { verifyCrc: true });
    expect(jsDecoded).not.toBeNull();
    expect(Array.from(jsDecoded!.alpha)).toEqual(Array.from(expectedAlpha));

    for (const wasmFile of ["studio-wasm64-fast-kernels-memory64.wasm", "studio-wasm64-fast-kernels.wasm"]) {
      const wasmBytes = new Uint8Array(readFileSync(path.join(WASM_DIR, wasmFile)));
      const accel = await createPngCodecWasmAcceleratorFromBytes(wasmBytes);
      expect(accel.backend).toBe(wasmFile.includes("memory64") ? "wasm64" : "wasm32");
      registerPngCodecWasmAccelerator(accel);

      expect(computePngCrc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
      const wasmDecoded = decodePngToR8AlphaMask(png, "alpha-only", { verifyCrc: true });
      expect(wasmDecoded).not.toBeNull();
      expect(Array.from(wasmDecoded!.alpha)).toEqual(Array.from(expectedAlpha));

      // Corrupt 1 byte inside IDAT chunk -> CRC check rejects cleanly
      const badPng = png.slice();
      badPng[badPng.length - 20] ^= 0xff;
      expect(decodePngToR8AlphaMask(badPng, "alpha-only", { verifyCrc: true })).toBeNull();
    }
  });

  it("prefers WebAssembly.instantiateStreaming and falls back on non-wasm MIME or streaming error", async () => {
    const wasmBytes = new Uint8Array(readFileSync(path.join(WASM_DIR, "studio-wasm64-fast-kernels.wasm")));
    const copyBuf = () => wasmBytes.slice().buffer;
    const streamSpy = vi.spyOn(WebAssembly, "instantiateStreaming");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      fetchSpy.mockImplementation(async () => new Response(copyBuf(), {
        status: 200,
        headers: { "content-type": "application/wasm" },
      }));
      const streamed = await warmPngCodecWasmAccelerator(["/wasm/test-stream.wasm"]);
      expect(streamed?.backend).toBe("wasm32");
      expect(streamSpy).toHaveBeenCalledTimes(1);

      registerPngCodecWasmAccelerator(null);
      streamSpy.mockClear();
      fetchSpy.mockImplementation(async () => new Response(copyBuf(), {
        status: 200,
        headers: { "content-type": "application/octet-stream" },
      }));
      const mimeFallback = await warmPngCodecWasmAccelerator(["/wasm/test-mime.wasm"]);
      expect(mimeFallback?.backend).toBe("wasm32");
      expect(streamSpy).not.toHaveBeenCalled();

      registerPngCodecWasmAccelerator(null);
      streamSpy.mockRejectedValueOnce(new TypeError("stream failed"));
      fetchSpy.mockImplementation(async () => new Response(copyBuf(), {
        status: 200,
        headers: { "content-type": "application/wasm" },
      }));
      const errFallback = await warmPngCodecWasmAccelerator(["/wasm/test-err.wasm"]);
      expect(errFallback?.backend).toBe("wasm32");
      expect(streamSpy).toHaveBeenCalledTimes(1);
    } finally {
      streamSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });
});
