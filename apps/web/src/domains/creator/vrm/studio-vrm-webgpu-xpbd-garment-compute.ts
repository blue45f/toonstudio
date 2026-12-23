/**
 * VRM 의상·스커트 XPBD 포즈 베이크 WebGPU `@compute` 가속기(`@workgroup_size(64, 1, 1)`, WGSL 1.0 예약어 0건).
 * - `vrm_xpbd_predict_and_pin` + `vrm_xpbd_solve_constraints_and_capsules`(결정론 CSR Jacobi + 최대 8캡슐 비관통 + 마찰·속도 갱신).
 * - `getOrCreateStudioWebGpuComputeDevicePool` 통합(웜 호출 2+ 신규 버퍼 할당·재컴파일·누수 0건) 및 ADR-0018(`autoFallbackOccurred: false`).
 */
import {
  alignWebGpuBufferBytes, getOrCreateStudioWebGpuComputeDevicePool, getStudioWebGpuDevicePoolStats,
  isStudioWebGpuDeviceLost, readbackWebGpuBufferBytes, resolveStudioWebGpuBufferUsage, writeAlignedWebGpuBuffer,
  type StudioWebGpuDevicePoolStats, type StudioWebGpuPoolBufferLike, type StudioWebGpuPoolLimitsLike,
  type StudioWebGpuPoolPipelineLike, type StudioWebGpuPooledBufferLease,
} from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  collectWgslComputeEntryPoints, inspectWgslDelimiterBalance, scanWgslBindingDeclarations,
  stripWgslLineComments, type WgslScannedBindingDeclaration,
} from "../wasm64/runtime-bridge/wgsl-static-contract-utils";
import type { StudioVrmXpbdSkirtBodyProxies, StudioVrmXpbdSkirtTopology, StudioVrmXpbdSkirtVec3, StudioVrmXpbdSkirtWaistFrame } from "./studio-vrm-xpbd-skirt";

export const VRM_XPBD_GARMENT_WORKGROUP_SIZE = 64 as const;
export const VRM_XPBD_GARMENT_MAX_CAPSULES = 8 as const;
export const VRM_XPBD_GARMENT_ENTRY_PREDICT_AND_PIN = "vrm_xpbd_predict_and_pin" as const;
export const VRM_XPBD_GARMENT_ENTRY_SOLVE_CONSTRAINTS = "vrm_xpbd_solve_constraints_and_capsules" as const;
export const VRM_XPBD_GARMENT_ENTRY_POINTS = Object.freeze([VRM_XPBD_GARMENT_ENTRY_PREDICT_AND_PIN, VRM_XPBD_GARMENT_ENTRY_SOLVE_CONSTRAINTS] as const);
export const VRM_XPBD_GARMENT_UNIFORM_BYTES = 64 as const;
export const VRM_XPBD_GARMENT_CAPSULE_BYTES = 64 as const;
export const VRM_XPBD_GARMENT_CSR_EDGE_BYTES = 16 as const;
export const VRM_XPBD_GARMENT_MIN_STORAGE_BUFFERS = 7 as const;
export const VRM_XPBD_GARMENT_EDGE_KIND = Object.freeze({ STRUCTURAL: 0, BEND: 1 } as const);
export const VRM_XPBD_GARMENT_BUDGETS = Object.freeze({ maxParticles: 8_192, maxCapsules: 8, maxSubsteps: 64, maxIterations: 32, maxDirectedEdges: 262_144, maxCoordinateMagnitude: 50, maxSpeed: 32 } as const);

export const VRM_XPBD_GARMENT_SHADER_CACHE_KEY = "studio-vrm-xpbd-garment-compute-shader" as const;
export const VRM_XPBD_GARMENT_PIPELINE_CACHE_PREFIX = "studio-vrm-xpbd-garment" as const;
const EXPECTED_BINDINGS = Object.freeze([
  [0, "uniform", "u_sim"], [1, "read", "pos_in"], [2, "read_write", "pos_out"], [3, "read_write", "kinematics"],
  [4, "read", "pin_states"], [5, "read", "csr_offsets"], [6, "read", "csr_edges"], [7, "read", "body_capsules"],
] as const);
const WGSL_RESERVED_WORDS = new Set("NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await become cast catch class co_await co_return co_yield coherent column_major common compile compile_fragment concept const_cast consteval constexpr constinit crate debugger decltype delete demote demote_to_helper do dynamic_cast enum explicit export extends extern external filter final finally friend from fxgroup get goto groupshared highp impl implements import inline instanceof interface layout lowp macro macro_rules match mediump meta mod module move mut mutable namespace new nil noexcept noinline nointerpolation non_coherent noncoherent noperspective null nullptr of operator package packoffset partition pass patch pixelfragment precise precision premerge priv protected pub public readonly ref regardless register reinterpret_cast require resource restrict self set shared sizeof smooth snorm static static_assert static_cast std subroutine super target template this thread_local throw trait try type typedef typeid typename typeof union unless unorm unsafe unsized use using varying virtual volatile wgsl where with writeonly yield".split(" "));

export type StudioVrmXpbdGarmentVec3 = StudioVrmXpbdSkirtVec3;
export interface StudioVrmXpbdGarmentComputePassLike { setPipeline: (p: unknown) => void; setBindGroup: (i: number, bg: unknown) => void; dispatchWorkgroups: (x: number, y?: number, z?: number) => void; end: () => void; }
export interface StudioVrmXpbdGarmentCommandEncoderLike {
  beginComputePass: (descriptor?: { readonly label?: string }) => StudioVrmXpbdGarmentComputePassLike;
  copyBufferToBuffer: (src: StudioWebGpuPoolBufferLike, srcOff: number, dst: StudioWebGpuPoolBufferLike, dstOff: number, size: number) => void;
  finish: (descriptor?: { readonly label?: string }) => unknown;
}
export interface StudioVrmXpbdGarmentGpuDeviceLike {
  readonly lost?: Promise<unknown>; readonly limits?: StudioWebGpuPoolLimitsLike;
  readonly queue: { writeBuffer: (buffer: StudioWebGpuPoolBufferLike, bufferOffset: number, data: ArrayBuffer | ArrayBufferView<ArrayBuffer>) => void; submit: (commandBuffers: Iterable<unknown>) => void };
  createShaderModule: (descriptor: { readonly label?: string; readonly code: string }) => unknown;
  createComputePipeline?: (descriptor: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: unknown; readonly entryPoint: string } }) => StudioWebGpuPoolPipelineLike;
  createComputePipelineAsync?: (descriptor: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: unknown; readonly entryPoint: string } }) => Promise<StudioWebGpuPoolPipelineLike>;
  createBuffer: (descriptor: { readonly label: string; readonly size: number; readonly usage: number }) => StudioWebGpuPoolBufferLike;
  createBindGroup: (descriptor: { readonly label?: string; readonly layout: unknown; readonly entries: readonly { readonly binding: number; readonly resource: { readonly buffer: StudioWebGpuPoolBufferLike; readonly offset?: number; readonly size?: number } }[] }) => unknown;
  createCommandEncoder: (descriptor?: { readonly label?: string }) => StudioVrmXpbdGarmentCommandEncoderLike;
}
export interface StudioVrmXpbdGarmentCapsule { readonly id?: string; readonly restHead: StudioVrmXpbdGarmentVec3; readonly restTail: StudioVrmXpbdGarmentVec3; readonly currentHead: StudioVrmXpbdGarmentVec3; readonly currentTail: StudioVrmXpbdGarmentVec3; readonly radius: number; readonly clearance?: number; readonly friction?: number; }
export interface StudioVrmXpbdGarmentPinTarget { readonly particle: number; readonly restPosition?: StudioVrmXpbdGarmentVec3; readonly currentPosition: StudioVrmXpbdGarmentVec3; }
export interface StudioVrmXpbdGarmentCsrGraph { readonly particleCount: number; readonly undirectedEdgeCount: number; readonly directedEdgeCount: number; readonly maxDegree: number; readonly offsets: Uint32Array; readonly neighborIndices: Uint32Array; readonly edgeKinds: Uint32Array; readonly restLengths: Float32Array; readonly compliances: Float32Array; readonly packedEdges: ArrayBuffer; }
export interface StudioVrmXpbdGarmentSimulationInput {
  readonly restPositions: Float32Array; readonly initialPositions?: Float32Array; readonly initialVelocities?: Float32Array; readonly inverseMasses?: Float32Array; readonly particleRadii?: Float32Array;
  readonly fixedParticleIndices?: Uint32Array | readonly number[]; readonly pinTargets?: readonly StudioVrmXpbdGarmentPinTarget[];
  readonly csrGraph?: StudioVrmXpbdGarmentCsrGraph; readonly structuralPairs?: Uint32Array; readonly structuralRestLengths?: Float32Array;
  readonly bendPairs?: Uint32Array; readonly bendRestLengths?: Float32Array; readonly structuralCompliance?: number; readonly bendCompliance?: number;
  readonly capsules?: readonly StudioVrmXpbdGarmentCapsule[]; readonly gravity?: StudioVrmXpbdGarmentVec3; readonly dampingPerSecond?: number;
  readonly substeps?: number; readonly iterations?: number; readonly substepDtSeconds?: number; readonly jacobiOmega?: number; readonly globalClearance?: number; readonly maxSpeed?: number;
}
export interface StudioVrmXpbdGarmentWebGpuOptions { readonly device: StudioVrmXpbdGarmentGpuDeviceLike | null | undefined; readonly simulation: StudioVrmXpbdGarmentSimulationInput; readonly readback?: boolean; readonly useDevicePool?: boolean; readonly label?: string; }
export interface StudioVrmXpbdGarmentWgslValidation { readonly valid: boolean; readonly entryPoints: readonly string[]; readonly workgroupSize: readonly [number, number, number] | null; readonly uniformByteLength: number; readonly storageBufferCount: number; readonly reservedIdentifiers: readonly string[]; readonly bindings: readonly WgslScannedBindingDeclaration[]; readonly errors: readonly string[]; }
export interface StudioVrmXpbdGarmentPoolStats { readonly pipelineHits: number; readonly pipelineMisses: number; readonly shaderModuleHits: number; readonly shaderModuleMisses: number; readonly bufferHits: number; readonly bufferMisses: number; readonly activeBuffers: number; readonly idleBuffers: number; readonly warmPipelineHits: number; readonly pooledBuffersReused: number; readonly newBuffersAllocated: number; }
export type StudioVrmXpbdGarmentUnavailableReason = "device-missing" | "device-interface-incomplete" | "device-lost" | "invalid-input" | "budget-exceeded" | "capability-mismatch" | "shader-contract-invalid" | "dispatch-failed";
export type StudioVrmXpbdGarmentWebGpuResult =
  | { readonly status: "dispatched"; readonly backend: "webgpu-compute"; readonly entryPoints: typeof VRM_XPBD_GARMENT_ENTRY_POINTS; readonly particleCount: number; readonly capsuleCount: number; readonly directedEdgeCount: number; readonly substeps: number; readonly iterations: number; readonly workgroupCountX: number; readonly totalDispatches: number; readonly positions: Float32Array | null; readonly readbackCompleted: boolean; readonly poolStats: StudioVrmXpbdGarmentPoolStats; readonly autoFallbackOccurred: false }
  | { readonly status: "unavailable"; readonly backend: "webgpu-compute"; readonly reason: StudioVrmXpbdGarmentUnavailableReason; readonly messageKo: string; readonly entryPoints: typeof VRM_XPBD_GARMENT_ENTRY_POINTS; readonly poolStats: StudioWebGpuDevicePoolStats | null; readonly autoFallbackOccurred: false };
