/**
 * `studio-wasm64-workflow-kernels` (`memory64` `flags=0x04` + `wasm32` `flags=0x00`) 실물 WASM 로더,
 * `BigInt`/`Number` 듀얼 포인터 래퍼 및 Worker 사전 예열 런타임 슬롯 브리지.
 *
 * - 브라우저/Worker 환경에서 `memory64` 지원 여부를 탐지해 `/wasm/studio-wasm64-workflow-kernels-memory64.wasm`을
 *   최우선 로드하고, 미지원 환경에서는 `/wasm/studio-wasm64-workflow-kernels.wasm` 또는 순수 JS 폴백으로 전환한다.
 * - `studio-auto-color-hints.ts` / `panel-detect-raster.ts`는 이 모듈을 정적 import하지 않고
 *   `WORKFLOW_KERNELS_SLOT_KEY` (`Symbol.for`) 및 순수 `import type` 슬롯만으로 가속 경로를 참조한다.
 */

import {
  detectWasmMemory64Support,
  inspectWasmBinaryMemorySection,
  WASM_MEMORY64_FLAG,
} from "./wasm64-memory64-abi-adapter";
import { fetchAndInstantiateWasmUrl } from "./wasm64-cpu-tier";
import { createWasmLinearMemoryViewCache } from "./wasm64-memory-view-cache";

export { detectWasmMemory64Support, inspectWasmBinaryMemorySection, WASM_MEMORY64_FLAG };

export const STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL =
  "/wasm/studio-wasm64-workflow-kernels-memory64.wasm";
export const STUDIO_WASM64_WORKFLOW_KERNELS_URL =
  "/wasm/studio-wasm64-workflow-kernels.wasm";

export const WORKFLOW_KERNELS_EXPECTED_ABI = 1;
export const WORKFLOW_KERNEL_BOUNDARY_LABEL = 0xffff_ffff;
export const WORKFLOW_KERNEL_SUMMARY_STRIDE = 9;
export const WORKFLOW_KERNELS_SLOT_KEY = Symbol.for("toonstudio.workflowKernelsRuntime");

const FFI_ERR_COMPONENT_BUDGET_EXCEEDED = -6;
const MAX_SAFE_I64 = BigInt(Number.MAX_SAFE_INTEGER);
const ZERO_I64 = BigInt(0);

export type WorkflowKernelsBackend = "wasm64" | "wasm32" | "js";

export interface WorkflowKernelsMetadata {
  readonly backend: WorkflowKernelsBackend;
  readonly addressBits: 64 | 32 | 0;
  readonly memory64Active: boolean;
  readonly memoryFlags: number | null;
  readonly abiVersion: number;
  readonly wasmByteLength: number;
  readonly resolvedUrl: string | null;
  readonly fallbackReason: string | null;
}

export interface WorkflowAutoColorRegionsResult {
  readonly labels: Uint32Array;
  readonly summaries: Uint32Array;
  readonly componentCount: number;
  readonly boundaryPixelCount: number;
  readonly backend: WorkflowKernelsBackend;
}

export interface WorkflowPanelInkProjectionResult {
  readonly mask: Uint8Array;
  readonly rowInkCounts: Uint32Array;
  readonly colInkCounts: Uint32Array;
  readonly analysisWidth: number;
  readonly analysisHeight: number;
  readonly totalInk: number;
  readonly backend: WorkflowKernelsBackend;
}

export interface WorkflowAabbSweepResult {
  readonly overlapCounts: Uint32Array;
  readonly overlapAreas: Float32Array;
  readonly totalOverlaps: number;
  readonly backend: WorkflowKernelsBackend;
}

export interface WorkflowCatmullRomBatchResult {
  readonly points: Float32Array;
  readonly pointCount: number;
  readonly backend: WorkflowKernelsBackend;
}

export interface WorkflowKernelsDualPointerAdapter {
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly memory: WebAssembly.Memory;
  readonly rawExports: WebAssembly.Exports;
  readonly allocPtr: (bytes: number, align?: number) => number | bigint;
  readonly freePtr: (ptr: number | bigint, bytes: number, align?: number) => void;
  readonly toPtrArg: (ptr: number | bigint) => number | bigint;
  readonly toUsizeArg: (value: number | bigint) => number | bigint;
  readonly toOffset: (ptr: number | bigint) => number;
}

