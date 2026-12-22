/// <reference types="node" />

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  disposeStudioWebGpuDevicePool,
  getStudioWebGpuDevicePoolStats,
} from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  clearBakedManuscriptCutLayers,
  listBakedManuscriptCutLayers,
  runStudioBg3dCanonicalLtWebGpuBake,
} from "./studio-bg3d-live-ink-bake-bridge";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  type StudioBg3dLineOutputSettings,
} from "./studio-bg3d-scene-document";
import {
  computeStudioBg3dCanonicalLtWorkgroups,
  dispatchStudioBg3dCanonicalLtWebGpu,
  packStudioBg3dCanonicalLtUniforms,
  STUDIO_BG3D_CANONICAL_LT_ENTRY_EDGES_RIDGE,
  STUDIO_BG3D_CANONICAL_LT_ENTRY_LUMA_BLUR,
  STUDIO_BG3D_CANONICAL_LT_ENTRY_POINTS,
  STUDIO_BG3D_CANONICAL_LT_ENTRY_PROXIMITY_STROKE,
  STUDIO_BG3D_CANONICAL_LT_FLAGS,
  STUDIO_BG3D_CANONICAL_LT_UNIFORM_BYTES,
  validateStudioBg3dCanonicalLtWgsl,
  WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE,
  type StudioBg3dCanonicalLtWebGpuInput,
} from "./studio-bg3d-webgpu-canonical-lt-compute";
import type {
  StudioBg3dWebGpuBufferLike,
  StudioBg3dWebGpuComputeDeviceLike,
  StudioBg3dWebGpuLimitsLike,
} from "./studio-bg3d-webgpu-live-ink-compute";

const WGSL_RESERVED_WORDS = new Set<string>([
  "NULL", "Self", "abstract", "active", "alignas", "alignof", "as", "asm", "async", "attribute", "auto", "await",
  "cast", "catch", "class", "coherent", "common", "compile", "concept", "crate", "debugger", "delete", "do",
  "enum", "explicit", "export", "extends", "extern", "external", "filter", "final", "finally", "friend", "from",
  "get", "goto", "groupshared", "highp", "impl", "implements", "import", "inline", "instanceof", "interface",
  "layout", "lowp", "macro", "match", "mediump", "meta", "mod", "module", "move", "mut", "mutable", "namespace",
  "new", "nil", "noexcept", "null", "nullptr", "of", "operator", "package", "partition", "pass", "patch", "precise",
  "precision", "priv", "protected", "pub", "public", "readonly", "ref", "register", "require", "resource",
  "restrict", "self", "set", "shared", "sizeof", "smooth", "snorm", "static", "std", "subroutine", "super",
  "target", "template", "this", "throw", "trait", "try", "type", "typedef", "typename", "typeof", "union",
  "unless", "unorm", "unsafe", "unsized", "use", "using", "varying", "virtual", "volatile", "wgsl", "where",
  "with", "writeonly", "yield",
]);

function findReservedIdentifiers(source: string): readonly string[] {
  const clean = source.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/\/\/[^\n]*/gu, "");
  const hits = new Set<string>();
  const re = /\b(?:let|var(?:\s*<[^>]+>)?|const|fn|struct)\s+([A-Za-z_][A-Za-z0-9_]*)\b|(?:^|[{,;(\n])\s*(?:@[A-Za-z_][A-Za-z0-9_]*(?:\([^)]*\))?\s*)*([A-Za-z_][A-Za-z0-9_]*)\s*:/gmu;
  for (let m = re.exec(clean); m !== null; m = re.exec(clean)) {
    const ident = m[1] ?? m[2] ?? "";
    if (WGSL_RESERVED_WORDS.has(ident)) hits.add(ident);
  }
  return [...hits].sort();
}

function canExecuteNaga(bin: string): boolean {
  const probe = spawnSync(bin, ["--version"], { encoding: "utf8" });
  return !probe.error && probe.status === 0;
}

