import { describe, expect, it, vi } from "vitest";

import { disposeStudioWebGpuDevicePool } from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  bakeLiveInkCutWithWebGpuCompute,
  clearBakedManuscriptCutLayers,
  inspectLiveInkWebGpuComputeReadiness,
  listBakedManuscriptCutLayers,
} from "./studio-bg3d-live-ink-bake-bridge";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  type StudioBg3dLineOutputSettings,
  type StudioBg3dToneOutputSettings,
} from "./studio-bg3d-scene-document";
import {
  checkStudioBg3dLiveInkWebGpuCapability,
  computeStudioBg3dLiveInkWorkgroups,
  dispatchStudioBg3dLiveInkWebGpuCompute,
  packStudioBg3dLiveInkComputeUniforms,
  STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT,
  STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_GI_HARMONY,
  STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_HLR,
  STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_NORMAL_CREASE,
  STUDIO_BG3D_LIVE_INK_COMPUTE_UNIFORM_BYTES,
  STUDIO_BG3D_LIVE_INK_COMPUTE_WORKGROUP_X,
  STUDIO_BG3D_LIVE_INK_COMPUTE_WORKGROUP_Y,
  validateStudioBg3dLiveInkComputeWgsl,
  WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE,
  type StudioBg3dLiveInkWebGpuGbufferInput,
  type StudioBg3dWebGpuBufferLike,
  type StudioBg3dWebGpuComputeDeviceLike,
  type StudioBg3dWebGpuLimitsLike,
} from "./studio-bg3d-webgpu-live-ink-compute";

interface MockGpuBufferRecord {
  readonly label: string | undefined;
  readonly size: number;
  readonly usage: number;
  readonly data: Uint8Array;
  destroyed: boolean;
  mappedCount: number;
  unmappedCount: number;
}

interface MockGpuDeviceHarness {
  readonly device: StudioBg3dWebGpuComputeDeviceLike;
  readonly buffers: MockGpuBufferRecord[];
  readonly shaderCodes: string[];
  readonly pipelineEntryPoints: string[];
  readonly bindGroupEntries: readonly { readonly binding: number; readonly size: number }[][];
  readonly dispatchedWorkgroups: (readonly [number, number, number])[];
  readonly copyOps: { readonly srcLabel?: string; readonly dstLabel?: string; readonly size: number }[];
  readonly writeOps: { readonly label?: string; readonly size: number }[];
  readonly submittedBatches: number[];
}

