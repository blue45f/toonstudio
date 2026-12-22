/**
 * 3D 배경 정본(Canonical) LT 선 반응 멀티패스 WebGPU `@compute` 파이프라인.
 *
 * - 단일 WGSL 1.0 모듈(`@workgroup_size(16, 16, 1)`) 3엔트리포인트(`lt_luma_and_blur` →
 *   `lt_edges_and_ridge` → `lt_proximity_and_stroke`)로 정본 LT 수식을 GPU 가속한다.
 * - `StudioWebGpuDeviceComputePool`로 3개 파이프라인·버킷 버퍼를 재사용해 프레임 2+ 할당 0건을 유지한다.
 * - ADR-0018 준수: 미지원·손실·오류 시 타 엔진/CPU로 자동 폴백하지 않고 `status: "unavailable"`, `autoFallbackOccurred: false`를 반환한다.
 */
import {
  alignWebGpuBufferBytes, getOrCreateStudioWebGpuComputeDevicePool, getStudioWebGpuDevicePoolStats,
  isStudioWebGpuDeviceLost, readbackWebGpuBufferBytes, resolveStudioWebGpuBufferUsage, writeAlignedWebGpuBuffer,
  type StudioWebGpuDevicePoolStats, type StudioWebGpuPooledBufferLease,
} from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  collectWgslComputeEntryPoints, inspectWgslDelimiterBalance, scanWgslBindingDeclarations,
  stripWgslLineComments, type WgslScannedBindingDeclaration,
} from "../wasm64/runtime-bridge/wgsl-static-contract-utils";
import type { StudioBg3dDepthProjection } from "./studio-bg3d-depth-projection";
import { resolveStudioBg3dInteriorSuppression, studioBg3dLineNeedsDepth } from "./studio-bg3d-line-output-rules";
import type { StudioBg3dLineOutputSettings } from "./studio-bg3d-scene-document-types";
import type { StudioBg3dRasterWindow } from "./studio-bg3d-tile-plan";
import type {
  StudioBg3dWebGpuBufferLike, StudioBg3dWebGpuComputeDeviceLike, StudioBg3dWebGpuComputePipelineLike,
} from "./studio-bg3d-webgpu-live-ink-compute";

export const STUDIO_BG3D_CANONICAL_LT_WORKGROUP_X = 16 as const;
export const STUDIO_BG3D_CANONICAL_LT_WORKGROUP_Y = 16 as const;
export const STUDIO_BG3D_CANONICAL_LT_ENTRY_LUMA_BLUR = "lt_luma_and_blur" as const;
export const STUDIO_BG3D_CANONICAL_LT_ENTRY_EDGES_RIDGE = "lt_edges_and_ridge" as const;
export const STUDIO_BG3D_CANONICAL_LT_ENTRY_PROXIMITY_STROKE = "lt_proximity_and_stroke" as const;
export const STUDIO_BG3D_CANONICAL_LT_ENTRY_POINTS = Object.freeze([
  STUDIO_BG3D_CANONICAL_LT_ENTRY_LUMA_BLUR, STUDIO_BG3D_CANONICAL_LT_ENTRY_EDGES_RIDGE, STUDIO_BG3D_CANONICAL_LT_ENTRY_PROXIMITY_STROKE,
] as const);
export const STUDIO_BG3D_CANONICAL_LT_UNIFORM_BYTES = 112 as const;
export const STUDIO_BG3D_CANONICAL_LT_MIN_STORAGE_BUFFERS = 5 as const;
export const STUDIO_BG3D_CANONICAL_LT_MAX_PIXELS = 8_388_608 as const;
export const STUDIO_BG3D_CANONICAL_LT_FLAGS = Object.freeze({
  MASKED: 1 << 0, HAS_DEPTH: 1 << 1, DRAW_DEPTH: 1 << 2, INCLUDE_CREASES: 1 << 3, HAS_NORMAL: 1 << 4,
  HLR: 1 << 5, INTERIOR_SUPPRESSION: 1 << 6, TEXTURE_LINE: 1 << 7, PACK_INK_RGBA: 1 << 8, DIAGONAL_MIDPOINTS: 1 << 9,
} as const);

const SHADER_CACHE_KEY = "studio-bg3d-canonical-lt-compute-shader";
const EXPECTED_BINDINGS = Object.freeze([
  [0, "uniform", "uParams"], [1, "read", "srcColorRgba"], [2, "read", "srcDepth"], [3, "read", "srcNormalRgba"],
  [4, "read_write", "lumaField"], [5, "read_write", "edgeField"], [6, "read_write", "main_response_u32"],
  [7, "read_write", "texture_response_u32"], [8, "read_write", "packed_ink_rgba"],
] as const);