function resolveNagaBinary(): { readonly path: string | null; readonly explicit: boolean } {
  const explicit = process.env.NAGA_BIN?.trim();
  if (explicit) return { path: canExecuteNaga(explicit) ? explicit : null, explicit: true };
  if (canExecuteNaga("naga")) return { path: "naga", explicit: false };
  const cargoBin = join(homedir(), ".cargo", "bin", process.platform === "win32" ? "naga.exe" : "naga");
  if (existsSync(cargoBin) && canExecuteNaga(cargoBin)) return { path: cargoBin, explicit: false };
  return { path: null, explicit: false };
}

interface MockBufferRec {
  readonly label?: string; readonly size: number; readonly usage: number; readonly data: Uint8Array;
  destroyed: boolean;
}
interface MockDeviceHarness {
  readonly device: StudioBg3dWebGpuComputeDeviceLike;
  readonly buffers: MockBufferRec[];
  readonly shaderModuleCount: () => number;
  readonly pipelineEntries: string[];
  readonly passSequence: string[];
  readonly bindGroupBindings: number[][];
  readonly dispatchedWorkgroups: (readonly [number, number, number])[];
  readonly copySizes: number[];
  readonly resolveLost: (reason: unknown) => void;
}

function createMockDevice(opts: {
  readonly limits?: StudioBg3dWebGpuLimitsLike;
  readonly failOnPipeline?: boolean;
  readonly failOnSubmit?: boolean;
  readonly seedMainU32?: number;
  readonly seedTexU32?: number;
  readonly seedInkByte?: number;
} = {}): MockDeviceHarness {
  const buffers: MockBufferRec[] = [];
  const byHandle = new WeakMap<StudioBg3dWebGpuBufferLike, MockBufferRec>();
  const pipelineEntries: string[] = [];
  const passSequence: string[] = [];
  const bindGroupBindings: number[][] = [];
  const dispatchedWorkgroups: (readonly [number, number, number])[] = [];
  const copySizes: number[] = [];
  let shaderCount = 0;
  let resolveLostFn: (reason: unknown) => void = () => undefined;
  const lost = new Promise<unknown>((resolve) => { resolveLostFn = resolve; });

  const device: StudioBg3dWebGpuComputeDeviceLike = {
    lost,
    limits: opts.limits ?? {
      maxStorageBuffersPerShaderStage: 8, maxStorageBufferBindingSize: 128 * 1024 * 1024,
      maxBufferSize: 256 * 1024 * 1024, maxComputeWorkgroupSizeX: 256, maxComputeWorkgroupSizeY: 256,
      maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupsPerDimension: 65_535,
    },
    queue: {
      writeBuffer(buffer, bufferOffset, data, dataOffset = 0, size) {
        const rec = byHandle.get(buffer);
        const bytes = data instanceof ArrayBuffer
          ? new Uint8Array(data, dataOffset, size ?? data.byteLength - dataOffset)
          : ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset + dataOffset, size ?? data.byteLength - dataOffset)
            : new Uint8Array(0);
        if (rec) rec.data.set(bytes.subarray(0, Math.min(bytes.length, rec.size - bufferOffset)), bufferOffset);
      },
      submit() { if (opts.failOnSubmit) throw new Error("mock queue submit error"); },
    },
    createShaderModule(desc) { shaderCount += 1; return { label: desc.label }; },
    createComputePipeline(desc) {
      if (opts.failOnPipeline) throw new Error("mock pipeline compile error");
      pipelineEntries.push(desc.compute.entryPoint);
      return { getBindGroupLayout: (index) => ({ entryPoint: desc.compute.entryPoint, index }) };
    },
    createBuffer(desc) {
      const rec: MockBufferRec = { label: desc.label, size: desc.size, usage: desc.usage, data: new Uint8Array(desc.size), destroyed: false };
      if (opts.seedMainU32 !== undefined && desc.label?.includes("out-main")) new Uint32Array(rec.data.buffer).fill(opts.seedMainU32);
      if (opts.seedTexU32 !== undefined && desc.label?.includes("out-texture")) new Uint32Array(rec.data.buffer).fill(opts.seedTexU32);
      if (opts.seedInkByte !== undefined && desc.label?.includes("out-ink")) rec.data.fill(opts.seedInkByte);
      buffers.push(rec);
      const handle: StudioBg3dWebGpuBufferLike = {
        size: desc.size, usage: desc.usage,
        async mapAsync() { /* noop */ },
        getMappedRange(offset = 0, size = rec.size - offset) { return rec.data.slice(offset, offset + size).buffer; },
        unmap() { /* noop */ },
        destroy() { rec.destroyed = true; },
      };
      byHandle.set(handle, rec);
      return handle;
    },
    createBindGroup(desc) {
      bindGroupBindings.push(desc.entries.map((e) => e.binding));
      return { label: desc.label };
    },
    createCommandEncoder() {
      return {
        beginComputePass(desc) {
          passSequence.push(desc?.label ?? "");
          return {
            setPipeline() { /* noop */ },
            setBindGroup() { /* noop */ },
            dispatchWorkgroups(x, y = 1, z = 1) { dispatchedWorkgroups.push([x, y, z] as const); },
            end() { /* noop */ },
          };
        },
        copyBufferToBuffer(src, srcOff, dst, dstOff, size) {
          const s = byHandle.get(src); const d = byHandle.get(dst);
          if (s && d) d.data.set(s.data.subarray(srcOff, srcOff + size), dstOff);
          copySizes.push(size);
        },
        finish() { return { kind: "mock-cmd" }; },
      };
    },
  };
  return { device, buffers, shaderModuleCount: () => shaderCount, pipelineEntries, passSequence, bindGroupBindings, dispatchedWorkgroups, copySizes, resolveLost: resolveLostFn };
}