export interface StudioVrmXpbdGarmentCpuReferenceResult { readonly positions: Float32Array; readonly velocities: Float32Array; readonly maxCapsulePenetration: number; readonly nonFiniteCount: number; }

/** VRM 의상·스커트 XPBD 포즈 베이크 2패스 WGSL 1.0 셰이더(`@workgroup_size(64, 1, 1)`). */
export const WGSL_VRM_XPBD_GARMENT_COMPUTE: string = /* wgsl */ `
struct XpbdGarmentUniforms { counts: vec4<u32>, step_params: vec4<f32>, alpha_params: vec4<f32>, gravity_pad: vec4<f32>, };
struct XpbdKinematics { prev_pos: vec4<f32>, vel: vec4<f32>, };
struct XpbdPinState { rest_pos_inv_mass: vec4<f32>, goal_pos_radius: vec4<f32>, };
struct XpbdCsrEdge { neighbor: u32, edge_kind: u32, rest_len: f32, compliance: f32, };
struct XpbdBodyCapsule { rest_head_radius: vec4<f32>, rest_tail_friction: vec4<f32>, curr_head_clearance: vec4<f32>, curr_tail_pad: vec4<f32>, };

@group(0) @binding(0) var<uniform> u_sim: XpbdGarmentUniforms;
@group(0) @binding(1) var<storage, read> pos_in: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> pos_out: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> kinematics: array<XpbdKinematics>;
@group(0) @binding(4) var<storage, read> pin_states: array<XpbdPinState>;
@group(0) @binding(5) var<storage, read> csr_offsets: array<u32>;
@group(0) @binding(6) var<storage, read> csr_edges: array<XpbdCsrEdge>;
@group(0) @binding(7) var<storage, read> body_capsules: array<XpbdBodyCapsule>;

fn clamp_vec3_bound(v: vec3<f32>, bound: f32) -> vec3<f32> { return clamp(v, vec3<f32>(-bound), vec3<f32>(bound)); }
fn clamp_speed(v: vec3<f32>, max_spd: f32) -> vec3<f32> { let spd = length(v); return select(v, v * (max_spd / max(spd, 1e-6)), spd > max_spd && spd > 1e-6); }
fn stable_fallback_normal(vid: u32, cap_idx: u32) -> vec3<f32> {
  let seed = ((vid + 1u) * 73856093u) ^ ((cap_idx + 1u) * 19349663u); let axis = seed % 3u; let sgn = select(-1.0, 1.0, (seed & 4u) == 0u);
  if (axis == 0u) { return vec3<f32>(sgn, 0.0, 0.0); }
  if (axis == 1u) { return vec3<f32>(0.0, sgn, 0.0); }
  return vec3<f32>(0.0, 0.0, sgn);
}

@compute @workgroup_size(64, 1, 1)
fn vrm_xpbd_predict_and_pin(@builtin(global_invocation_id) gid: vec3<u32>) {
  let vid = gid.x;
  if (vid >= u_sim.counts.x || vid >= arrayLength(&pos_in) || vid >= arrayLength(&pos_out) || vid >= arrayLength(&kinematics) || vid >= arrayLength(&pin_states)) { return; }
  let curr = pos_in[vid]; let pin = pin_states[vid]; let inv_mass = pin.rest_pos_inv_mass.w;
  var kin = kinematics[vid]; kin.prev_pos = vec4<f32>(curr.xyz, inv_mass);
  if (inv_mass <= 0.0) {
    kin.vel = vec4<f32>(0.0); kinematics[vid] = kin;
    pos_out[vid] = vec4<f32>(clamp_vec3_bound(mix(pin.rest_pos_inv_mass.xyz, pin.goal_pos_radius.xyz, u_sim.alpha_params.y), u_sim.alpha_params.w), 0.0); return;
  }
  let dt = max(u_sim.step_params.x, 1e-5); let damp = exp(-max(u_sim.step_params.z, 0.0) * dt);
  let next_vel = clamp_speed((kin.vel.xyz + u_sim.gravity_pad.xyz * dt) * damp, max(u_sim.alpha_params.z, 0.1));
  kin.vel = vec4<f32>(next_vel, 0.0); kinematics[vid] = kin;
  pos_out[vid] = vec4<f32>(clamp_vec3_bound(curr.xyz + next_vel * dt, u_sim.alpha_params.w), inv_mass);
}

@compute @workgroup_size(64, 1, 1)
fn vrm_xpbd_solve_constraints_and_capsules(@builtin(global_invocation_id) gid: vec3<u32>) {
  let vid = gid.x; let particle_count = u_sim.counts.x;
  if (vid >= particle_count || vid >= arrayLength(&pos_in) || vid >= arrayLength(&pos_out) || vid >= arrayLength(&pin_states)) { return; }
  let curr = pos_in[vid]; let pin = pin_states[vid]; let inv_mass = pin.rest_pos_inv_mass.w;
  let prev_alpha = u_sim.alpha_params.x; let curr_alpha = u_sim.alpha_params.y; let max_coord = u_sim.alpha_params.w;
  if (inv_mass <= 0.0) {
    pos_out[vid] = vec4<f32>(clamp_vec3_bound(mix(pin.rest_pos_inv_mass.xyz, pin.goal_pos_radius.xyz, curr_alpha), max_coord), 0.0);
    if (u_sim.counts.z != 0u && vid < arrayLength(&kinematics)) { var kp = kinematics[vid]; kp.vel = vec4<f32>(0.0); kinematics[vid] = kp; }
    return;
  }
  var pos = curr.xyz; let inv_dt_sq = u_sim.step_params.y;
  if (vid + 1u < arrayLength(&csr_offsets)) {
    let edge_end = min(csr_offsets[vid + 1u], min(u_sim.counts.w, arrayLength(&csr_edges)));
    var corr_sum = vec3<f32>(0.0); var corr_count = 0.0;
    for (var e: u32 = csr_offsets[vid]; e < edge_end; e = e + 1u) {
      let edge = csr_edges[e]; if (edge.neighbor >= particle_count || edge.neighbor >= arrayLength(&pos_in)) { continue; }
      let nb = pos_in[edge.neighbor]; let w_sum = inv_mass + nb.w; if (w_sum <= 0.0) { continue; }
      let diff = pos - nb.xyz; let dist = length(diff); if (dist <= 1e-6) { continue; }
      corr_sum = corr_sum + (diff / dist) * ((-(dist - edge.rest_len) * inv_mass) / (w_sum + max(edge.compliance, 0.0) * inv_dt_sq));
      corr_count = corr_count + 1.0;
    }
    if (corr_count > 0.0) { pos = pos + corr_sum * (u_sim.step_params.w / corr_count); }
  }
  let cap_count = min(u_sim.counts.y, min(8u, arrayLength(&body_capsules)));
  let extra_clear = max(pin.goal_pos_radius.w, 0.0) + max(u_sim.gravity_pad.w, 0.0);
  var had_contact = false; var contact_friction = 0.0; var contact_normal = vec3<f32>(0.0, 1.0, 0.0); var collider_disp = vec3<f32>(0.0);
  let cap_loops: u32 = select(1u, 3u, u_sim.counts.z != 0u && cap_count > 1u);
  for (var lp: u32 = 0u; lp < cap_loops; lp = lp + 1u) {
    for (var c: u32 = 0u; c < cap_count; c = c + 1u) {
      let cap = body_capsules[c];
      let head = mix(cap.rest_head_radius.xyz, cap.curr_head_clearance.xyz, curr_alpha);
      let tail = mix(cap.rest_tail_friction.xyz, cap.curr_tail_pad.xyz, curr_alpha);
      let seg = tail - head; let seg_len_sq = dot(seg, seg);
      let seg_t = select(0.0, clamp(dot(pos - head, seg) / max(seg_len_sq, 1e-8), 0.0, 1.0), seg_len_sq > 1e-8);
      let closest = head + seg * seg_t; let delta = pos - closest; let dist = length(delta);
      let min_dist = max(cap.rest_head_radius.w, 0.0) + max(cap.curr_head_clearance.w, 0.0) + extra_clear;
      if (dist < min_dist) {
        let n = select(stable_fallback_normal(vid, c), delta / max(dist, 1e-6), dist > 1e-6);
        pos = closest + n * min_dist;
        let p_head = mix(cap.rest_head_radius.xyz, cap.curr_head_clearance.xyz, prev_alpha);
        let p_tail = mix(cap.rest_tail_friction.xyz, cap.curr_tail_pad.xyz, prev_alpha);
        had_contact = true; contact_friction = max(contact_friction, clamp(cap.rest_tail_friction.w, 0.0, 1.0));
        contact_normal = n; collider_disp = closest - (p_head + (p_tail - p_head) * seg_t);
      }
    }
  }
  pos = clamp_vec3_bound(pos, max_coord); pos_out[vid] = vec4<f32>(pos, inv_mass);
  if (u_sim.counts.z != 0u && vid < arrayLength(&kinematics)) {
    let dt = max(u_sim.step_params.x, 1e-5); var kin = kinematics[vid]; var next_vel = (pos - kin.prev_pos.xyz) / dt;
    if (had_contact) {
      let col_vel = collider_disp / dt; let rel_vel = next_vel - col_vel;
      let vn = dot(rel_vel, contact_normal);
      next_vel = col_vel + contact_normal * max(vn, 0.0) + (rel_vel - contact_normal * vn) * clamp(1.0 - contact_friction, 0.0, 1.0);
    }
    kin.vel = vec4<f32>(clamp_speed(next_vel, max(u_sim.alpha_params.z, 0.1)), 0.0); kinematics[vid] = kin;
  }
}
`;

