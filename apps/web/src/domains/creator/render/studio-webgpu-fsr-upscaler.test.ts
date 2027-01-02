import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { link } from "wesl";

import {
  buildStudioHardwareTelemetryDataAttributes,
  probeStudioHardwareCapabilities,
  STUDIO_NATIVE_ONLY_ACCELERATION_LABEL,
} from "./studio-hardware-capability-telemetry";
import { resolveStudioEngineVNextMediaGpuCoverage } from "./studio-engine-vnext-brush-provider-gpu-boundary";
import {
  buildStudioGpuTilePresentationShader,
  rcasSharpenRgbaTileCpu,
  STUDIO_WEBGPU_FSR_EASU_COMPUTE_WGSL,
  STUDIO_WEBGPU_FSR_RCAS_COMPUTE_WGSL,
  StudioWebGpuFsrUpscaler,
  upscaleAndSharpenTileCpu,
} from "./studio-webgpu-fsr-upscaler";
import {
  createStudioWebGpuMediaDabPipeline,
  resolveStudioWebGpuMediaDabSpec,
  STUDIO_WEBGPU_EXPANDED_MEDIA_FAMILIES,
  STUDIO_WEBGPU_MEDIA_DAB_SHADER,
} from "./studio-webgpu-media-dab-wgsl";
import { resolveStudioWetInkGpuComputeCapability } from "../brush/studio-wet-ink-backend-capability";
import { setCachedFastKernelsExtRuntimeSlot } from "../wasm64/runtime-bridge/wasm64-cached-runtime-slots";
import {
  attachStudioWasmFastKernelsFromBytes,
  resetStudioWasm64SuiteBootstrapForTests,
} from "../wasm64/runtime-bridge/studio-wasm64-studio-bootstrap";
import type { FastKernelsExtRuntime } from "../wasm64/runtime-bridge/wasm64-fast-kernels-ext-loader";

afterEach(() => {
  setCachedFastKernelsExtRuntimeSlot(null);
  resetStudioWasm64SuiteBootstrapForTests();
});

function mockGpuDevice() {
  const passes: string[] = [];
  const createShaderModule = vi.fn(({ label }: { label?: string }) => ({ label }));
  const createComputePipeline = vi.fn(({ label }: { label?: string }) => ({
    label,
    getBindGroupLayout: () => ({}),
  }));
  const createRenderPipeline = vi.fn(({ label }: { label?: string }) => ({ label }));
  const createBuffer = vi.fn(() => ({ destroy: vi.fn() }));
  const createTexture = vi.fn(({ size }: { size: { width: number; height: number } }) => ({
    width: size.width,
    height: size.height,
    createView: vi.fn(() => ({})),
    destroy: vi.fn(),
  }));
  const createBindGroup = vi.fn(() => ({}));
  const writeBuffer = vi.fn();
  const encoder = {
    beginComputePass: vi.fn(({ label }: { label: string }) => {
      passes.push(label);
      return {
        setPipeline: vi.fn(),
        setBindGroup: vi.fn(),
        dispatchWorkgroups: vi.fn(),
        end: vi.fn(),
      };
    }),
  } as unknown as GPUCommandEncoder;
  const device = {
    createShaderModule,
    createComputePipeline,
    createRenderPipeline,
    createBuffer,
    createTexture,
    createBindGroup,
    queue: { writeBuffer },
  } as unknown as GPUDevice;
  return { device, encoder, passes, createComputePipeline, createRenderPipeline, writeBuffer };
}

