/**
 * 3D 배경 Live Ink & 멀티패스 LT WebGPU `@compute` 단일 패스 WGSL 파이프라인.
 *
 * - G-Buffer(packed Color RGBA + normalized Depth + packed Normal RGBA) 스토리지 버퍼에서
 *   단일 `@compute @workgroup_size(8, 8, 1)` 디스패치(`cs_studio_bg3d_live_ink_lt`)로
 *   ① 은선 제거 실루엣 + 법선 크리즈 선화(`main-line`),
 *   ② 채도 보존 셀 / 회전 망점(`tone`),
 *   ③ 캐릭터 깊이 평면 기준 1-바운스 GI + 거리 안개 조화(`gi-fog-harmony`)를 출력한다.
 * - ADR-0018 엄수: `GPUDevice`가 없거나 capability/계약 불일치 또는 실행 실패 시
 *   다른 3D 렌더 엔진·CPU로 자동 폴백하지 않고 명시적 `status: "unavailable"`과 사유를 반환한다.
 */

import {
  createStudioWebGpuDispatchBufferScope,
  readbackWebGpuBufferBytes,
  resolveStudioWebGpuBufferUsage,
  resolveStudioWebGpuComputePipeline,
  writeAlignedWebGpuBuffer,
} from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  collectWgslComputeEntryPoints,
  inspectWgslDelimiterBalance,
  scanWgslBindingDeclarations,
  stripWgslLineComments,
  type WgslScannedBindingDeclaration,
} from "../wasm64/runtime-bridge/wgsl-static-contract-utils";
import { STUDIO_BG3D_LT_DEPTH_EDGE_MAX_PIXELS } from "./studio-bg3d-lt-depth-edges";
import type {
  StudioBg3dLineOutputSettings,
  StudioBg3dToneOutputSettings,
} from "./studio-bg3d-scene-document";
import type { StudioBg3dRasterWindow } from "./studio-bg3d-tile-plan";

export const STUDIO_BG3D_LIVE_INK_COMPUTE_WORKGROUP_X = 8 as const;
export const STUDIO_BG3D_LIVE_INK_COMPUTE_WORKGROUP_Y = 8 as const;
export const STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT = "cs_studio_bg3d_live_ink_lt" as const;
export const STUDIO_BG3D_LIVE_INK_COMPUTE_UNIFORM_BYTES = 144 as const;
export const STUDIO_BG3D_LIVE_INK_COMPUTE_MIN_STORAGE_BUFFERS = 6 as const;

export const STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_HLR = 1 << 0;
export const STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_NORMAL_CREASE = 1 << 1;
export const STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_GI_HARMONY = 1 << 2;
export const STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_TONE_COLOR = 1 << 3;
export const STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_TONE_GRAYSCALE = 1 << 4;

const EXPECTED_COMPUTE_BINDINGS = Object.freeze([
  { group: 0 as const, binding: 0, accessMode: "uniform" as const, name: "uParams" },
  { group: 0 as const, binding: 1, accessMode: "read" as const, name: "gbufColorRgba" },
  { group: 0 as const, binding: 2, accessMode: "read" as const, name: "gbufDepth" },
  { group: 0 as const, binding: 3, accessMode: "read" as const, name: "gbufNormalRgba" },
  { group: 0 as const, binding: 4, accessMode: "read_write" as const, name: "outMainLineRgba" },
  { group: 0 as const, binding: 5, accessMode: "read_write" as const, name: "outToneRgba" },
  { group: 0 as const, binding: 6, accessMode: "read_write" as const, name: "outGiFogHarmonyRgba" },
]);

