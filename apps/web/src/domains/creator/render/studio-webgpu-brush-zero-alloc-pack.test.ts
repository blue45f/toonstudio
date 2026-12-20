import {
  displayP3LinearToLinearSrgbUnclamped,
  linearSrgbToOklab,
  oklabHueDifferenceDeg,
} from "@toonstudio/studio-brush-platform";
import { describe, expect, it, vi } from "vitest";

import {
  adaptLoweredStudioCanonicalBrushWebGpuDabs,
  createStudioEngineWebGpuBrushRuntime,
  createStudioWebGpuTileKmComputePipeline,
  fingerprintStudioEngineWebGpuBrushPlan,
  STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER,
  WEBGPU_TILE_KM_CORE_DIM,
  WEBGPU_TILE_KM_HALO_PX,
  WEBGPU_TILE_KM_PADDED_DIM,
  WEBGPU_TILE_KM_WORKGROUP_DIM,
  type StudioEngineWebGpuBrushFrame,
  type StudioEngineWebGpuBrushPlan,
} from "./studio-engine-webgpu-brush-runtime";
import {
  createWebGpuZeroAllocHotpathScratch,
  validatePackAndFingerprintWebGpuFrameZeroAlloc,
} from "./studio-webgpu-brush-zero-alloc-pack";

import type {
  LoweredStudioCanonicalBrushWebGpuDabs,
  StudioCanonicalWebGpuAnalyticDab,
} from "../brush/canonical-brush-webgpu-lowering";

function makeAnalyticDab(
  overrides: Partial<StudioCanonicalWebGpuAnalyticDab> = {},
): StudioCanonicalWebGpuAnalyticDab {
  const base: StudioCanonicalWebGpuAnalyticDab = {
    index: 0,
    stationX: 16,
    stationY: 12,
    x: 16,
    y: 12,
    pressure: 0.75,
    diameter: 6,
    opacity: 0.9,
    flow: 0.6,
    color: {
      space: "linear-srgb",
      alphaMode: "straight",
      components: [0.4, 0.2, 0.9, 0.5],
    },
    composite: {
      porterDuff: "source-over",
      blendMode: "normal",
    },
    tip: {
      shape: "ellipse",
      hardness: 0.7,
      edgeSoftness: 0.2,
      roundness: 0.6,
      angleRadians: 0.3,
      localToDocument: [3, 0.5, -0.5, 2],
    },
  };
  return {
    ...base,
    ...overrides,
    color: overrides.color ?? base.color,
    composite: overrides.composite ?? base.composite,
    tip: overrides.tip ?? base.tip,
  };
}

function makeLowered(
  inputDabs: readonly StudioCanonicalWebGpuAnalyticDab[] = [makeAnalyticDab()],
): LoweredStudioCanonicalBrushWebGpuDabs {
  const dabs = inputDabs.map((dab, index) => ({ ...dab, index }));
  return {
    status: "lowered",
    version: 1,
    strokeId: "stroke-zero-alloc-1",
    dabs,
    batches: [
      {
        composite: dabs[0]!.composite,
        colorSpace: dabs[0]!.color.space,
        firstInstance: 0,
        instanceCount: dabs.length,
      },
    ],
  };
}

