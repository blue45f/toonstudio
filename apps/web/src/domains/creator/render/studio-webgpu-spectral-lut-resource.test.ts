import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SPECTRAL_KM_LUT_F16_BYTES,
  SPECTRAL_KM_LUT_F32_BYTES,
  SPECTRAL_KM_LUT_SIZE,
} from "@toonstudio/studio-brush-platform/spectral-km-lut";

import {
  acquireStudioWebGpuSpectralKmLut,
  buildSpectralKmLut32WgslSnippet,
  disposeStudioWebGpuSpectralKmLut,
  probeStudioWebGpuShaderF16Capabilities,
  resetStudioWebGpuSpectralKmLutStateForTests,
} from "./studio-webgpu-spectral-lut-resource";
import {
  buildStudioWebGpuTileKmLutComputeShader,
  createStudioWebGpuTileKmLutComputePipeline,
} from "./studio-webgpu-tile-km-shader";
import {
  buildKm7FilterLutComputeWgsl,
  selectKm7ComputeBrushShaderForDevice,
} from "./studio-webgpu-km7-compute-wgsl";
import {
  acquireStudioGpuDevice,
  disposeStudioGpuFabric,
} from "./studio-gpu-fabric";

interface MockLutDeviceHarness {
  readonly device: GPUDevice;
  readonly textures: { descriptor: GPUTextureDescriptor; destroy: ReturnType<typeof vi.fn> }[];
  readonly samplers: GPUSamplerDescriptor[];
  readonly writes: { byteLength: number; bytesPerRow: number | undefined; rowsPerImage: number | undefined }[];
  readonly shaders: GPUShaderModuleDescriptor[];
  readonly resolveLost: (reason?: string) => void;
}

function createMockLutDevice(features: readonly string[] = []): MockLutDeviceHarness {
  const featureSet = new Set(features);
  const textures: MockLutDeviceHarness["textures"] = [];
  const samplers: GPUSamplerDescriptor[] = [];
  const writes: MockLutDeviceHarness["writes"] = [];
  const shaders: GPUShaderModuleDescriptor[] = [];
  let resolveLostFn!: (info: GPUDeviceLostInfo) => void;
  const lost = new Promise<GPUDeviceLostInfo>((resolve) => {
    resolveLostFn = resolve;
  });

  const device = {
    features: featureSet,
    limits: { maxTextureDimension2D: 8_192 },
    lost,
    queue: {
      writeTexture: vi.fn(
        (
          _dst: GPUTexelCopyTextureInfo,
          data: ArrayBuffer,
          layout: GPUTexelCopyBufferLayout,
        ) => {
          writes.push({
            byteLength: data.byteLength,
            bytesPerRow: layout.bytesPerRow,
            rowsPerImage: layout.rowsPerImage,
          });
        },
      ),
      submit: vi.fn(),
      onSubmittedWorkDone: vi.fn(async () => undefined),
    },
    createTexture: vi.fn((descriptor: GPUTextureDescriptor) => {
      const destroy = vi.fn();
      textures.push({ descriptor, destroy });
      return {
        descriptor,
        createView: vi.fn(() => ({ label: descriptor.label }) as unknown as GPUTextureView),
        destroy,
      } as unknown as GPUTexture;
    }),
    createSampler: vi.fn((descriptor: GPUSamplerDescriptor) => {
      samplers.push(descriptor);
      return { descriptor } as unknown as GPUSampler;
    }),
    createShaderModule: vi.fn((descriptor: GPUShaderModuleDescriptor) => {
      shaders.push(descriptor);
      return { descriptor } as unknown as GPUShaderModule;
    }),
    createComputePipeline: vi.fn((descriptor: GPUComputePipelineDescriptor) => ({
      descriptor,
      getBindGroupLayout: vi.fn(() => ({}) as GPUBindGroupLayout),
    }) as unknown as GPUComputePipeline),
  } as unknown as GPUDevice;

  return {
    device,
    textures,
    samplers,
    writes,
    shaders,
    resolveLost: (reason = "destroyed") => resolveLostFn({ reason: reason as GPUDeviceLostReason, message: reason } as GPUDeviceLostInfo),
  };
}

afterEach(() => {
  resetStudioWebGpuSpectralKmLutStateForTests();
  disposeStudioGpuFabric();
});

