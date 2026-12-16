/**
 * Lazy GPU Asset Transcoder wrapping `ktx2-encoder` and `meshoptimizer`.
 * Must ONLY be loaded lazily inside GPU asset pipelines or background workers
 * so eager main-shell chunks never bundle heavy transcoders.
 */

export type GpuCompressedTextureFormat =
  | "astc-4x4-unorm"
  | "astc-4x4-unorm-srgb"
  | "bc7-rgba-unorm"
  | "bc7-rgba-unorm-srgb"
  | "etc2-rgba8unorm"
  | "etc2-rgba8unorm-srgb"
  | "rgba8unorm"
  | "rgba8unorm-srgb";

export interface ChooseTextureFormatInput {
  readonly isColorSrgb: boolean;
  readonly isNormalOrDataMap: boolean;
  readonly hasAlpha?: boolean;
  readonly supportedFeatures: ReadonlySet<string>;
}

export function chooseTextureFormat(input: ChooseTextureFormatInput): GpuCompressedTextureFormat {
  const srgb = input.isColorSrgb && !input.isNormalOrDataMap;
  if (input.supportedFeatures.has("texture-compression-astc")) {
    return srgb ? "astc-4x4-unorm-srgb" : "astc-4x4-unorm";
  }
  if (input.supportedFeatures.has("texture-compression-bc")) {
    return srgb ? "bc7-rgba-unorm-srgb" : "bc7-rgba-unorm";
  }
  if (input.supportedFeatures.has("texture-compression-etc2")) {
    return srgb ? "etc2-rgba8unorm-srgb" : "etc2-rgba8unorm";
  }
  return srgb ? "rgba8unorm-srgb" : "rgba8unorm";
}

export interface Ktx2TranscodeInput {
  readonly rgba: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly isColorSrgb: boolean;
  readonly isNormalMap?: boolean;
  readonly useUastc?: boolean;
}

export interface Ktx2TranscodeResult {
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly encodingMode: "uastc" | "etc1s";
  readonly colorTransfer: "srgb" | "linear";
}

export async function transcodeRgbaToKtx2(
  input: Ktx2TranscodeInput,
  encodeOverride?: (
    imageData: Uint8Array,
    options: Record<string, unknown>,
  ) => Promise<Uint8Array | ArrayBuffer>,
): Promise<Ktx2TranscodeResult> {
  if (!Number.isInteger(input.width) || !Number.isInteger(input.height) || input.width <= 0 || input.height <= 0) {
    throw new RangeError(`Invalid KTX2 texture dimensions ${input.width}x${input.height}`);
  }
  const expectedRgbaLength = input.width * input.height * 4;
  if (input.rgba.byteLength !== expectedRgbaLength) {
    throw new RangeError(`Expected ${expectedRgbaLength} RGBA bytes, got ${input.rgba.byteLength}`);
  }
  const isNormal = input.isNormalMap === true;
  const srgb = input.isColorSrgb && !isNormal;
  const useUastc = input.useUastc ?? (isNormal || !srgb);

  const encoderFn = encodeOverride
    ?? (await import("ktx2-encoder")).encodeToKTX2 as unknown as (
      imageData: Uint8Array,
      options: Record<string, unknown>,
    ) => Promise<Uint8Array | ArrayBuffer>;

  const rawOut = await encoderFn(input.rgba, {
    isKTX2File: true,
    isUASTC: useUastc,
    enableDebug: false,
    isYFlip: false,
    generateMipmap: true,
    isPerceptual: srgb,
    isSetKTX2SRGBTransferFunc: srgb,
    isNormalMap: isNormal,
    needSupercompression: false,
    uastcLDRQualityLevel: 2,
    qualityLevel: 180,
    compressionLevel: 2,
    outputBufferSize: Math.ceil((input.width * input.height * 16) / 3) + 65_536,
    imageDecoder: async () => ({
      width: input.width,
      height: input.height,
      data: input.rgba,
    }),
  });
  const bytes = rawOut instanceof Uint8Array ? rawOut : new Uint8Array(rawOut);
  if (bytes.byteLength < 80) {
    throw new Error("Encoded KTX2 payload is shorter than 80-byte KTX2 header");
  }
  return {
    bytes,
    width: input.width,
    height: input.height,
    encodingMode: useUastc ? "uastc" : "etc1s",
    colorTransfer: srgb ? "srgb" : "linear",
  };
}