/** WebGPU `@compute @workgroup_size(8, 8, 1)` Live Ink + LT + 1-바운스 GI 거리 안개 조화 셰이더. */
export const WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE = /* wgsl */ `
struct LiveInkLtComputeUniforms {
  width: u32, height: u32, toneMode: u32, tonePattern: u32,
  toneLevels: u32, flags: u32, windowX: u32, windowY: u32,
  depthThreshold: f32, depthSoftness: f32, creaseCos: f32, lineStrength: f32,
  nearWidthPx: f32, farWidthPx: f32, lumaWeight: f32, toneOpacity: f32,
  toneFrequency: f32, toneAngleRad: f32, toneWaveAmount: f32, toneInkStrength: f32,
  inkColorRgba: vec4<f32>,
  giBounceTintAndStrength: vec4<f32>,
  fogColorAndDensity: vec4<f32>,
  characterDepthParams: vec4<f32>,
};

@group(0) @binding(0) var<uniform> uParams: LiveInkLtComputeUniforms;
@group(0) @binding(1) var<storage, read> gbufColorRgba: array<u32>;
@group(0) @binding(2) var<storage, read> gbufDepth: array<f32>;
@group(0) @binding(3) var<storage, read> gbufNormalRgba: array<u32>;
@group(0) @binding(4) var<storage, read_write> outMainLineRgba: array<u32>;
@group(0) @binding(5) var<storage, read_write> outToneRgba: array<u32>;
@group(0) @binding(6) var<storage, read_write> outGiFogHarmonyRgba: array<u32>;

const MIN_DEPTH_RANGE: f32 = 0.0009765625;
const LARGE_DEPTH_STEP: f32 = 0.125;
const SQRT1_2: f32 = 0.70710678;
const PI_F32: f32 = 3.14159265;

fn unpack_rgba8(p: u32) -> vec4<f32> {
  return vec4<f32>(f32(p & 255u), f32((p >> 8u) & 255u), f32((p >> 16u) & 255u), f32((p >> 24u) & 255u)) / 255.0;
}

fn pack_rgba8(c: vec4<f32>) -> u32 {
  let q = vec4<u32>(round(clamp(c, vec4<f32>(0.0), vec4<f32>(1.0)) * 255.0));
  return q.r | (q.g << 8u) | (q.b << 16u) | (q.a << 24u);
}

fn rec709_luma(rgb: vec3<f32>) -> f32 { return dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722)); }

fn smooth_response(value: f32, threshold: f32, softness: f32) -> f32 {
  if (value <= threshold) { return 0.0; }
  let t = clamp((value - threshold) / max(softness, 0.00001), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

fn clamp_coord(x: i32, y: i32) -> u32 {
  let cx = u32(clamp(x, 0, i32(uParams.width) - 1));
  let cy = u32(clamp(y, 0, i32(uParams.height) - 1));
  return cy * uParams.width + cx;
}

fn sample_depth_silhouette(x: i32, y: i32, hlrEnabled: bool) -> f32 {
  if (x <= 0 || y <= 0 || x >= i32(uParams.width) - 1 || y >= i32(uParams.height) - 1) { return 0.0; }
  let idx = u32(y) * uParams.width + u32(x);
  let center = gbufDepth[idx];
  let invRange = 1.0 / max(1.0 - center, MIN_DEPTH_RANGE);
  let dL = (gbufDepth[idx - 1u] - center) * invRange;
  let dR = (gbufDepth[idx + 1u] - center) * invRange;
  let dU = (gbufDepth[idx - uParams.width] - center) * invRange;
  let dD = (gbufDepth[idx + uParams.width] - center) * invRange;
  let dUl = (gbufDepth[idx - uParams.width - 1u] - center) * invRange * SQRT1_2;
  let dDr = (gbufDepth[idx + uParams.width + 1u] - center) * invRange * SQRT1_2;
  let dUr = (gbufDepth[idx - uParams.width + 1u] - center) * invRange * SQRT1_2;
  let dDl = (gbufDepth[idx + uParams.width - 1u] - center) * invRange * SQRT1_2;
  let farther = max(0.0, max(max(max(dL, dR), max(dU, dD)), max(max(dUl, dDr), max(dUr, dDl))));
  let nearer = max(0.0, max(max(max(-dL, -dR), max(-dU, -dD)), max(max(-dUl, -dDr), max(-dUr, -dDl))));
  let edge = select(max(farther, nearer), max(0.0, farther - nearer), hlrEnabled);
  return smooth_response(edge, uParams.depthThreshold, uParams.depthSoftness);
}

fn check_crease_neighbor(nA: vec3<f32>, lenASq: f32, zA: f32, idxB: u32, hlrEnabled: bool) -> f32 {
  let packedB = unpack_rgba8(gbufNormalRgba[idxB]);
  let zB = gbufDepth[idxB];
  if (packedB.a <= 0.0 || zB >= 1.0) { return 0.0; }
  let range = max(1.0 - min(zA, zB), MIN_DEPTH_RANGE);
  if (hlrEnabled && abs(zA - zB) > LARGE_DEPTH_STEP * range) { return 0.0; }
  let nB = packedB.xyz * 2.0 - vec3<f32>(1.0);
  let prod = sqrt(lenASq * dot(nB, nB));
  if (prod <= 0.00001) { return 0.0; }
  let cosVal = clamp(dot(nA, nB) / prod, -1.0, 1.0);
  return select(0.0, 1.0, cosVal < uParams.creaseCos - 0.0001 && zA <= zB);
}

fn sample_normal_crease(x: i32, y: i32, hlrEnabled: bool) -> f32 {
  let idxA = clamp_coord(x, y);
  let packedA = unpack_rgba8(gbufNormalRgba[idxA]);
  let zA = gbufDepth[idxA];
  if (packedA.a <= 0.0 || zA >= 1.0) { return 0.0; }
  let nA = packedA.xyz * 2.0 - vec3<f32>(1.0);
  let lenASq = dot(nA, nA);
  if (lenASq <= 0.00001) { return 0.0; }
  var crease = 0.0;
  if (x + 1 < i32(uParams.width)) { crease = max(crease, check_crease_neighbor(nA, lenASq, zA, idxA + 1u, hlrEnabled)); }
  if (y + 1 < i32(uParams.height)) { crease = max(crease, check_crease_neighbor(nA, lenASq, zA, idxA + uParams.width, hlrEnabled)); }
  return crease;
}

fn noise_rank(cellX: i32, cellY: i32) -> f32 {
  var hash = (bitcast<u32>(cellX) * 374761393u) ^ (bitcast<u32>(cellY) * 668265263u);
  hash = (hash ^ (hash >> 13u)) * 1274126177u;
  return f32(hash ^ (hash >> 16u)) / 4294967296.0;
}

fn screentone_rank(gx: f32, gy: f32, period: f32, cosA: f32, sinA: f32) -> f32 {
  let horiz = (gx + 0.5) * cosA + (gy + 0.5) * sinA;
  let wave = sin((horiz * PI_F32) / (period * 2.0)) * uParams.toneWaveAmount * period * 0.5;
  let vert = -(gx + 0.5) * sinA + (gy + 0.5) * cosA + wave;
  let invP = 1.0 / period;
  let u = fract(horiz * invP);
  let v = fract(vert * invP);
  if (uParams.tonePattern == 1u) { return min(1.0, abs(v - 0.5) * 2.0); }
  if (uParams.tonePattern == 2u) { return min(min(1.0, abs(u - 0.5) * 2.0), min(1.0, abs(v - 0.5) * 2.0)); }
  if (uParams.tonePattern == 3u) { return noise_rank(i32(floor(horiz * invP)), i32(floor(vert * invP))); }
  let dx = u - 0.5;
  let dy = v - 0.5;
  return min(1.0, PI_F32 * (dx * dx + dy * dy));
}

@compute @workgroup_size(8, 8, 1)
fn cs_studio_bg3d_live_ink_lt(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= uParams.width || gid.y >= uParams.height) { return; }
  let x = i32(gid.x);
  let y = i32(gid.y);
  let idx = gid.y * uParams.width + gid.x;
  let srcColor = unpack_rgba8(gbufColorRgba[idx]);
  let centerDepth = clamp(gbufDepth[idx], 0.0, 1.0);
  let centerLuma = rec709_luma(srcColor.rgb);

  let hlrEnabled = (uParams.flags & 1u) != 0u;
  let creaseEnabled = (uParams.flags & 2u) != 0u;
  let giHarmonyEnabled = (uParams.flags & 4u) != 0u;
  let toneIsColor = (uParams.flags & 8u) != 0u;
  let toneIsGrayscale = (uParams.flags & 16u) != 0u;

  // 1) 은선 제거 실루엣 + 법선 크리즈 + 거리 선폭 주선(main-line)
  var lineResp = sample_depth_silhouette(x, y, hlrEnabled);
  if (creaseEnabled) { lineResp = max(lineResp, sample_normal_crease(x, y, hlrEnabled)); }
  if (uParams.lumaWeight > 0.0 && x > 0 && y > 0 && x < i32(uParams.width) - 1 && y < i32(uParams.height) - 1) {
    let w = uParams.width;
    let tl = rec709_luma(unpack_rgba8(gbufColorRgba[idx - w - 1u]).rgb);
    let tc = rec709_luma(unpack_rgba8(gbufColorRgba[idx - w]).rgb);
    let tr = rec709_luma(unpack_rgba8(gbufColorRgba[idx - w + 1u]).rgb);
    let ml = rec709_luma(unpack_rgba8(gbufColorRgba[idx - 1u]).rgb);
    let mr = rec709_luma(unpack_rgba8(gbufColorRgba[idx + 1u]).rgb);
    let bl = rec709_luma(unpack_rgba8(gbufColorRgba[idx + w - 1u]).rgb);
    let bc = rec709_luma(unpack_rgba8(gbufColorRgba[idx + w]).rgb);
    let br = rec709_luma(unpack_rgba8(gbufColorRgba[idx + w + 1u]).rgb);
    let gx = -tl + tr - 2.0 * ml + 2.0 * mr - bl + br;
    let gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
    lineResp = max(lineResp, smooth_response(sqrt(gx * gx + gy * gy) * 0.25, uParams.depthThreshold * 1.5, uParams.depthSoftness) * uParams.lumaWeight);
  }
  let widthAtDepth = mix(uParams.nearWidthPx, uParams.farWidthPx, centerDepth);
  if (widthAtDepth > 1.05 && lineResp < 1.0) {
    let nb = max(max(sample_depth_silhouette(x - 1, y, hlrEnabled), sample_depth_silhouette(x + 1, y, hlrEnabled)),
      max(sample_depth_silhouette(x, y - 1, hlrEnabled), sample_depth_silhouette(x, y + 1, hlrEnabled)));
    lineResp = max(lineResp, nb * clamp((widthAtDepth - 1.0) * 0.5, 0.0, 1.0));
  }
  let inkAlpha = clamp(lineResp * uParams.lineStrength * srcColor.a, 0.0, 1.0);
  outMainLineRgba[idx] = select(0u, pack_rgba8(vec4<f32>(uParams.inkColorRgba.rgb, inkAlpha)), inkAlpha > 0.001);

  // 2) 채도 보존 셀 양자화 및 회전 망점(tone)
  var toneOut = vec4<f32>(0.0);
  if (srcColor.a > 0.0 && uParams.toneMode > 0u && uParams.toneOpacity > 0.0) {
    let steps = f32(max(uParams.toneLevels, 2u) - 1u);
    let gray = round(select(centerLuma, clamp((centerLuma - 0.5) * 1.35 + 0.5, 0.0, 1.0), uParams.toneMode == 2u) * steps) / steps;
    if (toneIsColor) {
      let scale = gray / max(1.0 / 255.0, centerLuma);
      let rgb = select(srcColor.rgb, clamp(srcColor.rgb * scale, vec3<f32>(0.0), vec3<f32>(1.0)), uParams.toneMode == 2u);
      toneOut = vec4<f32>(rgb, srcColor.a * uParams.toneOpacity);
    } else if (toneIsGrayscale) {
      toneOut = vec4<f32>(vec3<f32>(gray), srcColor.a * uParams.toneOpacity);
    } else if (uParams.toneMode == 3u) {
      let coverage = pow(clamp(1.0 - gray, 0.0, 1.0), 0.85);
      let period = clamp(600.0 / max(uParams.toneFrequency, 1.0), 2.0, 256.0);
      let rank = screentone_rank(f32(gid.x + uParams.windowX), f32(gid.y + uParams.windowY), period, cos(uParams.toneAngleRad), sin(uParams.toneAngleRad));
      let ink = clamp((coverage - rank) / clamp(1.0 / period, 0.03, 0.2) + 0.5, 0.0, 1.0);
      toneOut = vec4<f32>(0.0, 0.0, 0.0, srcColor.a * uParams.toneOpacity * uParams.toneInkStrength * ink);
    }
  }
  outToneRgba[idx] = pack_rgba8(toneOut);

  // 3) 캐릭터 깊이 평면 기준 1-바운스 GI + 거리 안개 조화(gi-fog-harmony)
  var harmonizedRgb = srcColor.rgb;
  if (srcColor.a > 0.0 && giHarmonyEnabled) {
    let charPlane = uParams.characterDepthParams.x;
    let fogNear = uParams.characterDepthParams.y;
    let fogFar = max(fogNear + 0.001, uParams.characterDepthParams.z);
    let giFalloff = max(0.02, uParams.characterDepthParams.w);
    let cN = normalize(unpack_rgba8(gbufNormalRgba[idx]).xyz * 2.0 - vec3<f32>(1.0) + vec3<f32>(0.0, 0.0, 0.0001));
    let wL = max(0.15, dot(cN, vec3<f32>(-1.0, 0.0, 0.35)));
    let wR = max(0.15, dot(cN, vec3<f32>(1.0, 0.0, 0.35)));
    let wU = max(0.15, dot(cN, vec3<f32>(0.0, 1.0, 0.35)));
    let wD = max(0.15, dot(cN, vec3<f32>(0.0, -1.0, 0.35)));
    let bounce = (unpack_rgba8(gbufColorRgba[clamp_coord(x - 2, y)]).rgb * wL + unpack_rgba8(gbufColorRgba[clamp_coord(x + 2, y)]).rgb * wR
      + unpack_rgba8(gbufColorRgba[clamp_coord(x, y - 2)]).rgb * wU + unpack_rgba8(gbufColorRgba[clamp_coord(x, y + 2)]).rgb * wD) / (wL + wR + wU + wD);
    let dDelta = centerDepth - charPlane;
    let giW = clamp(uParams.giBounceTintAndStrength.w, 0.0, 1.0) * exp(-(dDelta * dDelta) / (2.0 * giFalloff * giFalloff));
    harmonizedRgb = clamp(harmonizedRgb + bounce * mix(vec3<f32>(1.0), uParams.giBounceTintAndStrength.rgb, 0.5) * giW * 0.45, vec3<f32>(0.0), vec3<f32>(1.0));
    let fogW = smoothstep(fogNear, fogFar, centerDepth) * clamp(uParams.fogColorAndDensity.w, 0.0, 1.0) * select(1.0, 0.25, centerDepth <= charPlane);
    harmonizedRgb = mix(harmonizedRgb, uParams.fogColorAndDensity.rgb, clamp(fogW, 0.0, 1.0));
  }
  outGiFogHarmonyRgba[idx] = pack_rgba8(vec4<f32>(harmonizedRgb, srcColor.a));
}
`;