function makeMockGpuBoundary() {
  const textures: GPUTextureDescriptor[] = [];
  const copiedPairs: { src: unknown; dst: unknown }[] = [];
  const bindGroupsSubscribed: unknown[] = [];
  const context = {
    configure: vi.fn(),
    unconfigure: vi.fn(),
    getCurrentTexture: vi.fn(() => ({ createView: vi.fn(() => ({ canvas: true })) })),
  } as unknown as GPUCanvasContext;
  const surface = {
    width: 64,
    height: 32,
    getContext: vi.fn(() => context),
  };
  const device = {
    lost: new Promise<GPUDeviceLostInfo>(() => undefined),
    limits: { maxTextureDimension2D: 8_192 },
    queue: {
      writeBuffer: vi.fn(),
      submit: vi.fn(),
      onSubmittedWorkDone: vi.fn(async () => undefined),
    },
    createShaderModule: vi.fn((d: GPUShaderModuleDescriptor) => ({ d })),
    createBindGroupLayout: vi.fn((d: GPUBindGroupLayoutDescriptor) => ({ d })),
    createPipelineLayout: vi.fn((d: GPUPipelineLayoutDescriptor) => ({ d })),
    createRenderPipeline: vi.fn((d: GPURenderPipelineDescriptor) => ({ d })),
    createTexture: vi.fn((d: GPUTextureDescriptor) => {
      textures.push(d);
      return {
        descriptor: d,
        createView: vi.fn(() => ({ label: d.label })),
        destroy: vi.fn(),
      } as unknown as GPUTexture;
    }),
    createBindGroup: vi.fn((d: GPUBindGroupDescriptor) => ({ d })),
    createBuffer: vi.fn((d: GPUBufferDescriptor) => ({ d, destroy: vi.fn() })),
    createCommandEncoder: vi.fn(() => ({
      copyTextureToTexture: vi.fn((src: { texture: unknown }, dst: { texture: unknown }) => {
        copiedPairs.push({ src: src.texture, dst: dst.texture });
      }),
      beginRenderPass: vi.fn(() => ({
        setPipeline: vi.fn(),
        setVertexBuffer: vi.fn(),
        setBindGroup: vi.fn((_idx: number, bg: unknown) => bindGroupsSubscribed.push(bg)),
        draw: vi.fn(),
        end: vi.fn(),
      })),
      finish: vi.fn(() => ({})),
    })),
    destroy: vi.fn(),
  } as unknown as GPUDevice;
  return { device, context, surface, textures, copiedPairs, bindGroupsSubscribed };
}