describe("studio-webgpu-spectral-lut-resource", () => {
  it("shader-f16 지원 디바이스에서 rgba16float(256 KiB) + linear 샘플러로 1회만 업로드한다", () => {
    const harness = createMockLutDevice(["shader-f16"]);
    const first = acquireStudioWebGpuSpectralKmLut(harness.device);
    const second = acquireStudioWebGpuSpectralKmLut(harness.device);

    expect(second).toBe(first);
    expect(first.format).toBe("rgba16float");
    expect(first.precision).toBe("f16");
    expect(first.byteLength).toBe(SPECTRAL_KM_LUT_F16_BYTES);
    expect(first.filterable).toBe(true);
    expect(first.size).toBe(SPECTRAL_KM_LUT_SIZE);
    expect(harness.textures).toHaveLength(1);
    expect(harness.textures[0]?.descriptor).toMatchObject({
      dimension: "3d",
      format: "rgba16float",
      size: { width: 32, height: 32, depthOrArrayLayers: 32 },
    });
    expect(harness.writes).toEqual([
      {
        byteLength: SPECTRAL_KM_LUT_F16_BYTES,
        bytesPerRow: 32 * 8,
        rowsPerImage: 32,
      },
    ]);
    expect(harness.samplers[0]).toMatchObject({
      magFilter: "linear",
      minFilter: "linear",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      addressModeW: "clamp-to-edge",
    });
  });

  it("shader-f16 미지원 + float32-filterable 보유 디바이스는 rgba32float(512 KiB) + linear 샘플러를 사용한다", () => {
    const harness = createMockLutDevice(["float32-filterable"]);
    const lut = acquireStudioWebGpuSpectralKmLut(harness.device);

    expect(lut.format).toBe("rgba32float");
    expect(lut.precision).toBe("f32");
    expect(lut.byteLength).toBe(SPECTRAL_KM_LUT_F32_BYTES);
    expect(lut.filterable).toBe(true);
    expect(harness.writes[0]).toEqual({
      byteLength: SPECTRAL_KM_LUT_F32_BYTES,
      bytesPerRow: 32 * 16,
      rowsPerImage: 32,
    });
    expect(harness.samplers[0]).toMatchObject({ magFilter: "linear", minFilter: "linear" });
  });

  it("shader-f16 및 float32-filterable 미지원 디바이스는 rgba32float + nearest + 수동 삼선형 textureLoad로 전환한다", () => {
    const harness = createMockLutDevice([]);
    const lut = acquireStudioWebGpuSpectralKmLut(harness.device);

    expect(lut.format).toBe("rgba32float");
    expect(lut.filterable).toBe(false);
    expect(harness.samplers[0]).toMatchObject({ magFilter: "nearest", minFilter: "nearest" });

    const manualSnippet = buildSpectralKmLut32WgslSnippet({ filterable: false, textureBinding: 6 });
    expect(manualSnippet).toContain("textureLoad(km_lut_tex");
    expect(manualSnippet).not.toContain("textureSampleLevel");

    const linearSnippet = buildSpectralKmLut32WgslSnippet({ filterable: true, textureBinding: 6, samplerBinding: 7 });
    expect(linearSnippet).toContain("textureSampleLevel(km_lut_tex, km_lut_sampler");
    expect(linearSnippet).not.toContain("textureLoad(km_lut_tex");
  });

  it("explicit dispose 및 device.lost 시 텍스처를 즉시 파괴하고 재획득 시 새로 업로드한다", async () => {
    const harness = createMockLutDevice(["shader-f16"]);
    const first = acquireStudioWebGpuSpectralKmLut(harness.device);
    disposeStudioWebGpuSpectralKmLut(harness.device);
    expect(first.disposed).toBe(true);
    expect(harness.textures[0]?.destroy).toHaveBeenCalledOnce();

    const recreated = acquireStudioWebGpuSpectralKmLut(harness.device);
    expect(recreated).not.toBe(first);
    expect(harness.textures).toHaveLength(2);
    expect(recreated.uploadCount).toBeGreaterThan(first.uploadCount);

    harness.resolveLost("unknown");
    await Promise.resolve();
    await Promise.resolve();
    expect(recreated.disposed).toBe(true);
    expect(harness.textures[1]?.destroy).toHaveBeenCalledOnce();
  });

  it("StudioGpuFabric device-loss 이벤트에 따라 epoch 일치 LUT를 파기한다", async () => {
    const harness = createMockLutDevice(["shader-f16"]);
    const fakeGpu = {
      requestAdapter: vi.fn(async () => ({
        features: new Set(["shader-f16"]),
        requestDevice: vi.fn(async () => harness.device),
      })),
    } as unknown as GPU;

    const lease = await acquireStudioGpuDevice({ gpu: fakeGpu });
    expect(lease).not.toBeNull();
    const lut = acquireStudioWebGpuSpectralKmLut(lease!.device, { deviceEpoch: lease!.epoch });
    expect(lut.disposed).toBe(false);

    harness.resolveLost("device-lost");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lut.disposed).toBe(true);
    expect(harness.textures[0]?.destroy).toHaveBeenCalledOnce();
    lease?.release();
  });

  it("tile-km-shader 및 km7-compute-wgsl 헬퍼가 f16/f32 선택과 LUT 필터 가능 여부를 일치시킨다", () => {
    const f16Harness = createMockLutDevice(["shader-f16"]);
    const f32NoFilterHarness = createMockLutDevice([]);

    expect(probeStudioWebGpuShaderF16Capabilities(f16Harness.device)).toEqual({ shaderF16: true });
    expect(selectKm7ComputeBrushShaderForDevice(f16Harness.device).precisionMode).toBe("f16");
    expect(selectKm7ComputeBrushShaderForDevice(f32NoFilterHarness.device).precisionMode).toBe("f32");

    const bundleF16 = createStudioWebGpuTileKmLutComputePipeline(f16Harness.device);
    expect(bundleF16.shaderSelection.precisionMode).toBe("f16");
    expect(bundleF16.lut.filterable).toBe(true);
    expect(f16Harness.shaders[0]?.code).toContain("textureSampleLevel(km_lut_tex, km_lut_sampler");

    const bundleF32 = createStudioWebGpuTileKmLutComputePipeline(f32NoFilterHarness.device);
    expect(bundleF32.shaderSelection.precisionMode).toBe("f32");
    expect(bundleF32.lut.filterable).toBe(false);
    expect(f32NoFilterHarness.shaders[0]?.code).toContain("textureLoad(km_lut_tex");

    expect(buildStudioWebGpuTileKmLutComputeShader({ filterable: true })).toContain("@binding(7)");
    expect(buildKm7FilterLutComputeWgsl({ filterable: false })).not.toContain("@binding(4)");
    expect(buildKm7FilterLutComputeWgsl({ filterable: true })).toContain("@binding(4)");
  });
});