export interface StudioBg3dWebGpuLimitsLike {
  readonly maxStorageBuffersPerShaderStage?: number;
  readonly maxStorageBufferBindingSize?: number;
  readonly maxBufferSize?: number;
  readonly maxComputeWorkgroupSizeX?: number;
  readonly maxComputeWorkgroupSizeY?: number;
  readonly maxComputeInvocationsPerWorkgroup?: number;
  readonly maxComputeWorkgroupsPerDimension?: number;
}

export interface StudioBg3dWebGpuBufferLike {
  readonly size?: number;
  readonly usage?: number;
  mapAsync?: (mode: number, offset?: number, size?: number) => Promise<void>;
  getMappedRange?: (offset?: number, size?: number) => ArrayBuffer;
  unmap?: () => void;
  destroy: () => void;
}

export interface StudioBg3dWebGpuComputePassEncoderLike {
  setPipeline: (pipeline: unknown) => void;
  setBindGroup: (index: number, bindGroup: unknown) => void;
  dispatchWorkgroups: (workgroupCountX: number, workgroupCountY?: number, workgroupCountZ?: number) => void;
  end: () => void;
}

export interface StudioBg3dWebGpuCommandEncoderLike {
  beginComputePass: (descriptor?: { readonly label?: string }) => StudioBg3dWebGpuComputePassEncoderLike;
  copyBufferToBuffer: (
    source: StudioBg3dWebGpuBufferLike, sourceOffset: number,
    destination: StudioBg3dWebGpuBufferLike, destinationOffset: number, size: number,
  ) => void;
  finish: (descriptor?: { readonly label?: string }) => unknown;
}

