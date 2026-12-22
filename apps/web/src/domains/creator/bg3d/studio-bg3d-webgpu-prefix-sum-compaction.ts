/**
 * BG3D WGSL 공유 메모리 Blelloch 병렬 Exclusive Prefix-Sum + `DrawIndexedIndirect` 스트림 컴팩션.
 *
 * - `var<workgroup> shared_scan: array<u32, 128>;` 기반 Blelloch Up-Sweep / Down-Sweep으로
 *   가시 플래그(`0/1`)를 GPU에서 스캔하고 `cs_compact_visible_indirect`가 조밀 인스턴스 ID 배열과
 *   20바이트 WebGPU `DrawIndexedIndirect` 커맨드(`out_indirect_args[1] = total_visible_count`)를 기록한다.
 * - WGSL 1.0 Uniform Control Flow 엄수: 모든 `workgroupBarrier()`는 균일 제어 흐름에서만 호출한다.
 * - ADR-0018 엄수: WebGPU 실패 시 CPU 자동 폴백 없이 명시적 실패 상태를 반환한다.
 */

import {
  acquireCachedComputePipeline, createStudioWebGpuDispatchBufferScope, readbackWebGpuBufferBytes,
  resolveStudioWebGpuBufferUsage, writeAlignedWebGpuBuffer,
  type StudioWebGpuPoolBufferLike, type StudioWebGpuPoolLimitsLike, type StudioWebGpuPoolPipelineLike,
} from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  collectWgslComputeEntryPoints, inspectWgslDelimiterBalance, scanWgslBindingDeclarations,
  stripWgslLineComments, type WgslScannedBindingDeclaration,
} from "../wasm64/runtime-bridge/wgsl-static-contract-utils";

export const STUDIO_BG3D_PREFIX_SUM_WORKGROUP_SIZE = 64 as const;
export const STUDIO_BG3D_PREFIX_SUM_BLOCK_ELEMENTS = 128 as const;
export const STUDIO_BG3D_PREFIX_SUM_MAX_ELEMENTS = 16_384 as const;
export const STUDIO_BG3D_PREFIX_SUM_UNIFORM_BYTES = 32 as const;
export const STUDIO_BG3D_PREFIX_SUM_INDIRECT_BYTES = 20 as const;
export const STUDIO_BG3D_PREFIX_SUM_SCAN_ENTRY_POINT = "cs_blelloch_block_scan" as const;
export const STUDIO_BG3D_PREFIX_SUM_COMPACT_ENTRY_POINT = "cs_compact_visible_indirect" as const;

const EXPECTED_BINDINGS = Object.freeze([
  [0, "uniform", "u_params"], [1, "read", "in_flags"], [2, "read_write", "out_local_offsets"],
  [3, "read_write", "out_block_sums"], [4, "read", "in_instance_ids"], [5, "read", "in_block_offsets"],
  [6, "read_write", "out_compacted_ids"], [7, "read_write", "out_indirect_args"],
] as const);

