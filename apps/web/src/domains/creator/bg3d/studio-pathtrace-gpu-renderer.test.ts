import { afterEach, describe, expect, it, vi } from "vitest";

import { acquireStudioPathtraceGpuRuntime, disposeStudioPathtraceGpuRuntime } from "../scene-3d/pathtrace-gpu-runtime";
import { createAreaLightScene } from "../scene-3d/pathtrace-test-scenes";
import { renderStudioPathtraceGpu, unpackStudioPathtraceGpuAccumToFilm } from "../scene-3d/studio-pathtrace-gpu-renderer";
import { createStudioPathtraceFilm, resolveStudioPathtraceFilm } from "../studio-pathtrace-film";
import { createStudioPathtraceContext } from "../studio-pathtrace-integrator";
import {
  STUDIO_PATHTRACE_BINDINGS,
  STUDIO_PATHTRACE_UNIFORM_BYTES,
  STUDIO_PATHTRACE_UNIFORM_OFFSETS,
  planStudioPathtraceDispatch,
} from "../studio-pathtrace-wgsl";

const USAGE_MAP_READ = 0x0001;
const USAGE_COPY_SRC = 0x0004;
const USAGE_UNIFORM = 0x0040;
const USAGE_STORAGE = 0x0080;

interface MockGpuBuffer {
  readonly size: number;
  readonly usage: number;
  readonly backing: ArrayBuffer;
  destroyed: boolean;
  destroy(): void;
  mapAsync(mode: number): Promise<void>;
  getMappedRange(): ArrayBuffer;
  unmap(): void;
}
interface MockBindGroup {
  readonly entries: readonly { readonly binding: number; readonly resource: { readonly buffer: MockGpuBuffer } }[];
}
type MockCommand =
  | { readonly kind: "compute"; readonly bindGroup: MockBindGroup; readonly workgroups: readonly [number, number, number] }
  | { readonly kind: "copy"; readonly source: MockGpuBuffer; readonly destination: MockGpuBuffer; readonly size: number };
type MockTimelineEvent =
  | { readonly kind: "write-uniform"; readonly sampleIndex: number; readonly samplesPerPixel: number }
  | { readonly kind: "submit-compute"; readonly sampleIndexAtSubmit: number; readonly workgroups: readonly [number, number, number] }
  | { readonly kind: "submit-readback"; readonly byteLength: number };

interface MockDeviceState {
  readonly buffers: MockGpuBuffer[];
  readonly timeline: MockTimelineEvent[];
  readonly boundBindings: number[][];
  deviceDestroyed: boolean;
  computeSubmits: number;
  readbackSubmits: number;
}

function sampleRadiance(p: number, s: number): readonly [number, number, number] {
  return [0.08 * (p + 1) + 0.05 * (s + 1), 0.04 * (p + 1) + 0.03 * (s + 1), 0.02 * (p + 1) + 0.02 * (s + 1)];
}

