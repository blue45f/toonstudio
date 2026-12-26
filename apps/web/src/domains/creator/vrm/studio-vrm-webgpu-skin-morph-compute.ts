/**
 * VRM 희소 모프 타깃(24~100+ 활성 블렌드셰이프) 누적 + 4-bone LBS/Dual-Quaternion 스키닝
 * WebGPU Compute(`@workgroup_size(64)`) 파이프라인, 정적 WGSL 검증기 및 Rust WASM64 SIMD128 브리지.
 *
 * - WebGPU 기본 스토리지 버퍼 한도(8개) 준수: uniform 1개 + storage 7개 = 총 8바인딩.
 * - ADR-0018 준수: 작업 시작 전에 단일 백엔드(`"webgpu-compute" | "wasm64-simd" | "ts-reference"`)를
 *   고정하며, 실패한 WebGPU 경로 뒤에서 CPU/WASM으로 은밀히 재실행하지 않는다.
 */

import {
  createStudioWebGpuDispatchBufferScope,
  resolveStudioWebGpuComputePipeline,
  writeAlignedWebGpuBuffer,
  type StudioWebGpuPoolLimitsLike,
} from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import { getReadyScene3dWasmKernel, type Scene3dWasmKernel } from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  createScene3dPersistentArena,
  type Scene3dArenaSlot,
  type Scene3dPersistentArena,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-persistent-arena";

export const VRM_SKIN_MORPH_WORKGROUP_SIZE = 64 as const;
export const VRM_SKIN_MORPH_ENTRY_POINT = "cs_vrm_sparse_morph_and_skin" as const;
export const VRM_SKIN_MORPH_UNIFORM_BYTES = 32 as const;
export const VRM_SKIN_MORPH_VERTEX_STRIDE_BYTES = 32 as const;
export const VRM_SKIN_MORPH_INFLUENCE_STRIDE_BYTES = 32 as const;
export const VRM_SKIN_MORPH_ACTIVE_ENTRY_BYTES = 16 as const;
export const VRM_SKIN_MORPH_BONE_MATRIX_BYTES = 64 as const;
export const VRM_SKIN_MORPH_BONE_DQ_BYTES = 32 as const;

export const VRM_SKIN_MODE = Object.freeze({ Lbs: 0, Dqs: 1 } as const);
export const VRM_COMPUTE_BUFFER_USAGE = Object.freeze({
  MAP_READ: 0x0001, COPY_SRC: 0x0004, COPY_DST: 0x0008, UNIFORM: 0x0040, STORAGE: 0x0080,
} as const);

export type VrmSkinningMode = "lbs" | "dqs";
export type VrmSkinMorphBackend = "webgpu-compute" | "wasm64-simd" | "ts-reference";

export interface VrmComputeGpuBufferLike { readonly size: number; readonly usage: number; destroy(): void; }
export interface VrmComputeGpuShaderModuleLike { readonly label?: string; }
export interface VrmComputeGpuBindGroupLayoutLike { readonly label?: string; }
export interface VrmComputeGpuPipelineLike { readonly label?: string; getBindGroupLayout(index: number): VrmComputeGpuBindGroupLayoutLike; }
export interface VrmComputeGpuBindGroupLike { readonly label?: string; }
export interface VrmComputeGpuCommandBufferLike { readonly label?: string; }
export interface VrmComputeGpuPassEncoderLike {
  setPipeline(pipeline: VrmComputeGpuPipelineLike): void;
  setBindGroup(index: number, bindGroup: VrmComputeGpuBindGroupLike): void;
  dispatchWorkgroups(x: number, y?: number, z?: number): void;
  end(): void;
}
export interface VrmComputeGpuCommandEncoderLike {
  beginComputePass(descriptor?: { readonly label?: string }): VrmComputeGpuPassEncoderLike;
  finish(descriptor?: { readonly label?: string }): VrmComputeGpuCommandBufferLike;
}
export interface VrmComputeGpuPipelineDescriptor {
  readonly label: string;
  readonly layout: "auto";
  readonly compute: { readonly module: VrmComputeGpuShaderModuleLike; readonly entryPoint: string };
}
export interface VrmComputeGpuDeviceLike {
  readonly lost?: Promise<unknown>;
  readonly limits?: StudioWebGpuPoolLimitsLike;
  readonly queue: {
    writeBuffer(buffer: VrmComputeGpuBufferLike, bufferOffset: number, data: ArrayBufferLike | ArrayBufferView): void;
    submit(commandBuffers: readonly VrmComputeGpuCommandBufferLike[]): void;
  };
  createShaderModule(descriptor: { readonly code: string; readonly label?: string }): VrmComputeGpuShaderModuleLike;
  createBuffer(descriptor: { readonly size: number; readonly usage: number; readonly label?: string }): VrmComputeGpuBufferLike;
  createComputePipelineAsync?: (descriptor: VrmComputeGpuPipelineDescriptor) => Promise<VrmComputeGpuPipelineLike>;
  createComputePipeline?: (descriptor: VrmComputeGpuPipelineDescriptor) => VrmComputeGpuPipelineLike;
  createBindGroup(descriptor: {
    readonly label?: string;
    readonly layout: VrmComputeGpuBindGroupLayoutLike;
    readonly entries: readonly { readonly binding: number; readonly resource: { readonly buffer: VrmComputeGpuBufferLike; readonly offset?: number; readonly size?: number } }[];
  }): VrmComputeGpuBindGroupLike;
  createCommandEncoder(descriptor?: { readonly label?: string }): VrmComputeGpuCommandEncoderLike;
}