const f32 = (v: number): number => Math.fround(v);
const clampNum = (v: number, lo: number, hi: number): number => (!Number.isFinite(v) ? lo : v < lo ? lo : v > hi ? hi : v);
const lerpNum = (a: number, b: number, t: number): number => a + (b - a) * t;
const isFiniteVec3 = (v: unknown, lim: number): v is StudioVrmXpbdGarmentVec3 =>
  Array.isArray(v) && v.length === 3 && v.every((c) => typeof c === "number" && Number.isFinite(c) && Math.abs(c) <= lim);

function findReservedWgslIdentifiers(stripped: string): readonly string[] {
  const hits = new Set<string>();
  const re = /\b(?:let|var(?:\s*<[^>]+>)?|const|fn|struct)\s+([A-Za-z_][A-Za-z0-9_]*)\b|(?:^|[{,;(\n])\s*(?:@[A-Za-z_][A-Za-z0-9_]*(?:\([^)]*\))?\s*)*([A-Za-z_][A-Za-z0-9_]*)\s*:/gmu;
  for (let m = re.exec(stripped); m !== null; m = re.exec(stripped)) { const id = m[1] ?? m[2] ?? ""; if (WGSL_RESERVED_WORDS.has(id)) hits.add(id); }
  return Object.freeze([...hits].sort());
}

/** `WGSL_VRM_XPBD_GARMENT_COMPUTE`의 예약어·엔트리포인트·워크그룹(64,1,1)·8바인딩 정적 계약을 검증한다. */
export function validateStudioVrmXpbdGarmentWgsl(source: string = WGSL_VRM_XPBD_GARMENT_COMPUTE): StudioVrmXpbdGarmentWgslValidation {
  const errors: string[] = []; const stripped = stripWgslLineComments(source);
  const balance = inspectWgslDelimiterBalance(stripped);
  if (!balance.balanced) errors.push(`WGSL 괄호 불균형: unexpectedCloser=${String(balance.unexpectedCloser)}, unclosed=${balance.unclosedCount}`);
  const reservedIdentifiers = findReservedWgslIdentifiers(stripped);
  if (reservedIdentifiers.length > 0) errors.push(`WGSL 1.0 예약어 충돌: ${reservedIdentifiers.join(", ")}`);
  const entryPoints = collectWgslComputeEntryPoints(stripped, { requireWorkgroup3D: true });
  for (const ep of VRM_XPBD_GARMENT_ENTRY_POINTS) if (!entryPoints.includes(ep)) errors.push(`필수 @compute 엔트리포인트 누락: ${ep}`);
  const wgMatches = [...stripped.matchAll(/@workgroup_size\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gu)];
  const workgroupSize: readonly [number, number, number] | null = wgMatches[0] ? [Number(wgMatches[0][1]), Number(wgMatches[0][2]), Number(wgMatches[0][3])] : null;
  if (wgMatches.length !== 2 || !wgMatches.every((m) => Number(m[1]) === 64 && Number(m[2]) === 1 && Number(m[3]) === 1)) errors.push("모든 엔트리포인트는 @workgroup_size(64, 1, 1)이어야 합니다.");
  const bindings = scanWgslBindingDeclarations(stripped, { requireBufferVarSpace: true });
  for (const decl of bindings) if (decl.duplicate) errors.push(`중복 바인딩: @group(${decl.group}) @binding(${decl.binding})`);
  for (const [binding, accessMode, name] of EXPECTED_BINDINGS) {
    const matched = bindings.find((d) => d.group === 0 && d.binding === binding);
    if (!matched || matched.accessMode !== accessMode || matched.name !== name) errors.push(`바인딩 @binding(${binding}) ${name} 계약 불일치`);
  }
  const storageBufferCount = bindings.filter((b) => b.accessMode === "read" || b.accessMode === "read_write").length;
  if (storageBufferCount > 8) errors.push(`스토리지 버퍼 한도(8개) 초과: ${storageBufferCount}`);
  return Object.freeze({ valid: errors.length === 0, entryPoints: Object.freeze(entryPoints), workgroupSize, uniformByteLength: VRM_XPBD_GARMENT_UNIFORM_BYTES, storageBufferCount, reservedIdentifiers, bindings: Object.freeze(bindings), errors: Object.freeze(errors) });
}

/** 구조·굽힘 거리 제약 쌍을 정점별 결정론 CSR 이웃 그래프로 컴파일한다. */
export function buildStudioVrmXpbdGarmentCsrGraph(input: {
  readonly particleCount: number; readonly restPositions?: Float32Array; readonly structuralPairs?: Uint32Array; readonly structuralRestLengths?: Float32Array;
  readonly structuralCompliance?: number; readonly bendPairs?: Uint32Array; readonly bendRestLengths?: Float32Array; readonly bendCompliance?: number;
}): StudioVrmXpbdGarmentCsrGraph {
  const { particleCount, restPositions } = input;
  if (!Number.isInteger(particleCount) || particleCount < 1 || particleCount > VRM_XPBD_GARMENT_BUDGETS.maxParticles) throw new Error(`particleCount(${particleCount}) 범위 초과`);
  const adj: Array<Array<{ readonly neighbor: number; readonly kind: number; readonly restLen: number; readonly compliance: number }>> = Array.from({ length: particleCount }, () => []);
  let undirectedEdgeCount = 0;
  const appendPairs = (pairs: Uint32Array | undefined, restLens: Float32Array | undefined, compliance: number, kind: number): void => {
    if (!pairs || pairs.length === 0) return;
    if (pairs.length % 2 !== 0) throw new Error("제약 쌍 배열 길이는 짝수여야 합니다.");
    const count = pairs.length / 2; if (restLens && restLens.length !== count) throw new Error("restLengths 길이 불일치");
    const safeComp = Number.isFinite(compliance) && compliance >= 0 ? f32(compliance) : 0;
    for (let i = 0; i < count; i += 1) {
      const a = pairs[i * 2]!; const b = pairs[i * 2 + 1]!; if (a >= particleCount || b >= particleCount || a === b) throw new Error(`유효하지 않은 제약 쌍(${a},${b})`);
      const restLen = restLens ? restLens[i]! : (restPositions && restPositions.length >= particleCount * 3 ? Math.hypot(restPositions[b * 3]! - restPositions[a * 3]!, restPositions[b * 3 + 1]! - restPositions[a * 3 + 1]!, restPositions[b * 3 + 2]! - restPositions[a * 3 + 2]!) : Number.NaN);
      if (!Number.isFinite(restLen) || restLen <= 1e-6) throw new Error(`제약(${a},${b}) restLen 오류`);
      const r32 = f32(restLen); adj[a]!.push({ neighbor: b, kind, restLen: r32, compliance: safeComp }); adj[b]!.push({ neighbor: a, kind, restLen: r32, compliance: safeComp }); undirectedEdgeCount += 1;
    }
  };
  appendPairs(input.structuralPairs, input.structuralRestLengths, input.structuralCompliance ?? 0.000_002, VRM_XPBD_GARMENT_EDGE_KIND.STRUCTURAL);
  appendPairs(input.bendPairs, input.bendRestLengths, input.bendCompliance ?? 0.000_06, VRM_XPBD_GARMENT_EDGE_KIND.BEND);
  const offsets = new Uint32Array(particleCount + 1); let totalDirected = 0; let maxDegree = 0;
  for (let v = 0; v < particleCount; v += 1) { const list = adj[v]!; list.sort((l, r) => l.kind - r.kind || l.neighbor - r.neighbor); offsets[v] = totalDirected; totalDirected += list.length; maxDegree = Math.max(maxDegree, list.length); }
  offsets[particleCount] = totalDirected;
  if (totalDirected > VRM_XPBD_GARMENT_BUDGETS.maxDirectedEdges) throw new Error(`CSR 간선 수(${totalDirected}) 상한 초과`);
  const neighborIndices = new Uint32Array(totalDirected); const edgeKinds = new Uint32Array(totalDirected); const restLengths = new Float32Array(totalDirected); const compliances = new Float32Array(totalDirected);
  const packedEdges = new ArrayBuffer(Math.max(1, totalDirected) * VRM_XPBD_GARMENT_CSR_EDGE_BYTES); const view = new DataView(packedEdges); let cur = 0;
  for (let v = 0; v < particleCount; v += 1) {
    for (const item of adj[v]!) {
      neighborIndices[cur] = item.neighbor; edgeKinds[cur] = item.kind; restLengths[cur] = item.restLen; compliances[cur] = item.compliance;
      const off = cur * VRM_XPBD_GARMENT_CSR_EDGE_BYTES;
      view.setUint32(off, item.neighbor >>> 0, true); view.setUint32(off + 4, item.kind >>> 0, true); view.setFloat32(off + 8, item.restLen, true); view.setFloat32(off + 12, item.compliance, true); cur += 1;
    }
  }
  return Object.freeze({ particleCount, undirectedEdgeCount, directedEdgeCount: totalDirected, maxDegree, offsets, neighborIndices, edgeKinds, restLengths, compliances, packedEdges });
}

/** `StudioVrmXpbdSkirtBodyProxies`에서 인체 캡슐 목록을 추출한다. */
export function extractStudioVrmXpbdSkirtCapsules(body: StudioVrmXpbdSkirtBodyProxies, clearance = 0): readonly StudioVrmXpbdGarmentCapsule[] {
  const list: StudioVrmXpbdGarmentCapsule[] = [{ id: "hips", ...body.hips, clearance }, { id: "leftThigh", ...body.leftThigh, clearance }, { id: "rightThigh", ...body.rightThigh, clearance }];
  if (body.leftCalf) list.push({ id: "leftCalf", ...body.leftCalf, clearance });
  if (body.rightCalf) list.push({ id: "rightCalf", ...body.rightCalf, clearance });
  return Object.freeze(list);
}

/** 스커트 허리 링 정점을 `restWaist → currentWaist` 보간 핀 목록으로 변환한다. */
export function buildStudioVrmXpbdWaistPinTargets(topology: StudioVrmXpbdSkirtTopology, currentWaist: StudioVrmXpbdSkirtWaistFrame): readonly StudioVrmXpbdGarmentPinTarget[] {
  const norm = (v: StudioVrmXpbdGarmentVec3): StudioVrmXpbdGarmentVec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [f32(v[0] / l), f32(v[1] / l), f32(v[2] / l)]; };
  const r = norm(currentWaist.right); const dRU = r[0] * currentWaist.up[0] + r[1] * currentWaist.up[1] + r[2] * currentWaist.up[2];
  const u = norm([currentWaist.up[0] - r[0] * dRU, currentWaist.up[1] - r[1] * dRU, currentWaist.up[2] - r[2] * dRU]);
  const f = norm([r[1] * u[2] - r[2] * u[1], r[2] * u[0] - r[0] * u[2], r[0] * u[1] - r[1] * u[0]]); const rw = topology.restWaist;
  return Object.freeze(Array.from(topology.waistParticleIndices, (particle) => {
    const o = particle * 3; const [rx, ry, rz] = [topology.restPositions[o]!, topology.restPositions[o + 1]!, topology.restPositions[o + 2]!];
    const [dx, dy, dz] = [rx - rw.center[0], ry - rw.center[1], rz - rw.center[2]];
    const lx = dx * rw.right[0] + dy * rw.right[1] + dz * rw.right[2]; const ly = dx * rw.up[0] + dy * rw.up[1] + dz * rw.up[2]; const lz = dx * rw.forward[0] + dy * rw.forward[1] + dz * rw.forward[2];
    return Object.freeze({ particle, restPosition: Object.freeze([rx, ry, rz] as const), currentPosition: Object.freeze([f32(currentWaist.center[0] + r[0] * lx + u[0] * ly + f[0] * lz), f32(currentWaist.center[1] + r[1] * lx + u[1] * ly + f[1] * lz), f32(currentWaist.center[2] + r[2] * lx + u[2] * ly + f[2] * lz)] as const) });
  }));
}