export interface StudioBg3dWebGpuComputePipelineLike { getBindGroupLayout: (index: number) => unknown; }

export interface StudioBg3dWebGpuComputeDeviceLike {
  readonly lost?: Promise<unknown>;
  readonly limits?: StudioBg3dWebGpuLimitsLike;
  readonly queue: {
    writeBuffer: (
      buffer: StudioBg3dWebGpuBufferLike, bufferOffset: number,
      data: BufferSource | SharedArrayBuffer, dataOffset?: number, size?: number,
    ) => void;
    submit: (commandBuffers: Iterable<unknown>) => void;
  };
  createShaderModule: (descriptor: { readonly label?: string; readonly code: string }) => unknown;
  createComputePipeline?: (descriptor: {
    readonly label?: string;
    readonly layout: "auto" | unknown;
    readonly compute: { readonly module: unknown; readonly entryPoint: string };
  }) => StudioBg3dWebGpuComputePipelineLike;
  createComputePipelineAsync?: (descriptor: {
    readonly label?: string;
    readonly layout: "auto" | unknown;
    readonly compute: { readonly module: unknown; readonly entryPoint: string };
  }) => Promise<StudioBg3dWebGpuComputePipelineLike>;
  createBuffer: (descriptor: { readonly label?: string; readonly size: number; readonly usage: number }) => StudioBg3dWebGpuBufferLike;
  createBindGroup: (descriptor: {
    readonly label?: string;
    readonly layout: unknown;
    readonly entries: readonly {
      readonly binding: number;
      readonly resource: { readonly buffer: StudioBg3dWebGpuBufferLike; readonly offset?: number; readonly size?: number };
    }[];
  }) => unknown;
  createCommandEncoder: (descriptor?: { readonly label?: string }) => StudioBg3dWebGpuCommandEncoderLike;
}

export interface StudioBg3dLiveInkGiFogHarmonyParams {
  readonly enabled?: boolean;
  readonly characterDepthPlane01?: number;
  readonly fogNearDepth01?: number;
  readonly fogFarDepth01?: number;
  readonly fogDensity?: number;
  readonly fogColorHex?: string;
  readonly giBounceTintHex?: string;
  readonly giBounceStrength?: number;
  readonly giDepthFalloff?: number;
}

export interface StudioBg3dLiveInkWebGpuGbufferInput {
  readonly width: number;
  readonly height: number;
  readonly colorRgba: Uint8Array | Uint8ClampedArray;
  readonly depth: Float32Array;
  readonly normalRgba: Uint8Array | Uint8ClampedArray;
  readonly window?: StudioBg3dRasterWindow;
}

export interface StudioBg3dLiveInkWebGpuComputeDispatchInput {
  readonly device: StudioBg3dWebGpuComputeDeviceLike | null | undefined;
  readonly gbuffer: StudioBg3dLiveInkWebGpuGbufferInput;
  readonly line: StudioBg3dLineOutputSettings;
  readonly tone: StudioBg3dToneOutputSettings;
  readonly giFog?: StudioBg3dLiveInkGiFogHarmonyParams;
  readonly readback?: boolean;
  readonly useDevicePool?: boolean;
  readonly label?: string;
}