/** WebGPU `@compute @workgroup_size(64)` VRM 희소 모프(24~100+) + 4-bone LBS/DQS 스키닝 셰이더. */
export const WGSL_VRM_SPARSE_MORPH_AND_SKIN: string = /* wgsl */ `
struct VrmSkinMorphUniforms {
  vertex_count: u32, active_morph_count: u32, bone_count: u32, skin_mode: u32,
  weight_eps: f32, _pad0: f32, _pad1: f32, _pad2: f32,
}
struct VrmVertexAttrib { position: vec3<f32>, _pad0: f32, normal: vec3<f32>, _pad1: f32, }
struct VrmSkinInfluence { joints: vec4<u32>, weights: vec4<f32>, }
struct VrmActiveMorph { target_index: u32, weight: f32, _pad0: u32, _pad1: u32, }
struct VrmBoneDualQuat { real: vec4<f32>, dual: vec4<f32>, }

@group(0) @binding(0) var<uniform> params: VrmSkinMorphUniforms;
@group(0) @binding(1) var<storage, read> base_vertices: array<VrmVertexAttrib>;
@group(0) @binding(2) var<storage, read> skin_influences: array<VrmSkinInfluence>;
@group(0) @binding(3) var<storage, read> morph_deltas: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> active_morphs: array<VrmActiveMorph>;
@group(0) @binding(5) var<storage, read> bone_matrices: array<mat4x4<f32>>;
@group(0) @binding(6) var<storage, read> bone_dual_quats: array<VrmBoneDualQuat>;
@group(0) @binding(7) var<storage, read_write> out_vertices: array<VrmVertexAttrib>;

fn quat_rotate_vec3(q: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
  let t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}
fn safe_normalize_vec3(v: vec3<f32>) -> vec3<f32> {
  let len = length(v);
  if (len <= 1e-8) { return vec3<f32>(0.0, 1.0, 0.0); }
  return v / len;
}
fn apply_lbs_skin(pos: vec3<f32>, nrm: vec3<f32>, inf: VrmSkinInfluence) -> VrmVertexAttrib {
  var out_v: VrmVertexAttrib;
  let w_sum = inf.weights.x + inf.weights.y + inf.weights.z + inf.weights.w;
  if (params.bone_count == 0u || w_sum <= 1e-8) {
    out_v.position = pos; out_v.normal = safe_normalize_vec3(nrm); return out_v;
  }
  let w = inf.weights * (1.0 / w_sum);
  let max_b = min(params.bone_count - 1u, max(arrayLength(&bone_matrices), 1u) - 1u);
  let m0 = bone_matrices[min(inf.joints.x, max_b)]; let m1 = bone_matrices[min(inf.joints.y, max_b)];
  let m2 = bone_matrices[min(inf.joints.z, max_b)]; let m3 = bone_matrices[min(inf.joints.w, max_b)];
  let p4 = vec4<f32>(pos, 1.0); let n4 = vec4<f32>(nrm, 0.0);
  out_v.position = (m0 * p4).xyz * w.x + (m1 * p4).xyz * w.y + (m2 * p4).xyz * w.z + (m3 * p4).xyz * w.w;
  out_v.normal = safe_normalize_vec3((m0 * n4).xyz * w.x + (m1 * n4).xyz * w.y + (m2 * n4).xyz * w.z + (m3 * n4).xyz * w.w);
  return out_v;
}
fn apply_dqs_skin(pos: vec3<f32>, nrm: vec3<f32>, inf: VrmSkinInfluence) -> VrmVertexAttrib {
  var out_v: VrmVertexAttrib;
  let w_sum = inf.weights.x + inf.weights.y + inf.weights.z + inf.weights.w;
  if (params.bone_count == 0u || w_sum <= 1e-8) {
    out_v.position = pos; out_v.normal = safe_normalize_vec3(nrm); return out_v;
  }
  let inv_w = 1.0 / w_sum; let max_b = min(params.bone_count - 1u, max(arrayLength(&bone_dual_quats), 1u) - 1u);
  let dq0 = bone_dual_quats[min(inf.joints.x, max_b)]; let dq1 = bone_dual_quats[min(inf.joints.y, max_b)];
  let dq2 = bone_dual_quats[min(inf.joints.z, max_b)]; let dq3 = bone_dual_quats[min(inf.joints.w, max_b)];
  var ref_q = dq0.real; var lead_w = inf.weights.x;
  if (inf.weights.y > lead_w) { lead_w = inf.weights.y; ref_q = dq1.real; }
  if (inf.weights.z > lead_w) { lead_w = inf.weights.z; ref_q = dq2.real; }
  if (inf.weights.w > lead_w) { ref_q = dq3.real; }
  let s0 = select(1.0, -1.0, dot(ref_q, dq0.real) < 0.0) * (inf.weights.x * inv_w);
  let s1 = select(1.0, -1.0, dot(ref_q, dq1.real) < 0.0) * (inf.weights.y * inv_w);
  let s2 = select(1.0, -1.0, dot(ref_q, dq2.real) < 0.0) * (inf.weights.z * inv_w);
  let s3 = select(1.0, -1.0, dot(ref_q, dq3.real) < 0.0) * (inf.weights.w * inv_w);
  let raw_real = dq0.real * s0 + dq1.real * s1 + dq2.real * s2 + dq3.real * s3;
  let raw_dual = dq0.dual * s0 + dq1.dual * s1 + dq2.dual * s2 + dq3.dual * s3;
  let norm_r = length(raw_real);
  if (norm_r <= 1e-8) { out_v.position = pos; out_v.normal = safe_normalize_vec3(nrm); return out_v; }
  let inv_norm = 1.0 / norm_r;
  let r = raw_real * inv_norm;
  let d0 = raw_dual * inv_norm;
  let d = d0 - dot(r, d0) * r;
  let trans = 2.0 * (r.w * d.xyz - d.w * r.xyz + cross(r.xyz, d.xyz));
  out_v.position = quat_rotate_vec3(r, pos) + trans;
  out_v.normal = safe_normalize_vec3(quat_rotate_vec3(r, nrm));
  return out_v;
}
@compute @workgroup_size(64)
fn cs_vrm_sparse_morph_and_skin(@builtin(global_invocation_id) gid: vec3<u32>) {
  let vid = gid.x;
  if (vid >= params.vertex_count) { return; }
  let base = base_vertices[vid];
  var morphed_pos = base.position;
  for (var m: u32 = 0u; m < params.active_morph_count; m = m + 1u) {
    let entry = active_morphs[m];
    if (abs(entry.weight) <= params.weight_eps) { continue; }
    let delta_idx = entry.target_index * params.vertex_count + vid;
    if (delta_idx < arrayLength(&morph_deltas)) {
      morphed_pos = morphed_pos + morph_deltas[delta_idx].xyz * entry.weight;
    }
  }
  let inf = skin_influences[vid];
  if (params.skin_mode == 1u) { out_vertices[vid] = apply_dqs_skin(morphed_pos, base.normal, inf); }
  else { out_vertices[vid] = apply_lbs_skin(morphed_pos, base.normal, inf); }
}`;

export interface VrmSkinMorphWgslValidation {
  readonly valid: boolean;
  readonly entryPoint: string | null;
  readonly workgroupSize: number | null;
  readonly bindings: readonly { readonly group: number; readonly binding: number }[];
  readonly storageBufferCount: number;
  readonly hasSparseMorphLoop: boolean;
  readonly hasLbsSkinning: boolean;
  readonly hasDqsSkinning: boolean;
  readonly hasHemisphereAlign: boolean;
  readonly errors: readonly string[];
}