export interface MeshoptDecodeRequest {
  readonly encodedBytes: Uint8Array;
  readonly count: number;
  readonly strideBytes: number;
  readonly maxDecodedBytes?: number;
  readonly mode?: "vertices" | "indices";
}

export async function decodeMeshoptPayload(
  request: MeshoptDecodeRequest,
  decoderOverride?: {
    ready?: Promise<void>;
    decodeVertexBuffer(target: Uint8Array, count: number, size: number, source: Uint8Array): void;
    decodeIndexBuffer?(target: Uint8Array, count: number, size: number, source: Uint8Array): void;
  },
): Promise<Uint8Array> {
  if (!Number.isInteger(request.count) || request.count <= 0) {
    throw new RangeError(`Meshopt count must be a positive integer, received ${request.count}`);
  }
  if (!Number.isInteger(request.strideBytes) || request.strideBytes <= 0 || request.strideBytes > 256) {
    throw new RangeError(`Meshopt strideBytes out of valid bounds [1..256]: ${request.strideBytes}`);
  }
  const totalBytes = request.count * request.strideBytes;
  const maxAllowed = request.maxDecodedBytes ?? 32 * 1024 * 1024;
  if (!Number.isFinite(totalBytes) || totalBytes > maxAllowed) {
    throw new RangeError(`Decoded meshopt size (${totalBytes}B) exceeds safety limit (${maxAllowed}B)`);
  }
  const decoder = decoderOverride ?? (await import("meshoptimizer")).MeshoptDecoder;
  if (decoder.ready) {
    await decoder.ready;
  }
  const target = new Uint8Array(totalBytes);
  if (request.mode === "indices" && typeof decoder.decodeIndexBuffer === "function") {
    decoder.decodeIndexBuffer(target, request.count, request.strideBytes, request.encodedBytes);
  } else {
    decoder.decodeVertexBuffer(target, request.count, request.strideBytes, request.encodedBytes);
  }
  return target;
}

export interface GpuDeviceBufferTarget {
  readonly limits?: { readonly maxBufferSize?: number };
  createBuffer(descriptor: { size: number; usage: number; mappedAtCreation?: boolean }): {
    getMappedRange(): ArrayBuffer;
    unmap(): void;
  };
}

export async function uploadMeshoptBuffer(
  device: GpuDeviceBufferTarget,
  request: MeshoptDecodeRequest & { readonly gpuBufferUsage: number },
  decoderOverride?: Parameters<typeof decodeMeshoptPayload>[1],
): Promise<{ readonly buffer: ReturnType<GpuDeviceBufferTarget["createBuffer"]>; readonly byteLength: number }> {
  const maxDeviceBuffer = device.limits?.maxBufferSize ?? 256 * 1024 * 1024;
  const decoded = await decodeMeshoptPayload(
    {
      ...request,
      maxDecodedBytes: Math.min(request.maxDecodedBytes ?? maxDeviceBuffer, maxDeviceBuffer),
    },
    decoderOverride,
  );
  const alignedBytes = (decoded.byteLength + 3) & ~3;
  if (alignedBytes > maxDeviceBuffer) {
    throw new RangeError(`Aligned GPU buffer size (${alignedBytes}B) exceeds device limit (${maxDeviceBuffer}B)`);
  }
  const gpuBuffer = device.createBuffer({
    size: alignedBytes,
    usage: request.gpuBufferUsage,
    mappedAtCreation: true,
  });
  new Uint8Array(gpuBuffer.getMappedRange()).set(decoded, 0);
  gpuBuffer.unmap();
  return { buffer: gpuBuffer, byteLength: decoded.byteLength };
}