export interface WorkflowKernelsRuntime {
  readonly backend: WorkflowKernelsBackend;
  readonly addressBits: 64 | 32 | 0;
  readonly memory64Active: boolean;
  readonly getMetadata: () => WorkflowKernelsMetadata;
  readonly getDualPointerAdapter: () => WorkflowKernelsDualPointerAdapter | null;
  readonly labelAutoColorRegions: (
    rgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    boundaryInkThreshold: number,
    transparentAlphaThreshold: number,
    connectivity: 4 | 8,
    maxComponents: number,
  ) => WorkflowAutoColorRegionsResult;
  readonly computePanelInkProjection: (
    rgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    step: number,
    gutterMode: "transparent" | "color",
    gutterR: number,
    gutterG: number,
    gutterB: number,
    tolerance: number,
  ) => WorkflowPanelInkProjectionResult;
  readonly sweepAabbOverlaps: (
    rects: Float32Array,
    protectedRects: Float32Array,
    padding?: number,
    flags?: 0 | 1,
  ) => WorkflowAabbSweepResult;
  readonly evalCatmullRomBatch: (
    segments: Float32Array,
    stepsPerSegment: number,
    includeEndpoint?: boolean,
  ) => WorkflowCatmullRomBatchResult;
  readonly crc32IeeeSlice: (data: Uint8Array, seedCrc?: number) => number;
  readonly getLinearMemoryBytes: () => number;
  readonly dispose: () => void;
}

export interface LoadWorkflowKernelsOptions {
  readonly forceJsFallback?: boolean;
  readonly forceBackend?: "auto" | WorkflowKernelsBackend;
  readonly wasm64Bytes?: Uint8Array;
  readonly wasm32Bytes?: Uint8Array;
  readonly wasm64Url?: string;
  readonly wasm32Url?: string;
  readonly fetchFn?: typeof fetch;
  readonly validateFn?: (bytes: Uint8Array) => boolean;
  readonly registerCache?: boolean;
}

const REQUIRED_EXPORTS: readonly string[] = Object.freeze([
  "memory",
  "wasm_workflow_kernels_abi_version",
  "wasm_pointer_width_bits",
  "wasm_alloc",
  "wasm_free",
  "wasm_workflow_label_auto_color_regions",
  "wasm_workflow_panel_ink_projection",
  "wasm_workflow_aabb_overlap_sweep",
  "wasm_workflow_eval_catmull_rom_batch",
  "wasm_workflow_crc32_ieee_slice",
]);

type RawWasmFn = (...args: (number | bigint)[]) => number | bigint | void;

interface ScratchSlot {
  ptr: number | bigint;
  capacity: number;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb8_8320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function toSafeOffset(ptr: number | bigint): number {
  if (typeof ptr === "number") return Number.isFinite(ptr) && ptr > 0 ? Math.trunc(ptr) : 0;
  if (ptr <= ZERO_I64) return 0;
  if (ptr > MAX_SAFE_I64) throw new RangeError(`Wasm64 포인터가 안전 정수 상한을 초과했어요: ${ptr.toString()}`);
  return Number(ptr);
}

/** `memory64` (`bigint` i64)와 `wasm32` (`number` i32) 포인터·크기 인자를 통일 마샬링하는 듀얼 래퍼. */
export function createWorkflowKernelsDualPointerAdapter(
  rawExports: WebAssembly.Exports,
  memory64Active: boolean,
): WorkflowKernelsDualPointerAdapter {
  const memory = rawExports.memory as WebAssembly.Memory;
  const rawAlloc = rawExports.wasm_alloc as RawWasmFn;
  const rawFree = rawExports.wasm_free as RawWasmFn;
  const toArg = (v: number | bigint): number | bigint =>
    memory64Active
      ? (typeof v === "bigint" ? v : BigInt(Math.max(0, Math.trunc(v))))
      : Number(v) >>> 0;
  return {
    addressBits: memory64Active ? 64 : 32,
    memory64Active,
    memory,
    rawExports,
    allocPtr: (bytes, align = 16) => rawAlloc(toArg(bytes), toArg(align)) as number | bigint,
    freePtr: (ptr, bytes, align = 16) => { rawFree(toArg(ptr), toArg(bytes), toArg(align)); },
    toPtrArg: toArg,
    toUsizeArg: toArg,
    toOffset: toSafeOffset,
  };
}

function labelAutoColorRegionsJs(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  boundaryInkThreshold: number,
  transparentAlphaThreshold: number,
  connectivity: 4 | 8,
  maxComponents: number,
): WorkflowAutoColorRegionsResult {
  const pixelCount = width * height;
  if (rgba.length !== pixelCount * 4) throw new RangeError("RGBA 버퍼 길이가 해상도와 일치하지 않아요.");
  const labels = new Uint32Array(pixelCount);
  let boundaryPixelCount = 0;
  for (let pos = 0; pos < pixelCount; pos += 1) {
    const o = pos * 4;
    const lum = (54 * rgba[o]! + 183 * rgba[o + 1]! + 19 * rgba[o + 2]! + 128) >> 8;
    const ink = Math.round(((255 - lum) * rgba[o + 3]!) / 255);
    if (ink >= boundaryInkThreshold) {
      labels[pos] = WORKFLOW_KERNEL_BOUNDARY_LABEL;
      boundaryPixelCount += 1;
    }
  }
  const queue = new Uint32Array(pixelCount);
  const summaryList: number[] = [];
  let componentCount = 0;
  const enqueue = (p: number, lbl: number, qState: { tail: number }) => {
    if (labels[p] !== 0) return;
    labels[p] = lbl;
    queue[qState.tail++] = p;
  };
  for (let start = 0; start < pixelCount; start += 1) {
    if (labels[start] !== 0) continue;
    if (componentCount >= maxComponents) {
      throw new RangeError(`image exceeds the ${String(maxComponents)} connected-component request budget.`);
    }
    const label = ++componentCount;
    let head = 0;
    const qState = { tail: 0 };
    let area = 0, transArea = 0, minX = width, minY = height, maxX = 0, maxY = 0, edge = 0;
    labels[start] = label;
    queue[qState.tail++] = start;
    while (head < qState.tail) {
      const pos = queue[head++]!;
      const x = pos % width, y = (pos / width) | 0;
      area += 1;
      if (rgba[pos * 4 + 3]! <= transparentAlphaThreshold) transArea += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x === 0 || x + 1 === width || y === 0 || y + 1 === height) edge = 1;
      if (x > 0) enqueue(pos - 1, label, qState);
      if (x + 1 < width) enqueue(pos + 1, label, qState);
      if (y > 0) enqueue(pos - width, label, qState);
      if (y + 1 < height) enqueue(pos + width, label, qState);
      if (connectivity === 8) {
        if (x > 0 && y > 0) enqueue(pos - width - 1, label, qState);
        if (x + 1 < width && y > 0) enqueue(pos - width + 1, label, qState);
        if (x > 0 && y + 1 < height) enqueue(pos + width - 1, label, qState);
        if (x + 1 < width && y + 1 < height) enqueue(pos + width + 1, label, qState);
      }
    }
    summaryList.push(area, minX, minY, maxX, maxY, start % width, (start / width) | 0, edge, transArea);
  }
  return { labels, summaries: new Uint32Array(summaryList), componentCount, boundaryPixelCount, backend: "js" };
}