/** `WGSL_VRM_SPARSE_MORPH_AND_SKIN` 셰이더의 구조·바인딩·8스토리지 한도·괄호 균형을 정적 검증한다. */
export function validateVrmSkinMorphWgsl(source: string = WGSL_VRM_SPARSE_MORPH_AND_SKIN): VrmSkinMorphWgslValidation {
  const errors: string[] = [];
  const hasSparseMorphLoop = /active_morph_count/.test(source) && /morph_deltas\[/.test(source);
  const hasLbsSkinning = /fn\s+apply_lbs_skin/.test(source) && /bone_matrices/.test(source);
  const hasDqsSkinning = /fn\s+apply_dqs_skin/.test(source) && /bone_dual_quats/.test(source);
  const hasHemisphereAlign = /dot\(ref_q,\s*dq1\.real\)\s*<\s*0\.0/.test(source);
  if (!hasSparseMorphLoop) errors.push("희소 모프 타깃 누적 루프가 없습니다.");
  if (!hasLbsSkinning) errors.push("4-bone LBS 스키닝 함수가 없습니다.");
  if (!hasDqsSkinning) errors.push("4-bone Dual-Quaternion 스키닝 함수가 없습니다.");
  if (!hasHemisphereAlign) errors.push("DQS 반구 대척점 부호 정렬이 없습니다.");

  const wgMatch = /@compute\s+@workgroup_size\(\s*(\d+)\s*\)/.exec(source);
  const workgroupSize = wgMatch ? Number(wgMatch[1]) : null;
  if (workgroupSize !== VRM_SKIN_MORPH_WORKGROUP_SIZE) errors.push(`@workgroup_size(${VRM_SKIN_MORPH_WORKGROUP_SIZE}) 선언이 필요합니다.`);
  const entryMatch = /@compute[\s\S]*?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(source);
  const entryPoint = entryMatch ? entryMatch[1] : null;
  if (entryPoint !== VRM_SKIN_MORPH_ENTRY_POINT) errors.push(`엔트리 포인트는 ${VRM_SKIN_MORPH_ENTRY_POINT}여야 합니다.`);

  const bindings: Array<{ readonly group: number; readonly binding: number }> = [];
  const regex = /@group\((\d+)\)\s*@binding\((\d+)\)/g;
  for (let m = regex.exec(source); m !== null; m = regex.exec(source)) {
    bindings.push({ group: Number(m[1]), binding: Number(m[2]) });
  }
  if (bindings.length !== 8) errors.push(`필수 바인딩 8개와 불일치합니다(실제 ${bindings.length}개).`);
  const storageBufferCount = (source.match(/var<storage,/g) ?? []).length;
  if (storageBufferCount > 8) errors.push(`WebGPU 기본 스토리지 버퍼 한도(8개)를 초과했습니다(${storageBufferCount}개).`);

  let brace = 0, paren = 0;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") brace += 1; else if (ch === "}") brace -= 1;
    else if (ch === "(") paren += 1; else if (ch === ")") paren -= 1;
    if (brace < 0 || paren < 0) { errors.push("괄호 중첩 불균형이 감지되었습니다."); break; }
  }
  if (brace !== 0) errors.push(`중괄호 불균형(depth=${brace}).`);
  if (paren !== 0) errors.push(`소괄호 불균형(depth=${paren}).`);

  return {
    valid: errors.length === 0, entryPoint, workgroupSize, bindings, storageBufferCount,
    hasSparseMorphLoop, hasLbsSkinning, hasDqsSkinning, hasHemisphereAlign, errors,
  };
}

export interface VrmSkinMorphComputeInput {
  readonly basePositions: Float32Array;
  readonly baseNormals?: Float32Array;
  readonly morphTargetDeltas: Float32Array;
  readonly morphWeights: Float32Array;
  readonly skinJoints: Uint16Array | Uint32Array;
  readonly skinWeights: Float32Array;
  readonly boneMatrices?: Float32Array;
  readonly boneDualQuats?: Float32Array;
  readonly skinMode?: VrmSkinningMode;
  readonly weightEps?: number;
  readonly requestedBackend?: VrmSkinMorphBackend | "auto";
  readonly device?: VrmComputeGpuDeviceLike | null;
  readonly kernel?: Scene3dWasmKernel | null;
  readonly useDevicePool?: boolean;
  readonly label?: string;
}

export interface VrmSkinMorphComputeResult {
  readonly backend: VrmSkinMorphBackend;
  readonly wasmAddressBits: 64 | 32 | null;
  readonly status: "ok" | "unavailable" | "failed";
  readonly failureReasonKo: string | null;
  readonly skinMode: VrmSkinningMode;
  readonly vertexCount: number;
  readonly totalMorphTargets: number;
  readonly activeMorphTargets: number;
  readonly workgroupCountX: number;
  readonly positions: Float32Array | null;
  readonly normals: Float32Array | null;
  readonly gpuOutputBuffer: VrmComputeGpuBufferLike | null;
  readonly warmPipelineHit: boolean;
  readonly pooledBuffersReused: number;
}

function hasComputeCap(device: VrmComputeGpuDeviceLike | null | undefined): device is VrmComputeGpuDeviceLike {
  return Boolean(device && (typeof device.createComputePipelineAsync === "function" || typeof device.createComputePipeline === "function"));
}

export function resolveVrmSkinMorphBackend(options: {
  readonly requestedBackend?: VrmSkinMorphBackend | "auto";
  readonly device?: VrmComputeGpuDeviceLike | null;
  readonly kernel?: Scene3dWasmKernel | null;
}): VrmSkinMorphBackend {
  const requested = options.requestedBackend ?? "auto";
  if (requested !== "auto") return requested;
  if (hasComputeCap(options.device)) return "webgpu-compute";
  return (options.kernel ?? getReadyScene3dWasmKernel()) ? "wasm64-simd" : "ts-reference";
}

function defaultNormals(vertexCount: number): Float32Array {
  const out = new Float32Array(vertexCount * 3);
  for (let v = 0; v < vertexCount; v += 1) out[v * 3 + 1] = 1;
  return out;
}

function writeNormalized3(out: Float32Array, off: number, x: number, y: number, z: number): void {
  const len = Math.hypot(x, y, z);
  if (len > 1e-8) { out[off] = x / len; out[off + 1] = y / len; out[off + 2] = z / len; }
  else { out[off] = 0; out[off + 1] = 1; out[off + 2] = 0; }
}