/** 정본 LT 3단계 WebGPU `@compute @workgroup_size(16, 16, 1)` WGSL 1.0 셰이더. */
export const WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE = /* wgsl */ `
struct CanonicalLtUniforms {
  width: u32, height: u32, flags: u32, blurRadii: u32,
  threshold: f32, softness: f32, depthThreshold: f32, creaseCos: f32,
  lineStrength: f32, exteriorOutlineStrength: f32, depthContourStrength: f32, depthCreaseStrength: f32,
  orthoOffset: f32, suppressionStrength: f32, widthPx: f32, inwardWidthPx: f32,
  textureWidthPx: f32, separationWidthPx: f32, textureThreshold: f32, textureSoftness: f32,
  textureLineStrength: f32, alphaEdgeFloor: f32, padA: f32, padB: f32,
  inkColorRgba: vec4<f32>,
};
@group(0) @binding(0) var<uniform> uParams: CanonicalLtUniforms;
@group(0) @binding(1) var<storage, read> srcColorRgba: array<u32>;
@group(0) @binding(2) var<storage, read> srcDepth: array<f32>;
@group(0) @binding(3) var<storage, read> srcNormalRgba: array<u32>;
@group(0) @binding(4) var<storage, read_write> lumaField: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> edgeField: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> main_response_u32: array<u32>;
@group(0) @binding(7) var<storage, read_write> texture_response_u32: array<u32>;
@group(0) @binding(8) var<storage, read_write> packed_ink_rgba: array<u32>;

const TAN_22_5: f32 = 0.41421356;
const MIN_DEPTH_RANGE: f32 = 0.0009765625;
const LARGE_DISCONTINUITY: f32 = 0.125;
const SQRT1_2: f32 = 0.70710678;
var<private> NEIGHBOR_DX: array<i32, 8> = array<i32, 8>(-1, 1, 0, 0, -1, 1, -1, 1);
var<private> NEIGHBOR_DY: array<i32, 8> = array<i32, 8>(0, 0, -1, 1, -1, -1, 1, 1);

fn unpack_rgba8(p: u32) -> vec4<f32> { return vec4<f32>(f32(p & 255u), f32((p >> 8u) & 255u), f32((p >> 16u) & 255u), f32((p >> 24u) & 255u)) / 255.0; }
fn pack_rgba8(c: vec4<f32>) -> u32 { let q = vec4<u32>(round(clamp(c, vec4<f32>(0.0), vec4<f32>(1.0)) * 255.0)); return q.r | (q.g << 8u) | (q.b << 16u) | (q.a << 24u); }
fn rec709_luma(rgb: vec3<f32>) -> f32 { return dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722)); }
fn smooth_resp(val: f32, thresh: f32, soft: f32) -> f32 { let t = clamp((val - thresh) / max(soft, 0.000001), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
fn clamp_idx(qx: i32, qy: i32) -> u32 { return u32(clamp(qy, 0, i32(uParams.height) - 1)) * uParams.width + u32(clamp(qx, 0, i32(uParams.width) - 1)); }
fn depth_range(center: f32) -> f32 { return select(max(MIN_DEPTH_RANGE, 1.0 - center), max(0.0000001, center + uParams.orthoOffset), uParams.orthoOffset >= 0.0); }
fn stroke_cov(dist: f32, widthPx: f32) -> f32 { let g = clamp(max(widthPx, 1.0) * 0.5 + 0.5 - dist, 0.0, 1.0); return select(g, g * widthPx, widthPx < 1.0); }
fn stroke_reach(widthPx: f32) -> i32 { return max(0, i32(ceil(max(widthPx, 1.0) * 0.5 + 0.5)) - 1); }

fn box_blur_rgba_luma(x: i32, y: i32, radius: i32, masked: bool) -> f32 {
  if (radius <= 0) { return rec709_luma(unpack_rgba8(srcColorRgba[clamp_idx(x, y)]).rgb); }
  var lSum = 0.0; var wSum = 0.0;
  for (var dy: i32 = -radius; dy <= radius; dy = dy + 1) {
    for (var dx: i32 = -radius; dx <= radius; dx = dx + 1) {
      let c = unpack_rgba8(srcColorRgba[clamp_idx(x + dx, y + dy)]);
      let w = select(1.0, c.a, masked); lSum = lSum + rec709_luma(c.rgb) * w; wSum = wSum + w;
    }
  }
  return select(0.0, lSum / wSum, wSum > 0.0);
}

@compute @workgroup_size(16, 16, 1)
fn lt_luma_and_blur(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= uParams.width || gid.y >= uParams.height) { return; }
  let x = i32(gid.x); let y = i32(gid.y); let idx = gid.y * uParams.width + gid.x;
  let masked = (uParams.flags & 1u) != 0u; let texEnabled = (uParams.flags & 128u) != 0u;
  let smoothR = i32(uParams.blurRadii & 65535u); let texR = i32((uParams.blurRadii >> 16u) & 65535u);
  let center = unpack_rgba8(srcColorRgba[idx]); let rawLuma = rec709_luma(center.rgb);
  let blurredLuma = select(box_blur_rgba_luma(x, y, smoothR, masked), rawLuma, smoothR <= 0);
  var texAvg = blurredLuma;
  if (texEnabled && texR != smoothR) { texAvg = box_blur_rgba_luma(x, y, texR, masked); }
  lumaField[idx] = vec4<f32>(rawLuma, blurredLuma, texAvg, center.a);
}

fn sample_luma_ch(qx: i32, qy: i32, fallback: f32, useAlpha: bool, ignoreTrans: bool) -> f32 {
  let s = lumaField[clamp_idx(qx, qy)];
  if (useAlpha) { return s.w; }
  return select(s.y, fallback, ignoreTrans && s.w <= 0.0);
}
fn sobel_3x3(qx: i32, qy: i32, fallback: f32, useAlpha: bool, ignoreTrans: bool) -> vec2<f32> {
  let tl = sample_luma_ch(qx - 1, qy - 1, fallback, useAlpha, ignoreTrans); let tc = sample_luma_ch(qx, qy - 1, fallback, useAlpha, ignoreTrans); let tr = sample_luma_ch(qx + 1, qy - 1, fallback, useAlpha, ignoreTrans);
  let ml = sample_luma_ch(qx - 1, qy, fallback, useAlpha, ignoreTrans); let mr = sample_luma_ch(qx + 1, qy, fallback, useAlpha, ignoreTrans);
  let bl = sample_luma_ch(qx - 1, qy + 1, fallback, useAlpha, ignoreTrans); let bc = sample_luma_ch(qx, qy + 1, fallback, useAlpha, ignoreTrans); let br = sample_luma_ch(qx + 1, qy + 1, fallback, useAlpha, ignoreTrans);
  return vec2<f32>(-tl + tr - 2.0 * ml + 2.0 * mr - bl + br, -tl - 2.0 * tc - tr + bl + 2.0 * bc + br);
}
fn sobel_mag_sector(qx: i32, qy: i32, ignoreTrans: bool) -> vec2<f32> {
  let c = lumaField[clamp_idx(qx, qy)]; if (c.w <= 0.0) { return vec2<f32>(0.0, 0.0); }
  let g = sobel_3x3(qx, qy, c.y, false, ignoreTrans);
  let mag = clamp(sqrt(dot(g, g)) * 0.25, 0.0, 1.0); let ax = abs(g.x); let ay = abs(g.y);
  var sec = 3.0;
  if (ay <= ax * TAN_22_5) { sec = 0.0; } else if (ax <= ay * TAN_22_5) { sec = 1.0; } else if (g.x * g.y > 0.0) { sec = 2.0; }
  return vec2<f32>(mag, sec);
}
fn eval_ridge(qx: i32, qy: i32, ignoreTrans: bool) -> vec2<f32> {
  let ms = sobel_mag_sector(qx, qy, ignoreTrans); if (ms.x <= uParams.threshold) { return vec2<f32>(ms.x, 0.0); }
  var dx: i32 = 1; var dy: i32 = -1;
  if (ms.y < 0.5) { dx = 1; dy = 0; } else if (ms.y < 1.5) { dx = 0; dy = 1; } else if (ms.y < 2.5) { dx = 1; dy = 1; }
  let prevM = sobel_mag_sector(qx - dx, qy - dy, ignoreTrans).x; let nextM = sobel_mag_sector(qx + dx, qy + dy, ignoreTrans).x;
  return vec2<f32>(ms.x, select(0.0, 1.0, ms.x >= prevM && ms.x > nextM));
}
fn sample_depth_channels(qx: i32, qy: i32) -> vec3<f32> {
  if (qx <= 0 || qy <= 0 || qx >= i32(uParams.width) - 1 || qy >= i32(uParams.height) - 1) { return vec3<f32>(0.0); }
  let w = uParams.width; let idx = u32(qy) * w + u32(qx); let c = srcDepth[idx]; let invR = 1.0 / depth_range(c);
  let dL = (srcDepth[idx - 1u] - c) * invR; let dR = (srcDepth[idx + 1u] - c) * invR;
  let dU = (srcDepth[idx - w] - c) * invR; let dD = (srcDepth[idx + w] - c) * invR;
  let dUl = (srcDepth[idx - w - 1u] - c) * invR * SQRT1_2; let dDr = (srcDepth[idx + w + 1u] - c) * invR * SQRT1_2;
  let dUr = (srcDepth[idx - w + 1u] - c) * invR * SQRT1_2; let dDl = (srcDepth[idx + w - 1u] - c) * invR * SQRT1_2;
  let farther = max(0.0, max(max(max(dL, dR), max(dU, dD)), max(max(dUl, dDr), max(dUr, dDl))));
  let nearer = max(0.0, max(max(max(-dL, -dR), max(-dU, -dD)), max(max(-dUl, -dDr), max(-dUr, -dDl))));
  let curv = max(max(abs(dL + dR), abs(dU + dD)), max(abs(dUl + dDr), abs(dUr + dDl)));
  let contour = clamp(max(0.0, farther - nearer), 0.0, 1.0); let occluded = clamp(max(0.0, nearer - farther), 0.0, 1.0);
  let crease = select(0.0, clamp(curv, 0.0, 1.0), max(farther, nearer) < LARGE_DISCONTINUITY || contour > 0.0);
  return round(vec3<f32>(contour, crease, occluded) * 255.0) / 255.0;
}
fn nearest_depth_neighbor(qx: i32, qy: i32) -> vec2<i32> {
  let w = i32(uParams.width); let h = i32(uParams.height);
  var bestX: i32 = -1; var bestY: i32 = -1; var bestZ = srcDepth[u32(qy) * uParams.width + u32(qx)];
  for (var k: u32 = 0u; k < 8u; k = k + 1u) {
    let nx = qx + NEIGHBOR_DX[k]; let ny = qy + NEIGHBOR_DY[k];
    if (nx < 0 || nx >= w || ny < 0 || ny >= h) { continue; }
    let z = srcDepth[u32(ny) * uParams.width + u32(nx)];
    if (z < bestZ) { bestZ = z; bestX = nx; bestY = ny; }
  }
  return vec2<i32>(bestX, bestY);
}
fn check_normal_pair(idxA: u32, idxB: u32, tieSelfWins: bool) -> f32 {
  let pA = unpack_rgba8(srcNormalRgba[idxA]); let pB = unpack_rgba8(srcNormalRgba[idxB]);
  let zA = srcDepth[idxA]; let zB = srcDepth[idxB];
  if (pA.a <= 0.0 || pB.a <= 0.0 || zA >= 1.0 || zB >= 1.0 || abs(zA - zB) > LARGE_DISCONTINUITY * depth_range(min(zA, zB))) { return 0.0; }
  let nA = pA.xyz * 2.0 - vec3<f32>(1.0); let nB = pB.xyz * 2.0 - vec3<f32>(1.0);
  let prod = sqrt(dot(nA, nA) * dot(nB, nB)); if (prod <= 0.00001) { return 0.0; }
  return select(0.0, 1.0, clamp(dot(nA, nB) / prod, -1.0, 1.0) < uParams.creaseCos - 0.0001 && select(zA < zB, zA <= zB, tieSelfWins));
}

@compute @workgroup_size(16, 16, 1)
fn lt_edges_and_ridge(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= uParams.width || gid.y >= uParams.height) { return; }
  let x = i32(gid.x); let y = i32(gid.y); let idx = gid.y * uParams.width + gid.x;
  if (lumaField[idx].w <= 0.0) { edgeField[idx] = vec4<f32>(0.0, 0.0, 0.0, 1.0); return; }
  let hasDepth = (uParams.flags & 2u) != 0u; let drawDepth = (uParams.flags & 4u) != 0u;
  let includeCreases = (uParams.flags & 8u) != 0u; let hasNormal = (uParams.flags & 16u) != 0u;
  let hlrEnabled = (uParams.flags & 32u) != 0u;
  let ignoreTrans = ((uParams.flags & 1u) != 0u) && ((uParams.blurRadii & 65535u) == 0u);
  var dCh = vec3<f32>(0.0); if (hasDepth) { dCh = sample_depth_channels(x, y); }
  let occVis = select(1.0, 1.0 - smooth_resp(dCh.z, uParams.depthThreshold, uParams.softness), hlrEnabled && hasDepth);
  let selfRidge = eval_ridge(x, y, ignoreTrans); var rMag = selfRidge.x; var isRidge = selfRidge.y > 0.5;
  if (hlrEnabled && hasDepth) {
    if (isRidge && occVis < 1.0 && nearest_depth_neighbor(x, y).x >= 0) { rMag = rMag * occVis; if (rMag <= 0.0) { isRidge = false; } }
    var relocated = 0.0; let w = i32(uParams.width); let h = i32(uParams.height);
    for (var k: u32 = 0u; k < 8u; k = k + 1u) {
      let nx = x + NEIGHBOR_DX[k]; let ny = y + NEIGHBOR_DY[k];
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) { continue; }
      let nd = sample_depth_channels(nx, ny); if (nd.z <= 0.0) { continue; }
      let nVis = 1.0 - smooth_resp(nd.z, uParams.depthThreshold, uParams.softness); if (nVis >= 1.0) { continue; }
      let nDest = nearest_depth_neighbor(nx, ny);
      if (nDest.x == x && nDest.y == y) { let nr = eval_ridge(nx, ny, ignoreTrans); if (nr.y > 0.5) { relocated = max(relocated, nr.x * (1.0 - nVis)); } }
    }
    if (relocated > 0.0) { rMag = select(relocated, max(rMag, relocated), isRidge); isRidge = true; }
  }
  let lumaEdge = select(0.0, smooth_resp(rMag, uParams.threshold, uParams.softness), isRidge);
  let aG = sobel_3x3(x, y, 0.0, true, false); let aGrad = clamp(sqrt(dot(aG, aG)) * 0.25, 0.0, 1.0);
  let extEv = select(0.0, aGrad, aGrad > uParams.alphaEdgeFloor);
  let dContourEv = select(0.0, smooth_resp(dCh.x, uParams.depthThreshold, uParams.softness), hasDepth);
  let dContourEdge = select(0.0, dContourEv * uParams.depthContourStrength, drawDepth);
  let dCreaseEdge = select(0.0, smooth_resp(dCh.y, uParams.depthThreshold, uParams.softness) * uParams.depthCreaseStrength, drawDepth && includeCreases);
  var nEdge = 0.0;
  if (hasNormal && hasDepth) {
    var nc = 0.0;
    if (x + 1 < i32(uParams.width)) { nc = max(nc, check_normal_pair(idx, idx + 1u, true)); }
    if (y + 1 < i32(uParams.height)) { nc = max(nc, check_normal_pair(idx, idx + uParams.width, true)); }
    if (x > 0) { nc = max(nc, check_normal_pair(idx, idx - 1u, false)); }
    if (y > 0) { nc = max(nc, check_normal_pair(idx, idx - uParams.width, false)); }
    nEdge = nc * uParams.depthCreaseStrength;
  }
  edgeField[idx] = vec4<f32>(
    clamp(max(extEv * uParams.exteriorOutlineStrength, dContourEdge) * uParams.lineStrength, 0.0, 1.0),
    clamp(max(lumaEdge, max(dCreaseEdge, nEdge)) * uParams.lineStrength, 0.0, 1.0),
    clamp(max(extEv, dContourEv), 0.0, 1.0), occVis,
  );
}

fn outline_proximity(qx: i32, qy: i32) -> f32 {
  let w = i32(uParams.width); let h = i32(uParams.height); var best = 0.0;
  for (var dy: i32 = -3; dy <= 3; dy = dy + 1) {
    let ny = qy + dy; if (ny < 0 || ny >= h) { continue; }
    let wy = 1.0 - f32(abs(dy)) * 0.25;
    for (var dx: i32 = -3; dx <= 3; dx = dx + 1) {
      let nx = qx + dx; if (nx < 0 || nx >= w) { continue; }
      best = max(best, edgeField[u32(ny) * uParams.width + u32(nx)].z * (1.0 - f32(abs(dx)) * 0.25) * wy);
    }
  }
  return clamp(best, 0.0, 1.0);
}
fn eval_thin_main(qx: i32, qy: i32, suppressActive: bool) -> f32 {
  let e = edgeField[u32(qy) * uParams.width + u32(qx)]; var inner = e.y;
  if (suppressActive && inner > 0.0) { inner = inner * (1.0 - uParams.suppressionStrength * (1.0 - outline_proximity(qx, qy))); }
  return max(e.x, inner);
}
fn eval_thin_texture(qx: i32, qy: i32, masked: bool, suppressActive: bool) -> f32 {
  let idx = u32(qy) * uParams.width + u32(qx); let lf = lumaField[idx]; if (lf.w <= 0.0) { return 0.0; }
  let c = lf.x; let sL = lumaField[clamp_idx(qx - 1, qy)]; let sR = lumaField[clamp_idx(qx + 1, qy)];
  let sU = lumaField[clamp_idx(qx, qy - 1)]; let sD = lumaField[clamp_idx(qx, qy + 1)];
  let lap = abs(c * 4.0 - select(sL.x, c, masked && sL.w <= 0.0) - select(sR.x, c, masked && sR.w <= 0.0)
    - select(sU.x, c, masked && sU.w <= 0.0) - select(sD.x, c, masked && sD.w <= 0.0));
  let rawResp = smooth_resp(clamp(max(abs(c - lf.z) * 3.0, lap * 0.5), 0.0, 1.0), uParams.textureThreshold, uParams.textureSoftness);
  if (rawResp <= 0.0) { return 0.0; }
  let w = i32(uParams.width); let h = i32(uParams.height); let sepR = stroke_reach(uParams.separationWidthPx); var sep = 0.0;
  for (var dy: i32 = -sepR; dy <= sepR; dy = dy + 1) {
    let sy = qy + dy; if (sy < 0 || sy >= h) { continue; }
    for (var dx: i32 = -sepR; dx <= sepR; dx = dx + 1) {
      let sx = qx + dx; if (sx < 0 || sx >= w) { continue; }
      let cov = stroke_cov(sqrt(f32(dx * dx + dy * dy)), uParams.separationWidthPx); if (cov <= 0.0) { continue; }
      let se = edgeField[u32(sy) * uParams.width + u32(sx)]; sep = max(sep, max(se.x, se.y) * cov);
    }
  }
  return clamp(rawResp * (1.0 - sep * 0.85) * uParams.textureLineStrength * uParams.lineStrength
    * select(1.0, 1.0 - uParams.suppressionStrength, suppressActive) * edgeField[idx].w, 0.0, 1.0);
}

@compute @workgroup_size(16, 16, 1)
fn lt_proximity_and_stroke(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= uParams.width || gid.y >= uParams.height) { return; }
  let x = i32(gid.x); let y = i32(gid.y); let w = i32(uParams.width); let h = i32(uParams.height);
  let idx = gid.y * uParams.width + gid.x;
  let masked = (uParams.flags & 1u) != 0u; let suppressActive = (uParams.flags & 64u) != 0u;
  let texEnabled = (uParams.flags & 128u) != 0u; let packInk = (uParams.flags & 256u) != 0u;
  let useMidpoints = (uParams.flags & 512u) != 0u;
  var mainBest = 0.0;
  if (uParams.lineStrength > 0.0) {
    let reach = stroke_reach(uParams.widthPx);
    for (var dy: i32 = -reach; dy <= reach; dy = dy + 1) {
      let sy = y + dy; if (sy < 0 || sy >= h) { continue; }
      for (var dx: i32 = -reach; dx <= reach; dx = dx + 1) {
        let sx = x + dx; if (sx < 0 || sx >= w) { continue; }
        let cov = stroke_cov(sqrt(f32(dx * dx + dy * dy)), uParams.widthPx); if (cov <= 0.0) { continue; }
        let ef = edgeField[u32(sy) * uParams.width + u32(sx)]; if (ef.x <= 0.0 && ef.y <= 0.0) { continue; }
        mainBest = max(mainBest, eval_thin_main(sx, sy, suppressActive) * cov);
      }
    }
    if (useMidpoints) {
      let mReach = reach + 1;
      for (var dy: i32 = -mReach; dy <= reach; dy = dy + 1) {
        let sy = y + dy; if (sy < 0 || sy + 1 >= h) { continue; }
        let fy = f32(dy) + 0.5;
        for (var dx: i32 = -mReach; dx <= reach; dx = dx + 1) {
          let sx = x + dx; if (sx < 0 || sx + 1 >= w) { continue; }
          let fx = f32(dx) + 0.5;
          let cov = stroke_cov(sqrt(fx * fx + fy * fy), uParams.widthPx); if (cov <= 0.0) { continue; }
          let c00 = eval_thin_main(sx, sy, suppressActive); let c11 = eval_thin_main(sx + 1, sy + 1, suppressActive);
          if (c00 > 0.0 && c11 > 0.0) { mainBest = max(mainBest, 0.5 * (c00 + c11) * cov); }
          let c10 = eval_thin_main(sx + 1, sy, suppressActive); let c01 = eval_thin_main(sx, sy + 1, suppressActive);
          if (c10 > 0.0 && c01 > 0.0) { mainBest = max(mainBest, 0.5 * (c10 + c01) * cov); }
        }
      }
    }
  }
  main_response_u32[idx] = u32(round(clamp(mainBest, 0.0, 1.0) * 255.0));
  var texBest = 0.0;
  if (texEnabled && uParams.lineStrength > 0.0) {
    let tReach = stroke_reach(uParams.textureWidthPx);
    for (var dy: i32 = -tReach; dy <= tReach; dy = dy + 1) {
      let sy = y + dy; if (sy < 0 || sy >= h) { continue; }
      for (var dx: i32 = -tReach; dx <= tReach; dx = dx + 1) {
        let sx = x + dx; if (sx < 0 || sx >= w) { continue; }
        let cov = stroke_cov(sqrt(f32(dx * dx + dy * dy)), uParams.textureWidthPx); if (cov <= 0.0) { continue; }
        texBest = max(texBest, eval_thin_texture(sx, sy, masked, suppressActive) * cov);
      }
    }
    texture_response_u32[idx] = u32(round(clamp(texBest, 0.0, 1.0) * 255.0));
  }
  if (packInk) {
    let inkAlpha = clamp(max(mainBest, texBest) * lumaField[idx].w, 0.0, 1.0);
    packed_ink_rgba[idx] = select(0u, pack_rgba8(vec4<f32>(uParams.inkColorRgba.rgb, inkAlpha)), inkAlpha > 0.001);
  }
}
`;