function computePanelInkProjectionJs(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  step: number,
  gutterMode: "transparent" | "color",
  gutterR: number,
  gutterG: number,
  gutterB: number,
  tolerance: number,
): WorkflowPanelInkProjectionResult {
  const analysisWidth = Math.ceil(width / step);
  const analysisHeight = Math.ceil(height / step);
  const mask = new Uint8Array(analysisWidth * analysisHeight);
  const rowInkCounts = new Uint32Array(analysisHeight);
  const colInkCounts = new Uint32Array(analysisWidth);
  const isColor = gutterMode === "color";
  let totalInk = 0;
  for (let ay = 0; ay < analysisHeight; ay += 1) {
    const y0 = ay * step, y1 = Math.min(height, y0 + step);
    for (let ax = 0; ax < analysisWidth; ax += 1) {
      const x0 = ax * step, x1 = Math.min(width, x0 + step);
      let ink = 0;
      for (let y = y0; y < y1; y += 1) {
        let p = (y * width + x0) * 4;
        for (let x = x0; x < x1; x += 1, p += 4) {
          if (rgba[p + 3]! <= 16) continue;
          if (!isColor || Math.abs(rgba[p]! - gutterR) > tolerance || Math.abs(rgba[p + 1]! - gutterG) > tolerance || Math.abs(rgba[p + 2]! - gutterB) > tolerance) {
            ink += 1;
          }
        }
      }
      const threshold = Math.max(1, Math.ceil((x1 - x0) * (y1 - y0) * 0.1));
      if (ink >= threshold) {
        mask[ay * analysisWidth + ax] = 1;
        rowInkCounts[ay] += 1;
        colInkCounts[ax] += 1;
        totalInk += 1;
      }
    }
  }
  return { mask, rowInkCounts, colInkCounts, analysisWidth, analysisHeight, totalInk, backend: "js" };
}

function sweepAabbOverlapsJs(
  rects: Float32Array,
  protectedRects: Float32Array,
  padding = 0,
  flags: 0 | 1 = 0,
): WorkflowAabbSweepResult {
  const rectCount = Math.floor(rects.length / 4);
  const protCount = Math.floor(protectedRects.length / 4);
  const overlapCounts = new Uint32Array(rectCount);
  const overlapAreas = new Float32Array(rectCount);
  let totalOverlaps = 0;
  const checkPair = (ax0: number, ay0: number, ax1: number, ay1: number, bx: number, by: number, bw: number, bh: number) => {
    if (bw <= 0 || bh <= 0) return 0;
    const ox = Math.min(ax1, bx + bw) - Math.max(ax0, bx);
    const oy = Math.min(ay1, by + bh) - Math.max(ay0, by);
    return ox > 0 && oy > 0 ? ox * oy : 0;
  };
  for (let i = 0; i < rectCount; i += 1) {
    const o = i * 4;
    const aw = rects[o + 2]!, ah = rects[o + 3]!;
    if (aw <= 0 || ah <= 0) continue;
    const ax0 = rects[o]! - padding, ay0 = rects[o + 1]! - padding;
    const ax1 = rects[o]! + aw + padding, ay1 = rects[o + 1]! + ah + padding;
    let cnt = 0, areaSum = 0;
    for (let p = 0; p < protCount; p += 1) {
      const po = p * 4;
      const area = checkPair(ax0, ay0, ax1, ay1, protectedRects[po]!, protectedRects[po + 1]!, protectedRects[po + 2]!, protectedRects[po + 3]!);
      if (area > 0) { cnt += 1; areaSum += area; }
    }
    if (flags === 1) {
      for (let j = 0; j < rectCount; j += 1) {
        if (j === i) continue;
        const qo = j * 4;
        const area = checkPair(ax0, ay0, ax1, ay1, rects[qo]!, rects[qo + 1]!, rects[qo + 2]!, rects[qo + 3]!);
        if (area > 0) { cnt += 1; areaSum += area; }
      }
    }
    overlapCounts[i] = cnt;
    overlapAreas[i] = areaSum;
    totalOverlaps += cnt;
  }
  return { overlapCounts, overlapAreas, totalOverlaps, backend: "js" };
}