function accumulateSparseMorphTsReference(
  basePositions: Float32Array,
  targetDeltas: Float32Array,
  weights: Float32Array,
  weightEps: number,
): { readonly positions: Float32Array; readonly activeTargets: number } {
  const coords = basePositions.length;
  const out = basePositions.slice();
  let activeTargets = 0;
  for (let t = 0; t < weights.length; t += 1) {
    const w = weights[t]!;
    if (!Number.isFinite(w) || Math.abs(w) <= weightEps) continue;
    const start = t * coords;
    for (let i = 0; i < coords; i += 1) out[i] = out[i]! + targetDeltas[start + i]! * w;
    activeTargets += 1;
  }
  return { positions: out, activeTargets };
}

function applySkinningCpu(
  morphedPositions: Float32Array,
  baseNormals: Float32Array,
  skinJoints: Uint16Array | Uint32Array,
  skinWeights: Float32Array,
  skinMode: VrmSkinningMode,
  boneMatrices: Float32Array | undefined,
  boneDualQuats: Float32Array | undefined,
): { readonly positions: Float32Array; readonly normals: Float32Array } {
  const vertexCount = Math.floor(morphedPositions.length / 3);
  const outPos = new Float32Array(vertexCount * 3);
  const outNrm = new Float32Array(vertexCount * 3);
  const boneCount = skinMode === "lbs"
    ? (boneMatrices ? Math.floor(boneMatrices.length / 16) : 0)
    : (boneDualQuats ? Math.floor(boneDualQuats.length / 8) : 0);

  for (let v = 0; v < vertexCount; v += 1) {
    const p3 = v * 3, i4 = v * 4;
    const px = morphedPositions[p3]!, py = morphedPositions[p3 + 1]!, pz = morphedPositions[p3 + 2]!;
    const nx = baseNormals[p3]!, ny = baseNormals[p3 + 1]!, nz = baseNormals[p3 + 2]!;
    const w0 = skinWeights[i4]!, w1 = skinWeights[i4 + 1]!, w2 = skinWeights[i4 + 2]!, w3 = skinWeights[i4 + 3]!;
    const wSum = w0 + w1 + w2 + w3;
    if (boneCount === 0 || wSum <= 1e-8) {
      outPos[p3] = px; outPos[p3 + 1] = py; outPos[p3 + 2] = pz;
      writeNormalized3(outNrm, p3, nx, ny, nz);
      continue;
    }
    const invW = 1 / wSum;
    const maxBone = boneCount - 1;

    if (skinMode === "lbs" && boneMatrices) {
      let ox = 0, oy = 0, oz = 0, onx = 0, ony = 0, onz = 0;
      const j0 = Math.min(skinJoints[i4]!, maxBone) * 16;
      const j1 = Math.min(skinJoints[i4 + 1]!, maxBone) * 16;
      const j2 = Math.min(skinJoints[i4 + 2]!, maxBone) * 16;
      const j3 = Math.min(skinJoints[i4 + 3]!, maxBone) * 16;
      if (w0 !== 0) {
        const w = w0 * invW;
        ox += (boneMatrices[j0]! * px + boneMatrices[j0 + 4]! * py + boneMatrices[j0 + 8]! * pz + boneMatrices[j0 + 12]!) * w;
        oy += (boneMatrices[j0 + 1]! * px + boneMatrices[j0 + 5]! * py + boneMatrices[j0 + 9]! * pz + boneMatrices[j0 + 13]!) * w;
        oz += (boneMatrices[j0 + 2]! * px + boneMatrices[j0 + 6]! * py + boneMatrices[j0 + 10]! * pz + boneMatrices[j0 + 14]!) * w;
        onx += (boneMatrices[j0]! * nx + boneMatrices[j0 + 4]! * ny + boneMatrices[j0 + 8]! * nz) * w;
        ony += (boneMatrices[j0 + 1]! * nx + boneMatrices[j0 + 5]! * ny + boneMatrices[j0 + 9]! * nz) * w;
        onz += (boneMatrices[j0 + 2]! * nx + boneMatrices[j0 + 6]! * ny + boneMatrices[j0 + 10]! * nz) * w;
      }
      if (w1 !== 0) {
        const w = w1 * invW;
        ox += (boneMatrices[j1]! * px + boneMatrices[j1 + 4]! * py + boneMatrices[j1 + 8]! * pz + boneMatrices[j1 + 12]!) * w;
        oy += (boneMatrices[j1 + 1]! * px + boneMatrices[j1 + 5]! * py + boneMatrices[j1 + 9]! * pz + boneMatrices[j1 + 13]!) * w;
        oz += (boneMatrices[j1 + 2]! * px + boneMatrices[j1 + 6]! * py + boneMatrices[j1 + 10]! * pz + boneMatrices[j1 + 14]!) * w;
        onx += (boneMatrices[j1]! * nx + boneMatrices[j1 + 4]! * ny + boneMatrices[j1 + 8]! * nz) * w;
        ony += (boneMatrices[j1 + 1]! * nx + boneMatrices[j1 + 5]! * ny + boneMatrices[j1 + 9]! * nz) * w;
        onz += (boneMatrices[j1 + 2]! * nx + boneMatrices[j1 + 6]! * ny + boneMatrices[j1 + 10]! * nz) * w;
      }
      if (w2 !== 0) {
        const w = w2 * invW;
        ox += (boneMatrices[j2]! * px + boneMatrices[j2 + 4]! * py + boneMatrices[j2 + 8]! * pz + boneMatrices[j2 + 12]!) * w;
        oy += (boneMatrices[j2 + 1]! * px + boneMatrices[j2 + 5]! * py + boneMatrices[j2 + 9]! * pz + boneMatrices[j2 + 13]!) * w;
        oz += (boneMatrices[j2 + 2]! * px + boneMatrices[j2 + 6]! * py + boneMatrices[j2 + 10]! * pz + boneMatrices[j2 + 14]!) * w;
        onx += (boneMatrices[j2]! * nx + boneMatrices[j2 + 4]! * ny + boneMatrices[j2 + 8]! * nz) * w;
        ony += (boneMatrices[j2 + 1]! * nx + boneMatrices[j2 + 5]! * ny + boneMatrices[j2 + 9]! * nz) * w;
        onz += (boneMatrices[j2 + 2]! * nx + boneMatrices[j2 + 6]! * ny + boneMatrices[j2 + 10]! * nz) * w;
      }
      if (w3 !== 0) {
        const w = w3 * invW;
        ox += (boneMatrices[j3]! * px + boneMatrices[j3 + 4]! * py + boneMatrices[j3 + 8]! * pz + boneMatrices[j3 + 12]!) * w;
        oy += (boneMatrices[j3 + 1]! * px + boneMatrices[j3 + 5]! * py + boneMatrices[j3 + 9]! * pz + boneMatrices[j3 + 13]!) * w;
        oz += (boneMatrices[j3 + 2]! * px + boneMatrices[j3 + 6]! * py + boneMatrices[j3 + 10]! * pz + boneMatrices[j3 + 14]!) * w;
        onx += (boneMatrices[j3]! * nx + boneMatrices[j3 + 4]! * ny + boneMatrices[j3 + 8]! * nz) * w;
        ony += (boneMatrices[j3 + 1]! * nx + boneMatrices[j3 + 5]! * ny + boneMatrices[j3 + 9]! * nz) * w;
        onz += (boneMatrices[j3 + 2]! * nx + boneMatrices[j3 + 6]! * ny + boneMatrices[j3 + 10]! * nz) * w;
      }
      outPos[p3] = ox; outPos[p3 + 1] = oy; outPos[p3 + 2] = oz;
      writeNormalized3(outNrm, p3, onx, ony, onz);
      continue;
    }

    if (!boneDualQuats) continue;
    const o0 = Math.min(skinJoints[i4]!, maxBone) * 8;
    const o1 = Math.min(skinJoints[i4 + 1]!, maxBone) * 8;
    const o2 = Math.min(skinJoints[i4 + 2]!, maxBone) * 8;
    const o3 = Math.min(skinJoints[i4 + 3]!, maxBone) * 8;
    let leadOff = o0;
    let leadW = w0;
    if (w1 > leadW) { leadW = w1; leadOff = o1; }
    if (w2 > leadW) { leadW = w2; leadOff = o2; }
    if (w3 > leadW) { leadOff = o3; }
    const refX = boneDualQuats[leadOff]!, refY = boneDualQuats[leadOff + 1]!, refZ = boneDualQuats[leadOff + 2]!, refW = boneDualQuats[leadOff + 3]!;

    let rx = 0, ry = 0, rz = 0, rw = 0, dx = 0, dy = 0, dz = 0, dw = 0;
    if (w0 !== 0) {
      const qx = boneDualQuats[o0]!, qy = boneDualQuats[o0 + 1]!, qz = boneDualQuats[o0 + 2]!, qw = boneDualQuats[o0 + 3]!;
      const s = (w0 * invW) * (refX * qx + refY * qy + refZ * qz + refW * qw < 0 ? -1 : 1);
      rx += qx * s; ry += qy * s; rz += qz * s; rw += qw * s;
      dx += boneDualQuats[o0 + 4]! * s; dy += boneDualQuats[o0 + 5]! * s; dz += boneDualQuats[o0 + 6]! * s; dw += boneDualQuats[o0 + 7]! * s;
    }
    if (w1 !== 0) {
      const qx = boneDualQuats[o1]!, qy = boneDualQuats[o1 + 1]!, qz = boneDualQuats[o1 + 2]!, qw = boneDualQuats[o1 + 3]!;
      const s = (w1 * invW) * (refX * qx + refY * qy + refZ * qz + refW * qw < 0 ? -1 : 1);
      rx += qx * s; ry += qy * s; rz += qz * s; rw += qw * s;
      dx += boneDualQuats[o1 + 4]! * s; dy += boneDualQuats[o1 + 5]! * s; dz += boneDualQuats[o1 + 6]! * s; dw += boneDualQuats[o1 + 7]! * s;
    }
    if (w2 !== 0) {
      const qx = boneDualQuats[o2]!, qy = boneDualQuats[o2 + 1]!, qz = boneDualQuats[o2 + 2]!, qw = boneDualQuats[o2 + 3]!;
      const s = (w2 * invW) * (refX * qx + refY * qy + refZ * qz + refW * qw < 0 ? -1 : 1);
      rx += qx * s; ry += qy * s; rz += qz * s; rw += qw * s;
      dx += boneDualQuats[o2 + 4]! * s; dy += boneDualQuats[o2 + 5]! * s; dz += boneDualQuats[o2 + 6]! * s; dw += boneDualQuats[o2 + 7]! * s;
    }
    if (w3 !== 0) {
      const qx = boneDualQuats[o3]!, qy = boneDualQuats[o3 + 1]!, qz = boneDualQuats[o3 + 2]!, qw = boneDualQuats[o3 + 3]!;
      const s = (w3 * invW) * (refX * qx + refY * qy + refZ * qz + refW * qw < 0 ? -1 : 1);
      rx += qx * s; ry += qy * s; rz += qz * s; rw += qw * s;
      dx += boneDualQuats[o3 + 4]! * s; dy += boneDualQuats[o3 + 5]! * s; dz += boneDualQuats[o3 + 6]! * s; dw += boneDualQuats[o3 + 7]! * s;
    }
    const rLen = Math.hypot(rx, ry, rz, rw);
    if (rLen <= 1e-8) {
      outPos[p3] = px; outPos[p3 + 1] = py; outPos[p3 + 2] = pz;
      writeNormalized3(outNrm, p3, nx, ny, nz);
      continue;
    }
    const invNorm = 1 / rLen;
    rx *= invNorm; ry *= invNorm; rz *= invNorm; rw *= invNorm;
    dx *= invNorm; dy *= invNorm; dz *= invNorm; dw *= invNorm;
    const proj = rx * dx + ry * dy + rz * dz + rw * dw;
    dx -= proj * rx; dy -= proj * ry; dz -= proj * rz; dw -= proj * rw;

    const tx = 2 * (ry * pz - rz * py), ty = 2 * (rz * px - rx * pz), tz = 2 * (rx * py - ry * px);
    outPos[p3] = px + rw * tx + (ry * tz - rz * ty) + 2 * (rw * dx - dw * rx + (ry * dz - rz * dy));
    outPos[p3 + 1] = py + rw * ty + (rz * tx - rx * tz) + 2 * (rw * dy - dw * ry + (rz * dx - rx * dz));
    outPos[p3 + 2] = pz + rw * tz + (rx * ty - ry * tx) + 2 * (rw * dz - dw * rz + (rx * dy - ry * dx));

    const ntx = 2 * (ry * nz - rz * ny), nty = 2 * (rz * nx - rx * nz), ntz = 2 * (rx * ny - ry * nx);
    writeNormalized3(outNrm, p3, nx + rw * ntx + (ry * ntz - rz * nty), ny + rw * nty + (rz * ntx - rx * ntz), nz + rw * ntz + (rx * nty - ry * ntx));
  }
  return { positions: outPos, normals: outNrm };
}