function createMockPathtraceGpu(
  options: { readonly maxStorageBuffersPerShaderStage?: number; readonly failOnReadback?: boolean } = {},
) {
  const state: MockDeviceState = {
    buffers: [], timeline: [], boundBindings: [], deviceDestroyed: false, computeSubmits: 0, readbackSubmits: 0,
  };
  let resolveLost: ((info: unknown) => void) | null = null;
  const lost = new Promise<unknown>((resolve) => { resolveLost = resolve; });

  const makeBuffer = (d: { size: number; usage: number }): MockGpuBuffer => {
    const backing = new ArrayBuffer(d.size);
    const buffer: MockGpuBuffer = {
      size: d.size, usage: d.usage, backing, destroyed: false,
      destroy() { buffer.destroyed = true; },
      mapAsync: () => (options.failOnReadback ? Promise.reject(new Error("mapAsync failed")) : Promise.resolve()),
      getMappedRange: () => backing,
      unmap: () => undefined,
    };
    state.buffers.push(buffer);
    return buffer;
  };

  const runCompute = (cmd: Extract<MockCommand, { kind: "compute" }>): void => {
    const uBuf = cmd.bindGroup.entries.find((e) => e.binding === STUDIO_PATHTRACE_BINDINGS.uniform)?.resource.buffer;
    const aBuf = cmd.bindGroup.entries.find((e) => e.binding === STUDIO_PATHTRACE_BINDINGS.accum)?.resource.buffer;
    if (!uBuf || !aBuf) throw new Error("missing uniform/accum binding");
    const u32 = new Uint32Array(uBuf.backing);
    const pixels = u32[STUDIO_PATHTRACE_UNIFORM_OFFSETS.width / 4] * u32[STUDIO_PATHTRACE_UNIFORM_OFFSETS.height / 4];
    const sampleIndex = u32[STUDIO_PATHTRACE_UNIFORM_OFFSETS.sampleIndex / 4];
    const accum = new Float32Array(aBuf.backing);
    for (let p = 0; p < pixels; p += 1) {
      const [r, g, b] = sampleRadiance(p, sampleIndex);
      accum[p * 4] += r;
      accum[p * 4 + 1] += g;
      accum[p * 4 + 2] += b;
      accum[p * 4 + 3] += 1;
    }
    state.computeSubmits += 1;
    state.timeline.push({ kind: "submit-compute", sampleIndexAtSubmit: sampleIndex, workgroups: cmd.workgroups });
  };

  const device = {
    lost,
    destroy: () => { state.deviceDestroyed = true; },
    createBuffer: makeBuffer,
    createShaderModule: (d: { code: string }) => ({ code: d.code }),
    createComputePipeline: (d: { label?: string }) => ({ label: d.label, getBindGroupLayout: (i: number) => ({ groupIndex: i }) }),
    createBindGroup: (d: MockBindGroup) => {
      state.boundBindings.push(d.entries.map((entry) => entry.binding));
      return d;
    },
    createCommandEncoder: () => {
      const commands: MockCommand[] = [];
      return {
        beginComputePass: () => {
          let active: MockBindGroup | null = null;
          return {
            setPipeline: () => undefined,
            setBindGroup: (_i: number, bg: MockBindGroup) => { active = bg; },
            dispatchWorkgroups: (x: number, y = 1, z = 1) => {
              if (!active) throw new Error("bindGroup not set");
              commands.push({ kind: "compute", bindGroup: active, workgroups: [x, y, z] });
            },
            end: () => undefined,
          };
        },
        copyBufferToBuffer: (src: MockGpuBuffer, _so: number, dst: MockGpuBuffer, _do: number, size: number) => {
          commands.push({ kind: "copy", source: src, destination: dst, size });
        },
        finish: () => ({ commands }),
      };
    },
    queue: {
      writeBuffer: (target: MockGpuBuffer, offset: number, data: ArrayBuffer | ArrayBufferView, dOff = 0, size?: number) => {
        const src = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset + dOff, size ?? data.byteLength)
          : new Uint8Array(data, dOff, size ?? data.byteLength);
        new Uint8Array(target.backing, offset, src.byteLength).set(src);
        if ((target.usage & USAGE_UNIFORM) !== 0 && src.byteLength === STUDIO_PATHTRACE_UNIFORM_BYTES) {
          const u32 = new Uint32Array(target.backing);
          if (u32[STUDIO_PATHTRACE_UNIFORM_OFFSETS.width / 4] > 0) {
            state.timeline.push({
              kind: "write-uniform",
              sampleIndex: u32[STUDIO_PATHTRACE_UNIFORM_OFFSETS.sampleIndex / 4],
              samplesPerPixel: u32[STUDIO_PATHTRACE_UNIFORM_OFFSETS.samplesPerPixel / 4],
            });
          }
        }
      },
      submit: (cbs: readonly { readonly commands: readonly MockCommand[] }[]) => {
        for (const cb of cbs) {
          for (const cmd of cb.commands) {
            if (cmd.kind === "compute") runCompute(cmd);
            else {
              new Uint8Array(cmd.destination.backing, 0, cmd.size).set(new Uint8Array(cmd.source.backing, 0, cmd.size));
              state.readbackSubmits += 1;
              state.timeline.push({ kind: "submit-readback", byteLength: cmd.size });
            }
          }
        }
      },
    },
  };

  const gpu = {
    requestAdapter: () =>
      Promise.resolve({
        limits: { maxStorageBuffersPerShaderStage: options.maxStorageBuffersPerShaderStage ?? 10 },
        requestDevice: () => Promise.resolve(device),
      }),
  };
  return { gpu: gpu as unknown as GPU, state, loseDevice: () => resolveLost?.({ reason: "destroyed" }) };
}