function evalCatmullRomBatchJs(
  segments: Float32Array,
  stepsPerSegment: number,
  includeEndpoint = true,
): WorkflowCatmullRomBatchResult {
  const segCount = Math.floor(segments.length / 8);
  const ptsPerSeg = stepsPerSegment + (includeEndpoint ? 1 : 0);
  const points = new Float32Array(segCount * ptsPerSeg * 2);
  const knotStep = (ax: number, ay: number, bx: number, by: number) => Math.max(1e-3, Math.sqrt(Math.hypot(bx - ax, by - ay)));
  const lerp = (ax: number, ay: number, bx: number, by: number, ta: number, tb: number, t: number): readonly [number, number] => {
    const w = (t - ta) / Math.max(1e-5, tb - ta);
    return [ax + (bx - ax) * w, ay + (by - ay) * w];
  };
  let write = 0;
  for (let s = 0; s < segCount; s += 1) {
    const b = s * 8;
    const p0x = segments[b]!, p0y = segments[b + 1]!, p1x = segments[b + 2]!, p1y = segments[b + 3]!;
    const p2x = segments[b + 4]!, p2y = segments[b + 5]!, p3x = segments[b + 6]!, p3y = segments[b + 7]!;
    const t0 = 0, t1 = t0 + knotStep(p0x, p0y, p1x, p1y), t2 = t1 + knotStep(p1x, p1y, p2x, p2y), t3 = t2 + knotStep(p2x, p2y, p3x, p3y);
    for (let i = 0; i < ptsPerSeg; i += 1) {
      const t = t1 + (i / stepsPerSegment) * (t2 - t1);
      const a1 = lerp(p0x, p0y, p1x, p1y, t0, t1, t), a2 = lerp(p1x, p1y, p2x, p2y, t1, t2, t), a3 = lerp(p2x, p2y, p3x, p3y, t2, t3, t);
      const b1 = lerp(a1[0], a1[1], a2[0], a2[1], t0, t2, t), b2 = lerp(a2[0], a2[1], a3[0], a3[1], t1, t3, t);
      const c = lerp(b1[0], b1[1], b2[0], b2[1], t1, t2, t);
      points[write++] = c[0];
      points[write++] = c[1];
    }
  }
  return { points, pointCount: segCount * ptsPerSeg, backend: "js" };
}

function crc32IeeeJs(data: Uint8Array, seedCrc = 0): number {
  let crc = ~seedCrc >>> 0;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return ~crc >>> 0;
}

/** 오프라인·미지원 환경용 순수 JS 폴백 런타임을 생성한다. */
export function createWorkflowKernelsJsFallbackRuntime(
  fallbackReason: string | null = null,
): WorkflowKernelsRuntime {
  const metadata: WorkflowKernelsMetadata = Object.freeze({
    backend: "js",
    addressBits: 0,
    memory64Active: false,
    memoryFlags: null,
    abiVersion: WORKFLOW_KERNELS_EXPECTED_ABI,
    wasmByteLength: 0,
    resolvedUrl: null,
    fallbackReason,
  });
  return {
    backend: "js",
    addressBits: 0,
    memory64Active: false,
    getMetadata: () => metadata,
    getDualPointerAdapter: () => null,
    labelAutoColorRegions: labelAutoColorRegionsJs,
    computePanelInkProjection: computePanelInkProjectionJs,
    sweepAabbOverlaps: sweepAabbOverlapsJs,
    evalCatmullRomBatch: evalCatmullRomBatchJs,
    crc32IeeeSlice: crc32IeeeJs,
    getLinearMemoryBytes: () => 0,
    dispose: () => {},
  };
}

export function alignWorkflowScratchBytes(minBytes: number): number {
  if (!Number.isFinite(minBytes) || minBytes <= 0) return 16;
  return Math.max(16, Math.ceil(minBytes / 16) * 16);
}