export interface StudioBg3dLiveInkComputeWorkgroups {
  readonly x: number; readonly y: number; readonly z: 1;
  readonly workgroupSize: readonly [8, 8, 1];
  readonly totalWorkgroups: number;
}

export interface StudioBg3dLiveInkComputeWgslValidation {
  readonly valid: boolean;
  readonly entryPoint: string | null;
  readonly workgroupSize: readonly [number, number, number] | null;
  readonly uniformByteLength: number;
  readonly bindings: readonly WgslScannedBindingDeclaration[];
  readonly errors: readonly string[];
}

export interface PackedStudioBg3dLiveInkComputeUniforms {
  readonly buffer: ArrayBuffer; readonly u32View: Uint32Array; readonly f32View: Float32Array;
  readonly byteLength: typeof STUDIO_BG3D_LIVE_INK_COMPUTE_UNIFORM_BYTES;
}

export type StudioBg3dLiveInkWebGpuUnavailableReason =
  | "device-missing" | "device-interface-incomplete" | "invalid-dimensions"
  | "buffer-length-mismatch" | "capability-mismatch" | "shader-contract-invalid" | "dispatch-failed";

export interface StudioBg3dLiveInkWebGpuCapabilityCheck {
  readonly supported: boolean;
  readonly reason: StudioBg3dLiveInkWebGpuUnavailableReason | null;
  readonly messageKo: string;
  readonly workgroups: readonly [number, number, 1] | null;
}

export type StudioBg3dLiveInkWebGpuDispatchResult =
  | {
      readonly status: "dispatched";
      readonly backend: "webgpu-compute";
      readonly entryPoint: typeof STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT;
      readonly width: number; readonly height: number;
      readonly workgroups: readonly [number, number, 1];
      readonly bufferBytes: {
        readonly uniform: number; readonly colorRgba: number; readonly depth: number; readonly normalRgba: number;
        readonly outMainLineRgba: number; readonly outToneRgba: number; readonly outGiFogHarmonyRgba: number;
      };
      readonly mainLineRgba: Uint8ClampedArray | null;
      readonly toneRgba: Uint8ClampedArray | null;
      readonly giFogHarmonyRgba: Uint8ClampedArray | null;
      readonly readbackCompleted: boolean;
      readonly warmPipelineHit: boolean;
      readonly pooledBuffersReused: number;
      readonly autoFallbackOccurred: false;
    }
  | {
      readonly status: "unavailable"; readonly backend: "webgpu-compute";
      readonly reason: StudioBg3dLiveInkWebGpuUnavailableReason;
      readonly messageKo: string; readonly autoFallbackOccurred: false;
    };

const clampNumber = (v: number, min: number, max: number): number =>
  !Number.isFinite(v) ? min : v < min ? min : v > max ? max : v;