describe("AC-001 & AC-003: WebGPU Zero-Alloc Single-Pass Pack, T14 Scratch Isolation & 16x16 K-M Compute", () => {
  it("packs, validates, and fingerprints in a single read-once pass with bit-exact fingerprint parity", () => {
    const adapted = adaptLoweredStudioCanonicalBrushWebGpuDabs(
      "rebuild",
      makeLowered([makeAnalyticDab(), makeAnalyticDab({ x: 28, y: 18 })]),
    );
    expect(adapted.status).toBe("ready");
    if (adapted.status !== "ready") return;

    let xReads = 0;
    const singleReadDab = new Proxy(adapted.plan.dabs[0]!, {
      get(target, prop, receiver) {
        if (prop === "x") {
          xReads += 1;
          if (xReads > 1) throw new Error("hostile second read on dab.x");
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const planWithProxy: StudioEngineWebGpuBrushPlan = {
      ...adapted.plan,
      dabs: [singleReadDab, adapted.plan.dabs[1]!],
    };
    const testFrame: StudioEngineWebGpuBrushFrame = {
      requestSequence: 1,
      resizeEpoch: 1,
      rasterRect: { x: 0, y: 0, width: 64, height: 32 },
      update: planWithProxy,
    };

    const scratch = createWebGpuZeroAllocHotpathScratch();
    const res = validatePackAndFingerprintWebGpuFrameZeroAlloc(testFrame, 1024, 64, 32, scratch);
    expect(res.status).toBe("ready");
    if (res.status !== "ready") return;
    expect(xReads).toBe(1);

    const baselineFrame: StudioEngineWebGpuBrushFrame = {
      ...testFrame,
      update: adapted.plan,
    };
    expect(res.planFingerprint).toBe(fingerprintStudioEngineWebGpuBrushPlan(baselineFrame));
    expect(res.packedInstances.buffer).toBe(scratch.stagingF32.buffer);
  });

  it("isolates T14 predicted scratch tail onto a separate RGBA16F surface without mutating canonical state", async () => {
    const mock = makeMockGpuBoundary();
    const created = await createStudioEngineWebGpuBrushRuntime({
      surface: mock.surface,
      boundary: { device: mock.device, context: mock.context, canvasFormat: "bgra8unorm" },
      maxInFlightSubmissions: 8,
    });
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;
    const runtime = created.runtime;

    const basePlan = adaptLoweredStudioCanonicalBrushWebGpuDabs("rebuild", makeLowered());
    const appendPlan = adaptLoweredStudioCanonicalBrushWebGpuDabs(
      "append",
      makeLowered([makeAnalyticDab({ x: 32, y: 20 })]),
    );
    if (basePlan.status !== "ready" || appendPlan.status !== "ready") return;

    await expect(
      runtime.execute({
        requestSequence: 1,
        resizeEpoch: 1,
        rasterRect: { x: 0, y: 0, width: 64, height: 32 },
        update: basePlan.plan,
      }),
    ).resolves.toMatchObject({ status: "presented" });
    expect(runtime.stats().lastPresentedRequestSequence).toBe(1);

    // Predicted tail executes on disposable scratch texture after copying canonical base
    const predRes = await runtime.executePredictedScratch({
      requestSequence: 500,
      resizeEpoch: 1,
      rasterRect: { x: 0, y: 0, width: 64, height: 32 },
      update: appendPlan.plan,
    });
    expect(predRes.status).toBe("presented");
    expect(runtime.isPredictedScratchActive()).toBe(true);
    expect(runtime.stats().lastPresentedRequestSequence).toBe(1);
    expect(mock.copiedPairs).toHaveLength(1);
    expect(mock.textures.some((t) => String(t.label).includes("predicted scratch"))).toBe(true);

    // Discard predicted scratch restores canonical surface presentation; real sequence 2 appends cleanly
    expect(runtime.discardPredictedScratch()).toBe(true);
    expect(runtime.isPredictedScratchActive()).toBe(false);
    await expect(
      runtime.execute({
        requestSequence: 2,
        resizeEpoch: 1,
        rasterRect: { x: 0, y: 0, width: 64, height: 32 },
        update: appendPlan.plan,
      }),
    ).resolves.toMatchObject({
      status: "presented",
      receipt: { requestSequence: 2 },
    });
  });

  it("maps Display-P3 super-gamut dabs with < 0.01 deg OKLab hue drift and builds 16x16 WGSL K-M tile compute", () => {
    const p3Comp: [number, number, number, number] = [1, 0.12, 0.04, 0.9];
    const p3Lowered = makeLowered([
      makeAnalyticDab({
        color: {
          space: "linear-display-p3",
          alphaMode: "straight",
          components: p3Comp,
        },
      }),
    ]);

    const adapted = adaptLoweredStudioCanonicalBrushWebGpuDabs("rebuild", p3Lowered, 1024, {
      allowDisplayP3GamutMapping: true,
    });
    expect(adapted.status).toBe("ready");
    if (adapted.status !== "ready") return;
    const outColor = adapted.plan.dabs[0]!.color;
    expect(outColor.space).toBe("linear-srgb");

    const beforeOk = linearSrgbToOklab(
      displayP3LinearToLinearSrgbUnclamped({ r: p3Comp[0], g: p3Comp[1], b: p3Comp[2] }),
    );
    const afterOk = linearSrgbToOklab({
      r: outColor.components[0],
      g: outColor.components[1],
      b: outColor.components[2],
    });
    expect(oklabHueDifferenceDeg(beforeOk, afterOk)).toBeLessThan(0.01);

    expect(WEBGPU_TILE_KM_CORE_DIM).toBe(256);
    expect(WEBGPU_TILE_KM_HALO_PX).toBe(8);
    expect(WEBGPU_TILE_KM_PADDED_DIM).toBe(272);
    expect(WEBGPU_TILE_KM_WORKGROUP_DIM).toBe(16);
    expect(STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER).toContain("@workgroup_size(16, 16, 1)");
    expect(STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER).toContain("shared_impasto_height");
    expect(STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER).toContain("spectral38_glaze_over_substrate_lin");
    expect(STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER).toContain("spectral38_wet_pickup_safe_lin");

    const createdCompute: GPUComputePipelineDescriptor[] = [];
    const computeDevice = {
      createShaderModule: vi.fn((d: GPUShaderModuleDescriptor) => ({ d })),
      createComputePipeline: vi.fn((d: GPUComputePipelineDescriptor) => {
        createdCompute.push(d);
        return { d } as unknown as GPUComputePipeline;
      }),
    } as unknown as GPUDevice;
    createStudioWebGpuTileKmComputePipeline(computeDevice);
    expect(createdCompute).toHaveLength(1);
    expect(createdCompute[0]!.compute.entryPoint).toBe("cs_tile_km_main");
  });

  it("replays cached GPURenderBundle, eliminates per-frame GPUTexture.createView churn, and wires timestamp-query", async () => {
    let targetViewCreates = 0;
    let bundlesEncoded = 0;
    let bundlesReplayed = 0;
    const recordedPassDescs: GPURenderPassDescriptor[] = [];
    const mock = makeMockGpuBoundary();
    const richDevice = {
      ...mock.device,
      features: new Set(["timestamp-query"]),
      createQuerySet: vi.fn((desc: GPUQuerySetDescriptor) => ({
        desc,
        destroy: vi.fn(),
      })),
      createTexture: vi.fn((d: GPUTextureDescriptor) => {
        mock.textures.push(d);
        return {
          descriptor: d,
          createView: vi.fn(() => {
            if (String(d.label).includes("brush surface")) targetViewCreates += 1;
            return { label: d.label };
          }),
          destroy: vi.fn(),
        } as unknown as GPUTexture;
      }),
      createRenderBundleEncoder: vi.fn(() => {
        bundlesEncoded += 1;
        return {
          setPipeline: vi.fn(),
          setBindGroup: vi.fn(),
          draw: vi.fn(),
          finish: vi.fn(() => ({ bundleId: bundlesEncoded })),
        };
      }),
      createCommandEncoder: vi.fn(() => ({
        beginRenderPass: vi.fn((desc: GPURenderPassDescriptor) => {
          recordedPassDescs.push(desc);
          return {
            setPipeline: vi.fn(),
            setVertexBuffer: vi.fn(),
            setBindGroup: vi.fn(),
            draw: vi.fn(),
            executeBundles: vi.fn(() => {
              bundlesReplayed += 1;
            }),
            end: vi.fn(),
          };
        }),
        finish: vi.fn(() => ({})),
      })),
    } as unknown as GPUDevice;

    const created = await createStudioEngineWebGpuBrushRuntime({
      surface: mock.surface,
      boundary: { device: richDevice, context: mock.context, canvasFormat: "bgra8unorm" },
      maxInFlightSubmissions: 64,
      enableTimestampQuery: true,
    });
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;
    const runtime = created.runtime;
    expect(runtime.stats().renderBundleActive).toBe(true);
    expect(runtime.stats().timestampQueryActive).toBe(true);
    expect(targetViewCreates).toBe(1);
    expect(bundlesEncoded).toBe(1);

    const rebuild = adaptLoweredStudioCanonicalBrushWebGpuDabs("rebuild", makeLowered());
    const append = adaptLoweredStudioCanonicalBrushWebGpuDabs("append", makeLowered());
    if (rebuild.status !== "ready" || append.status !== "ready") return;

    for (let seq = 1; seq <= 25; seq += 1) {
      const res = await runtime.execute({
        requestSequence: seq,
        resizeEpoch: 1,
        rasterRect: { x: 0, y: 0, width: 64, height: 32 },
        update: seq === 1 ? rebuild.plan : append.plan,
      });
      expect(res.status).toBe("presented");
    }

    // 25 frames executed -> still ONLY 1 GPUTextureView and 1 GPURenderBundle created at resize!
    expect(targetViewCreates).toBe(1);
    expect(bundlesEncoded).toBe(1);
    expect(bundlesReplayed).toBe(25);
    expect(runtime.stats().cachedViewReuses).toBe(25);
    expect(recordedPassDescs[0]!.timestampWrites).toBeDefined();
    expect(recordedPassDescs[1]!.timestampWrites).toBeDefined();
    runtime.dispose();
  });
});