describe("WebGPU FSR EASU+RCAS upscaler, expanded WGSL brush coverage & honest hardware telemetry", () => {
  it("links the flat native presentation input while preserving explicit EASU+RCAS compute bindings", async () => {
    expect(STUDIO_WEBGPU_FSR_EASU_COMPUTE_WGSL).toContain("fn easu_main");
    expect(STUDIO_WEBGPU_FSR_RCAS_COMPUTE_WGSL).toContain("fn rcas_main");
    const pres = buildStudioGpuTilePresentationShader({ rcasSharpness: 0.72 });
    expect(pres).toContain("@group(0) @binding(0) var tile_sampler: sampler;");
    expect(pres).toContain("@group(0) @binding(1) var tile_texture: texture_2d<f32>;");
    expect(pres).toContain("fsr_easu_tap");
    expect(pres).toContain("fsr_rcas_5tap_linear");
    expect(pres).toContain("textureDimensions(tile_texture, 0)");
    expect(pres).toContain("@location(2) @interpolate(flat) native_texel_grid: f32");
    const linked = await link({ weslSrc: { "presentation.wgsl": pres }, rootModuleName: "presentation" });
    expect(linked.dest).toContain("@vertex");
    expect(linked.dest).toContain("@fragment");
    expect(STUDIO_WEBGPU_FSR_RCAS_COMPUTE_WGSL).not.toContain("native_texel_grid");
  });

  it("dispatches 2-pass EASU + RCAS compute pipeline and preserves CPU anti-ringing sharpen quality", () => {
    const { device, encoder, passes, createComputePipeline, writeBuffer } = mockGpuDevice();
    const upscaler = new StudioWebGpuFsrUpscaler(device);
    expect(upscaler.isReady()).toBe(true);
    expect(createComputePipeline).toHaveBeenCalledTimes(2);

    const srcTex = { width: 128, height: 128, createView: vi.fn(() => ({})) } as unknown as GPUTexture;
    const dstTex = { width: 256, height: 256, createView: vi.fn(() => ({})) } as unknown as GPUTexture;
    expect(upscaler.dispatch(encoder, srcTex, dstTex, 0.8)).toBe(true);
    expect(passes).toEqual(["Studio FSR Pass 1 (EASU)", "Studio FSR Pass 2 (RCAS)"]);
    expect(writeBuffer).toHaveBeenCalledOnce();
    upscaler.dispose();
    expect(upscaler.isReady()).toBe(false);

    // Flat tile remains unchanged; blurred vertical ink edge sharpens without ringing overshoot.
    const flat = new Uint8ClampedArray(6 * 6 * 4).fill(140);
    const outFlat = new Uint8ClampedArray(flat.length);
    rcasSharpenRgbaTileCpu(flat, outFlat, 6, 6, 0.85);
    expect(outFlat).toEqual(flat);

    // 명시적 CPU 선예화는 기존처럼 알파도 처리하며 자동 1:1 표시 경계만 별도로 바꾼다.
    const alphaEdge = new Uint8ClampedArray(3 * 3 * 4).fill(80);
    for (let index = 3; index < alphaEdge.length; index += 4) alphaEdge[index] = 64;
    alphaEdge[4 * 4 + 3] = 100;
    alphaEdge[5 * 4 + 3] = 128;
    alphaEdge[7 * 4 + 3] = 128;
    const sharpenedAlpha = rcasSharpenRgbaTileCpu(alphaEdge, new Uint8ClampedArray(alphaEdge.length), 3, 3, 0.72);
    expect(sharpenedAlpha[4 * 4 + 3]).toBeGreaterThan(100);
    expect(sharpenedAlpha[4 * 4 + 3]).toBeLessThanOrEqual(128);

    const srcSmall = new Uint8ClampedArray(8 * 8 * 4);
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const v = x < 3 ? 35 : x === 3 ? 98 : 225;
        const off = (y * 8 + x) * 4;
        srcSmall[off] = v;
        srcSmall[off + 1] = v;
        srcSmall[off + 2] = v;
        srcSmall[off + 3] = 255;
      }
    }
    const upscaled = upscaleAndSharpenTileCpu(srcSmall, 8, 8, 16, 16, 0.85);
    expect(upscaled.length).toBe(16 * 16 * 4);
    for (let i = 0; i < upscaled.length; i += 4) {
      expect(upscaled[i]!).toBeGreaterThanOrEqual(35);
      expect(upscaled[i]!).toBeLessThanOrEqual(225);
    }
  });

  it("expands WGSL media brush coverage across fluid, oil, crayon, and pencil families", () => {
    expect(STUDIO_WEBGPU_EXPANDED_MEDIA_FAMILIES).toEqual(["fluid", "oil", "crayon", "pencil", "marker", "airbrush"]);
    expect(STUDIO_WEBGPU_MEDIA_DAB_SHADER).toContain("fn fs_main");

    const watercolor = resolveStudioWebGpuMediaDabSpec("watercolor--curtis-bake");
    const sumi = resolveStudioWebGpuMediaDabSpec("ink-wash--sumi-core");
    const oil = resolveStudioWebGpuMediaDabSpec("oil-filbert");
    const crayon = resolveStudioWebGpuMediaDabSpec("crayon");
    const pencil = resolveStudioWebGpuMediaDabSpec("pencil-grain");

    expect(watercolor?.family).toBe("fluid");
    expect(sumi?.family).toBe("fluid");
    expect(oil?.family).toBe("oil");
    expect(crayon?.family).toBe("crayon");
    expect(pencil?.family).toBe("pencil");

    expect(resolveStudioEngineVNextMediaGpuCoverage("ink-wash--sumi-core").providerCapability).toBe("wgsl-fluid-compute");
    expect(resolveStudioEngineVNextMediaGpuCoverage("oil").providerCapability).toBe("wgsl-oil-bristle");
    expect(resolveStudioEngineVNextMediaGpuCoverage("crayon").providerCapability).toBe("wgsl-dry-grain");
    expect(resolveStudioEngineVNextMediaGpuCoverage("pencil-grain").providerCapability).toBe("wgsl-dry-grain");

    expect(resolveStudioWetInkGpuComputeCapability({ webgpuBackendActive: true, brushId: "watercolor" })).toMatchObject({
      wgslFluidPipelineAvailable: true,
      shaderMode: "wgsl-fluid-wet-edge-v1",
      backend: "webgpu",
    });

    const { device, createRenderPipeline } = mockGpuDevice();
    expect(createStudioWebGpuMediaDabPipeline(device)).not.toBeNull();
    expect(createRenderPipeline).toHaveBeenCalledOnce();
  });

  it("reports honest runtime hardware capabilities and labels CUDA/DLSS/TensorRT as Desktop Native Bridge Required", () => {
    const activeGpu = probeStudioHardwareCapabilities({
      activeBackend: "webgpu",
      navigatorOverride: { gpu: {}, ml: { createContext: () => ({}) } },
    });
    expect(activeGpu.webgpu).toBe("active");
    expect(activeGpu.wgslCompute).toBe("active");
    expect(activeGpu.wgslFsr).toBe("active");
    expect(activeGpu.webnn).toBe("available");
    expect(activeGpu.nativeBridgeRequired).toEqual({
      cuda: STUDIO_NATIVE_ONLY_ACCELERATION_LABEL,
      dlss: STUDIO_NATIVE_ONLY_ACCELERATION_LABEL,
      tensorrt: STUDIO_NATIVE_ONLY_ACCELERATION_LABEL,
      browserSupported: false,
    });
    expect(buildStudioHardwareTelemetryDataAttributes(activeGpu)).toMatchObject({
      "data-studio-hw-webgpu": "active",
      "data-studio-hw-wgsl-fsr": "active",
      "data-studio-hw-wgsl-media-coverage": "fluid,oil,crayon,pencil",
      "data-studio-hw-webnn": "available",
      "data-studio-hw-native-cuda-dlss-tensorrt": "Desktop Native Bridge Required",
    });

    const fallback = probeStudioHardwareCapabilities({
      activeBackend: "canvas2d",
      navigatorOverride: {},
    });
    expect(fallback.webgpu).toBe("canvas2d-fallback");
    expect(fallback.wgslFsr).toBe("cpu-rcas-fallback");
    expect(fallback.webnn).toBe("unavailable");
    expect(fallback.nativeBridgeRequired.cuda).toBe("Desktop Native Bridge Required");
  });

  it("routes rcasSharpenRgbaTileCpu and upscaleAndSharpenTileCpu to warm fast-kernels WASM with fail-closed JS fallback", () => {
    const src = new Uint8ClampedArray(6 * 6 * 4);
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 6; x += 1) {
        const off = (y * 6 + x) * 4;
        const v = x < 3 ? 40 : 210;
        src[off] = v;
        src[off + 1] = v;
        src[off + 2] = v;
        src[off + 3] = 255;
      }
    }
    const coldOut = rcasSharpenRgbaTileCpu(src, new Uint8ClampedArray(src.length), 6, 6, 0.72);

    // 1) backend === "wasm32"일 때 dstRgba를 직접 전달하고 sharpness를 [0, 1]로 클램프한다.
    const wasmSpy = vi.fn((
      _s: Uint8Array | Uint8ClampedArray,
      dst: Uint8Array | Uint8ClampedArray,
      _width: number,
      _height: number,
      _sharpness: number,
    ) => {
      dst.fill(77);
      return 36;
    });
    setCachedFastKernelsExtRuntimeSlot({ backend: "wasm32", rcasSharpenTileRgba: wasmSpy } as unknown as FastKernelsExtRuntime);

    const warmDst = new Uint8ClampedArray(src.length);
    const warmRet = rcasSharpenRgbaTileCpu(src, warmDst, 6, 6, 1.5);
    expect(warmRet).toBe(warmDst);
    expect(wasmSpy).toHaveBeenCalledTimes(1);
    expect(wasmSpy).toHaveBeenCalledWith(src, warmDst, 6, 6, 1);
    expect(warmDst[0]).toBe(77);

    // sharpness <= 0 또는 3x3 미만은 WASM 호출 없이 즉시 복사한다.
    wasmSpy.mockClear();
    const zeroSharp = rcasSharpenRgbaTileCpu(src, new Uint8ClampedArray(src.length), 6, 6, 0);
    expect(zeroSharp).toEqual(src);
    expect(wasmSpy).not.toHaveBeenCalled();

    const tiny = new Uint8ClampedArray(2 * 2 * 4).fill(99);
    expect(rcasSharpenRgbaTileCpu(tiny, new Uint8ClampedArray(tiny.length), 2, 2, 0.72)).toEqual(tiny);
    expect(wasmSpy).not.toHaveBeenCalled();

    // upscaleAndSharpenTileCpu도 내부에서 WASM RCAS 경로를 재사용한다.
    const upOut = upscaleAndSharpenTileCpu(src, 6, 6, 8, 8, 0.5);
    expect(wasmSpy).toHaveBeenCalledTimes(1);
    expect(wasmSpy.mock.calls[0]?.[2]).toBe(8);
    expect(wasmSpy.mock.calls[0]?.[3]).toBe(8);
    expect(wasmSpy.mock.calls[0]?.[4]).toBe(0.5);
    expect(upOut[0]).toBe(77);

    // 2) backend === "js"면 WASM 슬롯을 건너뛰고 JS 루프를 사용한다.
    wasmSpy.mockClear();
    setCachedFastKernelsExtRuntimeSlot({ backend: "js", rcasSharpenTileRgba: wasmSpy } as unknown as FastKernelsExtRuntime);
    expect(rcasSharpenRgbaTileCpu(src, new Uint8ClampedArray(src.length), 6, 6, 0.72)).toEqual(coldOut);
    expect(wasmSpy).not.toHaveBeenCalled();

    // 3) WASM 실행 예외 시 JS 폴백과 비트 단위로 동일한 결과를 돌려준다.
    const throwSpy = vi.fn(() => {
      throw new Error("wasm boom");
    });
    setCachedFastKernelsExtRuntimeSlot({ backend: "wasm64", rcasSharpenTileRgba: throwSpy } as unknown as FastKernelsExtRuntime);
    const fallbackOut = rcasSharpenRgbaTileCpu(src, new Uint8ClampedArray(src.length), 6, 6, 0.72);
    expect(throwSpy).toHaveBeenCalledTimes(1);
    expect(fallbackOut).toEqual(coldOut);
  });

  it.each([
    ["wasm32", "apps/web/public/wasm/studio-wasm64-fast-kernels.wasm"],
    ["memory64", "apps/web/public/wasm/studio-wasm64-fast-kernels-memory64.wasm"],
  ] as const)("matches real fast-kernels (%s) RCAS binary output within <= 1 LSB (0-diff at default sharpness)", async (_label, relPath) => {
    const w = 64;
    const h = 64;
    const src = new Uint8ClampedArray(w * h * 4);
    let seed = 0x51a7f3c1;
    const nextByte = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed >>> 24;
    };
    for (let i = 0; i < src.length; i += 4) {
      src[i] = nextByte();
      src[i + 1] = nextByte();
      src[i + 2] = nextByte();
      src[i + 3] = i % 76 === 0 ? 0 : nextByte();
    }

    const coldDefault = rcasSharpenRgbaTileCpu(src, new Uint8ClampedArray(src.length), w, h, 0.72);
    const coldQuarter = rcasSharpenRgbaTileCpu(src, new Uint8ClampedArray(src.length), w, h, 0.25);

    await attachStudioWasmFastKernelsFromBytes(readFileSync(path.resolve(process.cwd(), relPath)));

    const warmDefault = rcasSharpenRgbaTileCpu(src, new Uint8ClampedArray(src.length), w, h, 0.72);
    const warmQuarter = rcasSharpenRgbaTileCpu(src, new Uint8ClampedArray(src.length), w, h, 0.25);

    let maxDiffDefault = 0;
    let maxDiffQuarter = 0;
    for (let i = 0; i < src.length; i += 1) {
      maxDiffDefault = Math.max(maxDiffDefault, Math.abs(warmDefault[i]! - coldDefault[i]!));
      maxDiffQuarter = Math.max(maxDiffQuarter, Math.abs(warmQuarter[i]! - coldQuarter[i]!));
    }
    expect(maxDiffDefault).toBe(0);
    expect(maxDiffQuarter).toBeLessThanOrEqual(1);
  });
});