interface PackedStaticMeshBuffers {
  readonly baseNormalsRef: Float32Array | undefined;
  readonly skinJointsRef: Uint16Array | Uint32Array;
  readonly skinWeightsRef: Float32Array;
  readonly morphDeltasRef: Float32Array;
  readonly targetCount: number;
  readonly baseVertsF32: Float32Array;
  readonly influenceBuf: ArrayBuffer;
  readonly morphVec4: Float32Array;
}

const staticPackedMeshCache = new WeakMap<Float32Array, PackedStaticMeshBuffers>();

function getOrPackStaticMeshBuffers(
  basePositions: Float32Array,
  baseNormalsInput: Float32Array | undefined,
  normals: Float32Array,
  skinJoints: Uint16Array | Uint32Array,
  skinWeights: Float32Array,
  morphTargetDeltas: Float32Array,
  vertexCount: number,
  targetCount: number,
  rawMorphCount: number,
): PackedStaticMeshBuffers {
  const cached = staticPackedMeshCache.get(basePositions);
  if (
    cached
    && cached.baseNormalsRef === baseNormalsInput
    && cached.skinJointsRef === skinJoints
    && cached.skinWeightsRef === skinWeights
    && cached.morphDeltasRef === morphTargetDeltas
    && cached.targetCount === targetCount
  ) {
    return cached;
  }
  const baseVertsF32 = new Float32Array(Math.max(1, vertexCount) * 8);
  for (let v = 0; v < vertexCount; v += 1) {
    baseVertsF32[v * 8] = basePositions[v * 3]!; baseVertsF32[v * 8 + 1] = basePositions[v * 3 + 1]!; baseVertsF32[v * 8 + 2] = basePositions[v * 3 + 2]!;
    baseVertsF32[v * 8 + 4] = normals[v * 3]!; baseVertsF32[v * 8 + 5] = normals[v * 3 + 1]!; baseVertsF32[v * 8 + 6] = normals[v * 3 + 2]!;
  }
  const influenceBuf = new ArrayBuffer(Math.max(1, vertexCount) * VRM_SKIN_MORPH_INFLUENCE_STRIDE_BYTES);
  const infV = new DataView(influenceBuf);
  for (let v = 0; v < vertexCount; v += 1) {
    const off = v * VRM_SKIN_MORPH_INFLUENCE_STRIDE_BYTES;
    for (let k = 0; k < 4; k += 1) {
      infV.setUint32(off + k * 4, skinJoints[v * 4 + k] ?? 0, true);
      infV.setFloat32(off + 16 + k * 4, skinWeights[v * 4 + k] ?? 0, true);
    }
  }
  const morphVec4 = new Float32Array(Math.max(1, targetCount * Math.max(1, vertexCount)) * 4);
  for (let t = 0; t < rawMorphCount; t += 1) {
    const srcBase = t * vertexCount * 3, dstBase = t * vertexCount * 4;
    for (let v = 0; v < vertexCount; v += 1) {
      morphVec4[dstBase + v * 4] = morphTargetDeltas[srcBase + v * 3] ?? 0;
      morphVec4[dstBase + v * 4 + 1] = morphTargetDeltas[srcBase + v * 3 + 1] ?? 0;
      morphVec4[dstBase + v * 4 + 2] = morphTargetDeltas[srcBase + v * 3 + 2] ?? 0;
    }
  }
  const packed: PackedStaticMeshBuffers = {
    baseNormalsRef: baseNormalsInput,
    skinJointsRef: skinJoints,
    skinWeightsRef: skinWeights,
    morphDeltasRef: morphTargetDeltas,
    targetCount,
    baseVertsF32,
    influenceBuf,
    morphVec4,
  };
  staticPackedMeshCache.set(basePositions, packed);
  return packed;
}