/** Chromium Dawn / Tint / Metal-3 호환 Blelloch 병렬 Prefix-Sum + DrawIndexedIndirect 컴팩션 WGSL 셰이더. */
export const WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION = /* wgsl */ `
struct PrefixSumCompactionUniforms {
  element_count: u32, block_count: u32, index_count: u32, first_index: u32,
  base_vertex: i32, first_instance: u32, normalize_flags: u32, _pad0: u32,
}
@group(0) @binding(0) var<uniform> u_params: PrefixSumCompactionUniforms;
@group(0) @binding(1) var<storage, read> in_flags: array<u32>;
@group(0) @binding(2) var<storage, read_write> out_local_offsets: array<u32>;
@group(0) @binding(3) var<storage, read_write> out_block_sums: array<u32>;
@group(0) @binding(4) var<storage, read> in_instance_ids: array<u32>;
@group(0) @binding(5) var<storage, read> in_block_offsets: array<u32>;
@group(0) @binding(6) var<storage, read_write> out_compacted_ids: array<u32>;
@group(0) @binding(7) var<storage, read_write> out_indirect_args: array<u32>;
const BLOCK_ELEMS: u32 = 128u;
var<workgroup> shared_scan: array<u32, 128>;

@compute @workgroup_size(64, 1, 1)
fn cs_blelloch_block_scan(@builtin(local_invocation_id) lid: vec3<u32>, @builtin(workgroup_id) wg_id: vec3<u32>) {
  let tid = lid.x;
  let idx0 = wg_id.x * BLOCK_ELEMS + tid * 2u;
  let idx1 = idx0 + 1u;
  var v0: u32 = 0u;
  if (idx0 < u_params.element_count) { let r0 = in_flags[idx0]; v0 = select(r0, select(0u, 1u, r0 != 0u), u_params.normalize_flags != 0u); }
  var v1: u32 = 0u;
  if (idx1 < u_params.element_count) { let r1 = in_flags[idx1]; v1 = select(r1, select(0u, 1u, r1 != 0u), u_params.normalize_flags != 0u); }
  shared_scan[tid * 2u] = v0;
  shared_scan[tid * 2u + 1u] = v1;

  var offset: u32 = 1u;
  for (var d: u32 = 64u; d > 0u; d = d >> 1u) {
    workgroupBarrier();
    if (tid < d) {
      let ai = offset * (2u * tid + 1u) - 1u;
      let bi = offset * (2u * tid + 2u) - 1u;
      shared_scan[bi] = shared_scan[bi] + shared_scan[ai];
    }
    offset = offset << 1u;
  }
  workgroupBarrier();
  if (tid == 0u) {
    if (wg_id.x < u_params.block_count) { out_block_sums[wg_id.x] = shared_scan[BLOCK_ELEMS - 1u]; }
    shared_scan[BLOCK_ELEMS - 1u] = 0u;
  }
  for (var d: u32 = 1u; d < BLOCK_ELEMS; d = d << 1u) {
    offset = offset >> 1u;
    workgroupBarrier();
    if (tid < d) {
      let ai = offset * (2u * tid + 1u) - 1u;
      let bi = offset * (2u * tid + 2u) - 1u;
      let t = shared_scan[ai];
      shared_scan[ai] = shared_scan[bi];
      shared_scan[bi] = shared_scan[bi] + t;
    }
  }
  workgroupBarrier();
  if (idx0 < u_params.element_count) { out_local_offsets[idx0] = shared_scan[tid * 2u]; }
  if (idx1 < u_params.element_count) { out_local_offsets[idx1] = shared_scan[tid * 2u + 1u]; }
}

@compute @workgroup_size(64, 1, 1)
fn cs_compact_visible_indirect(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let count = u_params.element_count;
  if (idx == 0u) {
    var total_visible: u32 = 0u;
    if (count > 0u) {
      let last = count - 1u;
      total_visible = in_block_offsets[last / BLOCK_ELEMS] + out_local_offsets[last] + select(0u, 1u, in_flags[last] != 0u);
    }
    out_indirect_args[0u] = u_params.index_count;
    out_indirect_args[1u] = total_visible;
    out_indirect_args[2u] = u_params.first_index;
    out_indirect_args[3u] = bitcast<u32>(u_params.base_vertex);
    out_indirect_args[4u] = u_params.first_instance;
  }
  if (idx >= count) { return; }
  if (in_flags[idx] != 0u) {
    out_compacted_ids[in_block_offsets[idx / BLOCK_ELEMS] + out_local_offsets[idx]] = in_instance_ids[idx];
  }
}
`;