function buildWasmRuntime(
  dual: WorkflowKernelsDualPointerAdapter,
  meta: WorkflowKernelsMetadata,
): WorkflowKernelsRuntime {
  const memCache = createWasmLinearMemoryViewCache(dual.memory);
  const exp = dual.rawExports;
  const callI32 = (name: string, ...args: (number | bigint)[]): number =>
    Number((exp[name] as RawWasmFn)(...args));
  const callU32 = (name: string, ...args: (number | bigint)[]): number =>
    Number((exp[name] as RawWasmFn)(...args)) >>> 0;
  const slots: ScratchSlot[] = Array.from({ length: 4 }, () => ({
    ptr: meta.memory64Active ? ZERO_I64 : 0,
    capacity: 0,
  }));
  let disposed = false;

  const ensureSlot = (slotIdx: number, minBytes: number): number | bigint => {
    if (disposed) throw new Error("해제된 WorkflowKernelsRuntime 인스턴스는 호출할 수 없어요.");
    const required = alignWorkflowScratchBytes(minBytes);
    const slot = slots[slotIdx]!;
    if (dual.toOffset(slot.ptr) > 0 && slot.capacity >= required) return slot.ptr;
    if (dual.toOffset(slot.ptr) > 0 && slot.capacity > 0) dual.freePtr(slot.ptr, slot.capacity, 16);
    const ptr = dual.allocPtr(required, 16);
    if (dual.toOffset(ptr) <= 0) {
      slot.ptr = meta.memory64Active ? ZERO_I64 : 0;
      slot.capacity = 0;
      throw new Error(`워크플로우 커널 WASM 선형 메모리 할당 실패 (${String(required)} B)`);
    }
    slot.ptr = ptr;
    slot.capacity = required;
    return ptr;
  };

  const assertCode = (code: number, name: string): number => {
    if (code < 0) throw new Error(`워크플로우 WASM 커널(${name}) 오류 반환: ${String(code)}`);
    return code;
  };

  const runtime: WorkflowKernelsRuntime = {
    backend: meta.backend,
    addressBits: meta.addressBits,
    memory64Active: meta.memory64Active,
    getMetadata: () => meta,
    getDualPointerAdapter: () => dual,

    labelAutoColorRegions(rgba, width, height, boundaryInkThreshold, transparentAlphaThreshold, connectivity, maxComponents) {
      const pixelCount = width * height;
      const rgbaBytes = pixelCount * 4;
      if (rgba.length !== rgbaBytes) throw new RangeError("RGBA 버퍼 길이가 해상도와 일치하지 않아요.");
      const summaryLen = Math.min(maxComponents, pixelCount) * WORKFLOW_KERNEL_SUMMARY_STRIDE;
      const rgbaPtr = ensureSlot(0, rgbaBytes);
      const labelsPtr = ensureSlot(1, rgbaBytes);
      const summariesPtr = ensureSlot(2, summaryLen * 4);
      const boundaryCountPtr = ensureSlot(3, 16);
      memCache.writeU8(dual.toOffset(rgbaPtr), rgba);
      const rc = callI32(
        "wasm_workflow_label_auto_color_regions",
        dual.toPtrArg(rgbaPtr), width >>> 0, height >>> 0,
        boundaryInkThreshold >>> 0, transparentAlphaThreshold >>> 0,
        connectivity >>> 0, maxComponents >>> 0,
        dual.toPtrArg(labelsPtr), dual.toPtrArg(summariesPtr), dual.toPtrArg(boundaryCountPtr),
      );
      if (rc === FFI_ERR_COMPONENT_BUDGET_EXCEEDED) {
        throw new RangeError(`image exceeds the ${String(maxComponents)} connected-component request budget.`);
      }
      const componentCount = assertCode(rc, "label_auto_color_regions");
      const labels = new Uint32Array(dual.memory.buffer, dual.toOffset(labelsPtr), pixelCount).slice();
      const summaries = new Uint32Array(
        dual.memory.buffer,
        dual.toOffset(summariesPtr),
        componentCount * WORKFLOW_KERNEL_SUMMARY_STRIDE,
      ).slice();
      const boundaryPixelCount = new Uint32Array(dual.memory.buffer, dual.toOffset(boundaryCountPtr), 1)[0] ?? 0;
      return { labels, summaries, componentCount, boundaryPixelCount, backend: meta.backend };
    },

    computePanelInkProjection(rgba, width, height, step, gutterMode, gutterR, gutterG, gutterB, tolerance) {
      const rgbaBytes = width * height * 4;
      if (rgba.length !== rgbaBytes) throw new RangeError("컷 감지 RGBA 버퍼 길이가 해상도와 일치하지 않아요.");
      const analysisWidth = Math.ceil(width / step);
      const analysisHeight = Math.ceil(height / step);
      const maskBytes = analysisWidth * analysisHeight;
      const rgbaPtr = ensureSlot(0, rgbaBytes);
      const maskPtr = ensureSlot(1, maskBytes);
      const rowsPtr = ensureSlot(2, analysisHeight * 4);
      const colsPtr = ensureSlot(3, analysisWidth * 4);
      memCache.writeU8(dual.toOffset(rgbaPtr), rgba);
      const totalInk = assertCode(
        callI32(
          "wasm_workflow_panel_ink_projection",
          dual.toPtrArg(rgbaPtr), width >>> 0, height >>> 0, step >>> 0,
          gutterMode === "color" ? 1 : 0,
          gutterR >>> 0, gutterG >>> 0, gutterB >>> 0, tolerance >>> 0,
          dual.toPtrArg(maskPtr), dual.toPtrArg(rowsPtr), dual.toPtrArg(colsPtr),
        ),
        "panel_ink_projection",
      );
      const mask = new Uint8Array(dual.memory.buffer, dual.toOffset(maskPtr), maskBytes).slice();
      const rowInkCounts = new Uint32Array(dual.memory.buffer, dual.toOffset(rowsPtr), analysisHeight).slice();
      const colInkCounts = new Uint32Array(dual.memory.buffer, dual.toOffset(colsPtr), analysisWidth).slice();
      return { mask, rowInkCounts, colInkCounts, analysisWidth, analysisHeight, totalInk, backend: meta.backend };
    },

    sweepAabbOverlaps(rects, protectedRects, padding = 0, flags = 0) {
      if (rects.length % 4 !== 0 || protectedRects.length % 4 !== 0) {
        throw new RangeError("AABB 사각형 배열 길이는 4의 배수여야 해요.");
      }
      const rectCount = rects.length >>> 2;
      const protCount = protectedRects.length >>> 2;
      if (rectCount === 0) {
        return { overlapCounts: new Uint32Array(0), overlapAreas: new Float32Array(0), totalOverlaps: 0, backend: meta.backend };
      }
      const rectsPtr = ensureSlot(0, rects.byteLength);
      const protPtr = protCount > 0 ? ensureSlot(1, protectedRects.byteLength) : (meta.memory64Active ? ZERO_I64 : 0);
      const cntPtr = ensureSlot(2, rectCount * 4);
      const areaPtr = ensureSlot(3, rectCount * 4);
      memCache.writeF32(dual.toOffset(rectsPtr), rects);
      if (protCount > 0) memCache.writeF32(dual.toOffset(protPtr), protectedRects);
      const totalOverlaps = assertCode(
        callI32(
          "wasm_workflow_aabb_overlap_sweep",
          dual.toPtrArg(rectsPtr), rectCount >>> 0,
          dual.toPtrArg(protPtr), protCount >>> 0,
          padding, flags >>> 0,
          dual.toPtrArg(cntPtr), dual.toPtrArg(areaPtr),
        ),
        "aabb_overlap_sweep",
      );
      const overlapCounts = new Uint32Array(dual.memory.buffer, dual.toOffset(cntPtr), rectCount).slice();
      const overlapAreas = new Float32Array(dual.memory.buffer, dual.toOffset(areaPtr), rectCount).slice();
      return { overlapCounts, overlapAreas, totalOverlaps, backend: meta.backend };
    },

    evalCatmullRomBatch(segments, stepsPerSegment, includeEndpoint = true) {
      if (segments.length === 0 || segments.length % 8 !== 0) {
        throw new RangeError("Catmull-Rom 세그먼트 배열 길이는 8의 양의 배수여야 해요.");
      }
      const segCount = segments.length >>> 3;
      const ptsPerSeg = stepsPerSegment + (includeEndpoint ? 1 : 0);
      const totalFloats = segCount * ptsPerSeg * 2;
      const segPtr = ensureSlot(0, segments.byteLength);
      const outPtr = ensureSlot(1, totalFloats * 4);
      memCache.writeF32(dual.toOffset(segPtr), segments);
      const pointCount = assertCode(
        callI32(
          "wasm_workflow_eval_catmull_rom_batch",
          dual.toPtrArg(segPtr), segCount >>> 0, stepsPerSegment >>> 0,
          includeEndpoint ? 1 : 0, dual.toPtrArg(outPtr),
        ),
        "eval_catmull_rom_batch",
      );
      const points = new Float32Array(dual.memory.buffer, dual.toOffset(outPtr), pointCount * 2).slice();
      return { points, pointCount, backend: meta.backend };
    },

    crc32IeeeSlice(data, seedCrc = 0) {
      let crc = seedCrc >>> 0;
      if (data.length === 0) return crc;
      const chunkBytes = Math.min(data.length, 2_097_152);
      const inPtr = ensureSlot(0, chunkBytes);
      for (let off = 0; off < data.length; off += chunkBytes) {
        const slice = data.subarray(off, Math.min(data.length, off + chunkBytes));
        memCache.writeU8(dual.toOffset(inPtr), slice);
        crc = callU32("wasm_workflow_crc32_ieee_slice", dual.toPtrArg(inPtr), dual.toUsizeArg(slice.length), crc);
      }
      return crc;
    },

    getLinearMemoryBytes: () => (disposed ? 0 : dual.memory.buffer.byteLength),

    dispose() {
      if (disposed) return;
      disposed = true;
      if (getRegisteredWorkflowKernelsRuntime() === runtime) registerWorkflowKernelsRuntime(null);
      for (const slot of slots) {
        if (dual.toOffset(slot.ptr) > 0 && slot.capacity > 0) dual.freePtr(slot.ptr, slot.capacity, 16);
        slot.ptr = meta.memory64Active ? ZERO_I64 : 0;
        slot.capacity = 0;
      }
    },
  };

  return runtime;
}

