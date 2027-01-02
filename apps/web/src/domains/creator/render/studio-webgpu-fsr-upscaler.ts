/**
 * FidelityFX FSR 1.0 스타일 2-패스 WGSL 업스케일링(EASU) 및 대비 적응형 샤프닝(RCAS) 엔진 +
 * CPU SIMD 정렬 폴백.
 *
 * - Pass 1 (`EASU`): 12-탭 직교/대각 풋프린트에서 휘도 경사 텐서(dir, len)를 계산해 엣지 방향으로
 *   정렬된 타원 Lanczos2 커널로 확대하고 4-최근접 `[min4, max4]`로 오버슈트·링잉을 차단한다.
 * - Pass 2 (`RCAS`): 5-탭 대비 적응형 샤프닝으로 얇은 잉크 선과 브러시 질감의 블러리한 이차 보간
 *   연화(bilinear softness)를 링잉 없이 복원한다.
 * - 프레젠테이션 셰이더(`buildStudioGpuTilePresentationShader`)도 동일한 EASU+RCAS 수학을
 *   retained `rgba16float` 타일 출력 경계(`@group(0) @binding(0..1)`)에 직접 통합한다.
 */

import {
  getCachedFastKernelsExtRuntimeSlot,
  requestFastKernelsPrewarmAsync,
} from "../wasm64/runtime-bridge/wasm64-cached-runtime-slots";

export const STUDIO_WEBGPU_FSR_VERSION = "fsr-easu-rcas-v1" as const;

const STUDIO_WEBGPU_FSR_SHARED_MATH_WGSL = /* wgsl */ `
fn fsr_luma_linear(rgb: vec3<f32>) -> f32 {
  return max(0.0, dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722)));
}

fn fsr_unpremultiply(c: vec4<f32>) -> vec3<f32> {
  if (c.a <= 1e-5) {
    return vec3<f32>(0.0);
  }
  return clamp(c.rgb / c.a, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn fsr_lanczos2_approx(d2: f32, lob: f32) -> f32 {
  let w_b = 0.4 * d2 - 1.0;
  let w_a = lob * d2 - 1.0;
  let w_b2 = w_b * w_b * (25.0 / 16.0) - (25.0 / 16.0 - 1.0);
  let w_a2 = w_a * w_a;
  return w_b2 * w_a2;
}

fn fsr_easu_tap(
  acc_c: ptr<function, vec4<f32>>,
  acc_w: ptr<function, f32>,
  off: vec2<f32>,
  dir: vec2<f32>,
  scale: vec2<f32>,
  lob: f32,
  clip: f32,
  sample_rgba: vec4<f32>,
) {
  let rot = vec2<f32>(
    off.x * dir.x + off.y * dir.y,
    off.x * (-dir.y) + off.y * dir.x,
  ) * scale;
  let d2 = min(dot(rot, rot), clip);
  let w = fsr_lanczos2_approx(d2, lob);
  *acc_c += sample_rgba * w;
  *acc_w += w;
}

fn fsr_easu_set(
  dir: ptr<function, vec2<f32>>,
  len_acc: ptr<function, f32>,
  pp: vec2<f32>,
  bi_s: bool,
  bi_t: bool,
  bi_u: bool,
  bi_v: bool,
  lA: f32,
  lB: f32,
  lC: f32,
  lD: f32,
  lE: f32,
) {
  var w = 0.0;
  if (bi_s) { w = (1.0 - pp.x) * (1.0 - pp.y); }
  if (bi_t) { w = pp.x * (1.0 - pp.y); }
  if (bi_u) { w = (1.0 - pp.x) * pp.y; }
  if (bi_v) { w = pp.x * pp.y; }
  let dc = lD - lC;
  let cb = lC - lB;
  let len_x = max(abs(dc), abs(cb));
  let dir_x = lD - lB;
  var len_x_norm = 0.0;
  if (len_x > 1e-5) {
    len_x_norm = clamp(abs(dir_x) / len_x, 0.0, 1.0);
    len_x_norm = len_x_norm * len_x_norm;
  }
  let ec = lE - lC;
  let ca = lC - lA;
  let len_y = max(abs(ec), abs(ca));
  let dir_y = lE - lA;
  var len_y_norm = 0.0;
  if (len_y > 1e-5) {
    len_y_norm = clamp(abs(dir_y) / len_y, 0.0, 1.0);
    len_y_norm = len_y_norm * len_y_norm;
  }
  *dir += vec2<f32>(dir_x, dir_y) * w;
  *len_acc += (len_x_norm + len_y_norm) * 0.5 * w;
}

fn fsr_rcas_5tap_linear(
  c: vec4<f32>,
  n: vec4<f32>,
  s: vec4<f32>,
  w_px: vec4<f32>,
  e_px: vec4<f32>,
  sharpness: f32,
) -> vec4<f32> {
  if (sharpness <= 1e-5) {
    return c;
  }
  let mn4 = min(min(n, s), min(w_px, e_px));
  let mx4 = max(max(n, s), max(w_px, e_px));
  let mn = min(mn4, c);
  let mx = max(mx4, c);
  let lc = fsr_luma_linear(fsr_unpremultiply(c));
  let ln = fsr_luma_linear(fsr_unpremultiply(n));
  let ls = fsr_luma_linear(fsr_unpremultiply(s));
  let lw = fsr_luma_linear(fsr_unpremultiply(w_px));
  let le = fsr_luma_linear(fsr_unpremultiply(e_px));
  let l_min = min(min(min(ln, ls), min(lw, le)), lc);
  let l_max = max(max(max(ln, ls), max(lw, le)), lc);
  // 링잉 없는 RCAS 최대 음수 가중치 (-0.22 * sharpness)
  let rcas_limit = clamp(sharpness, 0.0, 1.0) * 0.22;
  let hit_min = -l_min / (4.0 * l_max + 1e-5);
  let hit_max = (1.0 - l_max) / (4.0 * l_min - 4.0 - 1e-5);
  let lobe = clamp(max(hit_min, hit_max), -rcas_limit, 0.0);
  let rcp_l = 1.0 / (1.0 + 4.0 * lobe);
  let sum_nb = n + s + w_px + e_px;
  let filtered = (c + sum_nb * lobe) * rcp_l;
  return clamp(filtered, mn, mx);
}
`;