function createMockGpuDevice(options: {
  readonly limits?: StudioBg3dWebGpuLimitsLike;
  readonly failOnPipeline?: boolean;
  readonly failOnSubmit?: boolean;
  readonly seedReadbackByte?: number;
} = {}): MockGpuDeviceHarness {
  const buffers: MockGpuBufferRecord[] = [];
  const bufferToRecord = new WeakMap<StudioBg3dWebGpuBufferLike, MockGpuBufferRecord>();
  const shaderCodes: string[] = [];
  const pipelineEntryPoints: string[] = [];
  const bindGroupEntries: { readonly binding: number; readonly size: number }[][] = [];
  const dispatchedWorkgroups: (readonly [number, number, number])[] = [];
  const copyOps: { readonly srcLabel?: string; readonly dstLabel?: string; readonly size: number }[] = [];
  const writeOps: { readonly label?: string; readonly size: number }[] = [];
  const submittedBatches: number[] = [];

  const device: StudioBg3dWebGpuComputeDeviceLike = {
    limits: options.limits ?? {
      maxStorageBuffersPerShaderStage: 8,
      maxStorageBufferBindingSize: 128 * 1024 * 1024,
      maxBufferSize: 256 * 1024 * 1024,
      maxComputeWorkgroupSizeX: 256,
      maxComputeWorkgroupSizeY: 256,
      maxComputeInvocationsPerWorkgroup: 256,
      maxComputeWorkgroupsPerDimension: 65_535,
    },
    queue: {
      writeBuffer(buffer, bufferOffset, data, dataOffset = 0, size) {
        const rec = bufferToRecord.get(buffer);
        const bytes =
          data instanceof ArrayBuffer
            ? new Uint8Array(data, dataOffset, size ?? data.byteLength - dataOffset)
            : ArrayBuffer.isView(data)
              ? new Uint8Array(data.buffer, data.byteOffset + dataOffset, size ?? data.byteLength - dataOffset)
              : new Uint8Array(0);
        if (rec) {
          rec.data.set(bytes.subarray(0, Math.min(bytes.length, rec.size - bufferOffset)), bufferOffset);
        }
        writeOps.push({ label: rec?.label, size: bytes.byteLength });
      },
      submit(commandBuffers) {
        if (options.failOnSubmit) throw new Error("mock GPU queue submit failure");
        submittedBatches.push(Array.from(commandBuffers).length);
      },
    },
    createShaderModule(descriptor) {
      shaderCodes.push(descriptor.code);
      return { label: descriptor.label };
    },
    createComputePipeline(descriptor) {
      if (options.failOnPipeline) throw new Error("mock WGSL pipeline compile failure");
      pipelineEntryPoints.push(descriptor.compute.entryPoint);
      return {
        getBindGroupLayout: (index) => ({ groupIndex: index }),
      };
    },
    createBuffer(descriptor) {
      const rec: MockGpuBufferRecord = {
        label: descriptor.label,
        size: descriptor.size,
        usage: descriptor.usage,
        data: new Uint8Array(descriptor.size),
        destroyed: false,
        mappedCount: 0,
        unmappedCount: 0,
      };
      if (options.seedReadbackByte !== undefined && descriptor.label?.includes("out-")) {
        rec.data.fill(options.seedReadbackByte);
      }
      buffers.push(rec);
      const handle: StudioBg3dWebGpuBufferLike = {
        size: descriptor.size,
        usage: descriptor.usage,
        async mapAsync() {
          rec.mappedCount += 1;
        },
        getMappedRange(offset = 0, size = rec.size - offset) {
          return rec.data.slice(offset, offset + size).buffer;
        },
        unmap() {
          rec.unmappedCount += 1;
        },
        destroy() {
          rec.destroyed = true;
        },
      };
      bufferToRecord.set(handle, rec);
      return handle;
    },
    createBindGroup(descriptor) {
      bindGroupEntries.push(
        descriptor.entries.map((entry) => ({
          binding: entry.binding,
          size: entry.resource.size ?? bufferToRecord.get(entry.resource.buffer)?.size ?? -1,
        })),
      );
      return { label: descriptor.label };
    },
    createCommandEncoder() {
      return {
        beginComputePass() {
          return {
            setPipeline() {
              // noop
            },
            setBindGroup() {
              // noop
            },
            dispatchWorkgroups(x, y = 1, z = 1) {
              dispatchedWorkgroups.push([x, y, z] as const);
            },
            end() {
              // noop
            },
          };
        },
        copyBufferToBuffer(source, sourceOffset, destination, destinationOffset, size) {
          const srcRec = bufferToRecord.get(source);
          const dstRec = bufferToRecord.get(destination);
          if (srcRec && dstRec) {
            dstRec.data.set(srcRec.data.subarray(sourceOffset, sourceOffset + size), destinationOffset);
          }
          copyOps.push({ srcLabel: srcRec?.label, dstLabel: dstRec?.label, size });
        },
        finish() {
          return { kind: "mock-command-buffer" };
        },
      };
    },
  };

  return {
    device,
    buffers,
    shaderCodes,
    pipelineEntryPoints,
    bindGroupEntries,
    dispatchedWorkgroups,
    copyOps,
    writeOps,
    submittedBatches,
  };
}

