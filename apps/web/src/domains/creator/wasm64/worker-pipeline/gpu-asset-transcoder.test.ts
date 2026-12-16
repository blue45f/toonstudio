import { describe, expect, it, vi } from "vitest";

import {
  chooseTextureFormat,
  decodeMeshoptPayload,
  transcodeRgbaToKtx2,
  uploadMeshoptBuffer,
} from "./gpu-asset-transcoder";

describe("gpu-asset-transcoder", () => {
  it("picks compressed GPU formats in ASTC -> BC7 -> ETC2 -> RGBA8 order with strict sRGB vs linear separation", () => {
    expect(
      chooseTextureFormat({
        isColorSrgb: true,
        isNormalOrDataMap: false,
        supportedFeatures: new Set(["texture-compression-astc", "texture-compression-bc"]),
      }),
    ).toBe("astc-4x4-unorm-srgb");

    expect(
      chooseTextureFormat({
        isColorSrgb: true,
        isNormalOrDataMap: true,
        supportedFeatures: new Set(["texture-compression-astc", "texture-compression-bc"]),
      }),
    ).toBe("astc-4x4-unorm");

    expect(
      chooseTextureFormat({
        isColorSrgb: false,
        isNormalOrDataMap: false,
        supportedFeatures: new Set(["texture-compression-bc"]),
      }),
    ).toBe("bc7-rgba-unorm");

    expect(
      chooseTextureFormat({
        isColorSrgb: true,
        isNormalOrDataMap: false,
        supportedFeatures: new Set(["texture-compression-etc2"]),
      }),
    ).toBe("etc2-rgba8unorm-srgb");

    expect(
      chooseTextureFormat({
        isColorSrgb: true,
        isNormalOrDataMap: false,
        supportedFeatures: new Set(),
      }),
    ).toBe("rgba8unorm-srgb");
  });

  it("validates RGBA bounds and configures KTX2 encoding for sRGB color vs linear normal maps", async () => {
    const rgba = new Uint8Array(4 * 4 * 4).fill(255);
    const fakeHeaderOut = new Uint8Array(96);
    const encoderSpy = vi.fn(async (_img: Uint8Array, opts: Record<string, unknown>) => {
      expect(opts.isUASTC).toBe(true);
      expect(opts.isNormalMap).toBe(true);
      expect(opts.isSetKTX2SRGBTransferFunc).toBe(false);
      return fakeHeaderOut;
    });

    const normalRes = await transcodeRgbaToKtx2(
      { rgba, width: 4, height: 4, isColorSrgb: true, isNormalMap: true },
      encoderSpy,
    );
    expect(normalRes.encodingMode).toBe("uastc");
    expect(normalRes.colorTransfer).toBe("linear");

    await expect(
      transcodeRgbaToKtx2({ rgba: new Uint8Array(12), width: 4, height: 4, isColorSrgb: true }, encoderSpy),
    ).rejects.toThrow(/Expected 64 RGBA bytes/);
  });

  it("enforces maxDecodedBytes and device.limits.maxBufferSize bounds on Meshopt decode & upload", async () => {
    const mockDecoder = {
      ready: Promise.resolve(),
      decodeVertexBuffer: vi.fn((target: Uint8Array) => {
        target.fill(7);
      }),
    };

    const decoded = await decodeMeshoptPayload(
      { encodedBytes: new Uint8Array([1, 2]), count: 4, strideBytes: 16, maxDecodedBytes: 1024 },
      mockDecoder,
    );
    expect(decoded.byteLength).toBe(64);
    expect(decoded[0]).toBe(7);

    await expect(
      decodeMeshoptPayload({ encodedBytes: new Uint8Array([1]), count: 100, strideBytes: 32, maxDecodedBytes: 512 }, mockDecoder),
    ).rejects.toThrow(/exceeds safety limit/);

    const unmapSpy = vi.fn();
    const mapped = new ArrayBuffer(64);
    const mockDevice = {
      limits: { maxBufferSize: 128 },
      createBuffer: vi.fn(() => ({
        getMappedRange: () => mapped,
        unmap: unmapSpy,
      })),
    };
    const uploaded = await uploadMeshoptBuffer(
      mockDevice,
      { encodedBytes: new Uint8Array([1, 2]), count: 4, strideBytes: 16, gpuBufferUsage: 0x20 },
      mockDecoder,
    );
    expect(uploaded.byteLength).toBe(64);
    expect(unmapSpy).toHaveBeenCalledTimes(1);

    await expect(
      uploadMeshoptBuffer(
        mockDevice,
        { encodedBytes: new Uint8Array([1, 2]), count: 16, strideBytes: 16, gpuBufferUsage: 0x20 },
        mockDecoder,
      ),
    ).rejects.toThrow(/exceeds safety limit/);
  });
});