interface NormalizedGarmentProblem {
  readonly particleCount: number; readonly substeps: number; readonly iterations: number; readonly dt: number; readonly damping: number; readonly jacobiOmega: number;
  readonly gravity: StudioVrmXpbdGarmentVec3; readonly globalClearance: number; readonly maxSpeed: number; readonly csr: StudioVrmXpbdGarmentCsrGraph;
  readonly capsules: readonly StudioVrmXpbdGarmentCapsule[]; readonly posInitVec4: Float32Array; readonly kinematicsInit: Float32Array; readonly pinStatesInit: Float32Array; readonly capsulesPacked: Float32Array;
}

function normalizeSimulationInput(sim: StudioVrmXpbdGarmentSimulationInput): { readonly ok: true; readonly problem: NormalizedGarmentProblem } | { readonly ok: false; readonly reason: "invalid-input" | "budget-exceeded"; readonly messageKo: string } {
  const err = (reason: "invalid-input" | "budget-exceeded", messageKo: string) => ({ ok: false as const, reason, messageKo });
  if (!sim || !(sim.restPositions instanceof Float32Array) || sim.restPositions.length === 0 || sim.restPositions.length % 3 !== 0) return err("invalid-input", "restPositions는 비어 있지 않은 3배수 Float32Array여야 해요.");
  const particleCount = sim.restPositions.length / 3;
  if (particleCount > VRM_XPBD_GARMENT_BUDGETS.maxParticles) return err("budget-exceeded", `정점 수(${particleCount})가 예산을 초과했어요.`);
  const substeps = sim.substeps ?? 12; const iterations = sim.iterations ?? 8; const dt = sim.substepDtSeconds ?? (1 / 120);
  const damping = sim.dampingPerSecond ?? 1.4; const jacobiOmega = sim.jacobiOmega ?? 1.0; const globalClearance = sim.globalClearance ?? 0;
  const maxSpeed = sim.maxSpeed ?? 12; const gravity = sim.gravity ?? ([0, -9.81, 0] as const);
  if (!Number.isInteger(substeps) || substeps < 1 || !Number.isInteger(iterations) || iterations < 1) return err("invalid-input", "substeps와 iterations는 1 이상의 정수여야 해요.");
  if (substeps > VRM_XPBD_GARMENT_BUDGETS.maxSubsteps || iterations > VRM_XPBD_GARMENT_BUDGETS.maxIterations) return err("budget-exceeded", "substeps 또는 iterations가 허용 예산을 초과했어요.");
  if (!Number.isFinite(dt) || dt <= 0 || dt > 0.1 || !Number.isFinite(damping) || damping < 0 || !Number.isFinite(jacobiOmega) || jacobiOmega <= 0 || jacobiOmega > 1.5
    || !Number.isFinite(globalClearance) || globalClearance < 0 || !Number.isFinite(maxSpeed) || maxSpeed <= 0 || maxSpeed > VRM_XPBD_GARMENT_BUDGETS.maxSpeed || !isFiniteVec3(gravity, 100)) return err("invalid-input", "XPBD 시뮬레이션 파라미터가 유효 범위를 벗어났어요.");
  const lim = VRM_XPBD_GARMENT_BUDGETS.maxCoordinateMagnitude; const initPos = sim.initialPositions ?? sim.restPositions;
  if (!(initPos instanceof Float32Array) || initPos.length !== sim.restPositions.length
    || (sim.initialVelocities && (!(sim.initialVelocities instanceof Float32Array) || sim.initialVelocities.length !== sim.restPositions.length))
    || (sim.inverseMasses && (!(sim.inverseMasses instanceof Float32Array) || sim.inverseMasses.length !== particleCount))
    || (sim.particleRadii && (!(sim.particleRadii instanceof Float32Array) || sim.particleRadii.length !== particleCount))) return err("invalid-input", "입력 배열 형식이 정점 수와 일치하지 않아요.");
  for (let i = 0; i < sim.restPositions.length; i += 1) if (!Number.isFinite(sim.restPositions[i]!) || Math.abs(sim.restPositions[i]!) > lim || !Number.isFinite(initPos[i]!) || Math.abs(initPos[i]!) > lim) return err("invalid-input", "정점 좌표에 비유한·범위 초과 값이 있어요.");
  const capsules = sim.capsules ?? [];
  if (capsules.length > VRM_XPBD_GARMENT_MAX_CAPSULES) return err("budget-exceeded", `인체 캡슐 수(${capsules.length})가 최대 ${VRM_XPBD_GARMENT_MAX_CAPSULES}개를 초과했어요.`);
  const capsulesPacked = new Float32Array(Math.max(1, capsules.length) * 16);
  for (let c = 0; c < capsules.length; c += 1) {
    const cap = capsules[c]!;
    if (!isFiniteVec3(cap.restHead, lim) || !isFiniteVec3(cap.restTail, lim) || !isFiniteVec3(cap.currentHead, lim) || !isFiniteVec3(cap.currentTail, lim) || !Number.isFinite(cap.radius) || cap.radius <= 0 || cap.radius > 2
      || (cap.clearance !== undefined && (!Number.isFinite(cap.clearance) || cap.clearance < 0 || cap.clearance > 1)) || (cap.friction !== undefined && (!Number.isFinite(cap.friction) || cap.friction < 0 || cap.friction > 1))) return err("invalid-input", `캡슐[${c}] 입력 값이 유효하지 않아요.`);
    capsulesPacked.set([f32(cap.restHead[0]), f32(cap.restHead[1]), f32(cap.restHead[2]), f32(cap.radius), f32(cap.restTail[0]), f32(cap.restTail[1]), f32(cap.restTail[2]), f32(cap.friction ?? 0.35), f32(cap.currentHead[0]), f32(cap.currentHead[1]), f32(cap.currentHead[2]), f32(cap.clearance ?? 0), f32(cap.currentTail[0]), f32(cap.currentTail[1]), f32(cap.currentTail[2]), 0], c * 16);
  }
  let csr: StudioVrmXpbdGarmentCsrGraph;
  try {
    csr = sim.csrGraph ?? buildStudioVrmXpbdGarmentCsrGraph({ particleCount, restPositions: sim.restPositions, structuralPairs: sim.structuralPairs, structuralRestLengths: sim.structuralRestLengths, structuralCompliance: sim.structuralCompliance, bendPairs: sim.bendPairs, bendRestLengths: sim.bendRestLengths, bendCompliance: sim.bendCompliance });
    if (csr.particleCount !== particleCount || csr.offsets.length !== particleCount + 1) return err("invalid-input", "CSR 그래프 정점 수가 일치하지 않아요.");
  } catch (e) { return err("invalid-input", e instanceof Error ? e.message : String(e)); }
  const posInitVec4 = new Float32Array(particleCount * 4); const kinematicsInit = new Float32Array(particleCount * 8); const pinStatesInit = new Float32Array(particleCount * 8);
  for (let v = 0; v < particleCount; v += 1) {
    const invM = sim.inverseMasses ? sim.inverseMasses[v]! : 1; const rad = sim.particleRadii ? sim.particleRadii[v]! : 0.004;
    if (!Number.isFinite(invM) || invM < 0 || !Number.isFinite(rad) || rad < 0 || rad > 1) return err("invalid-input", `정점[${v}] 질량·반지름 오류`);
    const [rx, ry, rz] = [f32(sim.restPositions[v * 3]!), f32(sim.restPositions[v * 3 + 1]!), f32(sim.restPositions[v * 3 + 2]!)];
    const [ix, iy, iz] = [f32(initPos[v * 3]!), f32(initPos[v * 3 + 1]!), f32(initPos[v * 3 + 2]!)];
    const [vx, vy, vz] = sim.initialVelocities ? [f32(sim.initialVelocities[v * 3]!), f32(sim.initialVelocities[v * 3 + 1]!), f32(sim.initialVelocities[v * 3 + 2]!)] : [0, 0, 0];
    if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) return err("invalid-input", `정점[${v}] 초기 속도 오류`);
    posInitVec4.set([ix, iy, iz, f32(invM)], v * 4); kinematicsInit.set([ix, iy, iz, f32(invM), vx, vy, vz, 0], v * 8); pinStatesInit.set([rx, ry, rz, f32(invM), rx, ry, rz, f32(rad)], v * 8);
  }
  for (const idx of sim.fixedParticleIndices ?? []) { if (!Number.isInteger(idx) || idx < 0 || idx >= particleCount) return err("invalid-input", `고정 핀 인덱스(${idx}) 범위 초과`); posInitVec4[idx * 4 + 3] = 0; pinStatesInit[idx * 8 + 3] = 0; }
  for (const pt of sim.pinTargets ?? []) {
    const idx = pt.particle;
    if (!Number.isInteger(idx) || idx < 0 || idx >= particleCount || !isFiniteVec3(pt.currentPosition, lim) || (pt.restPosition !== undefined && !isFiniteVec3(pt.restPosition, lim))) return err("invalid-input", `보간 핀 대상(${idx}) 오류`);
    const rest = pt.restPosition ?? [pinStatesInit[idx * 8]!, pinStatesInit[idx * 8 + 1]!, pinStatesInit[idx * 8 + 2]!];
    posInitVec4[idx * 4 + 3] = 0; pinStatesInit.set([f32(rest[0]), f32(rest[1]), f32(rest[2]), 0, f32(pt.currentPosition[0]), f32(pt.currentPosition[1]), f32(pt.currentPosition[2])], idx * 8);
  }
  return { ok: true, problem: { particleCount, substeps, iterations, dt, damping, jacobiOmega, gravity, globalClearance, maxSpeed, csr, capsules, posInitVec4, kinematicsInit, pinStatesInit, capsulesPacked } };
}