function makeGbuffer(width: number, height: number): StudioBg3dLiveInkWebGpuGbufferInput {
  const pixels = width * height;
  const colorRgba = new Uint8ClampedArray(pixels * 4);
  const depth = new Float32Array(pixels);
  const normalRgba = new Uint8Array(pixels * 4);
  for (let i = 0; i < pixels; i += 1) {
    const o = i * 4;
    colorRgba.set([200, 140, 96, 255], o);
    depth[i] = i % width < width / 2 ? 0.25 : 0.78;
    normalRgba.set([128, 128, 255, 255], o);
  }
  return { width, height, colorRgba, depth, normalRgba };
}

function makeLine(overrides: Partial<StudioBg3dLineOutputSettings> = {}): StudioBg3dLineOutputSettings {
  return {
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
    enabled: true,
    color: "#141824",
    widthPx: 2,
    strength: 0.9,
    depthEnabled: true,
    depthStrength: 1,
    depthOutlineOnly: false,
    hiddenLineRemoval: true,
    ...overrides,
  };
}

function makeTone(overrides: Partial<StudioBg3dToneOutputSettings> = {}): StudioBg3dToneOutputSettings {
  return {
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone,
    mode: "screentone",
    type: "pattern",
    pattern: "crosshatch",
    levels: 4,
    opacity: 0.85,
    frequency: 60,
    angleDegrees: 35,
    waveAmount: 0.2,
    inkStrength: 0.9,
    ...overrides,
  };
}

function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() { return store.size; },
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, value); },
    removeItem: (key) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index) => [...store.keys()][index] ?? null,
  };
}