function makeFailure(
  backend: VrmSkinMorphBackend,
  status: "unavailable" | "failed",
  failureReasonKo: string,
  skinMode: VrmSkinningMode,
  vertexCount: number,
  totalMorphTargets: number,
): VrmSkinMorphComputeResult {
  return {
    backend, wasmAddressBits: null, status, failureReasonKo, skinMode,
    vertexCount, totalMorphTargets, activeMorphTargets: 0, workgroupCountX: 0,
    positions: null, normals: null, gpuOutputBuffer: null, warmPipelineHit: false, pooledBuffersReused: 0,
  };
}

interface SparseMorphArenaEntry {
  readonly morphDeltasRef: Float32Array;
  readonly coordCount: number;
  readonly targetCount: number;
  readonly baseSlot: Scene3dArenaSlot<Float32Array>;
  readonly deltaSlot: Scene3dArenaSlot<Float32Array>;
  readonly weightSlot: Scene3dArenaSlot<Float32Array>;
  readonly outSlot: Scene3dArenaSlot<Float32Array>;
}

const SPARSE_MORPH_ARENA_CACHE_MAX_ENTRIES = 8;
const sparseMorphArenaByKernel = new WeakMap<Scene3dWasmKernel, Scene3dPersistentArena>();
const sparseMorphSlotsByKernel = new WeakMap<Scene3dWasmKernel, Map<Float32Array, SparseMorphArenaEntry>>();
let nextSparseMorphSlotId = 1;

function releaseSparseMorphEntry(entry: SparseMorphArenaEntry): void {
  entry.baseSlot.release();
  entry.deltaSlot.release();
  entry.weightSlot.release();
  entry.outSlot.release();
}

/**
 * 캐시된 입력 TypedArray(`basePositions`·`morphTargetDeltas`)는 불변(immutable)으로 간주해
 * 커널당 최대 8개 메시까지 LRU 상주 아레나 슬롯을 유지하고, 퇴거 시 4개 슬롯을 즉시 해제한다.
 */