function parseHexRgb01(hex: string | undefined, fallback: readonly [number, number, number]): readonly [number, number, number] {
  if (!hex || !/^#[0-9a-fA-F]{6}$/u.test(hex)) return fallback;
  return [Number.parseInt(hex.slice(1, 3), 16) / 255, Number.parseInt(hex.slice(3, 5), 16) / 255, Number.parseInt(hex.slice(5, 7), 16) / 255];
}

/** 8×8 워크그룹 디스패치 차원을 계산한다. */
export function computeStudioBg3dLiveInkWorkgroups(width: number, height: number): StudioBg3dLiveInkComputeWorkgroups {
  const x = Math.ceil(Math.max(1, Math.floor(width)) / STUDIO_BG3D_LIVE_INK_COMPUTE_WORKGROUP_X);
  const y = Math.ceil(Math.max(1, Math.floor(height)) / STUDIO_BG3D_LIVE_INK_COMPUTE_WORKGROUP_Y);
  return Object.freeze({ x, y, z: 1 as const, workgroupSize: Object.freeze([8, 8, 1] as const), totalWorkgroups: x * y });
}

/** `LiveInkLtComputeUniforms`(144 B, 16바이트 정렬) 유니폼 버퍼를 패킹한다. */
export function packStudioBg3dLiveInkComputeUniforms(input: {
  readonly width: number;
  readonly height: number;
  readonly line: StudioBg3dLineOutputSettings;
  readonly tone: StudioBg3dToneOutputSettings;
  readonly giFog?: StudioBg3dLiveInkGiFogHarmonyParams;
  readonly window?: StudioBg3dRasterWindow;
}): PackedStudioBg3dLiveInkComputeUniforms {
  const { width, height, line, tone, giFog, window: rasterWindow } = input;
  const fullH = rasterWindow?.fullHeight ?? height;
  const maxDim = Math.max(rasterWindow?.fullWidth ?? width, fullH);
  const scaleFactor = line.scaleAwareAccuracy ? clampNumber(Math.sqrt(640 / maxDim), 0.65, 1.35) : 1;
  const depthThreshold = (0.16 - line.accuracy * 0.12) * scaleFactor * 0.5;
  const softness = 0.22 - line.accuracy * 0.1;
  const creaseCos = line.depthOutlineOnly ? -1 : Math.cos((line.creaseAngleDegrees * Math.PI) / 180);
  const lineStrength = line.enabled
    ? clampNumber(line.depthEnabled ? line.strength * line.depthStrength : line.strength, 0, 1)
    : 0;
  const widthScale = line.widthReferenceHeight ? fullH / line.widthReferenceHeight : 1;
  const nearWidthPx = clampNumber((line.distanceWidth ? line.distanceWidth.nearPx : line.widthPx) * widthScale, 0.25, 8);
  const farWidthPx = clampNumber((line.distanceWidth ? line.distanceWidth.farPx : line.widthPx) * widthScale, 0.25, 8);
  const toneModeCode = tone.mode === "flat" ? 1 : tone.mode === "cel" ? 2 : tone.mode === "screentone" ? 3 : 0;
  const tonePatternCode = tone.pattern === "line" ? 1 : tone.pattern === "crosshatch" ? 2 : tone.pattern === "noise" ? 3 : 0;

  let flags = 0;
  if (line.hiddenLineRemoval) flags |= STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_HLR;
  if (line.enabled && line.depthEnabled && !line.depthOutlineOnly) flags |= STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_NORMAL_CREASE;
  if (giFog?.enabled !== false) flags |= STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_GI_HARMONY;
  if (tone.type === "color") flags |= STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_TONE_COLOR;
  if (tone.type === "grayscale") flags |= STUDIO_BG3D_LIVE_INK_COMPUTE_FLAG_TONE_GRAYSCALE;

  const inkRgb = parseHexRgb01(line.color, [0.06, 0.07, 0.09]);
  const giRgb = parseHexRgb01(giFog?.giBounceTintHex, [0.996, 0.953, 0.78]);
  const fogRgb = parseHexRgb01(giFog?.fogColorHex, [0.859, 0.918, 0.996]);
  const charPlane = clampNumber(giFog?.characterDepthPlane01 ?? 0.35, 0, 1);
  const fogNear = clampNumber(giFog?.fogNearDepth01 ?? Math.min(0.95, charPlane + 0.08), 0, 1);
  const fogFar = clampNumber(giFog?.fogFarDepth01 ?? 0.95, Math.min(1, fogNear + 0.01), 1);

  const buffer = new ArrayBuffer(STUDIO_BG3D_LIVE_INK_COMPUTE_UNIFORM_BYTES);
  const u32View = new Uint32Array(buffer);
  const f32View = new Float32Array(buffer);
  u32View.set([
    width >>> 0, height >>> 0, toneModeCode >>> 0, tonePatternCode >>> 0,
    clampNumber(Math.round(tone.levels), 2, 8) >>> 0, flags >>> 0,
    Math.max(0, Math.floor(rasterWindow?.x ?? 0)) >>> 0, Math.max(0, Math.floor(rasterWindow?.y ?? 0)) >>> 0,
  ]);
  f32View.set([
    depthThreshold, softness, creaseCos, lineStrength,
    nearWidthPx, farWidthPx, line.enabled && !line.depthOutlineOnly ? 1 : 0, clampNumber(tone.opacity, 0, 1),
    clampNumber(tone.frequency, 1, 200), (clampNumber(tone.angleDegrees, -180, 180) * Math.PI) / 180,
    clampNumber(tone.waveAmount ?? 0, 0, 1), clampNumber(tone.inkStrength ?? 1, 0, 1),
    inkRgb[0], inkRgb[1], inkRgb[2], 1,
    giRgb[0], giRgb[1], giRgb[2], clampNumber(giFog?.giBounceStrength ?? 0.35, 0, 1),
    fogRgb[0], fogRgb[1], fogRgb[2], clampNumber(giFog?.fogDensity ?? 0.32, 0, 1),
    charPlane, fogNear, fogFar, clampNumber(giFog?.giDepthFalloff ?? 0.18, 0.02, 1),
  ], 8);
  return { buffer, u32View, f32View, byteLength: STUDIO_BG3D_LIVE_INK_COMPUTE_UNIFORM_BYTES };
}

/** `WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE`의 괄호 균형·진입점·워크그룹·바인딩·16바이트 정렬 계약을 정적 검증한다. */
export function validateStudioBg3dLiveInkComputeWgsl(source: string = WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE): StudioBg3dLiveInkComputeWgslValidation {
  const errors: string[] = [];
  const stripped = stripWgslLineComments(source);
  const balance = inspectWgslDelimiterBalance(stripped);
  if (!balance.balanced) errors.push(`WGSL 괄호 불균형: unexpectedCloser=${String(balance.unexpectedCloser)}, unclosed=${balance.unclosedCount}`);
  const entryPoints = collectWgslComputeEntryPoints(stripped, { requireWorkgroup3D: true });
  if (!entryPoints.includes(STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT)) errors.push(`필수 @compute 진입점 누락: ${STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT}`);
  const wgMatch = /@workgroup_size\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/u.exec(stripped);
  const workgroupSize: readonly [number, number, number] | null = wgMatch ? [Number(wgMatch[1]), Number(wgMatch[2]), Number(wgMatch[3])] : null;
  if (!workgroupSize || workgroupSize[0] !== 8 || workgroupSize[1] !== 8 || workgroupSize[2] !== 1) {
    errors.push("워크그룹 크기는 반드시 @workgroup_size(8, 8, 1)이어야 합니다.");
  }
  const bindings = scanWgslBindingDeclarations(stripped, { requireBufferVarSpace: true });
  for (const decl of bindings) {
    if (decl.duplicate) errors.push(`중복 바인딩 선언 감지: @group(${decl.group}) @binding(${decl.binding})`);
  }
  for (const exp of EXPECTED_COMPUTE_BINDINGS) {
    const matched = bindings.find((d) => d.group === exp.group && d.binding === exp.binding);
    if (!matched) { errors.push(`필수 바인딩 누락: @group(${exp.group}) @binding(${exp.binding}) ${exp.name}`); continue; }
    if (matched.accessMode !== exp.accessMode) errors.push(`바인딩 @binding(${exp.binding}) 접근 모드 불일치: expected=${exp.accessMode}, actual=${matched.accessMode}`);
    if (matched.name !== exp.name) errors.push(`바인딩 @binding(${exp.binding}) 심볼명 불일치: expected=${exp.name}, actual=${matched.name}`);
  }
  if (STUDIO_BG3D_LIVE_INK_COMPUTE_UNIFORM_BYTES % 16 !== 0) errors.push("유니폼 버퍼 크기는 16바이트 배수여야 합니다.");
  return Object.freeze({
    valid: errors.length === 0, entryPoint: entryPoints[0] ?? null, workgroupSize,
    uniformByteLength: STUDIO_BG3D_LIVE_INK_COMPUTE_UNIFORM_BYTES, bindings: Object.freeze(bindings), errors: Object.freeze(errors),
  });
}

function failCapability(
  reason: StudioBg3dLiveInkWebGpuUnavailableReason,
  messageKo: string,
): StudioBg3dLiveInkWebGpuCapabilityCheck {
  return { supported: false, reason, messageKo, workgroups: null };
}

/** `GPUDevice`의 존재·인터페이스·limits가 Live Ink 컴퓨트 패스 계약을 충족하는지 사전 판정한다. */
export function checkStudioBg3dLiveInkWebGpuCapability(
  device: StudioBg3dWebGpuComputeDeviceLike | null | undefined,
  width: number,
  height: number,
): StudioBg3dLiveInkWebGpuCapabilityCheck {
  if (!device) return failCapability("device-missing", "WebGPU 장치가 준비되지 않아 Live Ink 컴퓨트 패스를 실행할 수 없어요.");
  const hasApi =
    typeof device.createShaderModule === "function" &&
    (typeof device.createComputePipeline === "function" || typeof device.createComputePipelineAsync === "function") &&
    typeof device.createBuffer === "function" &&
    typeof device.createBindGroup === "function" &&
    typeof device.createCommandEncoder === "function" &&
    typeof device.queue === "object" &&
    device.queue !== null &&
    typeof device.queue.writeBuffer === "function" &&
    typeof device.queue.submit === "function";
  if (!hasApi) {
    return failCapability("device-interface-incomplete", "전달된 WebGPU 장치에 필수 컴퓨트 파이프라인 API가 누락되어 있어요.");
  }
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1 || width * height > STUDIO_BG3D_LT_DEPTH_EDGE_MAX_PIXELS) {
    return failCapability("invalid-dimensions", "Live Ink 컴퓨트 해상도가 유효 범위를 벗어났어요.");
  }
  const pixelBytes = width * height * 4;
  const wg = computeStudioBg3dLiveInkWorkgroups(width, height);
  const limits = device.limits;
  if (limits) {
    if (limits.maxStorageBuffersPerShaderStage !== undefined && limits.maxStorageBuffersPerShaderStage < STUDIO_BG3D_LIVE_INK_COMPUTE_MIN_STORAGE_BUFFERS) {
      return failCapability("capability-mismatch", "WebGPU 스토리지 버퍼 한도(최소 6개)가 부족해 Live Ink 컴퓨트를 실행할 수 없어요.");
    }
    if ((limits.maxStorageBufferBindingSize !== undefined && limits.maxStorageBufferBindingSize < pixelBytes)
      || (limits.maxBufferSize !== undefined && limits.maxBufferSize < pixelBytes)) {
      return failCapability("capability-mismatch", "WebGPU 버퍼 크기 한도가 현재 G-Buffer 프레임 크기보다 작아요.");
    }
    if ((limits.maxComputeWorkgroupSizeX !== undefined && limits.maxComputeWorkgroupSizeX < 8)
      || (limits.maxComputeWorkgroupSizeY !== undefined && limits.maxComputeWorkgroupSizeY < 8)
      || (limits.maxComputeInvocationsPerWorkgroup !== undefined && limits.maxComputeInvocationsPerWorkgroup < 64)
      || (limits.maxComputeWorkgroupsPerDimension !== undefined && limits.maxComputeWorkgroupsPerDimension < Math.max(wg.x, wg.y))) {
      return failCapability("capability-mismatch", "WebGPU 컴퓨트 워크그룹 한도가 8×8 디스패치 계약을 충족하지 못해요.");
    }
  }
  return { supported: true, reason: null, messageKo: "WebGPU Live Ink 컴퓨트 패스를 실행할 수 있어요.", workgroups: [wg.x, wg.y, 1] as const };
}