function closestCapsuleSegment(px: number, py: number, pz: number, head: StudioVrmXpbdGarmentVec3, tail: StudioVrmXpbdGarmentVec3): readonly [number, number, number, number, number] {
  const [sx, sy, sz] = [tail[0] - head[0], tail[1] - head[1], tail[2] - head[2]]; const lenSq = sx * sx + sy * sy + sz * sz;
  const t = lenSq > 1e-8 ? clampNum(((px - head[0]) * sx + (py - head[1]) * sy + (pz - head[2]) * sz) / lenSq, 0, 1) : 0;
  const [cx, cy, cz] = [head[0] + sx * t, head[1] + sy * t, head[2] + sz * t];
  return [cx, cy, cz, Math.hypot(px - cx, py - cy, pz - cz), t];
}

function stableFallbackNormalCpu(vid: number, capIdx: number): readonly [number, number, number] {
  const seed = (Math.imul(vid + 1, 73_856_093) ^ Math.imul(capIdx + 1, 19_349_663)) >>> 0;
  const axis = seed % 3; const sgn = (seed & 4) === 0 ? 1 : -1;
  return axis === 0 ? [sgn, 0, 0] : axis === 1 ? [0, sgn, 0] : [0, 0, sgn];
}

/** WGSL 2패스 XPBD 알고리즘의 1:1 결정론 CPU 레퍼런스 평가기(명시 호출 전용, 자동 폴백 미사용). */
export function evaluateStudioVrmXpbdGarmentCpuReference(simulation: StudioVrmXpbdGarmentSimulationInput): StudioVrmXpbdGarmentCpuReferenceResult {
  const norm = normalizeSimulationInput(simulation); if (!norm.ok) throw new Error(norm.messageKo);
  const { particleCount, substeps, iterations, dt, damping, jacobiOmega, gravity, globalClearance, maxSpeed, csr, capsules, posInitVec4, kinematicsInit, pinStatesInit } = norm.problem;
  let posIn = posInitVec4.slice(); let posOut = new Float32Array(posInitVec4.length); const kin = kinematicsInit.slice();
  const invDtSq = 1 / (dt * dt); const damp = Math.exp(-damping * dt); const lim = VRM_XPBD_GARMENT_BUDGETS.maxCoordinateMagnitude;
  const lerp3 = (a: StudioVrmXpbdGarmentVec3, b: StudioVrmXpbdGarmentVec3, t: number): StudioVrmXpbdGarmentVec3 => [lerpNum(a[0], b[0], t), lerpNum(a[1], b[1], t), lerpNum(a[2], b[2], t)];
  const writePinned = (p4: number, k8: number, a: number): void => posOut.set([clampNum(lerpNum(pinStatesInit[k8]!, pinStatesInit[k8 + 4]!, a), -lim, lim), clampNum(lerpNum(pinStatesInit[k8 + 1]!, pinStatesInit[k8 + 5]!, a), -lim, lim), clampNum(lerpNum(pinStatesInit[k8 + 2]!, pinStatesInit[k8 + 6]!, a), -lim, lim), 0], p4);
  for (let s = 0; s < substeps; s += 1) {
    const prevA = s / substeps; const currA = (s + 1) / substeps;
    for (let v = 0; v < particleCount; v += 1) {
      const p4 = v * 4; const k8 = v * 8; const invM = pinStatesInit[k8 + 3]!; kin.set([posIn[p4]!, posIn[p4 + 1]!, posIn[p4 + 2]!, invM], k8);
      if (invM <= 0) { writePinned(p4, k8, currA); kin.set([0, 0, 0], k8 + 4); continue; }
      let [vx, vy, vz] = [(kin[k8 + 4]! + gravity[0] * dt) * damp, (kin[k8 + 5]! + gravity[1] * dt) * damp, (kin[k8 + 6]! + gravity[2] * dt) * damp];
      const spd = Math.hypot(vx, vy, vz); if (spd > maxSpeed && spd > 1e-6) { const sc = maxSpeed / spd; vx *= sc; vy *= sc; vz *= sc; }
      kin.set([f32(vx), f32(vy), f32(vz)], k8 + 4);
      posOut.set([f32(clampNum(posIn[p4]! + vx * dt, -lim, lim)), f32(clampNum(posIn[p4 + 1]! + vy * dt, -lim, lim)), f32(clampNum(posIn[p4 + 2]! + vz * dt, -lim, lim)), invM], p4);
    }
    [posIn, posOut] = [posOut, posIn];
    for (let it = 0; it < iterations; it += 1) {
      const isFinal = it === iterations - 1; const capLoops = isFinal && capsules.length > 1 ? 3 : 1;
      for (let v = 0; v < particleCount; v += 1) {
        const p4 = v * 4; const k8 = v * 8; const invM = pinStatesInit[k8 + 3]!;
        if (invM <= 0) { writePinned(p4, k8, currA); if (isFinal) kin.set([0, 0, 0], k8 + 4); continue; }
        let [px, py, pz] = [posIn[p4]!, posIn[p4 + 1]!, posIn[p4 + 2]!]; let [cx, cy, cz, cCnt] = [0, 0, 0, 0];
        for (let e = csr.offsets[v]!; e < csr.offsets[v + 1]!; e += 1) {
          const nb = csr.neighborIndices[e]! * 4; const wSum = invM + posIn[nb + 3]!; if (wSum <= 0) continue;
          const [dx, dy, dz] = [px - posIn[nb]!, py - posIn[nb + 1]!, pz - posIn[nb + 2]!]; const dist = Math.hypot(dx, dy, dz); if (dist <= 1e-6) continue;
          const sc = (-(dist - csr.restLengths[e]!) * invM) / (wSum + csr.compliances[e]! * invDtSq);
          cx += (dx / dist) * sc; cy += (dy / dist) * sc; cz += (dz / dist) * sc; cCnt += 1;
        }
        if (cCnt > 0) { const w = jacobiOmega / cCnt; px += cx * w; py += cy * w; pz += cz * w; }
        let hadContact = false; let cFric = 0; let [nx, ny, nz, cdx, cdy, cdz] = [0, 1, 0, 0, 0, 0]; const pRad = pinStatesInit[k8 + 7]!;
        for (let lp = 0; lp < capLoops; lp += 1) {
          for (let c = 0; c < capsules.length; c += 1) {
            const cap = capsules[c]!; const [clx, cly, clz, dist, segT] = closestCapsuleSegment(px, py, pz, lerp3(cap.restHead, cap.currentHead, currA), lerp3(cap.restTail, cap.currentTail, currA));
            const minD = cap.radius + (cap.clearance ?? 0) + pRad + globalClearance;
            if (dist < minD) {
              const fn = dist > 1e-6 ? ([(px - clx) / dist, (py - cly) / dist, (pz - clz) / dist] as const) : stableFallbackNormalCpu(v, c);
              px = clx + fn[0] * minD; py = cly + fn[1] * minD; pz = clz + fn[2] * minD;
              const pH = lerp3(cap.restHead, cap.currentHead, prevA); const pT = lerp3(cap.restTail, cap.currentTail, prevA);
              hadContact = true; cFric = Math.max(cFric, clampNum(cap.friction ?? 0.35, 0, 1)); [nx, ny, nz] = fn;
              cdx = clx - (pH[0] + (pT[0] - pH[0]) * segT); cdy = cly - (pH[1] + (pT[1] - pH[1]) * segT); cdz = clz - (pH[2] + (pT[2] - pH[2]) * segT);
            }
          }
        }
        px = f32(clampNum(px, -lim, lim)); py = f32(clampNum(py, -lim, lim)); pz = f32(clampNum(pz, -lim, lim)); posOut.set([px, py, pz, invM], p4);
        if (isFinal) {
          let [vx, vy, vz] = [(px - kin[k8]!) / dt, (py - kin[k8 + 1]!) / dt, (pz - kin[k8 + 2]!) / dt];
          if (hadContact) {
            const [cvx, cvy, cvz] = [cdx / dt, cdy / dt, cdz / dt]; const [rvx, rvy, rvz] = [vx - cvx, vy - cvy, vz - cvz];
            const vn = rvx * nx + rvy * ny + rvz * nz; const keep = clampNum(1 - cFric, 0, 1); const vnOut = Math.max(vn, 0);
            vx = cvx + nx * vnOut + (rvx - nx * vn) * keep; vy = cvy + ny * vnOut + (rvy - ny * vn) * keep; vz = cvz + nz * vnOut + (rvz - nz * vn) * keep;
          }
          const spd = Math.hypot(vx, vy, vz); if (spd > maxSpeed && spd > 1e-6) { const sc = maxSpeed / spd; vx *= sc; vy *= sc; vz *= sc; }
          kin.set([f32(vx), f32(vy), f32(vz)], k8 + 4);
        }
      }
      [posIn, posOut] = [posOut, posIn];
    }
  }
  const positions = new Float32Array(particleCount * 3); const velocities = new Float32Array(particleCount * 3); let nonFiniteCount = 0; let maxCapsulePenetration = 0;
  for (let v = 0; v < particleCount; v += 1) {
    const [px, py, pz] = [posIn[v * 4]!, posIn[v * 4 + 1]!, posIn[v * 4 + 2]!];
    positions.set([px, py, pz], v * 3); velocities.set([kin[v * 8 + 4]!, kin[v * 8 + 5]!, kin[v * 8 + 6]!], v * 3);
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) nonFiniteCount += 1;
    if (pinStatesInit[v * 8 + 3]! > 0) for (const cap of capsules) maxCapsulePenetration = Math.max(maxCapsulePenetration, cap.radius + (cap.clearance ?? 0) + pinStatesInit[v * 8 + 7]! + globalClearance - closestCapsuleSegment(px, py, pz, cap.currentHead, cap.currentTail)[3]);
  }
  return Object.freeze({ positions, velocities, maxCapsulePenetration: f32(Math.max(0, maxCapsulePenetration)), nonFiniteCount });
}