function runSparseMorphViaResidentArena(
  kernel: Scene3dWasmKernel,
  basePositions: Float32Array,
  targetDeltas: Float32Array,
  weights: Float32Array,
  weightEps: number,
): { readonly positions: Float32Array; readonly activeTargets: number } | null {
  if (basePositions.length === 0 || weights.length === 0) return null;
  let arena = sparseMorphArenaByKernel.get(kernel);
  if (!arena || arena.getStats().disposed) {
    arena = createScene3dPersistentArena(kernel) ?? undefined;
    if (!arena) return null;
    const ownedArena = arena;
    sparseMorphArenaByKernel.set(kernel, ownedArena);
    kernel.getRawAccess().onDispose(() => {
      sparseMorphArenaByKernel.delete(kernel);
      sparseMorphSlotsByKernel.delete(kernel);
      ownedArena.dispose();
    });
  }
  let perBase = sparseMorphSlotsByKernel.get(kernel);
  if (!perBase) {
    perBase = new Map<Float32Array, SparseMorphArenaEntry>();
    sparseMorphSlotsByKernel.set(kernel, perBase);
  }
  let entry = perBase.get(basePositions);
  if (
    entry
    && !entry.baseSlot.isReleased()
    && entry.morphDeltasRef === targetDeltas
    && entry.coordCount === basePositions.length
    && entry.targetCount === weights.length
  ) {
    perBase.delete(basePositions);
    perBase.set(basePositions, entry);
  } else {
    if (entry) {
      releaseSparseMorphEntry(entry);
      perBase.delete(basePositions);
    }
    while (perBase.size >= SPARSE_MORPH_ARENA_CACHE_MAX_ENTRIES) {
      const oldestKey = perBase.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = perBase.get(oldestKey);
      perBase.delete(oldestKey);
      if (oldest) releaseSparseMorphEntry(oldest);
    }
    const id = nextSparseMorphSlotId++;
    const baseSlot = arena.allocF32(`vrm_mb_${id}`, basePositions.length);
    const deltaSlot = arena.allocF32(`vrm_md_${id}`, Math.max(1, targetDeltas.length));
    const weightSlot = arena.allocF32(`vrm_mw_${id}`, weights.length);
    const outSlot = arena.allocF32(`vrm_mo_${id}`, basePositions.length);
    baseSlot.getView().set(basePositions);
    if (targetDeltas.length > 0) deltaSlot.getView().set(targetDeltas);
    entry = { morphDeltasRef: targetDeltas, coordCount: basePositions.length, targetCount: weights.length, baseSlot, deltaSlot, weightSlot, outSlot };
    perBase.set(basePositions, entry);
  }
  entry.weightSlot.getView().set(weights);
  const activeTargets = arena.runSparseMorphInPlace({
    basePositions: entry.baseSlot,
    targetDeltas: entry.deltaSlot,
    weights: entry.weightSlot,
    outPositions: entry.outSlot,
    coordCount: basePositions.length,
    targetCount: weights.length,
    weightEps,
  });
  return { positions: entry.outSlot.getView().slice(), activeTargets };
}

/** CPU/WASM64 동기 실행(`wasm64-simd` 또는 `ts-reference`). */
export function evaluateVrmSkinMorphCpu(
  input: Omit<VrmSkinMorphComputeInput, "device" | "requestedBackend"> & { readonly requestedBackend?: "wasm64-simd" | "ts-reference" | "auto" },
): VrmSkinMorphComputeResult {
  const vertexCount = Math.floor(input.basePositions.length / 3);
  const skinMode = input.skinMode ?? "dqs";
  const weightEps = input.weightEps ?? 1e-5;
  const normals = input.baseNormals ?? defaultNormals(vertexCount);
  const kernel = input.kernel ?? getReadyScene3dWasmKernel();
  const backend = resolveVrmSkinMorphBackend({ requestedBackend: input.requestedBackend ?? "auto", kernel });

  if (backend === "wasm64-simd") {
    if (!kernel) {
      return makeFailure("wasm64-simd", "unavailable", "scene3d WASM 커널이 준비되지 않아 wasm64-simd 희소 모프를 실행할 수 없습니다(자동 폴백 금지).", skinMode, vertexCount, input.morphWeights.length);
    }
    const morph = runSparseMorphViaResidentArena(kernel, input.basePositions, input.morphTargetDeltas, input.morphWeights, weightEps)
      ?? kernel.accumulateSparseMorphTargets(input.basePositions, input.morphTargetDeltas, input.morphWeights, weightEps);
    const skinned = applySkinningCpu(morph.positions, normals, input.skinJoints, input.skinWeights, skinMode, input.boneMatrices, input.boneDualQuats);
    return {
      backend: "wasm64-simd", wasmAddressBits: kernel.addressBits, status: "ok", failureReasonKo: null,
      skinMode, vertexCount, totalMorphTargets: input.morphWeights.length, activeMorphTargets: morph.activeTargets,
      workgroupCountX: 0, positions: skinned.positions, normals: skinned.normals, gpuOutputBuffer: null,
      warmPipelineHit: false, pooledBuffersReused: 0,
    };
  }

  const morph = accumulateSparseMorphTsReference(input.basePositions, input.morphTargetDeltas, input.morphWeights, weightEps);
  const skinned = applySkinningCpu(morph.positions, normals, input.skinJoints, input.skinWeights, skinMode, input.boneMatrices, input.boneDualQuats);
  return {
    backend: "ts-reference", wasmAddressBits: null, status: "ok", failureReasonKo: null,
    skinMode, vertexCount, totalMorphTargets: input.morphWeights.length, activeMorphTargets: morph.activeTargets,
    workgroupCountX: 0, positions: skinned.positions, normals: skinned.normals, gpuOutputBuffer: null,
    warmPipelineHit: false, pooledBuffersReused: 0,
  };
}