describe("studio-bg3d-webgpu-live-ink-compute (WGSL 정적 계약·버퍼/워크그룹·ADR-0018)", () => {
  it("WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE 정적 계약과 오류 탐지를 검증한다", () => {
    const valid = validateStudioBg3dLiveInkComputeWgsl();
    expect(valid.valid).toBe(true);
    expect(valid.errors).toEqual([]);
    expect(valid.entryPoint).toBe(STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT);
    expect(valid.workgroupSize).toEqual([
      STUDIO_BG3D_LIVE_INK_COMPUTE_WORKGROUP_X,
      STUDIO_BG3D_LIVE_INK_COMPUTE_WORKGROUP_Y,
      1,
    ]);
    expect(valid.uniformByteLength).toBe(STUDIO_BG3D_LIVE_INK_COMPUTE_UNIFORM_BYTES);
    expect(valid.uniformByteLength % 16).toBe(0);
    expect(valid.bindings).toHaveLength(7);
    expect(valid.bindings.map((b) => [b.group, b.binding, b.accessMode, b.name])).toEqual([
      [0, 0, "uniform", "uParams"],
      [0, 1, "read", "gbufColorRgba"],
      [0, 2, "read", "gbufDepth"],
      [0, 3, "read", "gbufNormalRgba"],
      [0, 4, "read_write", "outMainLineRgba"],
      [0, 5, "read_write", "outToneRgba"],
      [0, 6, "read_write", "outGiFogHarmonyRgba"],
    ]);

    // 괄호 불균형
    const unbalanced = validateStudioBg3dLiveInkComputeWgsl(`${WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE}\n}`);
    expect(unbalanced.valid).toBe(false);
    expect(unbalanced.errors.some((e) => e.includes("괄호"))).toBe(true);

    // 잘못된 워크그룹 크기
    const wrongWg = validateStudioBg3dLiveInkComputeWgsl(
      WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE.replace("@workgroup_size(8, 8, 1)", "@workgroup_size(16, 16, 1)"),
    );
    expect(wrongWg.valid).toBe(false);
    expect(wrongWg.errors.some((e) => e.includes("8, 8, 1"))).toBe(true);

    // 중복 바인딩 및 접근 모드 변조
    const badBindings = validateStudioBg3dLiveInkComputeWgsl(
      WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE
        .replace("@group(0) @binding(4) var<storage, read_write> outMainLineRgba", "@group(0) @binding(4) var<storage, read> outMainLineRgba")
        .replace("@group(0) @binding(6)", "@group(0) @binding(5)"),
    );
    expect(badBindings.valid).toBe(false);
    expect(badBindings.errors.some((e) => e.includes("접근 모드"))).toBe(true);
    expect(badBindings.errors.some((e) => e.includes("중복 바인딩"))).toBe(true);
  });

  it("유니폼 패킹(144B)과 8×8 워크그룹 올림 계산(Math.ceil(w/8), Math.ceil(h/8))이 정확하다", () => {
    expect(computeStudioBg3dLiveInkWorkgroups(19, 13)).toEqual({
      x: 3,
      y: 2,
      z: 1,
      workgroupSize: [8, 8, 1],
      totalWorkgroups: 6,
    });
    expect(computeStudioBg3dLiveInkWorkgroups(1920, 1080)).toEqual({
      x: 240,
      y: 135,
      z: 1,
      workgroupSize: [8, 8, 1],
      totalWorkgroups: 32_400,
    });

    const packed = packStudioBg3dLiveInkComputeUniforms({
      width: 640,
      height: 360,
      line: makeLine({ distanceWidth: { nearPx: 3.5, farPx: 0.75, referenceMeters: 15 } }),
      tone: makeTone(),
      giFog: {
        characterDepthPlane01: 0.42,
        fogNearDepth01: 0.5,
        fogFarDepth01: 0.92,
        fogDensity: 0.4,
        giBounceStrength: 0.5,
        giDepthFalloff: 0.22,
      },
      window: { x: 16, y: 24, width: 640, height: 360, fullWidth: 1280, fullHeight: 720 },
    });
    expect(packed.byteLength).toBe(144);
    expect(packed.u32View[0]).toBe(640);
    expect(packed.u32View[1]).toBe(360);
    expect(packed.u32View[2]).toBe(3); // screentone
    expect(packed.u32View[3]).toBe(2); // crosshatch
    expect(packed.u32View[4]).toBe(4); // levels
    expect(
      packed.u32View[5]! &
        (STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_HLR |
          STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_NORMAL_CREASE |
          STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_GI_HARMONY),
    ).toBe(
      STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_HLR |
        STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_NORMAL_CREASE |
        STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_GI_HARMONY,
    );
    expect(packed.u32View[6]).toBe(16);
    expect(packed.u32View[7]).toBe(24);
    expect(packed.f32View[12]).toBeCloseTo(3.5, 5);
    expect(packed.f32View[13]).toBeCloseTo(0.75, 5);
    expect(packed.f32View[27]).toBeCloseTo(0.5, 5);
    expect(packed.f32View[31]).toBeCloseTo(0.4, 5);
    expect(packed.f32View[32]).toBeCloseTo(0.42, 5);
    expect(packed.f32View[33]).toBeCloseTo(0.5, 5);
    expect(packed.f32View[34]).toBeCloseTo(0.92, 5);
    expect(packed.f32View[35]).toBeCloseTo(0.22, 5);
  });

  it("모의 GPUDevice로 버퍼 크기·7바인딩·워크그룹 디스패치·readback·자원 해제를 끝까지 검증한다", async () => {
    const width = 19;
    const height = 13;
    const pixelBytes = width * height * 4;
    const harness = createMockGpuDevice({ seedReadbackByte: 173 });

    const result = await dispatchStudioBg3dLiveInkWebGpuCompute({
      device: harness.device,
      gbuffer: makeGbuffer(width, height),
      line: makeLine(),
      tone: makeTone(),
      readback: true,
      useDevicePool: false,
    });

    expect(result.status).toBe("dispatched");
    if (result.status !== "dispatched") return;
    expect(result.backend).toBe("webgpu-compute");
    expect(result.entryPoint).toBe(STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT);
    expect(result.workgroups).toEqual([Math.ceil(width / 8), Math.ceil(height / 8), 1]);
    expect(result.autoFallbackOccurred).toBe(false);
    expect(result.readbackCompleted).toBe(true);
    expect(result.warmPipelineHit).toBe(false);
    expect(result.pooledBuffersReused).toBe(0);
    expect(result.bufferBytes).toEqual({
      uniform: 144,
      colorRgba: pixelBytes,
      depth: pixelBytes,
      normalRgba: pixelBytes,
      outMainLineRgba: pixelBytes,
      outToneRgba: pixelBytes,
      outGiFogHarmonyRgba: pixelBytes,
    });

    expect(harness.shaderCodes).toEqual([WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE]);
    expect(harness.pipelineEntryPoints).toEqual([STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT]);
    expect(harness.dispatchedWorkgroups).toEqual([[3, 2, 1]]);
    expect(harness.submittedBatches).toEqual([1]);
    expect(harness.writeOps.map((op) => op.size)).toEqual([144, pixelBytes, pixelBytes, pixelBytes]);
    expect(harness.bindGroupEntries).toHaveLength(1);
    expect(harness.bindGroupEntries[0]).toEqual([
      { binding: 0, size: 144 },
      { binding: 1, size: pixelBytes },
      { binding: 2, size: pixelBytes },
      { binding: 3, size: pixelBytes },
      { binding: 4, size: pixelBytes },
      { binding: 5, size: pixelBytes },
      { binding: 6, size: pixelBytes },
    ]);
    expect(harness.copyOps).toHaveLength(3);
    expect(harness.copyOps.every((op) => op.size === pixelBytes)).toBe(true);
    expect(result.mainLineRgba?.length).toBe(pixelBytes);
    expect(result.toneRgba?.length).toBe(pixelBytes);
    expect(result.giFogHarmonyRgba?.length).toBe(pixelBytes);
    expect(result.mainLineRgba?.[0]).toBe(173);

    // 비풀 경로: 7개 GPU 버퍼 + 3개 readback 스테이징 버퍼 모두 누수 없이 즉시 destroy 호출
    expect(harness.buffers).toHaveLength(10);
    expect(harness.buffers.every((buf) => buf.destroyed)).toBe(true);

    // 기본 영속 디바이스 풀(useDevicePool=true): 프레임 2 웜 디스패치에서 createPipeline=0, createBuffer=0 달성
    const pooledHarness = createMockGpuDevice({ seedReadbackByte: 199 });
    const coldRes = await dispatchStudioBg3dLiveInkWebGpuCompute({
      device: pooledHarness.device,
      gbuffer: makeGbuffer(width, height),
      line: makeLine(),
      tone: makeTone(),
      readback: true,
    });
    expect(coldRes.status).toBe("dispatched");
    if (coldRes.status === "dispatched") {
      expect(coldRes.warmPipelineHit).toBe(false);
      expect(coldRes.pooledBuffersReused).toBe(0);
    }
    expect(pooledHarness.shaderCodes).toHaveLength(1);
    expect(pooledHarness.pipelineEntryPoints).toHaveLength(1);
    expect(pooledHarness.buffers).toHaveLength(10);

    const warmRes = await dispatchStudioBg3dLiveInkWebGpuCompute({
      device: pooledHarness.device,
      gbuffer: makeGbuffer(width, height),
      line: makeLine(),
      tone: makeTone(),
      readback: true,
    });
    expect(warmRes.status).toBe("dispatched");
    if (warmRes.status === "dispatched") {
      expect(warmRes.warmPipelineHit).toBe(true);
      expect(warmRes.pooledBuffersReused).toBe(10);
    }
    expect(pooledHarness.shaderCodes).toHaveLength(1);
    expect(pooledHarness.pipelineEntryPoints).toHaveLength(1);
    expect(pooledHarness.buffers).toHaveLength(10);
    disposeStudioWebGpuDevicePool(pooledHarness.device);
    expect(pooledHarness.buffers.every((buf) => buf.destroyed)).toBe(true);

    // readback=false일 때는 스테이징 버퍼·복사를 생략한다.
    const noReadbackHarness = createMockGpuDevice();
    const noReadback = await dispatchStudioBg3dLiveInkWebGpuCompute({
      device: noReadbackHarness.device,
      gbuffer: makeGbuffer(16, 16),
      line: makeLine(),
      tone: makeTone(),
      readback: false,
      useDevicePool: false,
    });
    expect(noReadback.status).toBe("dispatched");
    if (noReadback.status === "dispatched") {
      expect(noReadback.readbackCompleted).toBe(false);
      expect(noReadback.mainLineRgba).toBeNull();
    }
    expect(noReadbackHarness.buffers).toHaveLength(7);
    expect(noReadbackHarness.copyOps).toHaveLength(0);
    expect(noReadbackHarness.buffers.every((buf) => buf.destroyed)).toBe(true);
  });

  it("ADR-0018: device 부재·capability 불일치·파이프라인 오류 시 자동 폴백 없이 unavailable과 사유를 반환한다", async () => {
    const gbuffer = makeGbuffer(16, 16);

    const noDevice = await dispatchStudioBg3dLiveInkWebGpuCompute({
      device: null,
      gbuffer,
      line: makeLine(),
      tone: makeTone(),
    });
    expect(noDevice).toMatchObject({
      status: "unavailable",
      backend: "webgpu-compute",
      reason: "device-missing",
      autoFallbackOccurred: false,
    });

    const lowStorage = createMockGpuDevice({ limits: { maxStorageBuffersPerShaderStage: 4 } });
    const storageMismatch = await dispatchStudioBg3dLiveInkWebGpuCompute({
      device: lowStorage.device,
      gbuffer,
      line: makeLine(),
      tone: makeTone(),
    });
    expect(storageMismatch).toMatchObject({
      status: "unavailable",
      reason: "capability-mismatch",
      autoFallbackOccurred: false,
    });
    expect(lowStorage.buffers).toHaveLength(0);

    const lowWorkgroup = checkStudioBg3dLiveInkWebGpuCapability(
      createMockGpuDevice({ limits: { maxComputeWorkgroupSizeX: 4 } }).device,
      16,
      16,
    );
    expect(lowWorkgroup.supported).toBe(false);
    expect(lowWorkgroup.reason).toBe("capability-mismatch");

    const badLength = await dispatchStudioBg3dLiveInkWebGpuCompute({
      device: createMockGpuDevice().device,
      gbuffer: { ...gbuffer, depth: new Float32Array(4) },
      line: makeLine(),
      tone: makeTone(),
    });
    expect(badLength).toMatchObject({
      status: "unavailable",
      reason: "buffer-length-mismatch",
      autoFallbackOccurred: false,
    });

    // 실행 중 파이프라인 실패 및 큐 제출 실패 시에도 대여/할당 GPU 버퍼를 모두 폐기하고 자동 폴백 없이 unavailable 반환
    const failing = createMockGpuDevice({ failOnPipeline: true });
    const failed = await dispatchStudioBg3dLiveInkWebGpuCompute({
      device: failing.device,
      gbuffer,
      line: makeLine(),
      tone: makeTone(),
    });
    expect(failed).toMatchObject({
      status: "unavailable",
      reason: "dispatch-failed",
      autoFallbackOccurred: false,
    });
    expect(failing.buffers.every((buf) => buf.destroyed)).toBe(true);
    disposeStudioWebGpuDevicePool(failing.device);

    const submitFailing = createMockGpuDevice({ failOnSubmit: true });
    const submitFailed = await dispatchStudioBg3dLiveInkWebGpuCompute({
      device: submitFailing.device,
      gbuffer,
      line: makeLine(),
      tone: makeTone(),
    });
    expect(submitFailed).toMatchObject({
      status: "unavailable",
      reason: "dispatch-failed",
      autoFallbackOccurred: false,
    });
    expect(submitFailing.buffers.length).toBeGreaterThan(0);
    expect(submitFailing.buffers.every((buf) => buf.destroyed)).toBe(true);
    disposeStudioWebGpuDevicePool(submitFailing.device);
  });

  it("프로덕션 브리지(studio-bg3d-live-ink-bake-bridge)에서 WebGPU 컴퓨트 Live Ink 굽기·영속화·실패 격리가 연결된다", async () => {
    const docId = "doc-webgpu-live-ink-bake";
    const storage = memoryStorage();
    clearBakedManuscriptCutLayers(docId, storage);

    const harness = createMockGpuDevice({ seedReadbackByte: 220 });
    const readiness = inspectLiveInkWebGpuComputeReadiness(harness.device, 32, 24);
    expect(readiness.ready).toBe(true);
    expect(readiness.wgsl.valid).toBe(true);
    expect(readiness.capability.workgroups).toEqual([4, 3, 1]);

    const encodeSpy = vi.fn(
      (_rgba: Uint8ClampedArray, w: number, h: number, passKind: "ink" | "tone" | "gi-fog") =>
        `opfs://webgpu/${passKind}-${w}x${h}.png`,
    );

    const baked = await bakeLiveInkCutWithWebGpuCompute({
      device: harness.device,
      gbuffer: makeGbuffer(32, 24),
      line: makeLine(),
      tone: makeTone(),
      giFog: { characterDepthPlane01: 0.35, fogDensity: 0.3 },
      captureBase: {
        sceneId: "rooftop-sunset",
        cameraId: "cam-two-shot",
        stage: "live-ink",
        inkLineWeightPx: 1.75,
        assetIds: ["asset-school-roof", "asset-char-vrm"],
        capturedAt: "2026-12-22T03:00:00.000Z",
      },
      targetDocumentId: docId,
      targetCutIndex: 2,
      previewMode: "split-wipe",
      splitWipeRatio: 0.55,
      encodePassRgba: encodeSpy,
      persist: true,
      storage,
    });

    expect(baked.ok).toBe(true);
    if (baked.ok) {
      expect(baked.persistedToStorage).toBe(true);
      expect(baked.layer.inkPassRef).toBe("opfs://webgpu/ink-32x24.png");
      expect(baked.layer.shadedPassRef).toBe("opfs://webgpu/gi-fog-32x24.png");
      expect(baked.layer.computeDispatchReceipt).toEqual({
        status: "dispatched",
        backend: "webgpu-compute",
        entryPoint: STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT,
        workgroups: [4, 3, 1],
        autoFallbackOccurred: false,
      });
      expect(baked.layerStack.layers.map((entry) => entry.passKind)).toEqual(["shaded", "ink"]);
      expect(listBakedManuscriptCutLayers(docId, storage)).toHaveLength(1);
    }
    expect(encodeSpy).toHaveBeenCalledTimes(2);

    // WebGPU 불가 시 ADR-0018에 따라 다른 엔진으로 자동 전환하지 않고 WEBGPU_UNAVAILABLE 반환
    const unavailableBake = await bakeLiveInkCutWithWebGpuCompute({
      device: null,
      gbuffer: makeGbuffer(32, 24),
      line: makeLine(),
      tone: makeTone(),
      captureBase: {
        sceneId: "rooftop-sunset",
        cameraId: "cam-two-shot",
        stage: "live-ink",
        inkLineWeightPx: 1.75,
        assetIds: [],
        capturedAt: "2026-12-22T03:00:00.000Z",
      },
      targetDocumentId: docId,
      targetCutIndex: 3,
      previewMode: "live-ink-only",
      splitWipeRatio: 0.5,
      persist: true,
      storage,
    });
    expect(unavailableBake.ok).toBe(false);
    if (!unavailableBake.ok) {
      expect(unavailableBake.code).toBe("WEBGPU_UNAVAILABLE");
      expect(unavailableBake.computeResult.status).toBe("unavailable");
      expect(unavailableBake.computeResult.autoFallbackOccurred).toBe(false);
    }
    expect(listBakedManuscriptCutLayers(docId, storage)).toHaveLength(1);
    clearBakedManuscriptCutLayers(docId, storage);
  });
});