function packSubstepUniformTable(problem: NormalizedGarmentProblem): ArrayBuffer {
  const table = new ArrayBuffer(problem.substeps * 2 * VRM_XPBD_GARMENT_UNIFORM_BYTES); const invDtSq = 1 / (problem.dt * problem.dt);
  for (let s = 0; s < problem.substeps; s += 1) for (let f = 0; f <= 1; f += 1) {
    const base = (s * 2 + f) * VRM_XPBD_GARMENT_UNIFORM_BYTES;
    new Uint32Array(table, base, 4).set([problem.particleCount >>> 0, problem.capsules.length >>> 0, f >>> 0, problem.csr.directedEdgeCount >>> 0]);
    new Float32Array(table, base + 16, 12).set([problem.dt, invDtSq, problem.damping, problem.jacobiOmega, s / problem.substeps, (s + 1) / problem.substeps, problem.maxSpeed, VRM_XPBD_GARMENT_BUDGETS.maxCoordinateMagnitude, problem.gravity[0], problem.gravity[1], problem.gravity[2], problem.globalClearance]);
  }
  return table;
}

const unavailable = (reason: StudioVrmXpbdGarmentUnavailableReason, messageKo: string, device?: StudioVrmXpbdGarmentGpuDeviceLike | null): StudioVrmXpbdGarmentWebGpuResult =>
  Object.freeze({ status: "unavailable" as const, backend: "webgpu-compute" as const, reason, messageKo, entryPoints: VRM_XPBD_GARMENT_ENTRY_POINTS, poolStats: device ? getStudioWebGpuDevicePoolStats(device) : null, autoFallbackOccurred: false as const });

