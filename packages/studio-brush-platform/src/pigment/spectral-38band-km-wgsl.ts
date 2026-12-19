/**
 * WebGPU WGSL 단일 정본 38밴드 Kubelka-Munk(무한층 혼색 + 2-Flux 유한 도막 글레이징 + T19 픽업 게이트) 및
 * OKLab Display-P3 등색상 소프트 니(`0.88 * C_max`) 셰이더 스니펫.
 * CPU 테이블(`spectral-38band-km.ts`)과 동일한 38밴드 가중치·기저 및 OKLab 행렬을 공유한다.
 */
import {
  CIE_1931_D65_WEIGHTS_X,
  CIE_1931_D65_WEIGHTS_Y,
  CIE_1931_D65_WEIGHTS_Z,
  SPECTRAL_38BAND_BASIS,
} from "./spectral-38band-km";

function wgslArray(name: string, values: readonly number[]): string {
  return `const ${name}: array<f32, 38> = array<f32, 38>(${values.map((v) => v.toFixed(6)).join(", ")});`;
}

export const SPECTRAL_38BAND_KM_WGSL_SNIPPET: string = /* wgsl */ `
const SPECTRAL38_EPS: f32 = 0.0001;
${wgslArray("SPECTRAL38_WX", CIE_1931_D65_WEIGHTS_X)}
${wgslArray("SPECTRAL38_WY", CIE_1931_D65_WEIGHTS_Y)}
${wgslArray("SPECTRAL38_WZ", CIE_1931_D65_WEIGHTS_Z)}
${wgslArray("SPECTRAL38_BC", SPECTRAL_38BAND_BASIS.C)}
${wgslArray("SPECTRAL38_BM", SPECTRAL_38BAND_BASIS.M)}
${wgslArray("SPECTRAL38_BY", SPECTRAL_38BAND_BASIS.Y)}
${wgslArray("SPECTRAL38_BR", SPECTRAL_38BAND_BASIS.R)}
${wgslArray("SPECTRAL38_BG", SPECTRAL_38BAND_BASIS.G)}
${wgslArray("SPECTRAL38_BB", SPECTRAL_38BAND_BASIS.B)}

fn spectral38_srgb_to_lin_ch(c: f32) -> f32 {
  let x = clamp(c, 0.0, 1.0);
  return select(pow((x + 0.055) / 1.055, 2.4), x / 12.92, x <= 0.04045);
}

fn spectral38_lin_to_srgb_ch(c: f32) -> f32 {
  let x = clamp(c, 0.0, 1.0);
  return select(1.055 * pow(x, 1.0 / 2.4) - 0.055, x * 12.92, x <= 0.0031308);
}

fn spectral38_cbrt_signed(x: f32) -> f32 {
  return select(-pow(-x, 1.0 / 3.0), pow(max(0.0, x), 1.0 / 3.0), x >= 0.0);
}

fn spectral38_lin_srgb_to_oklab(rgb: vec3<f32>) -> vec3<f32> {
  let l = spectral38_cbrt_signed(0.41222147 * rgb.r + 0.53633254 * rgb.g + 0.05144599 * rgb.b);
  let m = spectral38_cbrt_signed(0.21190350 * rgb.r + 0.68069955 * rgb.g + 0.10739696 * rgb.b);
  let s = spectral38_cbrt_signed(0.08830246 * rgb.r + 0.28171884 * rgb.g + 0.62997870 * rgb.b);
  return vec3<f32>(
    0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
    1.97799850 * l - 2.42859221 * m + 0.45059371 * s,
    0.02590404 * l + 0.78277177 * m - 0.80867577 * s,
  );
}

fn spectral38_oklab_to_lin_srgb_unclamped(lab: vec3<f32>) -> vec3<f32> {
  let l_ = lab.x + 0.39633778 * lab.y + 0.21580376 * lab.z;
  let m_ = lab.x - 0.10556135 * lab.y - 0.06385417 * lab.z;
  let s_ = lab.x - 0.08948418 * lab.y - 1.29148555 * lab.z;
  let l = l_ * l_ * l_;
  let m = m_ * m_ * m_;
  let s = s_ * s_ * s_;
  return vec3<f32>(
    4.07674166 * l - 3.30771159 * m + 0.23096993 * s,
    -1.26843800 * l + 2.60975740 * m - 0.34131940 * s,
    -0.00419609 * l - 0.70341861 * m + 1.70761470 * s,
  );
}

fn spectral38_p3_lin_to_srgb_lin_soft_knee(p3_in: vec3<f32>, knee_ratio: f32) -> vec3<f32> {
  let p3 = clamp(p3_in, vec3<f32>(0.0), vec3<f32>(1.0));
  let srgb_raw = vec3<f32>(
    1.22494018 * p3.r - 0.22494018 * p3.g,
    -0.04205695 * p3.r + 1.04205695 * p3.g,
    -0.01963755 * p3.r - 0.07863605 * p3.g + 1.09827360 * p3.b,
  );
  let lab = spectral38_lin_srgb_to_oklab(srgb_raw);
  let L = clamp(lab.x, 0.0, 1.0);
  if (L <= 0.000001) { return vec3<f32>(0.0); }
  if (L >= 0.999999) { return vec3<f32>(1.0); }
  let c = length(lab.yz);
  if (c <= 0.0000001) {
    return clamp(spectral38_oklab_to_lin_srgb_unclamped(vec3<f32>(L, 0.0, 0.0)), vec3<f32>(0.0), vec3<f32>(1.0));
  }
  let dir = lab.yz / c;
  var lo: f32 = 0.0;
  var hi: f32 = 0.45;
  for (var it: u32 = 0u; it < 20u; it = it + 1u) {
    let mid = 0.5 * (lo + hi);
    let cand = spectral38_oklab_to_lin_srgb_unclamped(vec3<f32>(L, dir.x * mid, dir.y * mid));
    let ok = all(cand >= vec3<f32>(0.0)) && all(cand <= vec3<f32>(1.0));
    lo = select(lo, mid, ok);
    hi = select(mid, hi, ok);
  }
  let c_max = lo;
  let kr = clamp(knee_ratio, 0.5, 0.99);
  let c_knee = kr * c_max;
  let in_unit = all(srgb_raw >= vec3<f32>(0.0)) && all(srgb_raw <= vec3<f32>(1.0));
  if (c <= c_knee && in_unit) {
    return srgb_raw;
  }
  let span = max(0.000001, c_max - c_knee);
  let ex = max(0.0, c - c_knee);
  let c_out = select(c_knee + (span * ex) / (ex + span), c, c <= c_knee);
  return clamp(
    spectral38_oklab_to_lin_srgb_unclamped(vec3<f32>(L, dir.x * c_out, dir.y * c_out)),
    vec3<f32>(0.0),
    vec3<f32>(1.0),
  );
}

fn spectral38_band_reflectance(lin: vec3<f32>, i: u32) -> f32 {
  let w = min(lin.r, min(lin.g, lin.b));
  let d = lin - vec3<f32>(w);
  let c = min(d.g, d.b);
  let m = min(d.r, d.b);
  let y = min(d.r, d.g);
  let pr = min(max(0.0, d.r - d.b), max(0.0, d.r - d.g));
  let pg = min(max(0.0, d.g - d.b), max(0.0, d.g - d.r));
  let pb = min(max(0.0, d.b - d.g), max(0.0, d.b - d.r));
  let val = w
    + c * SPECTRAL38_BC[i]
    + m * SPECTRAL38_BM[i]
    + y * SPECTRAL38_BY[i]
    + pr * SPECTRAL38_BR[i]
    + pg * SPECTRAL38_BG[i]
    + pb * SPECTRAL38_BB[i];
  return clamp(val, SPECTRAL38_EPS, 1.0);
}

fn spectral38_finite_layer_band(r_inf_raw: f32, sub_raw: f32, sd_raw: f32) -> f32 {
  let r_inf = clamp(r_inf_raw, SPECTRAL38_EPS, 0.999999);
  let sub = clamp(sub_raw, SPECTRAL38_EPS, 1.0);
  let sd = max(0.0, sd_raw);
  if (sd <= 0.0000001) { return sub; }
  let r2 = r_inf * r_inf;
  let b = (1.0 - r2) / (2.0 * r_inf);
  let em = exp(-b * sd);
  let e2 = em * em;
  let denom = max(0.000001, 1.0 - r2 * e2);
  let R = (r_inf * (1.0 - e2)) / denom;
  let T = ((1.0 - r2) * em) / denom;
  return clamp(R + (T * T * sub) / max(0.000001, 1.0 - R * sub), SPECTRAL38_EPS, 1.0);
}

fn spectral38_glaze_over_substrate_lin(
  pigment_lin: vec3<f32>,
  substrate_lin: vec3<f32>,
  wash_cov: f32,
  stroke_opacity: f32,
  film_thickness: f32,
) -> vec3<f32> {
  let cov = clamp(wash_cov, 0.0, 1.0);
  let op = clamp(stroke_opacity, 0.0, 1.0);
  let sd = max(0.0, film_thickness) * cov;
  if (cov * op <= 0.0000001 || sd <= 0.0000001) {
    return clamp(substrate_lin, vec3<f32>(0.0), vec3<f32>(1.0));
  }
  var xyz = vec3<f32>(0.0);
  for (var i: u32 = 0u; i < 38u; i = i + 1u) {
    let rp = spectral38_band_reflectance(pigment_lin, i);
    let rs = spectral38_band_reflectance(substrate_lin, i);
    let glazed = spectral38_finite_layer_band(rp, rs, sd);
    let r_out = rs + (glazed - rs) * op;
    xyz = xyz + r_out * vec3<f32>(SPECTRAL38_WX[i], SPECTRAL38_WY[i], SPECTRAL38_WZ[i]);
  }
  return vec3<f32>(
    clamp(3.240970 * xyz.x - 1.537383 * xyz.y - 0.498611 * xyz.z, 0.0, 1.0),
    clamp(-0.969244 * xyz.x + 1.875968 * xyz.y + 0.041555 * xyz.z, 0.0, 1.0),
    clamp(0.055630 * xyz.x - 0.203977 * xyz.y + 1.056972 * xyz.z, 0.0, 1.0),
  );
}

fn spectral38_wet_pickup_safe_lin(
  brush_lin: vec3<f32>,
  canvas_premul_lin: vec3<f32>,
  canvas_alpha: f32,
  canvas_tau: f32,
  pickup_strength: f32,
) -> vec3<f32> {
  let a = clamp(canvas_alpha, 0.0, 1.0);
  let tau = max(0.0, canvas_tau);
  let s = clamp(pickup_strength, 0.0, 1.0);
  if (a <= 0.00001 || tau <= 0.000001 || s <= 0.000001) {
    return clamp(brush_lin, vec3<f32>(0.0), vec3<f32>(1.0));
  }
  let w = clamp(s * a * (1.0 - exp(-3.0 * tau)), 0.0, 1.0);
  if (w <= 0.000001) {
    return clamp(brush_lin, vec3<f32>(0.0), vec3<f32>(1.0));
  }
  let unpremul = clamp(canvas_premul_lin / a, vec3<f32>(0.0), vec3<f32>(1.0));
  var lum_a: f32 = 0.0;
  var lum_b: f32 = 0.0;
  for (var i: u32 = 0u; i < 38u; i = i + 1u) {
    lum_a = lum_a + spectral38_band_reflectance(brush_lin, i) * SPECTRAL38_WY[i];
    lum_b = lum_b + spectral38_band_reflectance(unpremul, i) * SPECTRAL38_WY[i];
  }
  let fa = 1.0 - w;
  let ca = fa * fa * max(SPECTRAL38_EPS, lum_a);
  let cb = w * w * max(SPECTRAL38_EPS, lum_b);
  let inv_tot = 1.0 / max(SPECTRAL38_EPS, ca + cb);
  var xyz = vec3<f32>(0.0);
  for (var i: u32 = 0u; i < 38u; i = i + 1u) {
    let ra = spectral38_band_reflectance(brush_lin, i);
    let rb = spectral38_band_reflectance(unpremul, i);
    let ksa = ((1.0 - ra) * (1.0 - ra)) / (2.0 * ra);
    let ksb = ((1.0 - rb) * (1.0 - rb)) / (2.0 * rb);
    let ksm = (ksa * ca + ksb * cb) * inv_tot;
    let rmix = max(SPECTRAL38_EPS, 1.0 / (1.0 + ksm + sqrt(ksm * ksm + 2.0 * ksm)));
    xyz = xyz + rmix * vec3<f32>(SPECTRAL38_WX[i], SPECTRAL38_WY[i], SPECTRAL38_WZ[i]);
  }
  return vec3<f32>(
    clamp(3.240970 * xyz.x - 1.537383 * xyz.y - 0.498611 * xyz.z, 0.0, 1.0),
    clamp(-0.969244 * xyz.x + 1.875968 * xyz.y + 0.041555 * xyz.z, 0.0, 1.0),
    clamp(0.055630 * xyz.x - 0.203977 * xyz.y + 1.056972 * xyz.z, 0.0, 1.0),
  );
}

fn spectral38_mix_srgb(col_a: vec3<f32>, col_b: vec3<f32>, t: f32) -> vec3<f32> {
  let mt = clamp(t, 0.0, 1.0);
  let la = vec3<f32>(
    spectral38_srgb_to_lin_ch(col_a.r),
    spectral38_srgb_to_lin_ch(col_a.g),
    spectral38_srgb_to_lin_ch(col_a.b),
  );
  let lb = vec3<f32>(
    spectral38_srgb_to_lin_ch(col_b.r),
    spectral38_srgb_to_lin_ch(col_b.g),
    spectral38_srgb_to_lin_ch(col_b.b),
  );
  var lum_a: f32 = 0.0;
  var lum_b: f32 = 0.0;
  for (var i: u32 = 0u; i < 38u; i = i + 1u) {
    lum_a = lum_a + spectral38_band_reflectance(la, i) * SPECTRAL38_WY[i];
    lum_b = lum_b + spectral38_band_reflectance(lb, i) * SPECTRAL38_WY[i];
  }
  let fa = 1.0 - mt;
  let ca = fa * fa * max(SPECTRAL38_EPS, lum_a);
  let cb = mt * mt * max(SPECTRAL38_EPS, lum_b);
  let inv_tot = 1.0 / max(SPECTRAL38_EPS, ca + cb);
  var xyz = vec3<f32>(0.0);
  for (var i: u32 = 0u; i < 38u; i = i + 1u) {
    let ra = spectral38_band_reflectance(la, i);
    let rb = spectral38_band_reflectance(lb, i);
    let ksa = ((1.0 - ra) * (1.0 - ra)) / (2.0 * ra);
    let ksb = ((1.0 - rb) * (1.0 - rb)) / (2.0 * rb);
    let ksm = (ksa * ca + ksb * cb) * inv_tot;
    let rmix = max(SPECTRAL38_EPS, 1.0 / (1.0 + ksm + sqrt(ksm * ksm + 2.0 * ksm)));
    xyz = xyz + rmix * vec3<f32>(SPECTRAL38_WX[i], SPECTRAL38_WY[i], SPECTRAL38_WZ[i]);
  }
  let out_lin = vec3<f32>(
    clamp(3.240970 * xyz.x - 1.537383 * xyz.y - 0.498611 * xyz.z, 0.0, 1.0),
    clamp(-0.969244 * xyz.x + 1.875968 * xyz.y + 0.041555 * xyz.z, 0.0, 1.0),
    clamp(0.055630 * xyz.x - 0.203977 * xyz.y + 1.056972 * xyz.z, 0.0, 1.0),
  );
  return vec3<f32>(
    spectral38_lin_to_srgb_ch(out_lin.r),
    spectral38_lin_to_srgb_ch(out_lin.g),
    spectral38_lin_to_srgb_ch(out_lin.b),
  );
}
`;