export interface StudioBg3dCanonicalLtWebGpuInput {
  readonly width: number; readonly height: number; readonly rgba: Uint8Array | Uint8ClampedArray;
  readonly depth?: Float32Array | null; readonly normalRgba?: Uint8Array | Uint8ClampedArray | null;
  readonly depthProjection?: StudioBg3dDepthProjection; readonly window?: StudioBg3dRasterWindow;
}
export interface StudioBg3dCanonicalLtWebGpuOptions {
  readonly device: StudioBg3dWebGpuComputeDeviceLike | null | undefined;
  readonly input: StudioBg3dCanonicalLtWebGpuInput; readonly line: StudioBg3dLineOutputSettings;
  readonly masked?: boolean; readonly diagonalMidpoints?: boolean; readonly packInkRgba?: boolean;
  readonly readback?: boolean; readonly useDevicePool?: boolean; readonly label?: string;
}
export interface StudioBg3dCanonicalLtWgslValidation {
  readonly valid: boolean; readonly entryPoints: readonly string[];
  readonly workgroupSize: readonly [number, number, number] | null;
  readonly uniformByteLength: number; readonly bindings: readonly WgslScannedBindingDeclaration[];
  readonly errors: readonly string[];
}
export type StudioBg3dCanonicalLtUnavailableReason =
  | "device-missing" | "device-interface-incomplete" | "device-lost" | "invalid-dimensions"
  | "buffer-length-mismatch" | "capability-mismatch" | "shader-contract-invalid" | "dispatch-failed";