function finalizeWorkflowKernelsInstance(
  instance: WebAssembly.Instance,
  isMemory64: boolean,
  memoryFlags: number | null,
  wasmByteLength: number,
  options: {
    readonly expectMemory64?: boolean;
    readonly resolvedUrl?: string | null;
    readonly registerCache?: boolean;
  },
): WorkflowKernelsRuntime {
  for (const name of REQUIRED_EXPORTS) {
    if (!(name in instance.exports)) throw new Error(`studio-wasm64-workflow-kernels 필수 export 누락: ${name}`);
  }
  const ptrBits = Number((instance.exports.wasm_pointer_width_bits as RawWasmFn)()) >>> 0;
  if (options.expectMemory64 === true && ptrBits !== 64) {
    throw new Error(`memory64 포인터 폭 불일치: expected=64, actual=${String(ptrBits)}`);
  }
  if (options.expectMemory64 === false && ptrBits !== 32) {
    throw new Error(`wasm32 포인터 폭 불일치: expected=32, actual=${String(ptrBits)}`);
  }
  const resolvedMemory64 = isMemory64 || ptrBits === 64;
  const dual = createWorkflowKernelsDualPointerAdapter(instance.exports, resolvedMemory64);
  const abiVersion = Number((instance.exports.wasm_workflow_kernels_abi_version as RawWasmFn)()) >>> 0;
  if (abiVersion !== WORKFLOW_KERNELS_EXPECTED_ABI) throw new Error(`Workflow-Kernels ABI 버전 불일치: ${String(abiVersion)}`);
  if (ptrBits !== dual.addressBits) throw new Error(`포인터 비트폭 불일치: expected=${String(dual.addressBits)}, actual=${String(ptrBits)}`);

  const runtime = buildWasmRuntime(
    dual,
    Object.freeze({
      backend: dual.memory64Active ? "wasm64" : "wasm32",
      addressBits: dual.addressBits,
      memory64Active: dual.memory64Active,
      memoryFlags,
      abiVersion,
      wasmByteLength,
      resolvedUrl: options.resolvedUrl ?? null,
      fallbackReason: null,
    }),
  );
  if (options.registerCache) registerWorkflowKernelsRuntime(runtime);
  return runtime;
}