function makeTestContext(width = 4, height = 3, samplesPerPixel = 6) {
  const { scene, bvh } = createAreaLightScene();
  return createStudioPathtraceContext({ scene, bvh, width, height, options: { samplesPerPixel, seed: 20261222 } });
}

afterEach(() => {
  disposeStudioPathtraceGpuRuntime();
});

describe("renderStudioPathtraceGpu — 배치 실행 · 해저드 방지 · 버퍼 회수 · 리졸브 동등성", () => {
  it("samplesPerPixel=6, samplesPerBatch=2 에서 writeUniform→submit 6회 순차 쌍 · 1회 리드백 · 전량 destroy · 필름 동등성", async () => {
    const { gpu, state } = createMockPathtraceGpu();
    const runtime = await acquireStudioPathtraceGpuRuntime({ gpu });
    if (!runtime) throw new Error("runtime");

    const writeUniformSpy = vi.spyOn(runtime, "writeUniform");
    const readbackSpy = vi.spyOn(runtime, "readbackFloats");
    const progressCalls: [number, number][] = [];

    const result = await renderStudioPathtraceGpu(makeTestContext(4, 3, 6), {
      runtime,
      samplesPerPixel: 6,
      samplesPerBatch: 2,
      exposure: 1.25,
      toneMap: "aces",
      onProgress: (completed, total) => progressCalls.push([completed, total]),
    });

    expect(result.status).toBe("completed");
    expect(result.autoFallbackOccurred).toBe(false);
    expect(result.samplesPerPixel).toBe(6);
    expect(result.completedSamples).toBe(6);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
    if (result.status !== "completed") return;

    const expectedPlan = planStudioPathtraceDispatch(12);
    expect(result.workgroups).toEqual(expectedPlan);
    expect(progressCalls).toEqual([[2, 6], [4, 6], [6, 6]]);

    // ① 매 샘플 writeUniform(0..5) 직후 submit() 6회 순차 쌍(유니폼 덮어쓰기 해저드 0건).
    expect(writeUniformSpy).toHaveBeenCalledTimes(6);
    expect(state.computeSubmits).toBe(6);
    expect(state.timeline.length).toBe(13);
    for (let s = 0; s < 6; s += 1) {
      expect(state.timeline[s * 2]).toEqual({ kind: "write-uniform", sampleIndex: s, samplesPerPixel: 6 });
      expect(state.timeline[s * 2 + 1]).toEqual({
        kind: "submit-compute",
        sampleIndexAtSubmit: s,
        workgroups: [expectedPlan.x, expectedPlan.y, 1],
      });
    }

    // ② readbackFloats 는 마지막 1회만 호출.
    expect(readbackSpy).toHaveBeenCalledTimes(1);
    expect(state.readbackSubmits).toBe(1);
    expect(state.timeline[12]).toEqual({ kind: "submit-readback", byteLength: 12 * 16 });

    // ③ 9개 스토리지(읽기 8 + 누적 1) + 유니폼 1 + 스테이징 1 전량 destroy(외부 runtime device 보존).
    expect(state.boundBindings).toEqual([[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]]);
    expect(state.buffers.filter((b) => (b.usage & USAGE_STORAGE) !== 0).length).toBe(9);
    expect(state.buffers.filter((b) => (b.usage & USAGE_STORAGE) !== 0 && (b.usage & USAGE_COPY_SRC) !== 0).length).toBe(1);
    expect(state.buffers.filter((b) => (b.usage & USAGE_UNIFORM) !== 0).length).toBe(1);
    expect(state.buffers.filter((b) => (b.usage & USAGE_MAP_READ) !== 0).length).toBe(1);
    expect(state.buffers.every((b) => b.destroyed)).toBe(true);
    expect(state.deviceDestroyed).toBe(false);

    // ④ pt_accum → StudioPathtraceFilm & resolveStudioPathtraceFilm 동등성.
    const expectedFilm = createStudioPathtraceFilm(4, 3);
    for (let s = 0; s < 6; s += 1) {
      for (let p = 0; p < 12; p += 1) {
        const [r, g, b] = sampleRadiance(p, s);
        expectedFilm.accum[p * 3] += r;
        expectedFilm.accum[p * 3 + 1] += g;
        expectedFilm.accum[p * 3 + 2] += b;
        expectedFilm.sampleCount[p] += 1;
      }
    }
    expect(Array.from(result.film.sampleCount)).toEqual(Array.from(expectedFilm.sampleCount));
    for (let i = 0; i < expectedFilm.accum.length; i += 1) {
      expect(result.film.accum[i]).toBeCloseTo(expectedFilm.accum[i], 5);
    }
    expect(result.rgba).toEqual(resolveStudioPathtraceFilm(expectedFilm, { exposure: 1.25, toneMap: "aces" }));
    runtime.dispose();
    expect(state.deviceDestroyed).toBe(true);
  });

  it("options.gpu 독립 획득 시 버퍼+디바이스 동시 dispose, disposeBuffers: false 는 외부 런타임 버퍼 유지", async () => {
    const owned = createMockPathtraceGpu();
    const resOwned = await renderStudioPathtraceGpu(makeTestContext(2, 2, 2), { gpu: owned.gpu, samplesPerPixel: 2 });
    expect(resOwned.status).toBe("completed");
    expect(owned.state.buffers.every((b) => b.destroyed)).toBe(true);
    expect(owned.state.deviceDestroyed).toBe(true);

    const ext = createMockPathtraceGpu();
    const runtime = await acquireStudioPathtraceGpuRuntime({ gpu: ext.gpu });
    if (!runtime) throw new Error("runtime");
    const resKeep = await renderStudioPathtraceGpu(makeTestContext(2, 2, 1), { runtime, samplesPerPixel: 1, disposeBuffers: false });
    expect(resKeep.status).toBe("completed");
    const nonStaging = ext.state.buffers.filter((b) => (b.usage & USAGE_MAP_READ) === 0);
    expect(nonStaging.length).toBe(10);
    expect(nonStaging.every((b) => !b.destroyed)).toBe(true);
    runtime.dispose();
  });

  it("unpackStudioPathtraceGpuAccumToFilm 이 vec4<f32> 언팩 및 NaN/음수 카운트를 정화한다", () => {
    const raw = new Float32Array([1.5, 0.5, 0.25, 2, Number.NaN, Number.POSITIVE_INFINITY, 0.4, -3]);
    const film = unpackStudioPathtraceGpuAccumToFilm(raw, 2, 1);
    expect(film.sampleCount[0]).toBe(2);
    expect(film.accum[0]).toBeCloseTo(1.5, 6);
    expect(film.sampleCount[1]).toBe(0);
    expect(film.accum[3]).toBe(0);
    expect(film.accum[4]).toBe(0);
    expect(resolveStudioPathtraceFilm(film, { toneMap: "reinhard" }).length).toBe(8);
  });
});