export interface StudioBg3dCanonicalLtPoolSnapshot {
  readonly pipelineHits: number; readonly pipelineMisses: number; readonly bufferHits: number; readonly bufferMisses: number;
  readonly activeBuffers: number; readonly idleBuffers: number; readonly warmPipelineHits: number;
  readonly pooledBuffersReused: number; readonly newBuffersAllocated: number;
}
export type StudioBg3dCanonicalLtWebGpuResult =
  | {
      readonly status: "dispatched"; readonly backend: "webgpu-compute";
      readonly entryPoints: typeof STUDIO_BG3D_CANONICAL_LT_ENTRY_POINTS;
      readonly width: number; readonly height: number; readonly workgroups: readonly [number, number, 1];
      readonly main: Uint8ClampedArray | null; readonly texture: Uint8ClampedArray | null;
      readonly packedInkRgba: Uint8ClampedArray | null; readonly readbackCompleted: boolean;
      readonly poolStats: StudioBg3dCanonicalLtPoolSnapshot; readonly autoFallbackOccurred: false;
    }
  | {
      readonly status: "unavailable"; readonly backend: "webgpu-compute";
      readonly reason: StudioBg3dCanonicalLtUnavailableReason; readonly messageKo: string;
      readonly entryPoints: typeof STUDIO_BG3D_CANONICAL_LT_ENTRY_POINTS; readonly workgroups: null;
      readonly poolStats: StudioWebGpuDevicePoolStats | null; readonly autoFallbackOccurred: false;
    };