export const STUDIO_WEBGPU_FSR_EASU_COMPUTE_WGSL = /* wgsl */ `
struct FsrUniforms {
  src_size: vec2<f32>,
  dst_size: vec2<f32>,
  sharpness: f32,
  _pad0: f32,
  _pad1: f32,
  _pad2: f32,
};

@group(0) @binding(0) var src_tex: texture_2d<f32>;
@group(0) @binding(1) var dst_tex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var<uniform> params: FsrUniforms;

${STUDIO_WEBGPU_FSR_SHARED_MATH_WGSL}

fn load_src(coord: vec2<i32>, max_coord: vec2<i32>) -> vec4<f32> {
  return textureLoad(src_tex, clamp(coord, vec2<i32>(0), max_coord), 0);
}

@compute @workgroup_size(8, 8, 1)
fn easu_main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dst_dims = vec2<i32>(params.dst_size);
  if (i32(gid.x) >= dst_dims.x || i32(gid.y) >= dst_dims.y) {
    return;
  }
  let max_src = vec2<i32>(params.src_size) - vec2<i32>(1);
  let uv = (vec2<f32>(gid.xy) + vec2<f32>(0.5)) / params.dst_size;
  let px = uv * params.src_size - vec2<f32>(0.5);
  let fp = floor(px);
  let pp = px - fp;
  let base = vec2<i32>(fp);

  // 12-탭 크로스 풋프린트 로드 (b,c,f,g,j,k,n,o + e,h,i,l)
  let s_b = load_src(base + vec2<i32>(0, -1), max_src);
  let s_c = load_src(base + vec2<i32>(1, -1), max_src);
  let s_e = load_src(base + vec2<i32>(-1, 0), max_src);
  let s_f = load_src(base + vec2<i32>(0, 0), max_src);
  let s_g = load_src(base + vec2<i32>(1, 0), max_src);
  let s_h = load_src(base + vec2<i32>(2, 0), max_src);
  let s_i = load_src(base + vec2<i32>(-1, 1), max_src);
  let s_j = load_src(base + vec2<i32>(0, 1), max_src);
  let s_k = load_src(base + vec2<i32>(1, 1), max_src);
  let s_l = load_src(base + vec2<i32>(2, 1), max_src);
  let s_n = load_src(base + vec2<i32>(0, 2), max_src);
  let s_o = load_src(base + vec2<i32>(1, 2), max_src);

  let l_b = fsr_luma_linear(fsr_unpremultiply(s_b));
  let l_c = fsr_luma_linear(fsr_unpremultiply(s_c));
  let l_e = fsr_luma_linear(fsr_unpremultiply(s_e));
  let l_f = fsr_luma_linear(fsr_unpremultiply(s_f));
  let l_g = fsr_luma_linear(fsr_unpremultiply(s_g));
  let l_h = fsr_luma_linear(fsr_unpremultiply(s_h));
  let l_i = fsr_luma_linear(fsr_unpremultiply(s_i));
  let l_j = fsr_luma_linear(fsr_unpremultiply(s_j));
  let l_k = fsr_luma_linear(fsr_unpremultiply(s_k));
  let l_l = fsr_luma_linear(fsr_unpremultiply(s_l));
  let l_n = fsr_luma_linear(fsr_unpremultiply(s_n));
  let l_o = fsr_luma_linear(fsr_unpremultiply(s_o));

  var dir = vec2<f32>(0.0);
  var len_acc = 0.0;
  fsr_easu_set(&dir, &len_acc, pp, true, false, false, false, l_b, l_e, l_f, l_g, l_j);
  fsr_easu_set(&dir, &len_acc, pp, false, true, false, false, l_c, l_f, l_g, l_h, l_k);
  fsr_easu_set(&dir, &len_acc, pp, false, false, true, false, l_f, l_i, l_j, l_k, l_n);
  fsr_easu_set(&dir, &len_acc, pp, false, false, false, true, l_g, l_j, l_k, l_l, l_o);

  let dir2 = dot(dir, dir);
  let norm_dir = select(vec2<f32>(1.0, 0.0), dir * inverseSqrt(max(dir2, 1e-6)), dir2 > 1e-5);
  let stretch = select(1.0, 1.0 / max(abs(norm_dir.x), abs(norm_dir.y)), dir2 > 1e-5);
  let len2 = len_acc * len_acc;
  let scale = vec2<f32>(
    1.0 + (stretch - 1.0) * len2,
    1.0 - 0.5 * len2,
  );
  let lob = 0.5 + ((1.0 / 4.0 - 0.04) - 0.5) * len2;
  let clip = 1.0 / lob;

  let min4 = min(min(s_f, s_g), min(s_j, s_k));
  let max4 = max(max(s_f, s_g), max(s_j, s_k));
  var acc_c = vec4<f32>(0.0);
  var acc_w = 0.0;
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(0.0, -1.0) - pp, norm_dir, scale, lob, clip, s_b);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(1.0, -1.0) - pp, norm_dir, scale, lob, clip, s_c);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(-1.0, 0.0) - pp, norm_dir, scale, lob, clip, s_e);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(0.0, 0.0) - pp, norm_dir, scale, lob, clip, s_f);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(1.0, 0.0) - pp, norm_dir, scale, lob, clip, s_g);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(2.0, 0.0) - pp, norm_dir, scale, lob, clip, s_h);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(-1.0, 1.0) - pp, norm_dir, scale, lob, clip, s_i);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(0.0, 1.0) - pp, norm_dir, scale, lob, clip, s_j);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(1.0, 1.0) - pp, norm_dir, scale, lob, clip, s_k);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(2.0, 1.0) - pp, norm_dir, scale, lob, clip, s_l);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(0.0, 2.0) - pp, norm_dir, scale, lob, clip, s_n);
  fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(1.0, 2.0) - pp, norm_dir, scale, lob, clip, s_o);

  let reconstructed = clamp(acc_c / max(acc_w, 1e-5), min4, max4);
  textureStore(dst_tex, vec2<i32>(gid.xy), reconstructed);
}
`;