function assertWorkflowBinarySection(bytes: Uint8Array, expectMemory64?: boolean) {
  const section = inspectWasmBinaryMemorySection(bytes);
  if (!section.validWasmHeader || !section.hasMemorySection) {
    throw new Error("유효한 WebAssembly 바이너리 또는 Section 5(Memory)가 아니에요.");
  }
  if (expectMemory64 === true && !section.isMemory64) {
    throw new Error(`memory64 플래그(0x${WASM_MEMORY64_FLAG.toString(16)})가 누락됐어요: flags=${String(section.flags)}`);
  }
  if (expectMemory64 === false && section.isMemory64) {
    throw new Error(`wasm32 바이너리에 memory64 플래그가 설정돼 있어요: flags=${String(section.flags)}`);
  }
  return section;
}

/** 이미 확보된 `.wasm` 바이트 버퍼(`memory64` 또는 `wasm32`)를 검증·인스턴스화한다. */
export async function createWorkflowKernelsFromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options: { readonly expectMemory64?: boolean; readonly resolvedUrl?: string | null; readonly registerCache?: boolean } = {},
): Promise<WorkflowKernelsRuntime> {
  const view = wasmBytes instanceof Uint8Array ? new Uint8Array(wasmBytes.slice().buffer) : new Uint8Array(wasmBytes.slice(0));
  const section = assertWorkflowBinarySection(view, options.expectMemory64);
  const { instance } = await WebAssembly.instantiate(view.buffer, {});
  return finalizeWorkflowKernelsInstance(instance, section.isMemory64, section.flags, view.byteLength, options);
}