const clampNum = (v: number, min: number, max: number): number => (!Number.isFinite(v) ? min : v < min ? min : v > max ? max : v);
const parseHexRgb01 = (hex: string | undefined): readonly [number, number, number] =>
  !hex || !/^#[0-9a-fA-F]{6}$/u.test(hex) ? [0.06, 0.07, 0.09]
    : [Number.parseInt(hex.slice(1, 3), 16) / 255, Number.parseInt(hex.slice(3, 5), 16) / 255, Number.parseInt(hex.slice(5, 7), 16) / 255];
const detectTransparency = (rgba: Uint8Array | Uint8ClampedArray): boolean => {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return true;
  return false;
};
/** 16×16 워크그룹 디스패치 차원을 계산한다. */
export const computeStudioBg3dCanonicalLtWorkgroups = (width: number, height: number): readonly [number, number, 1] =>
  Object.freeze([Math.ceil(Math.max(1, Math.floor(width)) / 16), Math.ceil(Math.max(1, Math.floor(height)) / 16), 1 as const] as const);

/** `CanonicalLtUniforms`(112B, 16바이트 정렬) 유니폼 버퍼를 패킹한다. */
export function packStudioBg3dCanonicalLtUniforms(options: {
  readonly width: number; readonly height: number; readonly line: StudioBg3dLineOutputSettings;
  readonly masked: boolean; readonly hasDepth: boolean; readonly hasNormal: boolean;
  readonly depthProjection?: StudioBg3dDepthProjection; readonly window?: StudioBg3dRasterWindow;
  readonly diagonalMidpoints: boolean; readonly packInkRgba: boolean;
}): { readonly buffer: ArrayBuffer; readonly u32View: Uint32Array; readonly f32View: Float32Array; readonly byteLength: typeof STUDIO_BG3D_CANONICAL_LT_UNIFORM_BYTES } {
  const { width, height, line, masked, hasDepth, hasNormal, depthProjection, window: win, diagonalMidpoints, packInkRgba } = options;
  const fullH = win?.fullHeight ?? height; const maxDim = Math.max(win?.fullWidth ?? width, fullH);
  const scaleFactor = line.scaleAwareAccuracy ? clampNum(Math.sqrt(640 / maxDim), 0.65, 1.35) : 1;
  const threshold = (0.16 - line.accuracy * 0.12) * scaleFactor;
  const suppression = resolveStudioBg3dInteriorSuppression(line);
  const widthScale = line.widthReferenceHeight ? fullH / line.widthReferenceHeight : 1;
  const widthPx = clampNum(line.widthPx * widthScale, 0.25, 16);
  const smoothR = clampNum(Math.round(line.smoothing * 2), 0, 2); const texR = line.smoothing > 0.66 ? 2 : 1;
  const orthoOffset = depthProjection?.kind === "orthographic" && depthProjection.farMeters > depthProjection.nearMeters
    ? depthProjection.nearMeters / (depthProjection.farMeters - depthProjection.nearMeters) : -1;
  const F = STUDIO_BG3D_CANONICAL_LT_FLAGS;
  const flags = (masked ? F.MASKED : 0) | (hasDepth ? F.HAS_DEPTH : 0)
    | ((line.depthEnabled || line.distanceWidth != null) && hasDepth ? F.DRAW_DEPTH : 0)
    | (line.depthEnabled && !line.depthOutlineOnly && !hasNormal ? F.INCLUDE_CREASES : 0)
    | (hasNormal ? F.HAS_NORMAL : 0) | (line.hiddenLineRemoval && hasDepth ? F.HLR : 0)
    | (suppression.active ? F.INTERIOR_SUPPRESSION : 0)
    | (line.textureLineEnabled && line.textureLineStrength > 0 ? F.TEXTURE_LINE : 0)
    | (packInkRgba ? F.PACK_INK_RGBA : 0) | (diagonalMidpoints ? F.DIAGONAL_MIDPOINTS : 0);
  const inkRgb = parseHexRgb01(line.color);
  const buffer = new ArrayBuffer(STUDIO_BG3D_CANONICAL_LT_UNIFORM_BYTES);
  const u32View = new Uint32Array(buffer); const f32View = new Float32Array(buffer);
  u32View.set([width >>> 0, height >>> 0, flags >>> 0, ((texR << 16) | smoothR) >>> 0], 0);
  f32View.set([
    threshold, 0.22 - line.accuracy * 0.1, threshold * 0.5, Math.cos((line.creaseAngleDegrees * Math.PI) / 180),
    line.enabled ? clampNum(line.strength, 0, 1) : 0, clampNum(line.exteriorOutlineStrength, 0, 1),
    line.depthEnabled ? clampNum(line.depthStrength, 0, 1) : clampNum(line.exteriorOutlineStrength, 0, 1), clampNum(line.depthStrength, 0, 1),
    orthoOffset, suppression.active ? clampNum(suppression.strength, 0, 1) : 0, widthPx, clampNum(Math.max(widthPx, 2 * widthPx - 1), 0.25, 16),
    clampNum(Math.max(1, line.widthPx - 2) * widthScale, 0.25, 16), clampNum(Math.min(8, Math.max(3, line.widthPx + 2)) * widthScale, 1, 16),
    0.012 + (line.creaseAngleDegrees / 180) * 0.2 + line.smoothing * 0.025 + (1 - line.accuracy) * 0.035,
    0.08 + line.smoothing * 0.08, clampNum(line.textureLineStrength, 0, 1), 0.01, 0, 0, inkRgb[0], inkRgb[1], inkRgb[2], 1,
  ], 4);
  return { buffer, u32View, f32View, byteLength: STUDIO_BG3D_CANONICAL_LT_UNIFORM_BYTES };
}