describe("renderStudioPathtraceGpu — fail-closed (ADR-0018, autoFallbackOccurred: false)", () => {
  it("gpu: null · 스토리지 한도 미달 · 잘못된 spp/batch · readback 실패는 모두 unavailable + 버퍼 회수", async () => {
    const ctx = makeTestContext(4, 3, 4);
    const noGpu = await renderStudioPathtraceGpu(ctx, { gpu: null, samplesPerPixel: 4 });
    expect(noGpu.status).toBe("unavailable");
    expect(noGpu.autoFallbackOccurred).toBe(false);

    const lowLimit = await renderStudioPathtraceGpu(ctx, {
      gpu: createMockPathtraceGpu({ maxStorageBuffersPerShaderStage: 8 }).gpu,
      samplesPerPixel: 4,
    });
    expect(lowLimit.status).toBe("unavailable");
    expect(lowLimit.autoFallbackOccurred).toBe(false);

    expect((await renderStudioPathtraceGpu(ctx, { gpu: createMockPathtraceGpu().gpu, samplesPerPixel: 4097 })).status).toBe("unavailable");
    expect((await renderStudioPathtraceGpu(ctx, { gpu: createMockPathtraceGpu().gpu, samplesPerPixel: 4, samplesPerBatch: 65 })).status).toBe("unavailable");

    const failReadback = createMockPathtraceGpu({ failOnReadback: true });
    const readbackErr = await renderStudioPathtraceGpu(ctx, { gpu: failReadback.gpu, samplesPerPixel: 2 });
    expect(readbackErr.status).toBe("unavailable");
    expect(readbackErr.autoFallbackOccurred).toBe(false);
    expect(failReadback.state.buffers.every((b) => b.destroyed)).toBe(true);
    expect(failReadback.state.deviceDestroyed).toBe(true);
  });

  it("AbortSignal 사전/중간 중단 시 aborted 를 반환하고 리드백 생략·버퍼 전량 회수", async () => {
    const pre = createMockPathtraceGpu();
    const preCtrl = new AbortController();
    preCtrl.abort();
    const preRes = await renderStudioPathtraceGpu(makeTestContext(4, 3, 6), { gpu: pre.gpu, samplesPerPixel: 6, signal: preCtrl.signal });
    expect(preRes.status).toBe("aborted");
    expect(preRes.autoFallbackOccurred).toBe(false);
    expect(preRes.completedSamples).toBe(0);
    expect(pre.state.buffers.length).toBe(0);

    const mid = createMockPathtraceGpu();
    const runtime = await acquireStudioPathtraceGpuRuntime({ gpu: mid.gpu });
    if (!runtime) throw new Error("runtime");
    const readbackSpy = vi.spyOn(runtime, "readbackFloats");
    const midCtrl = new AbortController();
    const midRes = await renderStudioPathtraceGpu(makeTestContext(4, 3, 6), {
      runtime,
      samplesPerPixel: 6,
      samplesPerBatch: 2,
      signal: midCtrl.signal,
      onProgress: (completed) => {
        if (completed >= 2) midCtrl.abort();
      },
    });
    expect(midRes.status).toBe("aborted");
    expect(midRes.autoFallbackOccurred).toBe(false);
    expect(midRes.completedSamples).toBe(2);
    expect(mid.state.computeSubmits).toBe(2);
    expect(readbackSpy).not.toHaveBeenCalled();
    expect(mid.state.buffers.every((b) => b.destroyed)).toBe(true);
    runtime.dispose();
  });

  it("배치 중간 및 사전 device.lost 시 device-lost 를 반환하고 리드백 생략·버퍼 전량 회수", async () => {
    const mid = createMockPathtraceGpu();
    const runtime = await acquireStudioPathtraceGpuRuntime({ gpu: mid.gpu });
    if (!runtime) throw new Error("runtime");
    const readbackSpy = vi.spyOn(runtime, "readbackFloats");
    const midRes = await renderStudioPathtraceGpu(makeTestContext(4, 3, 6), {
      runtime, samplesPerPixel: 6, samplesPerBatch: 2,
      onProgress: (completed) => { if (completed >= 2) mid.loseDevice(); },
    });
    expect(midRes.status).toBe("device-lost");
    expect(midRes.autoFallbackOccurred).toBe(false);
    expect(midRes.completedSamples).toBe(2);
    expect(mid.state.computeSubmits).toBe(2);
    expect(readbackSpy).not.toHaveBeenCalled();
    expect(mid.state.buffers.every((b) => b.destroyed)).toBe(true);

    const beforeCount = mid.state.buffers.length;
    const preLostRes = await renderStudioPathtraceGpu(makeTestContext(4, 3, 4), { runtime, samplesPerPixel: 4 });
    expect(preLostRes.status).toBe("device-lost");
    expect(preLostRes.autoFallbackOccurred).toBe(false);
    expect(preLostRes.completedSamples).toBe(0);
    expect(mid.state.buffers.length).toBe(beforeCount);
    runtime.dispose();
  });
});
