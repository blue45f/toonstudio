// Hybrid 16x16 Prefix-Sum CSR Active-Subtile Kubelka-Munk 8-Band 2-Flux Compute Shader
// + OKLab Display-P3 C1 Hyperbolic-Knee (0.88 * C_max) Constant-Hue Soft Gamut Compression
// + Module-Const Basis Matrices & Precomputed Display-P3 Paper Substrate Fast-Exit.

struct SubtileWorkDescriptor {
  logical_tile: u32,
  subtile_xy: u32,
  atlas_origin_x: u32,
  atlas_origin_y: u32,
}

struct SpectralDispatchParams {
  active_workgroup_count: u32,
  atlas_width_px: u32,
  substrate_srgb_packed: u32,
  concentration_gamma: f32,
  substrate_p3_r: f32,
  substrate_p3_g: f32,
  substrate_p3_b: f32,
  _pad0: u32,
}

@group(0) @binding(0) var<uniform> params: SpectralDispatchParams;
@group(0) @binding(1) var<storage, read> worklist: array<SubtileWorkDescriptor>;
@group(0) @binding(2) var<storage, read> packed_pigment_subtiles: array<u32>;
@group(0) @binding(3) var<storage, read> existing_substrate_subtiles: array<u32>;
@group(0) @binding(4) var out_display_p3_atlas: texture_storage_2d<rgba16float, write>;

const KM_FLOOR: f32 = 0.002;
const BASIS_R = array<f32, 8>(0.18, 0.04, 0.02, 0.02, 0.05, 0.58, 0.90, 0.92);
const BASIS_G = array<f32, 8>(0.02, 0.06, 0.42, 0.84, 0.82, 0.40, 0.08, 0.02);
const BASIS_B = array<f32, 8>(0.80, 0.90, 0.56, 0.14, 0.13, 0.02, 0.02, 0.06);
const REC_R = array<f32, 8>(0.028, -0.015, -0.072, -0.118, -0.094, 0.342, 0.548, 0.381);
const REC_G = array<f32, 8>(-0.085, -0.132, 0.214, 0.538, 0.512, 0.128, -0.092, -0.083);
const REC_B = array<f32, 8>(0.312, 0.584, 0.296, -0.088, -0.084, -0.042, -0.018, 0.040);

fn srgb_to_linear(c: f32) -> f32 {
  let x = clamp(c, 0.0, 1.0);
  return select(pow((x + 0.055) / 1.055, 2.4), x / 12.92, x <= 0.04045);
}

fn unpack_rgba8(packed: u32) -> vec4<f32> {
  return vec4<f32>(
    f32(packed & 0xffu) / 255.0,
    f32((packed >> 8u) & 0xffu) / 255.0,
    f32((packed >> 16u) & 0xffu) / 255.0,
    f32((packed >> 24u) & 0xffu) / 255.0,
  );
}

fn ks_from_r(r: f32) -> f32 {
  let c = clamp(r, KM_FLOOR, 1.0);
  let d = 1.0 - c;
  return (d * d) / (2.0 * c);
}

fn r_from_ks(ks: f32) -> f32 {
  let q = max(0.0, ks);
  return 1.0 / (1.0 + q + sqrt(q * q + 2.0 * q));
}

fn linear_srgb_to_spectrum8(rgb: vec3<f32>) -> array<f32, 8> {
  var out_bands: array<f32, 8>;
  for (var i: u32 = 0u; i < 8u; i = i + 1u) {
    out_bands[i] = clamp(
      rgb.r * BASIS_R[i] + rgb.g * BASIS_G[i] + rgb.b * BASIS_B[i],
      KM_FLOOR,
      1.0,
    );
  }
  return out_bands;
}