const unavailableResult = (
  reason: StudioBg3dLiveInkWebGpuUnavailableReason,
  messageKo: string,
): StudioBg3dLiveInkWebGpuDispatchResult =>
  Object.freeze({ status: "unavailable" as const, backend: "webgpu-compute" as const, reason, messageKo, autoFallbackOccurred: false as const });

/**
 * G-Buffer(packed Color RGBA + normalized Depth + packed Normal RGBA)에서 단일 WebGPU 컴퓨트 패스로
 * `main-line`, `tone`, 1-바운스 GI 거리 안개 조화 레이어를 디스패치한다.
 *
 * ADR-0018을 엄수해 `device` 부재·capability 불일치·오류 발생 시 다른 3D 엔진이나 CPU로 자동 전환하지 않고
 * 명시적 `status: "unavailable"` 결과를 반환한다.
 */
export async function dispatchStudioBg3dLiveInkWebGpuCompute(
  input: StudioBg3dLiveInkWebGpuComputeDispatchInput,
): Promise<StudioBg3dLiveInkWebGpuDispatchResult> {
  const { device, gbuffer, line, tone, giFog } = input;
  const capability = checkStudioBg3dLiveInkWebGpuCapability(device, gbuffer.width, gbuffer.height);
  if (!capability.supported || !device || !capability.workgroups) {
    return unavailableResult(capability.reason ?? "device-missing", capability.messageKo);
  }
  const pixelCount = gbuffer.width * gbuffer.height;
  const pixelBytes = pixelCount * 4;
  if (gbuffer.colorRgba.length !== pixelBytes || gbuffer.depth.length !== pixelCount || gbuffer.normalRgba.length !== pixelBytes) {
    return unavailableResult("buffer-length-mismatch", "G-Buffer(colorRgba·depth·normalRgba) 길이가 프레임 해상도와 일치하지 않아요.");
  }
  const wgslCheck = validateStudioBg3dLiveInkComputeWgsl(WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE);
  if (!wgslCheck.valid) {
    return unavailableResult("shader-contract-invalid", `Live Ink 컴퓨트 WGSL 정적 계약 검증에 실패했어요: ${wgslCheck.errors.join("; ")}`);
  }

  const label = input.label ?? "toonstudio-bg3d-live-ink-lt-compute";
  const usePool = input.useDevicePool !== false;
  const usage = resolveStudioWebGpuBufferUsage();
  const uniforms = packStudioBg3dLiveInkComputeUniforms({
    width: gbuffer.width, height: gbuffer.height, line, tone, giFog, window: gbuffer.window,
  });
  const wantReadback = input.readback !== false;
  const scope = createStudioWebGpuDispatchBufferScope(device, usePool, label);

  try {
    const pipelineRes = await resolveStudioWebGpuComputePipeline(device, usePool, "studio-bg3d-live-ink-lt", {
      wgsl: WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE,
      entryPoint: STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT,
      label: `${label}:pipeline`,
    });
    const inStorageUsage = usePool ? usage.STORAGE | usage.COPY_DST | usage.COPY_SRC : usage.STORAGE | usage.COPY_DST;
    const outStorageUsage = usePool ? usage.STORAGE | usage.COPY_DST | usage.COPY_SRC : (wantReadback ? usage.STORAGE | usage.COPY_SRC : usage.STORAGE);
    const uniformBuf = scope.temp(usage.UNIFORM | usage.COPY_DST, uniforms.byteLength, "uniforms");
    const colorBuf = scope.temp(inStorageUsage, pixelBytes, "gbuf-color");
    const depthBuf = scope.temp(inStorageUsage, pixelBytes, "gbuf-depth");
    const normalBuf = scope.temp(inStorageUsage, pixelBytes, "gbuf-normal");
    const outLineBuf = scope.temp(outStorageUsage, pixelBytes, "out-main-line");
    const outToneBuf = scope.temp(outStorageUsage, pixelBytes, "out-tone");
    const outGiFogBuf = scope.temp(outStorageUsage, pixelBytes, "out-gi-fog");
    const staging = wantReadback
      ? [
          scope.temp(usage.MAP_READ | usage.COPY_DST, pixelBytes, "readback-line"),
          scope.temp(usage.MAP_READ | usage.COPY_DST, pixelBytes, "readback-tone"),
          scope.temp(usage.MAP_READ | usage.COPY_DST, pixelBytes, "readback-gi-fog"),
        ] as const
      : null;

    writeAlignedWebGpuBuffer(device.queue, uniformBuf, uniforms.buffer);
    writeAlignedWebGpuBuffer(device.queue, colorBuf, gbuffer.colorRgba);
    writeAlignedWebGpuBuffer(device.queue, depthBuf, gbuffer.depth);
    writeAlignedWebGpuBuffer(device.queue, normalBuf, gbuffer.normalRgba);

    const bindEntries: readonly (readonly [StudioBg3dWebGpuBufferLike, number])[] = [
      [uniformBuf, uniforms.byteLength], [colorBuf, pixelBytes], [depthBuf, pixelBytes], [normalBuf, pixelBytes],
      [outLineBuf, pixelBytes], [outToneBuf, pixelBytes], [outGiFogBuf, pixelBytes],
    ];
    const bindGroup = device.createBindGroup({
      label: `${label}:bind-group`,
      layout: pipelineRes.pipeline.getBindGroupLayout(0),
      entries: bindEntries.map(([buffer, size], binding) => ({ binding, resource: { buffer, offset: 0, size } })),
    });

    const encoder = device.createCommandEncoder({ label: `${label}:encoder` });
    const pass = encoder.beginComputePass({ label: `${label}:pass` });
    pass.setPipeline(pipelineRes.pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(capability.workgroups[0], capability.workgroups[1], capability.workgroups[2]);
    pass.end();
    if (staging) {
      encoder.copyBufferToBuffer(outLineBuf, 0, staging[0], 0, pixelBytes);
      encoder.copyBufferToBuffer(outToneBuf, 0, staging[1], 0, pixelBytes);
      encoder.copyBufferToBuffer(outGiFogBuf, 0, staging[2], 0, pixelBytes);
    }
    device.queue.submit([encoder.finish({ label: `${label}:commands` })]);

    let mainLineRgba: Uint8ClampedArray | null = null;
    let toneRgba: Uint8ClampedArray | null = null;
    let giFogHarmonyRgba: Uint8ClampedArray | null = null;
    if (staging) {
      const [lineBytes, toneBytes, giBytes] = await Promise.all([
        readbackWebGpuBufferBytes(staging[0], pixelBytes, usage.MAP_MODE_READ),
        readbackWebGpuBufferBytes(staging[1], pixelBytes, usage.MAP_MODE_READ),
        readbackWebGpuBufferBytes(staging[2], pixelBytes, usage.MAP_MODE_READ),
      ]);
      mainLineRgba = new Uint8ClampedArray(lineBytes.buffer, lineBytes.byteOffset, lineBytes.byteLength);
      toneRgba = new Uint8ClampedArray(toneBytes.buffer, toneBytes.byteOffset, toneBytes.byteLength);
      giFogHarmonyRgba = new Uint8ClampedArray(giBytes.buffer, giBytes.byteOffset, giBytes.byteLength);
    }

    return Object.freeze({
      status: "dispatched" as const, backend: "webgpu-compute" as const,
      entryPoint: STUDIO_BG3D_LIVE_INK_COMPUTE_ENTRY_POINT, width: gbuffer.width, height: gbuffer.height,
      workgroups: capability.workgroups,
      bufferBytes: Object.freeze({
        uniform: uniforms.byteLength, colorRgba: pixelBytes, depth: pixelBytes, normalRgba: pixelBytes,
        outMainLineRgba: pixelBytes, outToneRgba: pixelBytes, outGiFogHarmonyRgba: pixelBytes,
      }),
      mainLineRgba, toneRgba, giFogHarmonyRgba, readbackCompleted: staging !== null,
      warmPipelineHit: pipelineRes.warmPipelineHit, pooledBuffersReused: scope.getReusedCount(),
      autoFallbackOccurred: false as const,
    });
  } catch (error) {
    scope.markFailed();
    const detail = error instanceof Error ? error.message : String(error);
    return unavailableResult("dispatch-failed", `WebGPU Live Ink 컴퓨트 패스 실행 중 오류가 발생했어요: ${detail}`);
  } finally {
    scope.finish();
  }
}