async function loadWorkflowKernelsTarget(
  directBytes: Uint8Array | undefined,
  url: string,
  fetchFn: typeof fetch | null,
  options: { readonly expectMemory64: boolean; readonly registerCache?: boolean },
): Promise<WorkflowKernelsRuntime> {
  if (directBytes) return createWorkflowKernelsFromBytes(directBytes, { expectMemory64: options.expectMemory64, resolvedUrl: url, registerCache: options.registerCache });
  if (!fetchFn) throw new Error(`fetch API가 없어 WASM 바이너리를 로드할 수 없어요: ${url}`);
  const fetched = await fetchAndInstantiateWasmUrl(url, fetchFn);
  const section = fetched.binaryBytes ? assertWorkflowBinarySection(fetched.binaryBytes, options.expectMemory64) : null;
  return finalizeWorkflowKernelsInstance(
    fetched.instance,
    section ? section.isMemory64 : options.expectMemory64,
    section ? section.flags : null,
    fetched.byteLength,
    { expectMemory64: options.expectMemory64, resolvedUrl: url, registerCache: options.registerCache },
  );
}

/** `memory64` 우선 -> `wasm32` 폴백 -> 순수 JS 폴백 순서로 워크플로우 커널 런타임을 로드한다. */
export async function loadWorkflowKernelsRuntime(
  options: LoadWorkflowKernelsOptions = {},
): Promise<WorkflowKernelsRuntime> {
  const attach = (rt: WorkflowKernelsRuntime): WorkflowKernelsRuntime => {
    if (options.registerCache) registerWorkflowKernelsRuntime(rt);
    return rt;
  };
  if (options.forceJsFallback || options.forceBackend === "js") {
    return attach(createWorkflowKernelsJsFallbackRuntime(options.forceJsFallback ? "forceJsFallback" : "forceBackend=js"));
  }
  const fetchFn = options.fetchFn ?? (typeof fetch === "function" ? fetch : null);
  const wasm64Url = options.wasm64Url ?? STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL;
  const wasm32Url = options.wasm32Url ?? STUDIO_WASM64_WORKFLOW_KERNELS_URL;
  const mode = options.forceBackend ?? "auto";
  const fwd = { registerCache: options.registerCache };

  if (mode === "wasm64") {
    return loadWorkflowKernelsTarget(options.wasm64Bytes, wasm64Url, fetchFn, { expectMemory64: true, ...fwd });
  }
  if (mode === "wasm32") {
    return loadWorkflowKernelsTarget(options.wasm32Bytes, wasm32Url, fetchFn, { expectMemory64: false, ...fwd });
  }
  if (detectWasmMemory64Support(options.validateFn)) {
    try {
      return await loadWorkflowKernelsTarget(options.wasm64Bytes, wasm64Url, fetchFn, { expectMemory64: true, ...fwd });
    } catch {
      // memory64 로드 실패 시 wasm32 바이너리로 즉시 폴백한다.
    }
  }
  try {
    return await loadWorkflowKernelsTarget(options.wasm32Bytes, wasm32Url, fetchFn, { expectMemory64: false, ...fwd });
  } catch (error) {
    return attach(createWorkflowKernelsJsFallbackRuntime(`wasm-load-fallback:${error instanceof Error ? error.message : String(error)}`));
  }
}

let cachedWorkflowKernelsRuntime: WorkflowKernelsRuntime | null = null;
let warmupWorkflowKernelsPromise: Promise<WorkflowKernelsRuntime> | null = null;

/** 로드된 워크플로우 커널 런타임을 전역 슬롯에 등록하거나 해제(`null`)한다. */
export function registerWorkflowKernelsRuntime(runtime: WorkflowKernelsRuntime | null): void {
  cachedWorkflowKernelsRuntime = runtime;
  (globalThis as Record<PropertyKey, unknown>)[WORKFLOW_KERNELS_SLOT_KEY] = runtime;
  if (!runtime) warmupWorkflowKernelsPromise = null;
}

/** 현재 등록된 워크플로우 커널 런타임을 조회한다. */
export function getRegisteredWorkflowKernelsRuntime(): WorkflowKernelsRuntime | null {
  if (cachedWorkflowKernelsRuntime) return cachedWorkflowKernelsRuntime;
  const globalRt = (globalThis as Record<PropertyKey, unknown>)[WORKFLOW_KERNELS_SLOT_KEY];
  return globalRt && typeof globalRt === "object" ? (globalRt as WorkflowKernelsRuntime) : null;
}

/** Worker 또는 브라우저에서 비동기로 WASM64 런타임을 사전 예열해 슬롯에 등록한다. */
export function warmWorkflowKernelsRuntime(
  options: LoadWorkflowKernelsOptions = {},
): Promise<WorkflowKernelsRuntime> {
  const existing = getRegisteredWorkflowKernelsRuntime();
  if (existing && existing.backend !== "js") return Promise.resolve(existing);
  if (!warmupWorkflowKernelsPromise) {
    warmupWorkflowKernelsPromise = loadWorkflowKernelsRuntime({ ...options, registerCache: true }).catch((error) => {
      warmupWorkflowKernelsPromise = null;
      throw error;
    });
  }
  return warmupWorkflowKernelsPromise;
}