fn spectrum8_to_linear_srgb(spec: array<f32, 8>) -> vec3<f32> {
  var r: f32 = 0.0;
  var g: f32 = 0.0;
  var b: f32 = 0.0;
  for (var i: u32 = 0u; i < 8u; i = i + 1u) {
    r = r + REC_R[i] * spec[i];
    g = g + REC_G[i] * spec[i];
    b = b + REC_B[i] * spec[i];
  }
  return clamp(vec3<f32>(r, g, b), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linear_srgb_to_oklab(rgb: vec3<f32>) -> vec3<f32> {
  let l = pow(max(0.0, 0.41222147 * rgb.r + 0.53633254 * rgb.g + 0.05144599 * rgb.b), 1.0 / 3.0);
  let m = pow(max(0.0, 0.21190350 * rgb.r + 0.68069955 * rgb.g + 0.10739696 * rgb.b), 1.0 / 3.0);
  let s = pow(max(0.0, 0.08830246 * rgb.r + 0.28171884 * rgb.g + 0.62997870 * rgb.b), 1.0 / 3.0);
  return vec3<f32>(
    0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
    1.97799850 * l - 2.42859220 * m + 0.45059371 * s,
    0.02590404 * l + 0.78277177 * m - 0.80867577 * s,
  );
}

fn oklab_to_linear_display_p3(lab: vec3<f32>) -> vec3<f32> {
  let lr = lab.x + 0.39633778 * lab.y + 0.21580376 * lab.z;
  let mr = lab.x - 0.10556135 * lab.y - 0.06385417 * lab.z;
  let sr = lab.x - 0.08948418 * lab.y - 1.29148555 * lab.z;
  let l = lr * lr * lr;
  let m = mr * mr * mr;
  let s = sr * sr * sr;
  return vec3<f32>(
    3.1277136 * l - 2.2571357 * m + 0.1294221 * s,
    -1.0910093 * l + 2.4133327 * m - 0.3223234 * s,
    -0.0260108 * l - 0.5080464 * m + 1.5340572 * s,
  );
}

fn soft_map_oklab_to_display_p3(lab: vec3<f32>) -> vec3<f32> {
  let raw_p3 = oklab_to_linear_display_p3(lab);
  if (all(raw_p3 >= vec3<f32>(0.0)) && all(raw_p3 <= vec3<f32>(1.0))) {
    return raw_p3;
  }
  let chroma = sqrt(lab.y * lab.y + lab.z * lab.z);
  if (chroma <= 1e-6) {
    return clamp(raw_p3, vec3<f32>(0.0), vec3<f32>(0.0) + vec3<f32>(1.0));
  }
  let dir_a = lab.y / chroma;
  let dir_b = lab.z / chroma;
  var lo: f32 = 0.0;
  var hi: f32 = chroma;
  for (var iter: u32 = 0u; iter < 10u; iter = iter + 1u) {
    let mid = 0.5 * (lo + hi);
    let cand = oklab_to_linear_display_p3(vec3<f32>(lab.x, dir_a * mid, dir_b * mid));
    if (all(cand >= vec3<f32>(0.0)) && all(cand <= vec3<f32>(1.0))) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  let c_max = max(1e-5, lo);
  let knee = 0.88 * c_max;
  var c_mapped = chroma;
  if (chroma > knee) {
    let span = max(1e-5, c_max - knee);
    let excess = chroma - knee;
    c_mapped = knee + span * (excess / (excess + span));
  }
  return clamp(
    oklab_to_linear_display_p3(vec3<f32>(lab.x, dir_a * c_mapped, dir_b * c_mapped)),
    vec3<f32>(0.0),
    vec3<f32>(1.0),
  );
}

@compute @workgroup_size(16, 16, 1)
fn main(
  @builtin(workgroup_id) wg_id: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let wg_index = wg_id.x;
  if (wg_index >= params.active_workgroup_count) {
    return;
  }

  let desc = worklist[wg_index];
  let out_coords = vec2<i32>(
    i32(desc.atlas_origin_x + lid.x),
    i32(desc.atlas_origin_y + lid.y),
  );

  let local_pixel_idx = (wg_index << 8u) + (lid.y << 4u) + lid.x;
  let pig_raw = packed_pigment_subtiles[local_pixel_idx];
  let base_raw = existing_substrate_subtiles[local_pixel_idx];

  if ((pig_raw >> 24u) == 0u && base_raw == 0u) {
    textureStore(
      out_display_p3_atlas,
      out_coords,
      vec4<f32>(params.substrate_p3_r, params.substrate_p3_g, params.substrate_p3_b, 1.0),
    );
    return;
  }

  let pig_srgb = unpack_rgba8(pig_raw);
  let base_srgb = unpack_rgba8(select(base_raw, params.substrate_srgb_packed, base_raw == 0u));

  let lin_base = vec3<f32>(
    srgb_to_linear(base_srgb.r),
    srgb_to_linear(base_srgb.g),
    srgb_to_linear(base_srgb.b),
  );
  if (pig_srgb.a <= 1e-5) {
    let base_p3 = soft_map_oklab_to_display_p3(linear_srgb_to_oklab(lin_base));
    textureStore(out_display_p3_atlas, out_coords, vec4<f32>(base_p3, 1.0));
    return;
  }

  let lin_pig = vec3<f32>(
    srgb_to_linear(pig_srgb.r),
    srgb_to_linear(pig_srgb.g),
    srgb_to_linear(pig_srgb.b),
  );
  let spec_a = linear_srgb_to_spectrum8(lin_base);
  let spec_b = linear_srgb_to_spectrum8(lin_pig);

  let t = clamp(pig_srgb.a, 0.0, 1.0);
  let lum_a = max(KM_FLOOR, dot(lin_base, vec3<f32>(0.2126, 0.7152, 0.0722)));
  let lum_b = max(KM_FLOOR, dot(lin_pig, vec3<f32>(0.2126, 0.7152, 0.0722)));
  let c_a = pow(1.0 - t, params.concentration_gamma) * lum_a;
  let c_b = pow(t, params.concentration_gamma) * lum_b;
  let inv_sum = 1.0 / max(1e-6, c_a + c_b);

  var mixed_spec: array<f32, 8>;
  for (var b_idx: u32 = 0u; b_idx < 8u; b_idx = b_idx + 1u) {
    let ks_mix = (ks_from_r(spec_a[b_idx]) * c_a + ks_from_r(spec_b[b_idx]) * c_b) * inv_sum;
    mixed_spec[b_idx] = r_from_ks(ks_mix);
  }

  let mixed_lin_srgb = spectrum8_to_linear_srgb(mixed_spec);
  let p3_rgb = soft_map_oklab_to_display_p3(linear_srgb_to_oklab(mixed_lin_srgb));
  textureStore(out_display_p3_atlas, out_coords, vec4<f32>(p3_rgb, 1.0));
}