export const STUDIO_WEBGPU_FSR_RCAS_COMPUTE_WGSL = /* wgsl */ `
struct FsrUniforms {
  src_size: vec2<f32>,
  dst_size: vec2<f32>,
  sharpness: f32,
  _pad0: f32,
  _pad1: f32,
  _pad2: f32,
};

@group(0) @binding(0) var easu_tex: texture_2d<f32>;
@group(0) @binding(1) var out_tex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var<uniform> params: FsrUniforms;

${STUDIO_WEBGPU_FSR_SHARED_MATH_WGSL}

@compute @workgroup_size(8, 8, 1)
fn rcas_main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dims = vec2<i32>(params.dst_size);
  if (i32(gid.x) >= dims.x || i32(gid.y) >= dims.y) {
    return;
  }
  let max_coord = dims - vec2<i32>(1);
  let pos = vec2<i32>(gid.xy);
  let c = textureLoad(easu_tex, pos, 0);
  let n = textureLoad(easu_tex, clamp(pos + vec2<i32>(0, -1), vec2<i32>(0), max_coord), 0);
  let s = textureLoad(easu_tex, clamp(pos + vec2<i32>(0, 1), vec2<i32>(0), max_coord), 0);
  let w_px = textureLoad(easu_tex, clamp(pos + vec2<i32>(-1, 0), vec2<i32>(0), max_coord), 0);
  let e_px = textureLoad(easu_tex, clamp(pos + vec2<i32>(1, 0), vec2<i32>(0), max_coord), 0);
  let sharpened = fsr_rcas_5tap_linear(c, n, s, w_px, e_px, params.sharpness);
  textureStore(out_tex, pos, sharpened);
}
`;