export interface StudioBg3dPrefixSumDrawTemplate {
  readonly indexCount: number; readonly firstIndex?: number; readonly baseVertex?: number; readonly firstInstance?: number;
}
export interface StudioBg3dPrefixSumCompactionWgslValidation {
  readonly valid: boolean; readonly entryPoints: readonly string[];
  readonly workgroupSizes: readonly (readonly [number, number, number])[];
  readonly hasWorkgroupSharedScan: boolean; readonly barrierCount: number;
  readonly barriersInUniformControlFlow: boolean; readonly writesDrawIndexedIndirect: boolean;
  readonly storageBufferCount: number; readonly bindings: readonly WgslScannedBindingDeclaration[];
  readonly errors: readonly string[];
}
export interface StudioBg3dPrefixSumCompactionCpuInput {
  readonly visibilityFlags: Uint8Array | Uint32Array; readonly instanceIds: Uint32Array;
  readonly drawTemplate: StudioBg3dPrefixSumDrawTemplate;
}
export interface StudioBg3dPrefixSumCompactionCpuResult {
  readonly elementCount: number; readonly blockCount: number; readonly visibleCount: number;
  readonly localOffsets: Uint32Array; readonly blockSums: Uint32Array; readonly blockOffsets: Uint32Array;
  readonly globalOffsets: Uint32Array; readonly compactedInstanceIds: Uint32Array;
  readonly indirectArgsBuffer: ArrayBuffer; readonly indirectArgsU32: Uint32Array;
}
export interface StudioBg3dPrefixSumComputePassEncoderLike {
  setPipeline: (pipeline: StudioWebGpuPoolPipelineLike) => void;
  setBindGroup: (index: number, bindGroup: unknown) => void;
  dispatchWorkgroups: (x: number, y?: number, z?: number) => void;
  end: () => void;
}
export interface StudioBg3dPrefixSumCommandEncoderLike {
  beginComputePass: (descriptor?: { readonly label?: string }) => StudioBg3dPrefixSumComputePassEncoderLike;
  copyBufferToBuffer?: (src: StudioWebGpuPoolBufferLike, srcOff: number, dst: StudioWebGpuPoolBufferLike, dstOff: number, size: number) => void;
  finish: (descriptor?: { readonly label?: string }) => unknown;
}
export interface StudioBg3dPrefixSumDeviceLike<TBuffer extends StudioWebGpuPoolBufferLike = StudioWebGpuPoolBufferLike> {
  readonly lost?: Promise<unknown>; readonly limits?: StudioWebGpuPoolLimitsLike;
  readonly queue: {
    writeBuffer: (buffer: TBuffer, bufferOffset: number, data: ArrayBuffer | ArrayBufferView) => void;
    submit: (commandBuffers: readonly unknown[]) => void;
  };
  createShaderModule: (descriptor: { readonly label?: string; readonly code: string }) => unknown;
  createBuffer: (descriptor: { readonly label: string; readonly size: number; readonly usage: number }) => TBuffer;
  createComputePipeline?: (descriptor: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: unknown; readonly entryPoint: string } }) => StudioWebGpuPoolPipelineLike;
  createComputePipelineAsync?: (descriptor: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: unknown; readonly entryPoint: string } }) => Promise<StudioWebGpuPoolPipelineLike>;
  createBindGroup: (descriptor: {
    readonly label?: string; readonly layout: unknown;
    readonly entries: readonly { readonly binding: number; readonly resource: { readonly buffer: TBuffer; readonly offset?: number; readonly size?: number } }[];
  }) => unknown;
  createCommandEncoder: (descriptor?: { readonly label?: string }) => StudioBg3dPrefixSumCommandEncoderLike;
}
export type StudioBg3dPrefixSumUnavailableReason =
  | "device-missing" | "device-interface-incomplete" | "input-length-mismatch"
  | "element-limit-exceeded" | "shader-contract-invalid" | "dispatch-failed";
export interface StudioBg3dPrefixSumCompactionWebGpuInput<TBuffer extends StudioWebGpuPoolBufferLike = StudioWebGpuPoolBufferLike> {
  readonly device: StudioBg3dPrefixSumDeviceLike<TBuffer> | null | undefined;
  readonly visibilityFlags: Uint8Array | Uint32Array; readonly instanceIds: Uint32Array;
  readonly drawTemplate: StudioBg3dPrefixSumDrawTemplate;
  readonly readback?: boolean; readonly useDevicePool?: boolean; readonly label?: string;
}
export type StudioBg3dPrefixSumCompactionWebGpuResult<TBuffer extends StudioWebGpuPoolBufferLike = StudioWebGpuPoolBufferLike> =
  | {
      readonly status: "dispatched"; readonly backend: "webgpu-compute";
      readonly elementCount: number; readonly blockCount: number;
      readonly scanWorkgroupsX: number; readonly compactWorkgroupsX: number;
      readonly gpuCompactedIdsBuffer: TBuffer; readonly gpuIndirectArgsBuffer: TBuffer;
      readonly compactedInstanceIds: Uint32Array | null; readonly indirectArgsU32: Uint32Array | null;
      readonly visibleCount: number | null; readonly readbackCompleted: boolean;
      readonly warmPipelineHit: boolean; readonly pooledBuffersReused: number; readonly autoFallbackOccurred: false;
    }
  | {
      readonly status: "unavailable" | "failed"; readonly backend: "webgpu-compute";
      readonly reason: StudioBg3dPrefixSumUnavailableReason; readonly messageKo: string;
      readonly gpuCompactedIdsBuffer: null; readonly gpuIndirectArgsBuffer: null;
      readonly warmPipelineHit: false; readonly pooledBuffersReused: 0; readonly autoFallbackOccurred: false;
    };

function extractFunctionBody(source: string, fnName: string): string | null {
  const fnMatch = new RegExp(`fn\\s+${fnName}\\s*\\([\\s\\S]*?\\)\\s*\\{`, "u").exec(source);
  if (!fnMatch) return null;
  let depth = 1; const start = fnMatch.index + fnMatch[0].length;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") { depth -= 1; if (depth === 0) return source.slice(start, i); }
  }
  return null;
}