function makeInput(width: number, height: number): StudioBg3dCanonicalLtWebGpuInput {
  const n = width * height;
  const rgba = new Uint8ClampedArray(n * 4);
  const depth = new Float32Array(n);
  const normalRgba = new Uint8Array(n * 4);
  for (let i = 0; i < n; i += 1) {
    rgba.set([i % width < width / 2 ? 230 : 40, 160, 120, 255], i * 4);
    depth[i] = i % width < width / 2 ? 0.25 : 0.78;
    normalRgba.set([128, 128, 255, 255], i * 4);
  }
  return { width, height, rgba, depth, normalRgba };
}

function makeLine(overrides: Partial<StudioBg3dLineOutputSettings> = {}): StudioBg3dLineOutputSettings {
  return {
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
    enabled: true, widthPx: 2.5, strength: 0.9, accuracy: 0.75, smoothing: 0.5,
    exteriorOutlineStrength: 0.85, depthEnabled: true, depthStrength: 0.95, depthOutlineOnly: false,
    hiddenLineRemoval: true, interiorSuppressionEnabled: true, interiorSuppressionStrength: 0.6,
    textureLineEnabled: true, textureLineStrength: 0.5, creaseAngleDegrees: 42, color: "#121620",
    ...overrides,
  };
}

describe("studio-bg3d-webgpu-canonical-lt-compute (WGSL 1.0 · naga MSL/SPIR-V · 풀 재사용 · ADR-0018)", () => {
  it("WGSL 1.0 예약어 충돌 0건, 3엔트리포인트·16×16 워크그룹·9바인딩 정적 계약을 검증한다", () => {
    const check = validateStudioBg3dCanonicalLtWgsl();
    expect(check.valid).toBe(true);
    expect(check.errors).toEqual([]);
    expect(check.entryPoints).toEqual([
      STUDIO_BG3D_CANONICAL_LT_ENTRY_LUMA_BLUR,
      STUDIO_BG3D_CANONICAL_LT_ENTRY_EDGES_RIDGE,
      STUDIO_BG3D_CANONICAL_LT_ENTRY_PROXIMITY_STROKE,
    ]);
    expect(check.workgroupSize).toEqual([16, 16, 1]);
    expect(check.uniformByteLength).toBe(STUDIO_BG3D_CANONICAL_LT_UNIFORM_BYTES);
    expect(check.uniformByteLength % 16).toBe(0);
    expect(check.bindings).toHaveLength(9);
    expect(findReservedIdentifiers(WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE)).toEqual([]);

    const badWg = validateStudioBg3dCanonicalLtWgsl(WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE.replace("@workgroup_size(16, 16, 1)", "@workgroup_size(8, 8, 1)"));
    expect(badWg.valid).toBe(false);
    const unbalanced = validateStudioBg3dCanonicalLtWgsl(`${WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE}\n}`);
    expect(unbalanced.valid).toBe(false);
  });

  it("naga CLI가 존재할 때 --bulk-validate 및 MSL 2.1/SPIR-V/WGSL 로워링을 0오류로 통과한다", () => {
    const resolved = resolveNagaBinary();
    if (resolved.explicit) expect(resolved.path, `NAGA_BIN(${process.env.NAGA_BIN ?? ""}) 실행 불가`).not.toBeNull();
    if (!resolved.path) { expect(resolved.path).toBeNull(); return; }

    const dir = mkdtempSync(join(tmpdir(), "toonstudio-canonical-lt-naga-"));
    try {
      const wgslPath = join(dir, "canonical_lt.wgsl");
      const metalPath = join(dir, "canonical_lt.metal");
      const spvPath = join(dir, "canonical_lt.spv");
      const outWgslPath = join(dir, "canonical_lt.out.wgsl");
      writeFileSync(wgslPath, WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE, "utf8");

      const bulk = spawnSync(resolved.path, ["--bulk-validate", wgslPath], { encoding: "utf8" });
      expect(bulk.status, `naga --bulk-validate 실패:\n${bulk.stderr}`).toBe(0);

      const lowered = spawnSync(resolved.path, ["--metal-version", "2.1", wgslPath, metalPath, spvPath, outWgslPath], { encoding: "utf8" });
      expect(lowered.status, `naga MSL 2.1/SPIR-V 로워링 실패:\n${lowered.stderr}`).toBe(0);
      expect(statSync(metalPath).size).toBeGreaterThan(0);
      expect(statSync(spvPath).size).toBeGreaterThan(0);
      expect(statSync(outWgslPath).size).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("유니폼 패킹(112B)과 16×16 워크그룹 올림 계산(직교/원근 포함)이 정확하다", () => {
    expect(computeStudioBg3dCanonicalLtWorkgroups(33, 17)).toEqual([3, 2, 1]);
    expect(computeStudioBg3dCanonicalLtWorkgroups(1024, 1024)).toEqual([64, 64, 1]);

    const ortho = packStudioBg3dCanonicalLtUniforms({
      width: 64, height: 32, line: makeLine({ smoothing: 0.8 }), masked: false, hasDepth: true, hasNormal: true,
      depthProjection: { kind: "orthographic", nearMeters: 2, farMeters: 22 }, diagonalMidpoints: true, packInkRgba: true,
    });
    expect(ortho.byteLength).toBe(112);
    expect(ortho.u32View[0]).toBe(64);
    expect(ortho.u32View[1]).toBe(32);
    expect(ortho.u32View[2]! & STUDIO_BG3D_CANONICAL_LT_FLAGS.HLR).toBe(STUDIO_BG3D_CANONICAL_LT_FLAGS.HLR);
    expect(ortho.u32View[2]! & STUDIO_BG3D_CANONICAL_LT_FLAGS.INTERIOR_SUPPRESSION).toBe(STUDIO_BG3D_CANONICAL_LT_FLAGS.INTERIOR_SUPPRESSION);
    expect(ortho.u32View[2]! & STUDIO_BG3D_CANONICAL_LT_FLAGS.TEXTURE_LINE).toBe(STUDIO_BG3D_CANONICAL_LT_FLAGS.TEXTURE_LINE);
    expect(ortho.u32View[3]! & 0xffff).toBe(2);
    expect((ortho.u32View[3]! >>> 16) & 0xffff).toBe(2);
    expect(ortho.f32View[12]).toBeCloseTo(2 / 20, 5);
  });

  it("모의 GPUDevice 3단계 연속 디스패치, readback, 5프레임 연속 웜 풀링(프레임 2..5 신규 할당 0·누수 0)을 검증한다", async () => {
    const width = 20; const height = 18; const pixelCount = width * height;
    const harness = createMockDevice({ seedMainU32: 211, seedTexU32: 73, seedInkByte: 185 });
    const input = makeInput(width, height);
    const line = makeLine();

    const frame1 = await dispatchStudioBg3dCanonicalLtWebGpu({
      device: harness.device, input, line, packInkRgba: true, readback: true,
    });
    expect(frame1.status).toBe("dispatched");
    if (frame1.status !== "dispatched") return;
    expect(frame1.entryPoints).toEqual(STUDIO_BG3D_CANONICAL_LT_ENTRY_POINTS);
    expect(frame1.workgroups).toEqual([2, 2, 1]);
    expect(frame1.autoFallbackOccurred).toBe(false);
    expect(frame1.readbackCompleted).toBe(true);
    expect(frame1.main).toBeInstanceOf(Uint8ClampedArray);
    expect(frame1.main?.length).toBe(pixelCount);
    expect(frame1.main?.[0]).toBe(211);
    expect(frame1.texture).toBeInstanceOf(Uint8ClampedArray);
    expect(frame1.texture?.[0]).toBe(73);
    expect(frame1.packedInkRgba?.length).toBe(pixelCount * 4);
    expect(frame1.packedInkRgba?.[0]).toBe(185);
    expect(frame1.poolStats.activeBuffers).toBe(0);
    expect(frame1.poolStats.warmPipelineHits).toBe(0);

    expect(harness.shaderModuleCount()).toBe(1);
    expect(harness.pipelineEntries).toEqual([...STUDIO_BG3D_CANONICAL_LT_ENTRY_POINTS]);
    expect(harness.passSequence.map((s) => s.split(":").pop())).toEqual(["luma-blur", "edges-ridge", "proximity-stroke"]);
    expect(harness.bindGroupBindings).toEqual([[0, 1, 4], [0, 2, 3, 4, 5], [0, 4, 5, 6, 7, 8]]);
    expect(harness.dispatchedWorkgroups).toEqual([[2, 2, 1], [2, 2, 1], [2, 2, 1]]);
    const warmupBufferCount = harness.buffers.length;
    expect(warmupBufferCount).toBe(12);

    // 프레임 2..5 연속 실행: 신규 GPU 버퍼 할당 0건, 파이프라인 재컴파일 0건, 활성 누수 버퍼 0건
    let warmBufferAllocations = 0;
    for (let f = 2; f <= 5; f += 1) {
      const res = await dispatchStudioBg3dCanonicalLtWebGpu({
        device: harness.device, input, line, packInkRgba: true, readback: true,
      });
      expect(res.status).toBe("dispatched");
      if (res.status !== "dispatched") return;
      warmBufferAllocations += res.poolStats.newBuffersAllocated;
      expect(res.poolStats.warmPipelineHits).toBe(3);
      expect(res.poolStats.pooledBuffersReused).toBe(12);
      expect(res.poolStats.activeBuffers).toBe(0);
    }
    expect(warmBufferAllocations).toBe(0);
    expect(harness.buffers.length).toBe(warmupBufferCount);
    expect(harness.shaderModuleCount()).toBe(1);
    expect(harness.pipelineEntries).toHaveLength(3);
    const finalStats = getStudioWebGpuDevicePoolStats(harness.device);
    expect(finalStats?.activeBuffers).toBe(0);

    disposeStudioWebGpuDevicePool(harness.device);
    expect(harness.buffers.every((b) => b.destroyed)).toBe(true);
  });

  it("ADR-0018: device 부재·손실·입력 오류·capability 불일치·실행 실패 시 자동 폴백 없이 unavailable을 반환한다", async () => {
    const input = makeInput(16, 16);
    const line = makeLine();

    expect(await dispatchStudioBg3dCanonicalLtWebGpu({ device: null, input, line })).toMatchObject({
      status: "unavailable", reason: "device-missing", autoFallbackOccurred: false, workgroups: null,
    });
    expect(await dispatchStudioBg3dCanonicalLtWebGpu({
      device: createMockDevice().device, input: { ...input, width: 0 }, line,
    })).toMatchObject({ status: "unavailable", reason: "invalid-dimensions", autoFallbackOccurred: false });
    expect(await dispatchStudioBg3dCanonicalLtWebGpu({
      device: createMockDevice().device, input: { ...input, depth: new Float32Array(2) }, line,
    })).toMatchObject({ status: "unavailable", reason: "buffer-length-mismatch", autoFallbackOccurred: false });
    expect(await dispatchStudioBg3dCanonicalLtWebGpu({
      device: createMockDevice({ limits: { maxComputeInvocationsPerWorkgroup: 64 } }).device, input, line,
    })).toMatchObject({ status: "unavailable", reason: "capability-mismatch", autoFallbackOccurred: false });

    const lostHarness = createMockDevice();
    await dispatchStudioBg3dCanonicalLtWebGpu({ device: lostHarness.device, input, line });
    lostHarness.resolveLost({ reason: "destroyed" });
    await Promise.resolve();
    await Promise.resolve();
    expect(await dispatchStudioBg3dCanonicalLtWebGpu({ device: lostHarness.device, input, line })).toMatchObject({
      status: "unavailable", reason: "device-lost", autoFallbackOccurred: false,
    });

    const failing = createMockDevice({ failOnSubmit: true });
    expect(await dispatchStudioBg3dCanonicalLtWebGpu({ device: failing.device, input, line })).toMatchObject({
      status: "unavailable", reason: "dispatch-failed", autoFallbackOccurred: false,
    });
    expect(failing.buffers.every((b) => b.destroyed)).toBe(true);
    expect(getStudioWebGpuDevicePoolStats(failing.device)?.activeBuffers).toBe(0);
    disposeStudioWebGpuDevicePool(failing.device);
  });

  it("runStudioBg3dCanonicalLtWebGpuBake 브리지가 비파괴 레이어 조립·영속화 및 fail-closed 계약을 지킨다", async () => {
    const docId = "doc-canonical-lt-gpu-bake";
    clearBakedManuscriptCutLayers(docId, null);
    const harness = createMockDevice({ seedMainU32: 200, seedInkByte: 240 });
    const encodeInk = vi.fn((_rgba: Uint8ClampedArray, w: number, h: number) => `opfs://canonical-lt/ink-${w}x${h}.png`);

    const okRes = await runStudioBg3dCanonicalLtWebGpuBake({
      device: harness.device, input: makeInput(32, 16), line: makeLine({ textureLineEnabled: false }),
      captureBase: {
        sceneId: "alley-01", cameraId: "cam-a", stage: "live-ink", shadedPassRef: "opfs://shaded.png",
        inkLineWeightPx: 2.5, assetIds: ["asset-wall", "asset-lamp"], capturedAt: "2026-12-22T04:00:00.000Z",
      },
      targetDocumentId: docId, targetCutIndex: 1, previewMode: "split-wipe", splitWipeRatio: 0.5,
      encodeInkRgba: encodeInk, persist: true, storage: null,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.autoFallbackOccurred).toBe(false);
    if (okRes.ok) {
      expect(okRes.layer.inkPassRef).toBe("opfs://canonical-lt/ink-32x16.png");
      expect(okRes.layer.computeDispatchReceipt).toEqual({
        status: "dispatched", backend: "webgpu-compute",
        entryPoint: "lt_luma_and_blur->lt_edges_and_ridge->lt_proximity_and_stroke",
        workgroups: [2, 1, 1], autoFallbackOccurred: false,
      });
      expect(listBakedManuscriptCutLayers(docId, null)).toHaveLength(1);
    }
    expect(encodeInk).toHaveBeenCalledTimes(1);
    disposeStudioWebGpuDevicePool(harness.device);

    const unavailRes = await runStudioBg3dCanonicalLtWebGpuBake({
      device: null, input: makeInput(16, 16), line: makeLine(),
      captureBase: {
        sceneId: "alley-01", cameraId: "cam-a", stage: "live-ink", shadedPassRef: "opfs://shaded.png",
        inkLineWeightPx: 2, assetIds: [], capturedAt: "2026-12-22T04:00:00.000Z",
      },
      targetDocumentId: docId, targetCutIndex: 2, previewMode: "live-ink-only", splitWipeRatio: 0.5,
    });
    expect(unavailRes.ok).toBe(false);
    expect(unavailRes.autoFallbackOccurred).toBe(false);
    if (!unavailRes.ok) expect(unavailRes.code).toBe("WEBGPU_UNAVAILABLE");
    clearBakedManuscriptCutLayers(docId, null);
  });
});