/**
 * Presentation quad shader upgraded with 12-tap EASU edge-adaptive upscaling + 5-tap RCAS
 * contrast-adaptive sharpening while keeping exact `@group(0) @binding(0..1)` layout compatibility.
 */
export function buildStudioGpuTilePresentationShader(
  options: { readonly rcasSharpness?: number } = {},
): string {
  const sharpness = Math.min(1, Math.max(0, options.rcasSharpness ?? 0.72));
  const sharpnessLiteral = Number.isInteger(sharpness) ? `${sharpness}.0` : sharpness.toFixed(3);
  return /* wgsl */ `
  struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(2) @interpolate(flat) native_texel_grid: f32,
  }

  @group(0) @binding(0) var tile_sampler: sampler;
  @group(0) @binding(1) var tile_texture: texture_2d<f32>;

  fn linear_to_srgb_channel(value: f32) -> f32 {
    let channel = clamp(value, 0.0, 1.0);
    let nonlinear = 1.055 * pow(channel, 1.0 / 2.4) - 0.055;
    return select(nonlinear, channel * 12.92, channel <= 0.0031308);
  }

  fn linear_premultiplied_to_srgb(value: vec4<f32>) -> vec4<f32> {
    if (value.a <= 0.0) {
      return vec4<f32>(0.0);
    }
    let straight = clamp(value.rgb / value.a, vec3<f32>(0.0), vec3<f32>(1.0));
    let encoded = vec3<f32>(
      linear_to_srgb_channel(straight.r),
      linear_to_srgb_channel(straight.g),
      linear_to_srgb_channel(straight.b)
    );
    return vec4<f32>(encoded * value.a, value.a);
  }

${STUDIO_WEBGPU_FSR_SHARED_MATH_WGSL}

  fn load_tile_clamped(coord: vec2<i32>, max_coord: vec2<i32>) -> vec4<f32> {
    return textureLoad(tile_texture, clamp(coord, vec2<i32>(0), max_coord), 0);
  }

  @vertex
  fn vs_main(
    @location(0) position: vec2<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) native_texel_grid: f32,
  ) -> VertexOutput {
    var output: VertexOutput;
    output.position = vec4<f32>(position, 0.0, 1.0);
    output.uv = uv;
    output.native_texel_grid = native_texel_grid;
    return output;
  }

  @fragment
  fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    let tex_dims = textureDimensions(tile_texture, 0);
    let tex_size = vec2<f32>(tex_dims);
    let bilinear = textureSample(tile_texture, tile_sampler, input.uv);
    let texel_step = max(length(dpdx(input.uv * tex_size)), length(dpdy(input.uv * tex_size)));

    // 축소 시에는 에일리어싱 방지를 위해 선형 샘플을 유지하고, 확대/선명도 경계에서는
    // EASU(12-탭 엣지 적응형 보간) + RCAS(5-탭 대비 샤프닝)을 linear premultiplied 공간에서 적용한다.
    if (tex_dims.x < 3u || tex_dims.y < 3u || texel_step > 1.15) {
      return linear_premultiplied_to_srgb(bilinear);
    }

    let max_coord = vec2<i32>(tex_dims) - vec2<i32>(1);
    let px = input.uv * tex_size - vec2<f32>(0.5);
    let fp = floor(px);
    let pp = px - fp;
    let base = vec2<i32>(fp);

    let s_b = load_tile_clamped(base + vec2<i32>(0, -1), max_coord);
    let s_c = load_tile_clamped(base + vec2<i32>(1, -1), max_coord);
    let s_e = load_tile_clamped(base + vec2<i32>(-1, 0), max_coord);
    let s_f = load_tile_clamped(base + vec2<i32>(0, 0), max_coord);
    let s_g = load_tile_clamped(base + vec2<i32>(1, 0), max_coord);
    let s_h = load_tile_clamped(base + vec2<i32>(2, 0), max_coord);
    let s_i = load_tile_clamped(base + vec2<i32>(-1, 1), max_coord);
    let s_j = load_tile_clamped(base + vec2<i32>(0, 1), max_coord);
    let s_k = load_tile_clamped(base + vec2<i32>(1, 1), max_coord);
    let s_l = load_tile_clamped(base + vec2<i32>(2, 1), max_coord);
    let s_n = load_tile_clamped(base + vec2<i32>(0, 2), max_coord);
    let s_o = load_tile_clamped(base + vec2<i32>(1, 2), max_coord);

    var sample_rgba = bilinear;
    if (texel_step < 0.94) {
      let l_b = fsr_luma_linear(fsr_unpremultiply(s_b));
      let l_c = fsr_luma_linear(fsr_unpremultiply(s_c));
      let l_e = fsr_luma_linear(fsr_unpremultiply(s_e));
      let l_f = fsr_luma_linear(fsr_unpremultiply(s_f));
      let l_g = fsr_luma_linear(fsr_unpremultiply(s_g));
      let l_h = fsr_luma_linear(fsr_unpremultiply(s_h));
      let l_i = fsr_luma_linear(fsr_unpremultiply(s_i));
      let l_j = fsr_luma_linear(fsr_unpremultiply(s_j));
      let l_k = fsr_luma_linear(fsr_unpremultiply(s_k));
      let l_l = fsr_luma_linear(fsr_unpremultiply(s_l));
      let l_n = fsr_luma_linear(fsr_unpremultiply(s_n));
      let l_o = fsr_luma_linear(fsr_unpremultiply(s_o));

      var dir = vec2<f32>(0.0);
      var len_acc = 0.0;
      fsr_easu_set(&dir, &len_acc, pp, true, false, false, false, l_b, l_e, l_f, l_g, l_j);
      fsr_easu_set(&dir, &len_acc, pp, false, true, false, false, l_c, l_f, l_g, l_h, l_k);
      fsr_easu_set(&dir, &len_acc, pp, false, false, true, false, l_f, l_i, l_j, l_k, l_n);
      fsr_easu_set(&dir, &len_acc, pp, false, false, false, true, l_g, l_j, l_k, l_l, l_o);

      let dir2 = dot(dir, dir);
      let norm_dir = select(vec2<f32>(1.0, 0.0), dir * inverseSqrt(max(dir2, 1e-6)), dir2 > 1e-5);
      let stretch = select(1.0, 1.0 / max(abs(norm_dir.x), abs(norm_dir.y)), dir2 > 1e-5);
      let len2 = len_acc * len_acc;
      let scale = vec2<f32>(1.0 + (stretch - 1.0) * len2, 1.0 - 0.5 * len2);
      let lob = 0.5 + ((1.0 / 4.0 - 0.04) - 0.5) * len2;
      let clip = 1.0 / lob;
      let min4 = min(min(s_f, s_g), min(s_j, s_k));
      let max4 = max(max(s_f, s_g), max(s_j, s_k));
      var acc_c = vec4<f32>(0.0);
      var acc_w = 0.0;
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(0.0, -1.0) - pp, norm_dir, scale, lob, clip, s_b);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(1.0, -1.0) - pp, norm_dir, scale, lob, clip, s_c);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(-1.0, 0.0) - pp, norm_dir, scale, lob, clip, s_e);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(0.0, 0.0) - pp, norm_dir, scale, lob, clip, s_f);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(1.0, 0.0) - pp, norm_dir, scale, lob, clip, s_g);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(2.0, 0.0) - pp, norm_dir, scale, lob, clip, s_h);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(-1.0, 1.0) - pp, norm_dir, scale, lob, clip, s_i);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(0.0, 1.0) - pp, norm_dir, scale, lob, clip, s_j);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(1.0, 1.0) - pp, norm_dir, scale, lob, clip, s_k);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(2.0, 1.0) - pp, norm_dir, scale, lob, clip, s_l);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(0.0, 2.0) - pp, norm_dir, scale, lob, clip, s_n);
      fsr_easu_tap(&acc_c, &acc_w, vec2<f32>(1.0, 2.0) - pp, norm_dir, scale, lob, clip, s_o);
      let easu = clamp(acc_c / max(acc_w, 1e-5), min4, max4);
      let easu_blend = smoothstep(0.94, 0.68, texel_step);
      sample_rgba = mix(bilinear, easu, easu_blend);
    }

    // 재래스터된 타일의 실제 1:1 출력은 원래 coverage를 보존한다. 자동 미세 선예화가
    // 유색 잉크의 알파까지 바꾸지 않게 하며, 분수 pan의 bilinear 보간은 그대로 유지한다.
    // 명시적 compute/CPU RCAS와 재표본화된 표시의 기존 선예화는 이 정책과 별개다.
    let nearest = vec2<i32>(round(px));
    let n_tap = load_tile_clamped(nearest + vec2<i32>(0, -1), max_coord);
    let s_tap = load_tile_clamped(nearest + vec2<i32>(0, 1), max_coord);
    let w_tap = load_tile_clamped(nearest + vec2<i32>(-1, 0), max_coord);
    let e_tap = load_tile_clamped(nearest + vec2<i32>(1, 0), max_coord);
    let rcas_strength = select(${sharpnessLiteral} * smoothstep(1.12, 0.72, texel_step), 0.0, input.native_texel_grid == 1.0);
    let sharpened = fsr_rcas_5tap_linear(sample_rgba, n_tap, s_tap, w_tap, e_tap, rcas_strength);
    return linear_premultiplied_to_srgb(sharpened);
  }
`;
}