function checkBlellochBarrierUniformity(stripped: string): { readonly uniform: boolean; readonly count: number; readonly detail: string | null } {
  const body = extractFunctionBody(stripped, STUDIO_BG3D_PREFIX_SUM_SCAN_ENTRY_POINT);
  if (body === null) return { uniform: false, count: 0, detail: "cs_blelloch_block_scan 본문을 추출할 수 없습니다." };
  const barriers = body.match(/\bworkgroupBarrier\s*\(\s*\)/gu) ?? [];
  if (barriers.length < 4) return { uniform: false, count: barriers.length, detail: `workgroupBarrier()가 4회 미만입니다(${barriers.length}회).` };
  if (/\breturn\b/u.test(body.slice(0, body.lastIndexOf("workgroupBarrier")))) {
    return { uniform: false, count: barriers.length, detail: "workgroupBarrier() 이전에 조기 return이 존재합니다." };
  }
  const ifRe = /\bif\s*\(([^)]*)\)\s*\{/gu;
  for (let m = ifRe.exec(body); m !== null; m = ifRe.exec(body)) {
    let depth = 1; let i = m.index + m[0].length; const blockStart = i;
    for (; i < body.length && depth > 0; i += 1) { if (body[i] === "{") depth += 1; else if (body[i] === "}") depth -= 1; }
    if (/\bworkgroupBarrier\s*\(/u.test(body.slice(blockStart, Math.max(blockStart, i - 1))) && /\b(?:tid|lid|gid|idx0|idx1|idx)\b/u.test(m[1] ?? "")) {
      return { uniform: false, count: barriers.length, detail: `비균일 분기 if (${(m[1] ?? "").trim()}) 내부에서 workgroupBarrier()가 호출되었습니다.` };
    }
  }
  return { uniform: true, count: barriers.length, detail: null };
}

/** `WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION`의 진입점·공유 메모리·균일 배리어·바인딩 계약을 검증한다. */
export function validateStudioBg3dPrefixSumCompactionWgsl(source: string = WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION): StudioBg3dPrefixSumCompactionWgslValidation {
  const errors: string[] = [];
  const stripped = stripWgslLineComments(source);
  const balance = inspectWgslDelimiterBalance(stripped);
  if (!balance.balanced) errors.push(`WGSL 괄호 불균형: unexpectedCloser=${String(balance.unexpectedCloser)}, unclosed=${balance.unclosedCount}`);
  const entryPoints = collectWgslComputeEntryPoints(stripped, { requireWorkgroup3D: true });
  for (const req of [STUDIO_BG3D_PREFIX_SUM_SCAN_ENTRY_POINT, STUDIO_BG3D_PREFIX_SUM_COMPACT_ENTRY_POINT]) {
    if (!entryPoints.includes(req)) errors.push(`필수 @compute 진입점 누락: ${req}`);
  }
  const workgroupSizes: Array<readonly [number, number, number]> = [];
  const wgRe = /@workgroup_size\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gu;
  for (let m = wgRe.exec(stripped); m !== null; m = wgRe.exec(stripped)) {
    const sz: readonly [number, number, number] = [Number(m[1]), Number(m[2]), Number(m[3])];
    workgroupSizes.push(sz);
    if (sz[0] !== 64 || sz[1] !== 1 || sz[2] !== 1) errors.push(`워크그룹 크기는 @workgroup_size(64, 1, 1)이어야 합니다(실제 ${sz.join(", ")}).`);
  }
  if (workgroupSizes.length < 2) errors.push("두 진입점 모두 @workgroup_size(64, 1, 1) 선언이 필요합니다.");
  const hasWorkgroupSharedScan = /var\s*<\s*workgroup\s*>\s*shared_scan\s*:\s*array\s*<\s*u32\s*,\s*128\s*>/u.test(stripped);
  if (!hasWorkgroupSharedScan) errors.push("var<workgroup> shared_scan: array<u32, 128> 선언이 없습니다.");
  const barrierCheck = checkBlellochBarrierUniformity(stripped);
  if (!barrierCheck.uniform && barrierCheck.detail) errors.push(barrierCheck.detail);
  const writesDrawIndexedIndirect = /out_indirect_args\[\s*0u\s*\]\s*=/u.test(stripped)
    && /out_indirect_args\[\s*1u\s*\]\s*=\s*total_visible/u.test(stripped)
    && /out_indirect_args\[\s*4u\s*\]\s*=/u.test(stripped);
  if (!writesDrawIndexedIndirect) errors.push("20바이트 DrawIndexedIndirect 5워드 GPU 직접 기록 코드가 누락되었습니다.");

  const bindings = scanWgslBindingDeclarations(stripped, { requireBufferVarSpace: true });
  for (const decl of bindings) if (decl.duplicate) errors.push(`중복 바인딩 감지: @group(${decl.group}) @binding(${decl.binding})`);
  for (const [binding, accessMode, name] of EXPECTED_BINDINGS) {
    const matched = bindings.find((d) => d.group === 0 && d.binding === binding);
    if (!matched) { errors.push(`필수 바인딩 누락: @group(0) @binding(${binding}) ${name}`); continue; }
    if (matched.accessMode !== accessMode) errors.push(`바인딩 @binding(${binding}) 접근 모드 불일치: expected=${accessMode}, actual=${matched.accessMode}`);
    if (matched.name !== name) errors.push(`바인딩 @binding(${binding}) 이름 불일치: expected=${name}, actual=${matched.name}`);
  }
  const storageBufferCount = bindings.filter((b) => b.accessMode === "read" || b.accessMode === "read_write").length;
  if (storageBufferCount > 8) errors.push(`스토리지 버퍼 한도(8개) 초과: ${storageBufferCount}개`);
  return Object.freeze({
    valid: errors.length === 0, entryPoints: Object.freeze(entryPoints), workgroupSizes: Object.freeze(workgroupSizes),
    hasWorkgroupSharedScan, barrierCount: barrierCheck.count, barriersInUniformControlFlow: barrierCheck.uniform,
    writesDrawIndexedIndirect, storageBufferCount, bindings: Object.freeze(bindings), errors: Object.freeze(errors),
  });
}

/** 32바이트 `PrefixSumCompactionUniforms` 버퍼를 패킹한다. */
export function packStudioBg3dPrefixSumUniforms(input: {
  readonly elementCount: number; readonly blockCount: number;
  readonly drawTemplate: StudioBg3dPrefixSumDrawTemplate; readonly normalizeFlags: boolean;
}): ArrayBuffer {
  const buf = new ArrayBuffer(STUDIO_BG3D_PREFIX_SUM_UNIFORM_BYTES);
  const dv = new DataView(buf);
  dv.setUint32(0, Math.max(0, Math.floor(input.elementCount)) >>> 0, true);
  dv.setUint32(4, Math.max(1, Math.floor(input.blockCount)) >>> 0, true);
  dv.setUint32(8, Math.max(0, Math.floor(input.drawTemplate.indexCount)) >>> 0, true);
  dv.setUint32(12, Math.max(0, Math.floor(input.drawTemplate.firstIndex ?? 0)) >>> 0, true);
  dv.setInt32(16, Math.trunc(input.drawTemplate.baseVertex ?? 0), true);
  dv.setUint32(20, Math.max(0, Math.floor(input.drawTemplate.firstInstance ?? 0)) >>> 0, true);
  dv.setUint32(24, input.normalizeFlags ? 1 : 0, true);
  return buf;
}

/** CPU 결정적 참조 구현: 128-원소 블록별 Blelloch 배타적 Prefix-Sum 및 20B `DrawIndexedIndirect` 컴팩션. */
export function runStudioBg3dPrefixSumCompactionCpu(input: StudioBg3dPrefixSumCompactionCpuInput): StudioBg3dPrefixSumCompactionCpuResult {
  const count = input.visibilityFlags.length;
  if (input.instanceIds.length !== count) throw new RangeError(`visibilityFlags(${count})와 instanceIds(${input.instanceIds.length}) 길이가 다릅니다.`);
  const blockCount = count === 0 ? 0 : Math.ceil(count / STUDIO_BG3D_PREFIX_SUM_BLOCK_ELEMENTS);
  const localOffsets = new Uint32Array(count), blockSums = new Uint32Array(blockCount);
  const blockOffsets = new Uint32Array(blockCount), globalOffsets = new Uint32Array(count);
  for (let b = 0; b < blockCount; b += 1) {
    const start = b * STUDIO_BG3D_PREFIX_SUM_BLOCK_ELEMENTS, end = Math.min(count, start + STUDIO_BG3D_PREFIX_SUM_BLOCK_ELEMENTS);
    let running = 0;
    for (let i = start; i < end; i += 1) { localOffsets[i] = running; running += input.visibilityFlags[i]! !== 0 ? 1 : 0; }
    blockSums[b] = running;
  }
  let totalVisible = 0;
  for (let b = 0; b < blockCount; b += 1) { blockOffsets[b] = totalVisible; totalVisible += blockSums[b]!; }
  const compactedInstanceIds = new Uint32Array(totalVisible);
  for (let i = 0; i < count; i += 1) {
    const dst = blockOffsets[Math.floor(i / STUDIO_BG3D_PREFIX_SUM_BLOCK_ELEMENTS)]! + localOffsets[i]!;
    globalOffsets[i] = dst;
    if (input.visibilityFlags[i]! !== 0) compactedInstanceIds[dst] = input.instanceIds[i]!;
  }
  const indirectArgsBuffer = new ArrayBuffer(STUDIO_BG3D_PREFIX_SUM_INDIRECT_BYTES);
  const dv = new DataView(indirectArgsBuffer);
  dv.setUint32(0, Math.max(0, Math.floor(input.drawTemplate.indexCount)) >>> 0, true);
  dv.setUint32(4, totalVisible >>> 0, true);
  dv.setUint32(8, Math.max(0, Math.floor(input.drawTemplate.firstIndex ?? 0)) >>> 0, true);
  dv.setInt32(12, Math.trunc(input.drawTemplate.baseVertex ?? 0), true);
  dv.setUint32(16, Math.max(0, Math.floor(input.drawTemplate.firstInstance ?? 0)) >>> 0, true);
  return {
    elementCount: count, blockCount, visibleCount: totalVisible, localOffsets, blockSums, blockOffsets,
    globalOffsets, compactedInstanceIds, indirectArgsBuffer, indirectArgsU32: new Uint32Array(indirectArgsBuffer),
  };
}

const makeFailure = <TBuffer extends StudioWebGpuPoolBufferLike>(
  status: "unavailable" | "failed", reason: StudioBg3dPrefixSumUnavailableReason, messageKo: string,
): StudioBg3dPrefixSumCompactionWebGpuResult<TBuffer> => Object.freeze({
  status, backend: "webgpu-compute" as const, reason, messageKo, gpuCompactedIdsBuffer: null, gpuIndirectArgsBuffer: null,
  warmPipelineHit: false as const, pooledBuffersReused: 0 as const, autoFallbackOccurred: false as const,
});

/** 영속 디바이스 풀과 연동해 Blelloch Prefix-Sum + 20B `DrawIndexedIndirect` 컴팩션을 GPU에서 실행한다. */
export async function dispatchStudioBg3dPrefixSumCompactionWebGpu<TBuffer extends StudioWebGpuPoolBufferLike = StudioWebGpuPoolBufferLike>(
  input: StudioBg3dPrefixSumCompactionWebGpuInput<TBuffer>,
): Promise<StudioBg3dPrefixSumCompactionWebGpuResult<TBuffer>> {
  const { device, visibilityFlags, instanceIds, drawTemplate } = input;
  if (!device) return makeFailure("unavailable", "device-missing", "WebGPU 장치가 없어 Prefix-Sum 컴팩션을 실행할 수 없습니다(자동 폴백 금지).");
  const hasApi = typeof device.createShaderModule === "function" && typeof device.createBuffer === "function"
    && typeof device.createBindGroup === "function" && typeof device.createCommandEncoder === "function"
    && (typeof device.createComputePipelineAsync === "function" || typeof device.createComputePipeline === "function")
    && typeof device.queue?.writeBuffer === "function" && typeof device.queue?.submit === "function";
  if (!hasApi) return makeFailure("unavailable", "device-interface-incomplete", "WebGPU 장치에 Prefix-Sum 컴퓨트 필수 API가 누락되었습니다.");

  const count = visibilityFlags.length;
  if (instanceIds.length !== count) return makeFailure("unavailable", "input-length-mismatch", "가시 플래그와 인스턴스 ID 배열 길이가 일치하지 않습니다.");
  if (count > STUDIO_BG3D_PREFIX_SUM_MAX_ELEMENTS) return makeFailure("unavailable", "element-limit-exceeded", `2단계 Blelloch 스캔 최대 원소 수(${STUDIO_BG3D_PREFIX_SUM_MAX_ELEMENTS})를 초과했습니다.`);
  const wgslCheck = validateStudioBg3dPrefixSumCompactionWgsl(WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION);
  if (!wgslCheck.valid) return makeFailure("unavailable", "shader-contract-invalid", `Prefix-Sum WGSL 계약 검증 실패: ${wgslCheck.errors.join("; ")}`);

  const label = input.label ?? "studio-bg3d-prefix-sum-compaction";
  const usePool = input.useDevicePool !== false, wantReadback = input.readback === true;
  const U = resolveStudioWebGpuBufferUsage();
  const blockCount = Math.max(1, Math.ceil(Math.max(1, count) / STUDIO_BG3D_PREFIX_SUM_BLOCK_ELEMENTS));
  const scanWorkgroupsX = count === 0 ? 0 : blockCount;
  const compactWorkgroupsX = Math.max(1, Math.ceil(Math.max(1, count) / STUDIO_BG3D_PREFIX_SUM_WORKGROUP_SIZE));
  const flagsU32 = visibilityFlags instanceof Uint32Array ? visibilityFlags : Uint32Array.from(visibilityFlags);
  const elemBytes = Math.max(4, count * 4), blockBytes = Math.max(4, blockCount * 4);
  const scope = createStudioWebGpuDispatchBufferScope(device, usePool, label);
  const bgEntry = (binding: number, buffer: TBuffer, size: number) => ({ binding, resource: { buffer, offset: 0, size } });

  try {
    let scanPipeline: StudioWebGpuPoolPipelineLike, compactPipeline: StudioWebGpuPoolPipelineLike, warmPipelineHit = false;
    if (usePool) {
      const scanRes = await acquireCachedComputePipeline(device, "studio-bg3d-prefix-sum:scan", {
        wgsl: WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION, entryPoint: STUDIO_BG3D_PREFIX_SUM_SCAN_ENTRY_POINT,
        label: `${label}:scan-pipeline`, shaderKey: "studio-bg3d-prefix-sum-compaction",
      });
      const compactRes = await acquireCachedComputePipeline(device, "studio-bg3d-prefix-sum:compact", {
        wgsl: WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION, entryPoint: STUDIO_BG3D_PREFIX_SUM_COMPACT_ENTRY_POINT,
        label: `${label}:compact-pipeline`, shaderKey: "studio-bg3d-prefix-sum-compaction",
      });
      scanPipeline = scanRes.pipeline; compactPipeline = compactRes.pipeline;
      warmPipelineHit = scanRes.warmPipelineHit && compactRes.warmPipelineHit;
    } else {
      const shaderModule = device.createShaderModule({ label: `${label}:shader`, code: WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION });
      const build = async (entryPoint: string, suffix: string) => {
        const desc = { label: `${label}:${suffix}`, layout: "auto" as const, compute: { module: shaderModule, entryPoint } };
        const p = device.createComputePipelineAsync ? await device.createComputePipelineAsync(desc) : device.createComputePipeline?.(desc) ?? null;
        if (!p) throw new Error("컴퓨트 파이프라인 생성에 실패했습니다.");
        return p;
      };
      scanPipeline = await build(STUDIO_BG3D_PREFIX_SUM_SCAN_ENTRY_POINT, "scan-pipeline");
      compactPipeline = await build(STUDIO_BG3D_PREFIX_SUM_COMPACT_ENTRY_POINT, "compact-pipeline");
    }

    const storageRw = U.STORAGE | U.COPY_DST | U.COPY_SRC;
    const uBuf1 = scope.temp(U.UNIFORM | U.COPY_DST, STUDIO_BG3D_PREFIX_SUM_UNIFORM_BYTES, "uniform-p1");
    const uBuf2 = scope.temp(U.UNIFORM | U.COPY_DST, STUDIO_BG3D_PREFIX_SUM_UNIFORM_BYTES, "uniform-p2");
    const flagsBuf = scope.temp(storageRw, elemBytes, "flags"), idsBuf = scope.temp(storageRw, elemBytes, "instance-ids");
    const localOffsetsBuf = scope.temp(storageRw, elemBytes, "local-offsets"), blockSumsBuf = scope.temp(storageRw, blockBytes, "block-sums");
    const blockOffsetsBuf = scope.temp(storageRw, blockBytes, "block-offsets"), superSumBuf = scope.temp(storageRw, 4, "super-sum");
    const outCompactedBuf = scope.persistentOutput(`${label}:compacted-ids`, storageRw, elemBytes, "compacted-ids");
    const outIndirectBuf = scope.persistentOutput(`${label}:indirect-args`, U.STORAGE | U.INDIRECT | U.COPY_DST | U.COPY_SRC, STUDIO_BG3D_PREFIX_SUM_INDIRECT_BYTES, "indirect-args");
    const stagingIndirect = wantReadback ? scope.temp(U.MAP_READ | U.COPY_DST, STUDIO_BG3D_PREFIX_SUM_INDIRECT_BYTES, "readback-indirect") : null;
    const stagingIds = wantReadback ? scope.temp(U.MAP_READ | U.COPY_DST, elemBytes, "readback-ids") : null;

    writeAlignedWebGpuBuffer(device.queue, uBuf1, packStudioBg3dPrefixSumUniforms({ elementCount: count, blockCount, drawTemplate, normalizeFlags: true }));
    writeAlignedWebGpuBuffer(device.queue, uBuf2, packStudioBg3dPrefixSumUniforms({ elementCount: blockCount, blockCount: 1, drawTemplate, normalizeFlags: false }));
    if (count > 0) { writeAlignedWebGpuBuffer(device.queue, flagsBuf, flagsU32); writeAlignedWebGpuBuffer(device.queue, idsBuf, instanceIds); }

    const scanLayout = scanPipeline.getBindGroupLayout(0);
    const scanBg1 = device.createBindGroup({
      label: `${label}:scan-bg1`, layout: scanLayout,
      entries: [bgEntry(0, uBuf1, STUDIO_BG3D_PREFIX_SUM_UNIFORM_BYTES), bgEntry(1, flagsBuf, elemBytes), bgEntry(2, localOffsetsBuf, elemBytes), bgEntry(3, blockSumsBuf, blockBytes)],
    });
    const scanBg2 = device.createBindGroup({
      label: `${label}:scan-bg2`, layout: scanLayout,
      entries: [bgEntry(0, uBuf2, STUDIO_BG3D_PREFIX_SUM_UNIFORM_BYTES), bgEntry(1, blockSumsBuf, blockBytes), bgEntry(2, blockOffsetsBuf, blockBytes), bgEntry(3, superSumBuf, 4)],
    });
    const compactBg = device.createBindGroup({
      label: `${label}:compact-bg`, layout: compactPipeline.getBindGroupLayout(0),
      entries: [
        bgEntry(0, uBuf1, STUDIO_BG3D_PREFIX_SUM_UNIFORM_BYTES), bgEntry(1, flagsBuf, elemBytes), bgEntry(2, localOffsetsBuf, elemBytes),
        bgEntry(4, idsBuf, elemBytes), bgEntry(5, blockOffsetsBuf, blockBytes), bgEntry(6, outCompactedBuf, elemBytes), bgEntry(7, outIndirectBuf, STUDIO_BG3D_PREFIX_SUM_INDIRECT_BYTES),
      ],
    });

    const encoder = device.createCommandEncoder({ label: `${label}:encoder` });
    const runPass = (name: string, pipeline: StudioWebGpuPoolPipelineLike, bg: unknown, wgX: number) => {
      const pass = encoder.beginComputePass({ label: `${label}:${name}` });
      pass.setPipeline(pipeline); pass.setBindGroup(0, bg); pass.dispatchWorkgroups(wgX, 1, 1); pass.end();
    };
    if (scanWorkgroupsX > 0) { runPass("blelloch-blocks", scanPipeline, scanBg1, scanWorkgroupsX); runPass("blelloch-block-sums", scanPipeline, scanBg2, 1); }
    runPass("compact-indirect", compactPipeline, compactBg, compactWorkgroupsX);
    if (stagingIndirect && stagingIds) {
      if (typeof encoder.copyBufferToBuffer !== "function") throw new Error("스테이징 리드백에 필요한 copyBufferToBuffer가 구현되어 있지 않습니다.");
      encoder.copyBufferToBuffer(outIndirectBuf, 0, stagingIndirect, 0, STUDIO_BG3D_PREFIX_SUM_INDIRECT_BYTES);
      encoder.copyBufferToBuffer(outCompactedBuf, 0, stagingIds, 0, elemBytes);
    }
    device.queue.submit([encoder.finish({ label: `${label}:cmd` })]);

    let indirectArgsU32: Uint32Array | null = null, compactedInstanceIds: Uint32Array | null = null, visibleCount: number | null = null;
    if (stagingIndirect && stagingIds) {
      const [indBytes, idBytes] = await Promise.all([
        readbackWebGpuBufferBytes(stagingIndirect, STUDIO_BG3D_PREFIX_SUM_INDIRECT_BYTES, U.MAP_MODE_READ),
        readbackWebGpuBufferBytes(stagingIds, elemBytes, U.MAP_MODE_READ),
      ]);
      indirectArgsU32 = new Uint32Array(indBytes.buffer, indBytes.byteOffset, 5);
      visibleCount = Math.min(count, indirectArgsU32[1] ?? 0);
      compactedInstanceIds = new Uint32Array(idBytes.buffer, idBytes.byteOffset, count).slice(0, visibleCount);
    }
    return Object.freeze({
      status: "dispatched" as const, backend: "webgpu-compute" as const,
      elementCount: count, blockCount: count === 0 ? 0 : blockCount, scanWorkgroupsX, compactWorkgroupsX,
      gpuCompactedIdsBuffer: outCompactedBuf, gpuIndirectArgsBuffer: outIndirectBuf,
      compactedInstanceIds, indirectArgsU32, visibleCount, readbackCompleted: stagingIndirect !== null,
      warmPipelineHit, pooledBuffersReused: scope.getReusedCount(), autoFallbackOccurred: false as const,
    });
  } catch (error) {
    scope.markFailed();
    return makeFailure("failed", "dispatch-failed", `WebGPU Prefix-Sum 컴팩션 실행 실패(자동 폴백 금지): ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    scope.finish();
  }
}