/** `WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE`의 3엔트리포인트·16×16 워크그룹·바인딩 정적 계약을 검증한다. */
export function validateStudioBg3dCanonicalLtWgsl(source: string = WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE): StudioBg3dCanonicalLtWgslValidation {
  const errors: string[] = []; const stripped = stripWgslLineComments(source);
  const balance = inspectWgslDelimiterBalance(stripped);
  if (!balance.balanced) errors.push(`WGSL 괄호 불균형: unexpectedCloser=${String(balance.unexpectedCloser)}, unclosed=${balance.unclosedCount}`);
  const entryPoints = collectWgslComputeEntryPoints(stripped, { requireWorkgroup3D: true });
  for (const ep of STUDIO_BG3D_CANONICAL_LT_ENTRY_POINTS) if (!entryPoints.includes(ep)) errors.push(`필수 @compute 엔트리포인트 누락: ${ep}`);
  const wgMatches = [...stripped.matchAll(/@workgroup_size\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gu)];
  const workgroupSize: readonly [number, number, number] | null = wgMatches[0] ? [Number(wgMatches[0][1]), Number(wgMatches[0][2]), Number(wgMatches[0][3])] : null;
  if (wgMatches.length !== 3 || !wgMatches.every((m) => Number(m[1]) === 16 && Number(m[2]) === 16 && Number(m[3]) === 1)) errors.push("모든 엔트리포인트는 @workgroup_size(16, 16, 1)이어야 합니다.");
  const bindings = scanWgslBindingDeclarations(stripped, { requireBufferVarSpace: true });
  for (const decl of bindings) if (decl.duplicate) errors.push(`중복 바인딩 선언 감지: @group(${decl.group}) @binding(${decl.binding})`);
  for (const [binding, accessMode, name] of EXPECTED_BINDINGS) {
    const matched = bindings.find((d) => d.group === 0 && d.binding === binding);
    if (!matched || matched.accessMode !== accessMode || matched.name !== name) errors.push(`바인딩 @binding(${binding}) ${name} 계약 불일치`);
  }
  return Object.freeze({ valid: errors.length === 0, entryPoints: Object.freeze(entryPoints), workgroupSize, uniformByteLength: STUDIO_BG3D_CANONICAL_LT_UNIFORM_BYTES, bindings: Object.freeze(bindings), errors: Object.freeze(errors) });
}
const unavailable = (reason: StudioBg3dCanonicalLtUnavailableReason, messageKo: string, device?: StudioBg3dWebGpuComputeDeviceLike | null): StudioBg3dCanonicalLtWebGpuResult => Object.freeze({
  status: "unavailable" as const, backend: "webgpu-compute" as const, reason, messageKo,
  entryPoints: STUDIO_BG3D_CANONICAL_LT_ENTRY_POINTS, workgroups: null,
  poolStats: device ? getStudioWebGpuDevicePoolStats(device) : null, autoFallbackOccurred: false as const,
});
function unpackU32BytesToClamped(raw: Uint8Array<ArrayBuffer>, pixelCount: number): Uint8ClampedArray {
  const u32 = new Uint32Array(raw.buffer, raw.byteOffset, pixelCount); const out = new Uint8ClampedArray(pixelCount);
  for (let i = 0; i < pixelCount; i += 1) out[i] = u32[i]!; return out;
}
function checkDispatchPreconditions(
  device: StudioBg3dWebGpuComputeDeviceLike | null | undefined, input: StudioBg3dCanonicalLtWebGpuInput,
): { readonly ok: true; readonly wg: readonly [number, number, 1] } | { readonly ok: false; readonly result: StudioBg3dCanonicalLtWebGpuResult } {
  if (!device) return { ok: false, result: unavailable("device-missing", "WebGPU 장치가 준비되지 않아 정본 LT GPU 컴퓨트를 실행할 수 없어요.") };
  if (isStudioWebGpuDeviceLost(device)) return { ok: false, result: unavailable("device-lost", "손실된 WebGPU 장치에서는 정본 LT 컴퓨트를 실행할 수 없어요.", device) };
  if (typeof device.createShaderModule !== "function"
    || (typeof device.createComputePipeline !== "function" && typeof device.createComputePipelineAsync !== "function")
    || typeof device.createBuffer !== "function" || typeof device.createBindGroup !== "function"
    || typeof device.createCommandEncoder !== "function" || !device.queue
    || typeof device.queue.writeBuffer !== "function" || typeof device.queue.submit !== "function") {
    return { ok: false, result: unavailable("device-interface-incomplete", "전달된 WebGPU 장치에 필수 컴퓨트 API가 누락되어 있어요.", device) };
  }
  const { width, height } = input; const pixelCount = width * height;
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1 || pixelCount > STUDIO_BG3D_CANONICAL_LT_MAX_PIXELS) {
    return { ok: false, result: unavailable("invalid-dimensions", "정본 LT 컴퓨트 해상도가 유효 범위를 벗어났어요.", device) };
  }
  const pixelBytes = pixelCount * 4; const vec4Bytes = pixelCount * 16;
  if (!(input.rgba instanceof Uint8Array || input.rgba instanceof Uint8ClampedArray) || input.rgba.length !== pixelBytes
    || (input.depth != null && (!(input.depth instanceof Float32Array) || input.depth.length !== pixelCount))
    || (input.normalRgba != null && (!(input.normalRgba instanceof Uint8Array || input.normalRgba instanceof Uint8ClampedArray) || input.normalRgba.length !== pixelBytes))) {
    return { ok: false, result: unavailable("buffer-length-mismatch", "RGBA·깊이·법선 입력 형식 또는 길이가 해상도와 일치하지 않아요.", device) };
  }
  const wg = computeStudioBg3dCanonicalLtWorkgroups(width, height); const l = device.limits;
  if (l && ((l.maxStorageBuffersPerShaderStage ?? 8) < STUDIO_BG3D_CANONICAL_LT_MIN_STORAGE_BUFFERS
    || (l.maxStorageBufferBindingSize ?? vec4Bytes) < vec4Bytes || (l.maxBufferSize ?? vec4Bytes) < vec4Bytes
    || (l.maxComputeWorkgroupSizeX ?? 16) < 16 || (l.maxComputeWorkgroupSizeY ?? 16) < 16
    || (l.maxComputeInvocationsPerWorkgroup ?? 256) < 256 || (l.maxComputeWorkgroupsPerDimension ?? Math.max(wg[0], wg[1])) < Math.max(wg[0], wg[1]))) {
    return { ok: false, result: unavailable("capability-mismatch", "WebGPU 장치 한도가 정본 LT 16×16 멀티패스 컴퓨트 계약을 충족하지 못해요.", device) };
  }
  const wgslCheck = validateStudioBg3dCanonicalLtWgsl(WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE);
  if (!wgslCheck.valid) return { ok: false, result: unavailable("shader-contract-invalid", `정본 LT WGSL 계약 오류: ${wgslCheck.errors.join("; ")}`, device) };
  return { ok: true, wg };
}