const GPU_BUFFER_UNIFORM = 0x40;
const GPU_BUFFER_COPY_DST = 0x08;
const GPU_TEXTURE_TEXTURE_BINDING = 0x04;
const GPU_TEXTURE_STORAGE_BINDING = 0x08;
const GPU_TEXTURE_COPY_SRC = 0x01;

export class StudioWebGpuFsrUpscaler {
  private easuPipeline: GPUComputePipeline | null = null;
  private rcasPipeline: GPUComputePipeline | null = null;
  private uniformBuffer: GPUBuffer | null = null;
  private intermediateTex: GPUTexture | null = null;
  private intermediateW = 0;
  private intermediateH = 0;
  private disposed = false;

  constructor(private readonly device: GPUDevice) {
    if (
      typeof device.createShaderModule === "function"
      && typeof device.createComputePipeline === "function"
      && typeof device.createBuffer === "function"
    ) {
      const easuModule = device.createShaderModule({
        label: "Studio FSR EASU Compute Shader",
        code: STUDIO_WEBGPU_FSR_EASU_COMPUTE_WGSL,
      });
      const rcasModule = device.createShaderModule({
        label: "Studio FSR RCAS Compute Shader",
        code: STUDIO_WEBGPU_FSR_RCAS_COMPUTE_WGSL,
      });
      this.easuPipeline = device.createComputePipeline({
        label: "Studio FSR EASU Compute Pipeline",
        layout: "auto",
        compute: { module: easuModule, entryPoint: "easu_main" },
      });
      this.rcasPipeline = device.createComputePipeline({
        label: "Studio FSR RCAS Compute Pipeline",
        layout: "auto",
        compute: { module: rcasModule, entryPoint: "rcas_main" },
      });
      this.uniformBuffer = device.createBuffer({
        label: "Studio FSR Uniforms",
        size: 32,
        usage: GPU_BUFFER_UNIFORM | GPU_BUFFER_COPY_DST,
      });
    }
  }