/** WebGPU Compute(`cs_vrm_sparse_morph_and_skin`) · WASM64 SIMD128 · TS 레퍼런스 통합 실행기. */
export async function dispatchVrmSkinMorphCompute(input: VrmSkinMorphComputeInput): Promise<VrmSkinMorphComputeResult> {
  const vertexCount = Math.floor(input.basePositions.length / 3);
  const skinMode = input.skinMode ?? "dqs";
  const weightEps = input.weightEps ?? 1e-5;
  const kernel = input.kernel ?? getReadyScene3dWasmKernel();
  const backend = resolveVrmSkinMorphBackend({ requestedBackend: input.requestedBackend ?? "auto", device: input.device, kernel });
  if (backend !== "webgpu-compute") {
    return evaluateVrmSkinMorphCpu({ ...input, requestedBackend: backend, kernel });
  }

  const device = input.device;
  if (!hasComputeCap(device)) {
    return makeFailure("webgpu-compute", "unavailable", "WebGPU 컴퓨트 디바이스가 없어 VRM 스키닝·모프 Compute 패스를 실행할 수 없습니다(자동 폴백 금지).", skinMode, vertexCount, input.morphWeights.length);
  }

  const workgroupCountX = vertexCount === 0 ? 0 : Math.ceil(vertexCount / VRM_SKIN_MORPH_WORKGROUP_SIZE);
  const activeMorphs: Array<{ readonly index: number; readonly weight: number }> = [];
  for (let t = 0; t < input.morphWeights.length; t += 1) {
    const w = input.morphWeights[t]!;
    if (Number.isFinite(w) && Math.abs(w) > weightEps) activeMorphs.push({ index: t, weight: w });
  }
  const normals = input.baseNormals ?? defaultNormals(vertexCount);
  const targetCount = Math.max(1, input.morphWeights.length);
  const boneCount = skinMode === "dqs" ? Math.floor((input.boneDualQuats?.length ?? 0) / 8) : Math.floor((input.boneMatrices?.length ?? 0) / 16);

  const uniformBuf = new ArrayBuffer(VRM_SKIN_MORPH_UNIFORM_BYTES);
  new Uint32Array(uniformBuf).set([vertexCount >>> 0, activeMorphs.length >>> 0, boneCount >>> 0, skinMode === "dqs" ? VRM_SKIN_MODE.Dqs : VRM_SKIN_MODE.Lbs], 0);
  new Float32Array(uniformBuf)[4] = weightEps;

  const { baseVertsF32, influenceBuf, morphVec4 } = getOrPackStaticMeshBuffers(
    input.basePositions, input.baseNormals, normals, input.skinJoints, input.skinWeights,
    input.morphTargetDeltas, vertexCount, targetCount, input.morphWeights.length,
  );

  const activeBuf = new ArrayBuffer(Math.max(1, activeMorphs.length) * VRM_SKIN_MORPH_ACTIVE_ENTRY_BYTES);
  const actV = new DataView(activeBuf);
  for (let i = 0; i < activeMorphs.length; i += 1) {
    actV.setUint32(i * VRM_SKIN_MORPH_ACTIVE_ENTRY_BYTES, activeMorphs[i]!.index >>> 0, true);
    actV.setFloat32(i * VRM_SKIN_MORPH_ACTIVE_ENTRY_BYTES + 4, activeMorphs[i]!.weight, true);
  }

  const matData = input.boneMatrices && input.boneMatrices.length >= 16 ? input.boneMatrices : new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const dqData = input.boneDualQuats && input.boneDualQuats.length >= 8 ? input.boneDualQuats : new Float32Array([0, 0, 0, 1, 0, 0, 0, 0]);
  const label = input.label ?? "studio-vrm-skin-morph-compute";
  const usePool = input.useDevicePool !== false;
  const U = VRM_COMPUTE_BUFFER_USAGE;
  const outBytes = Math.max(VRM_SKIN_MORPH_VERTEX_STRIDE_BYTES, vertexCount * VRM_SKIN_MORPH_VERTEX_STRIDE_BYTES);
  const scope = createStudioWebGpuDispatchBufferScope(device, usePool, label);

  try {
    const pipelineRes = await resolveStudioWebGpuComputePipeline(device, usePool, "studio-vrm-sparse-morph-skin", {
      wgsl: WGSL_VRM_SPARSE_MORPH_AND_SKIN,
      entryPoint: VRM_SKIN_MORPH_ENTRY_POINT,
      label: `${label}-pipeline`,
    });
    const storageRw = usePool ? U.STORAGE | U.COPY_DST | U.COPY_SRC : U.STORAGE | U.COPY_DST;
    const uploadBuf = (data: ArrayBuffer | ArrayBufferView, usage: number, suffix: string) => {
      const buf = scope.temp(usage, data.byteLength, suffix);
      writeAlignedWebGpuBuffer(device.queue, buf, data);
      return buf;
    };

    const gpuUniform = uploadBuf(uniformBuf, U.UNIFORM | U.COPY_DST, "uniform");
    const gpuBase = uploadBuf(baseVertsF32, storageRw, "base-vertices");
    const gpuInf = uploadBuf(influenceBuf, storageRw, "influences");
    const gpuDeltas = uploadBuf(morphVec4, storageRw, "morph-deltas");
    const gpuActive = uploadBuf(activeBuf, storageRw, "active-morphs");
    const gpuMats = uploadBuf(matData, storageRw, "bone-matrices");
    const gpuDqs = uploadBuf(dqData, storageRw, "bone-dual-quats");
    const gpuOut = scope.persistentOutput(`${label}:out-vertices`, usePool ? storageRw : U.STORAGE | U.COPY_SRC, outBytes, "out-vertices");

    const bindEntries: readonly (readonly [VrmComputeGpuBufferLike, number])[] = [
      [gpuUniform, uniformBuf.byteLength], [gpuBase, baseVertsF32.byteLength], [gpuInf, influenceBuf.byteLength],
      [gpuDeltas, morphVec4.byteLength], [gpuActive, activeBuf.byteLength], [gpuMats, matData.byteLength],
      [gpuDqs, dqData.byteLength], [gpuOut, outBytes],
    ];
    const bindGroup = device.createBindGroup({
      label: `${label}-bind-group`,
      layout: pipelineRes.pipeline.getBindGroupLayout(0),
      entries: bindEntries.map(([buffer, size], binding) => ({ binding, resource: { buffer, offset: 0, size } })),
    });
    const encoder = device.createCommandEncoder({ label: `${label}-encoder` });
    const pass = encoder.beginComputePass({ label: `${label}-pass` });
    pass.setPipeline(pipelineRes.pipeline);
    pass.setBindGroup(0, bindGroup);
    if (workgroupCountX > 0) pass.dispatchWorkgroups(workgroupCountX, 1, 1);
    pass.end();
    device.queue.submit([encoder.finish({ label: `${label}-cmd` })]);

    return {
      backend: "webgpu-compute", wasmAddressBits: null, status: "ok", failureReasonKo: null,
      skinMode, vertexCount, totalMorphTargets: input.morphWeights.length, activeMorphTargets: activeMorphs.length,
      workgroupCountX, positions: null, normals: null, gpuOutputBuffer: gpuOut,
      warmPipelineHit: pipelineRes.warmPipelineHit, pooledBuffersReused: scope.getReusedCount(),
    };
  } catch (error) {
    scope.markFailed();
    const detail = error instanceof Error ? error.message : String(error);
    return makeFailure("webgpu-compute", "failed", `WebGPU VRM 스키닝·모프 디스패치 실패(자동 폴백 금지): ${detail}`, skinMode, vertexCount, input.morphWeights.length);
  } finally {
    scope.finish();
  }
}