/** VRM 의상·스커트 XPBD 포즈 베이크를 영속 WebGPU 디바이스 풀에서 명시 디스패치한다(ADR-0018: 자동 폴백 금지). */
export async function dispatchStudioVrmXpbdGarmentWebGpu(options: StudioVrmXpbdGarmentWebGpuOptions): Promise<StudioVrmXpbdGarmentWebGpuResult> {
  const { device, simulation } = options;
  if (!device) return unavailable("device-missing", "WebGPU 장치가 준비되지 않아 VRM XPBD 의상 컴퓨트를 실행할 수 없어요.");
  if (isStudioWebGpuDeviceLost(device)) return unavailable("device-lost", "손실된 WebGPU 장치에서는 VRM XPBD 의상 컴퓨트를 실행할 수 없어요.", device);
  if (typeof device.createShaderModule !== "function" || (typeof device.createComputePipeline !== "function" && typeof device.createComputePipelineAsync !== "function")
    || typeof device.createBuffer !== "function" || typeof device.createBindGroup !== "function" || typeof device.createCommandEncoder !== "function"
    || !device.queue || typeof device.queue.writeBuffer !== "function" || typeof device.queue.submit !== "function") return unavailable("device-interface-incomplete", "전달된 WebGPU 장치에 필수 컴퓨트 API가 누락되어 있어요.", device);
  const norm = normalizeSimulationInput(simulation); if (!norm.ok) return unavailable(norm.reason, norm.messageKo, device);
  const problem = norm.problem; const workgroupCountX = Math.ceil(problem.particleCount / VRM_XPBD_GARMENT_WORKGROUP_SIZE);
  const [posBytes, kinBytes, pinBytes, offsetBytes, edgeBytes, capBytes] = [problem.posInitVec4.byteLength, problem.kinematicsInit.byteLength, problem.pinStatesInit.byteLength, problem.csr.offsets.byteLength, problem.csr.packedEdges.byteLength, problem.capsulesPacked.byteLength];
  const maxReq = Math.max(posBytes, kinBytes, pinBytes, offsetBytes, edgeBytes, capBytes); const lim = device.limits;
  if (lim && ((lim.maxStorageBuffersPerShaderStage ?? 8) < VRM_XPBD_GARMENT_MIN_STORAGE_BUFFERS || (lim.maxStorageBufferBindingSize ?? maxReq) < maxReq
    || (lim.maxBufferSize ?? maxReq) < maxReq || (lim.maxComputeWorkgroupSizeX ?? 64) < 64 || (lim.maxComputeInvocationsPerWorkgroup ?? 64) < 64
    || (lim.maxComputeWorkgroupsPerDimension ?? workgroupCountX) < workgroupCountX)) return unavailable("capability-mismatch", "WebGPU 장치 한도가 VRM XPBD 의상 컴퓨트(스토리지 7·워크그룹 64)를 충족하지 못해요.", device);
  const wgslCheck = validateStudioVrmXpbdGarmentWgsl(WGSL_VRM_XPBD_GARMENT_COMPUTE);
  if (!wgslCheck.valid) return unavailable("shader-contract-invalid", `VRM XPBD WGSL 계약 오류: ${wgslCheck.errors.join("; ")}`, device);

  const usePool = options.useDevicePool !== false; const wantReadback = options.readback === true; const label = options.label ?? "toonstudio-vrm-xpbd-garment";
  const usage = resolveStudioWebGpuBufferUsage(); const pool = usePool ? getOrCreateStudioWebGpuComputeDevicePool(device) : null; const statsBefore = pool ? pool.getStats() : null;
  const leases: StudioWebGpuPooledBufferLease<StudioWebGpuPoolBufferLike>[] = []; const rawBuffers: StudioWebGpuPoolBufferLike[] = []; let reusedCount = 0; let failed = false;
  const alloc = (bufUsage: number, bytes: number, suffix: string): StudioWebGpuPoolBufferLike => {
    if (pool) { const lease = pool.acquireBuffer(device, bufUsage, bytes, `${label}:${suffix}`); leases.push(lease); if (lease.reused) reusedCount += 1; return lease.buffer; }
    const buf = device.createBuffer({ label: `${label}:${suffix}`, size: alignWebGpuBufferBytes(bytes), usage: bufUsage }); rawBuffers.push(buf); return buf;
  };
  const releaseAll = (): void => { if (pool) { for (const lease of leases) lease.release(failed); leases.length = 0; } else { for (const buf of rawBuffers) { try { buf.destroy(); } catch { /* noop */ } } rawBuffers.length = 0; } };
  try {
    const acquireEp = async (ep: (typeof VRM_XPBD_GARMENT_ENTRY_POINTS)[number]) => {
      if (pool) { const res = await pool.acquirePipeline(device, `${VRM_XPBD_GARMENT_PIPELINE_CACHE_PREFIX}::${ep}`, { wgsl: WGSL_VRM_XPBD_GARMENT_COMPUTE, entryPoint: ep, label: `${label}:${ep}`, shaderKey: VRM_XPBD_GARMENT_SHADER_CACHE_KEY }); return { pipeline: res.pipeline, warm: res.warmPipelineHit }; }
      const mod = device.createShaderModule({ label: `${label}:${ep}:shader`, code: WGSL_VRM_XPBD_GARMENT_COMPUTE });
      const desc = { label: `${label}:${ep}`, layout: "auto" as const, compute: { module: mod, entryPoint: ep } };
      return { pipeline: device.createComputePipelineAsync ? await device.createComputePipelineAsync(desc) : device.createComputePipeline!(desc), warm: false };
    };
    const [pPredict, pSolve] = await Promise.all([acquireEp(VRM_XPBD_GARMENT_ENTRY_PREDICT_AND_PIN), acquireEp(VRM_XPBD_GARMENT_ENTRY_SOLVE_CONSTRAINTS)]);
    const st = usage.STORAGE | usage.COPY_DST | usage.COPY_SRC; const uniformTable = packSubstepUniformTable(problem);
    const uniformBuf = alloc(usage.UNIFORM | usage.COPY_DST, VRM_XPBD_GARMENT_UNIFORM_BYTES, "uniform"); const uniformTableBuf = alloc(st, uniformTable.byteLength, "uniform-table");
    const posBufA = alloc(st, posBytes, "pos-a"); const posBufB = alloc(st, posBytes, "pos-b"); const kinBuf = alloc(st, kinBytes, "kinematics");
    const pinBuf = alloc(st, pinBytes, "pin-states"); const offBuf = alloc(st, offsetBytes, "csr-offsets"); const edgeBuf = alloc(st, edgeBytes, "csr-edges");
    const capBuf = alloc(st, capBytes, "body-capsules"); const readbackBuf = wantReadback ? alloc(usage.MAP_READ | usage.COPY_DST, posBytes, "readback-pos") : null;
    for (const [b, d] of [[uniformTableBuf, uniformTable], [posBufA, problem.posInitVec4], [kinBuf, problem.kinematicsInit], [pinBuf, problem.pinStatesInit], [offBuf, problem.csr.offsets], [edgeBuf, problem.csr.packedEdges], [capBuf, problem.capsulesPacked]] as const) writeAlignedWebGpuBuffer(device.queue, b, d);

    const makeBg = (pl: StudioWebGpuPoolPipelineLike, name: string, entries: readonly (readonly [number, StudioWebGpuPoolBufferLike, number])[]) =>
      device.createBindGroup({ label: `${label}:bg:${name}`, layout: pl.getBindGroupLayout(0), entries: entries.map(([binding, buffer, size]) => ({ binding, resource: { buffer, offset: 0, size } })) });
    const baseEntries = (r: StudioWebGpuPoolBufferLike, w: StudioWebGpuPoolBufferLike): readonly (readonly [number, StudioWebGpuPoolBufferLike, number])[] => [[0, uniformBuf, VRM_XPBD_GARMENT_UNIFORM_BYTES], [1, r, posBytes], [2, w, posBytes], [3, kinBuf, kinBytes], [4, pinBuf, pinBytes]];
    const solveTail: readonly (readonly [number, StudioWebGpuPoolBufferLike, number])[] = [[5, offBuf, offsetBytes], [6, edgeBuf, edgeBytes], [7, capBuf, capBytes]];
    const predictAtoB = makeBg(pPredict.pipeline, "predict-a2b", baseEntries(posBufA, posBufB)); const predictBtoA = makeBg(pPredict.pipeline, "predict-b2a", baseEntries(posBufB, posBufA));
    const solveAtoB = makeBg(pSolve.pipeline, "solve-a2b", [...baseEntries(posBufA, posBufB), ...solveTail]); const solveBtoA = makeBg(pSolve.pipeline, "solve-b2a", [...baseEntries(posBufB, posBufA), ...solveTail]);

    const encoder = device.createCommandEncoder({ label: `${label}:encoder` }); let readIsA = true;
    const runCompute = (name: string, pl: StudioWebGpuPoolPipelineLike, bg: unknown): void => {
      const p = encoder.beginComputePass({ label: `${label}:${name}` }); p.setPipeline(pl); p.setBindGroup(0, bg); p.dispatchWorkgroups(workgroupCountX, 1, 1); p.end(); readIsA = !readIsA;
    };
    for (let s = 0; s < problem.substeps; s += 1) {
      encoder.copyBufferToBuffer(uniformTableBuf, s * 2 * VRM_XPBD_GARMENT_UNIFORM_BYTES, uniformBuf, 0, VRM_XPBD_GARMENT_UNIFORM_BYTES);
      runCompute(`s${s}-predict`, pPredict.pipeline, readIsA ? predictAtoB : predictBtoA);
      for (let it = 0; it < problem.iterations; it += 1) {
        if (it === problem.iterations - 1) encoder.copyBufferToBuffer(uniformTableBuf, (s * 2 + 1) * VRM_XPBD_GARMENT_UNIFORM_BYTES, uniformBuf, 0, VRM_XPBD_GARMENT_UNIFORM_BYTES);
        runCompute(`s${s}-solve-${it}`, pSolve.pipeline, readIsA ? solveAtoB : solveBtoA);
      }
    }
    if (readbackBuf) encoder.copyBufferToBuffer(readIsA ? posBufA : posBufB, 0, readbackBuf, 0, posBytes);
    device.queue.submit([encoder.finish({ label: `${label}:commands` })]);

    let positions: Float32Array | null = null;
    if (readbackBuf) {
      const raw = await readbackWebGpuBufferBytes(readbackBuf, posBytes, usage.MAP_MODE_READ);
      const vec4 = new Float32Array(raw.buffer, raw.byteOffset, problem.particleCount * 4); positions = new Float32Array(problem.particleCount * 3);
      for (let v = 0; v < problem.particleCount; v += 1) positions.set([vec4[v * 4]!, vec4[v * 4 + 1]!, vec4[v * 4 + 2]!], v * 3);
    }
    const allocatedRawCount = rawBuffers.length; releaseAll(); const statsAfter = pool ? pool.getStats() : null;
    const newBuffersAllocated = statsAfter && statsBefore ? statsAfter.bufferMisses - statsBefore.bufferMisses : allocatedRawCount;
    return Object.freeze({
      status: "dispatched" as const, backend: "webgpu-compute" as const, entryPoints: VRM_XPBD_GARMENT_ENTRY_POINTS,
      particleCount: problem.particleCount, capsuleCount: problem.capsules.length, directedEdgeCount: problem.csr.directedEdgeCount,
      substeps: problem.substeps, iterations: problem.iterations, workgroupCountX, totalDispatches: problem.substeps * (1 + problem.iterations),
      positions, readbackCompleted: readbackBuf !== null, autoFallbackOccurred: false as const,
      poolStats: Object.freeze({
        pipelineHits: statsAfter?.pipelineHits ?? 0, pipelineMisses: statsAfter?.pipelineMisses ?? 2, shaderModuleHits: statsAfter?.shaderModuleHits ?? 0,
        shaderModuleMisses: statsAfter?.shaderModuleMisses ?? 2, bufferHits: statsAfter?.bufferHits ?? 0, bufferMisses: statsAfter?.bufferMisses ?? newBuffersAllocated,
        activeBuffers: statsAfter?.activeBuffers ?? 0, idleBuffers: statsAfter?.idleBuffers ?? 0,
        warmPipelineHits: (pPredict.warm ? 1 : 0) + (pSolve.warm ? 1 : 0), pooledBuffersReused: reusedCount, newBuffersAllocated,
      }),
    });
  } catch (error) {
    failed = true; releaseAll();
    return unavailable("dispatch-failed", `VRM XPBD 의상 WebGPU 컴퓨트 실행 실패: ${error instanceof Error ? error.message : String(error)}`, device);
  }
}