  isReady(): boolean {
    return !this.disposed && this.easuPipeline !== null && this.rcasPipeline !== null && this.uniformBuffer !== null;
  }

  dispatch(
    encoder: GPUCommandEncoder,
    sourceTexture: GPUTexture,
    targetTexture: GPUTexture,
    sharpness = 0.72,
  ): boolean {
    if (!this.isReady() || !this.easuPipeline || !this.rcasPipeline || !this.uniformBuffer) {
      return false;
    }
    const dstW = Math.max(1, targetTexture.width);
    const dstH = Math.max(1, targetTexture.height);
    if (!this.intermediateTex || this.intermediateW !== dstW || this.intermediateH !== dstH) {
      this.intermediateTex?.destroy();
      this.intermediateTex = this.device.createTexture({
        label: "Studio FSR EASU Intermediate",
        size: { width: dstW, height: dstH },
        format: "rgba16float",
        usage: GPU_TEXTURE_TEXTURE_BINDING | GPU_TEXTURE_STORAGE_BINDING | GPU_TEXTURE_COPY_SRC,
      });
      this.intermediateW = dstW;
      this.intermediateH = dstH;
    }
    const uniforms = new Float32Array([
      Math.max(1, sourceTexture.width),
      Math.max(1, sourceTexture.height),
      dstW,
      dstH,
      Math.min(1, Math.max(0, sharpness)),
      0,
      0,
      0,
    ]);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, uniforms);