/** 정본 LT 선 반응 파이프라인을 3단계 WebGPU `@compute`로 명시 디스패치한다(ADR-0018: 자동 폴백 금지). */
export async function dispatchStudioBg3dCanonicalLtWebGpu(options: StudioBg3dCanonicalLtWebGpuOptions): Promise<StudioBg3dCanonicalLtWebGpuResult> {
  const { device, input, line } = options;
  const pre = checkDispatchPreconditions(device, input);
  if (!pre.ok) return pre.result;
  const activeDevice = device!; const wg = pre.wg; const { width, height } = input;
  const pixelCount = width * height; const pixelBytes = pixelCount * 4; const vec4Bytes = pixelCount * 16;
  const usePool = options.useDevicePool !== false; const wantReadback = options.readback === true; const packInkRgba = options.packInkRgba === true;
  const hasDepth = input.depth != null && studioBg3dLineNeedsDepth(line);
  const hasNormal = hasDepth && input.normalRgba != null && line.depthEnabled && !line.depthOutlineOnly;
  const texEnabled = line.textureLineEnabled && line.textureLineStrength > 0;
  const label = options.label ?? "toonstudio-bg3d-canonical-lt"; const usage = resolveStudioWebGpuBufferUsage();
  const uniforms = packStudioBg3dCanonicalLtUniforms({
    width, height, line, masked: options.masked ?? detectTransparency(input.rgba), hasDepth, hasNormal,
    depthProjection: input.depthProjection, window: input.window, diagonalMidpoints: options.diagonalMidpoints !== false, packInkRgba,
  });

  const pool = usePool ? getOrCreateStudioWebGpuComputeDevicePool(activeDevice) : null;
  const statsBefore = pool ? pool.getStats() : null;
  const leases: StudioWebGpuPooledBufferLease<StudioBg3dWebGpuBufferLike>[] = []; const rawBuffers: StudioBg3dWebGpuBufferLike[] = [];
  let reusedCount = 0; let failed = false;
  const alloc = (bufUsage: number, bytes: number, suffix: string): StudioBg3dWebGpuBufferLike => {
    if (pool) { const lease = pool.acquireBuffer(activeDevice, bufUsage, bytes, `${label}:${suffix}`); leases.push(lease); if (lease.reused) reusedCount += 1; return lease.buffer; }
    const buf = activeDevice.createBuffer({ label: `${label}:${suffix}`, size: alignWebGpuBufferBytes(bytes), usage: bufUsage }); rawBuffers.push(buf); return buf;
  };
  const releaseAll = (): void => {
    if (pool) { for (const lease of leases) lease.release(failed); leases.length = 0; }
    else { for (const buf of rawBuffers) { try { buf.destroy(); } catch { /* noop */ } } rawBuffers.length = 0; }
  };

  try {
    const acquireEp = async (ep: (typeof STUDIO_BG3D_CANONICAL_LT_ENTRY_POINTS)[number]) => {
      if (pool) {
        const res = await pool.acquirePipeline(activeDevice, `studio-bg3d-canonical-lt::${ep}`, {
          wgsl: WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE, entryPoint: ep, label: `${label}:${ep}`, shaderKey: SHADER_CACHE_KEY,
        });
        return { pipeline: res.pipeline, warm: res.warmPipelineHit };
      }
      const mod = activeDevice.createShaderModule({ label: `${label}:${ep}:shader`, code: WGSL_STUDIO_BG3D_CANONICAL_LT_COMPUTE });
      const desc = { label: `${label}:${ep}`, layout: "auto" as const, compute: { module: mod, entryPoint: ep } };
      return { pipeline: activeDevice.createComputePipelineAsync ? await activeDevice.createComputePipelineAsync(desc) : activeDevice.createComputePipeline!(desc), warm: false };
    };
    const [pLuma, pEdges, pStroke] = await Promise.all([
      acquireEp(STUDIO_BG3D_CANONICAL_LT_ENTRY_LUMA_BLUR), acquireEp(STUDIO_BG3D_CANONICAL_LT_ENTRY_EDGES_RIDGE), acquireEp(STUDIO_BG3D_CANONICAL_LT_ENTRY_PROXIMITY_STROKE),
    ]);
    const st = usage.STORAGE | usage.COPY_DST | usage.COPY_SRC; const rd = usage.MAP_READ | usage.COPY_DST;
    const uniformBuf = alloc(usage.UNIFORM | usage.COPY_DST, uniforms.byteLength, "uniforms");
    const colorBuf = alloc(st, pixelBytes, "src-color"); const depthBuf = alloc(st, hasDepth ? pixelBytes : 4, "src-depth");
    const normalBuf = alloc(st, hasNormal ? pixelBytes : 4, "src-normal"); const lumaBuf = alloc(st, vec4Bytes, "luma-field");
    const edgeBuf = alloc(st, vec4Bytes, "edge-field"); const mainOutBuf = alloc(st, pixelBytes, "out-main");
    const texOutBuf = alloc(st, texEnabled ? pixelBytes : 4, "out-texture"); const inkOutBuf = alloc(st, packInkRgba ? pixelBytes : 4, "out-ink");
    const mainStage = wantReadback ? alloc(rd, pixelBytes, "stage-main") : null;
    const texStage = wantReadback && texEnabled ? alloc(rd, pixelBytes, "stage-texture") : null;
    const inkStage = wantReadback && packInkRgba ? alloc(rd, pixelBytes, "stage-ink") : null;

    writeAlignedWebGpuBuffer(activeDevice.queue, uniformBuf, uniforms.buffer);
    writeAlignedWebGpuBuffer(activeDevice.queue, colorBuf, input.rgba);
    if (hasDepth && input.depth) writeAlignedWebGpuBuffer(activeDevice.queue, depthBuf, input.depth);
    if (hasNormal && input.normalRgba) writeAlignedWebGpuBuffer(activeDevice.queue, normalBuf, input.normalRgba);

    const encoder = activeDevice.createCommandEncoder({ label: `${label}:encoder` });
    const runPass = (name: string, pl: StudioBg3dWebGpuComputePipelineLike, entries: readonly (readonly [number, StudioBg3dWebGpuBufferLike, number])[]): void => {
      const bg = activeDevice.createBindGroup({
        label: `${label}:bg:${name}`, layout: pl.getBindGroupLayout(0),
        entries: entries.map(([binding, buffer, size]) => ({ binding, resource: { buffer, offset: 0, size } })),
      });
      const p = encoder.beginComputePass({ label: `${label}:${name}` });
      p.setPipeline(pl); p.setBindGroup(0, bg); p.dispatchWorkgroups(wg[0], wg[1], wg[2]); p.end();
    };
    runPass("luma-blur", pLuma.pipeline, [[0, uniformBuf, uniforms.byteLength], [1, colorBuf, pixelBytes], [4, lumaBuf, vec4Bytes]]);
    runPass("edges-ridge", pEdges.pipeline, [[0, uniformBuf, uniforms.byteLength], [2, depthBuf, hasDepth ? pixelBytes : 4], [3, normalBuf, hasNormal ? pixelBytes : 4], [4, lumaBuf, vec4Bytes], [5, edgeBuf, vec4Bytes]]);
    runPass("proximity-stroke", pStroke.pipeline, [[0, uniformBuf, uniforms.byteLength], [4, lumaBuf, vec4Bytes], [5, edgeBuf, vec4Bytes], [6, mainOutBuf, pixelBytes], [7, texOutBuf, texEnabled ? pixelBytes : 4], [8, inkOutBuf, packInkRgba ? pixelBytes : 4]]);
    if (mainStage) encoder.copyBufferToBuffer(mainOutBuf, 0, mainStage, 0, pixelBytes);
    if (texStage) encoder.copyBufferToBuffer(texOutBuf, 0, texStage, 0, pixelBytes);
    if (inkStage) encoder.copyBufferToBuffer(inkOutBuf, 0, inkStage, 0, pixelBytes);
    activeDevice.queue.submit([encoder.finish({ label: `${label}:commands` })]);

    let main: Uint8ClampedArray | null = null; let texture: Uint8ClampedArray | null = null; let packedInkRgba: Uint8ClampedArray | null = null;
    if (mainStage) {
      const [mainRaw, texRaw, inkRaw] = await Promise.all([
        readbackWebGpuBufferBytes(mainStage, pixelBytes, usage.MAP_MODE_READ),
        texStage ? readbackWebGpuBufferBytes(texStage, pixelBytes, usage.MAP_MODE_READ) : Promise.resolve(null),
        inkStage ? readbackWebGpuBufferBytes(inkStage, pixelBytes, usage.MAP_MODE_READ) : Promise.resolve(null),
      ]);
      main = unpackU32BytesToClamped(mainRaw, pixelCount);
      if (texRaw) texture = unpackU32BytesToClamped(texRaw, pixelCount);
      if (inkRaw) packedInkRgba = new Uint8ClampedArray(inkRaw.buffer, inkRaw.byteOffset, inkRaw.byteLength);
    }
    const allocatedRawCount = rawBuffers.length; releaseAll();
    const statsAfter = pool ? pool.getStats() : null;
    const newBuffersAllocated = statsAfter && statsBefore ? statsAfter.bufferMisses - statsBefore.bufferMisses : allocatedRawCount;
    return Object.freeze({
      status: "dispatched" as const, backend: "webgpu-compute" as const, entryPoints: STUDIO_BG3D_CANONICAL_LT_ENTRY_POINTS,
      width, height, workgroups: wg, main, texture, packedInkRgba, readbackCompleted: mainStage !== null,
      poolStats: Object.freeze({
        pipelineHits: statsAfter?.pipelineHits ?? 0, pipelineMisses: statsAfter?.pipelineMisses ?? 3,
        bufferHits: statsAfter?.bufferHits ?? 0, bufferMisses: statsAfter?.bufferMisses ?? newBuffersAllocated,
        activeBuffers: statsAfter?.activeBuffers ?? 0, idleBuffers: statsAfter?.idleBuffers ?? 0,
        warmPipelineHits: (pLuma.warm ? 1 : 0) + (pEdges.warm ? 1 : 0) + (pStroke.warm ? 1 : 0),
        pooledBuffersReused: reusedCount, newBuffersAllocated,
      }),
      autoFallbackOccurred: false as const,
    });
  } catch (error) {
    failed = true; releaseAll();
    return unavailable("dispatch-failed", `정본 LT WebGPU 컴퓨트 실행 중 오류가 발생했어요: ${error instanceof Error ? error.message : String(error)}`, activeDevice);
  }
}