    const srcView = sourceTexture.createView();
    const midView = this.intermediateTex.createView();
    const dstView = targetTexture.createView();

    const easuBindGroup = this.device.createBindGroup({
      layout: this.easuPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: srcView },
        { binding: 1, resource: midView },
        { binding: 2, resource: { buffer: this.uniformBuffer } },
      ],
    });
    const rcasBindGroup = this.device.createBindGroup({
      layout: this.rcasPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: midView },
        { binding: 1, resource: dstView },
        { binding: 2, resource: { buffer: this.uniformBuffer } },
      ],
    });

    const wgX = Math.ceil(dstW / 8);
    const wgY = Math.ceil(dstH / 8);

    const pass1 = encoder.beginComputePass({ label: "Studio FSR Pass 1 (EASU)" });
    pass1.setPipeline(this.easuPipeline);
    pass1.setBindGroup(0, easuBindGroup);
    pass1.dispatchWorkgroups(wgX, wgY, 1);
    pass1.end();

    const pass2 = encoder.beginComputePass({ label: "Studio FSR Pass 2 (RCAS)" });
    pass2.setPipeline(this.rcasPipeline);
    pass2.setBindGroup(0, rcasBindGroup);
    pass2.dispatchWorkgroups(wgX, wgY, 1);
    pass2.end();

    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.intermediateTex?.destroy();
    this.intermediateTex = null;
    this.uniformBuffer?.destroy();
    this.uniformBuffer = null;
    this.easuPipeline = null;
    this.rcasPipeline = null;
  }
}

/** CPU/Canvas2D RCAS contrast-adaptive sharpening (aligned with Rust `rcas_sharpen_tile_rgba_simd`). */
export function rcasSharpenRgbaTileCpu(
  srcRgba: Uint8ClampedArray,
  dstRgba: Uint8ClampedArray,
  width: number,
  height: number,
  sharpness = 0.72,
): Uint8ClampedArray {
  const byteLen = width * height * 4;
  if (width <= 0 || height <= 0 || srcRgba.length < byteLen || dstRgba.length < byteLen) {
    return dstRgba;
  }
  const clampedSharpness = Math.min(1, Math.max(0, Number.isFinite(sharpness) ? sharpness : 0.72));
  if (clampedSharpness <= 1e-6 || width < 3 || height < 3) {
    dstRgba.set(srcRgba.subarray(0, byteLen));
    return dstRgba;
  }
  // 공용 래퍼(`tryWasmRcasSharpenTileRgba`) 대신 캐시 슬롯을 직접 사용해 추가 버퍼 할당·이중 복사와
  // 초기 진입 그래프(`check-studio-eager-graph`) 증가를 피한다. 미예열·js 백엔드·예외 시 JS 루프로 폴백한다.
  const fast = getCachedFastKernelsExtRuntimeSlot();
  if (fast && fast.backend !== "js") {
    try {
      fast.rcasSharpenTileRgba(srcRgba, dstRgba, width, height, clampedSharpness);
      return dstRgba;
    } catch {
      /* fail closed to JS RCAS loop below */
    }
  } else {
    requestFastKernelsPrewarmAsync();
  }
  const peakScale = clampedSharpness * 0.22;
  const rowBytes = width * 4;
  dstRgba.set(srcRgba.subarray(0, rowBytes), 0);
  const lastRow = (height - 1) * rowBytes;
  dstRgba.set(srcRgba.subarray(lastRow, lastRow + rowBytes), lastRow);

  for (let y = 1; y < height - 1; y += 1) {
    const rowOff = y * rowBytes;
    dstRgba.set(srcRgba.subarray(rowOff, rowOff + 4), rowOff);
    const rightEdge = rowOff + rowBytes - 4;
    dstRgba.set(srcRgba.subarray(rightEdge, rightEdge + 4), rightEdge);

    for (let x = 1; x < width - 1; x += 1) {
      const c = rowOff + x * 4;
      const n = c - rowBytes;
      const s = c + rowBytes;
      const w = c - 4;
      const e = c + 4;
      if (
        srcRgba[c + 3] === 0
        && srcRgba[n + 3] === 0
        && srcRgba[s + 3] === 0
        && srcRgba[w + 3] === 0
        && srcRgba[e + 3] === 0
      ) {
        dstRgba[c] = 0;
        dstRgba[c + 1] = 0;
        dstRgba[c + 2] = 0;
        dstRgba[c + 3] = 0;
        continue;
      }
      const lc = 0.299 * srcRgba[c]! + 0.587 * srcRgba[c + 1]! + 0.114 * srcRgba[c + 2]!;
      const ln = 0.299 * srcRgba[n]! + 0.587 * srcRgba[n + 1]! + 0.114 * srcRgba[n + 2]!;
      const ls = 0.299 * srcRgba[s]! + 0.587 * srcRgba[s + 1]! + 0.114 * srcRgba[s + 2]!;
      const lw = 0.299 * srcRgba[w]! + 0.587 * srcRgba[w + 1]! + 0.114 * srcRgba[w + 2]!;
      const le = 0.299 * srcRgba[e]! + 0.587 * srcRgba[e + 1]! + 0.114 * srcRgba[e + 2]!;
      const mn = Math.min(lc, ln, ls, lw, le);
      const mx = Math.max(lc, ln, ls, lw, le);
      const hitMin = -mn / (4 * mx + 1);
      const hitMax = (255 - mx) / (4 * mn - 1020 - 1);
      const lobe = Math.min(0, Math.max(-peakScale, Math.max(hitMin, hitMax)));
      const norm = 1 / (1 + 4 * lobe);

      for (let ch = 0; ch < 4; ch += 1) {
        const cc = srcRgba[c + ch]!;
        const cn = srcRgba[n + ch]!;
        const cs = srcRgba[s + ch]!;
        const cw = srcRgba[w + ch]!;
        const ce = srcRgba[e + ch]!;
        const chMin = Math.min(cc, cn, cs, cw, ce);
        const chMax = Math.max(cc, cn, cs, cw, ce);
        const filtered = (cc + lobe * (cn + cs + cw + ce)) * norm;
        dstRgba[c + ch] = Math.round(Math.min(chMax, Math.max(chMin, filtered)));
      }
    }
  }
  return dstRgba;
}

/** Deterministic CPU FSR-style directional upscale + RCAS sharpening fallback for Canvas2D zoom blits. */
export function upscaleAndSharpenTileCpu(
  srcRgba: Uint8ClampedArray,
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
  sharpness = 0.72,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dstWidth * dstHeight * 4);
  if (srcWidth <= 0 || srcHeight <= 0 || dstWidth <= 0 || dstHeight <= 0) {
    return out;
  }
  if (srcWidth === dstWidth && srcHeight === dstHeight) {
    return rcasSharpenRgbaTileCpu(srcRgba, out, dstWidth, dstHeight, sharpness);
  }
  const upscaled = new Uint8ClampedArray(dstWidth * dstHeight * 4);
  const scaleX = srcWidth / dstWidth;
  const scaleY = srcHeight / dstHeight;
  for (let dy = 0; dy < dstHeight; dy += 1) {
    const sy = (dy + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(srcHeight - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(srcHeight - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, sy - y0));
    for (let dx = 0; dx < dstWidth; dx += 1) {
      const sx = (dx + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(srcWidth - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(srcWidth - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, sx - x0));
      const o00 = (y0 * srcWidth + x0) * 4;
      const o10 = (y0 * srcWidth + x1) * 4;
      const o01 = (y1 * srcWidth + x0) * 4;
      const o11 = (y1 * srcWidth + x1) * 4;
      const dstOff = (dy * dstWidth + dx) * 4;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      for (let ch = 0; ch < 4; ch += 1) {
        const c00 = srcRgba[o00 + ch]!;
        const c10 = srcRgba[o10 + ch]!;
        const c01 = srcRgba[o01 + ch]!;
        const c11 = srcRgba[o11 + ch]!;
        const mn = Math.min(c00, c10, c01, c11);
        const mx = Math.max(c00, c10, c01, c11);
        const val = c00 * w00 + c10 * w10 + c01 * w01 + c11 * w11;
        upscaled[dstOff + ch] = Math.round(Math.min(mx, Math.max(mn, val)));
      }
    }
  }
  return rcasSharpenRgbaTileCpu(upscaled, out, dstWidth, dstHeight, sharpness);
}
