/**
 * Studio Path Tracer — WGSL BSDF · 샘플링 · 기하 유틸 조각 (studio-pathtrace-wgsl-bsdf)
 *
 * `studio-pathtrace-wgsl.ts` 메가커널에 합성되는 순수 WGSL 함수 조각이다.
 * PCG 해시·층화·디스크/코사인/GGX VNDF 샘플링, Duff ONB, GGX/Smith/Schlick BSDF 평가·PDF·샘플링,
 * MIS 파워 휴리스틱, 광선·AABB·워터타이트 삼각형·평행사변형 교차 및 카메라 광선 생성을 담는다.
 *
 * 드리프트 방지 계약:
 *  - 수치 상수(`PT_PCG_*`, `PT_MIX_*`, `PT_MIN_ALPHA`, `PT_PI`, `PT_LUMA`, `PT_INV_LIMIT`,
 *    `PT_TFAR_SCALE`, `PT_DIM_JITTER_*`)와 바인딩(`pt_u`, `pt_materials`)은
 *    `studio-pathtrace-wgsl.ts` 상단에서 TS 정본 상수로 보간·선언된다.
 *  - 각 WGSL 함수 위 주석에 대응 CPU TS 함수명을 표기한다.
 */

export const STUDIO_PATHTRACE_WGSL_BSDF_SECTION = `// TS: studioPathtracePcgHash
fn pt_pcg_hash(input: u32) -> u32 {
  let state: u32 = input * PT_PCG_MULT + PT_PCG_INC;
  let shifted: u32 = ((state >> ((state >> 28u) + 4u)) ^ state);
  let word: u32 = shifted * PT_PCG_OUT;
  return (word >> 22u) ^ word;
}

// TS: studioPathtraceHash
fn pt_hash(pixel: u32, samp: u32, bounce: u32, dim: u32, seed: u32) -> u32 {
  var h: u32 = pt_pcg_hash(seed ^ pixel);
  h = pt_pcg_hash(h ^ (samp * PT_MIX_SAMPLE));
  h = pt_pcg_hash(h ^ (bounce * PT_MIX_BOUNCE));
  h = pt_pcg_hash(h ^ (dim * PT_MIX_DIM));
  return h;
}

// TS: studioPathtraceRandom01
fn pt_rand01(pixel: u32, samp: u32, bounce: u32, dim: u32, seed: u32) -> f32 {
  return f32(pt_hash(pixel, samp, bounce, dim, seed)) * 2.3283064365386963e-10;
}

// TS: studioPathtraceStrataPerAxis
fn pt_strata(spp: u32) -> u32 {
  return max(1u, u32(floor(sqrt(f32(max(1u, spp))))));
}

// TS: sampleStudioPathtraceUniformDisk
fn pt_sample_disk(u1: f32, u2: f32) -> vec2<f32> {
  let a: f32 = 2.0 * u1 - 1.0;
  let b: f32 = 2.0 * u2 - 1.0;
  if (a == 0.0 && b == 0.0) { return vec2<f32>(0.0, 0.0); }
  var r: f32 = 0.0;
  var phi: f32 = 0.0;
  if (a * a > b * b) {
    r = a;
    phi = (PT_PI / 4.0) * (b / a);
  } else {
    r = b;
    phi = PT_PI / 2.0 - (PT_PI / 4.0) * (a / b);
  }
  return vec2<f32>(r * cos(phi), r * sin(phi));
}

// TS: sampleStudioPathtraceCosineHemisphere
fn pt_sample_cosine(u1: f32, u2: f32) -> vec3<f32> {
  let d: vec2<f32> = pt_sample_disk(u1, u2);
  return vec3<f32>(d.x, d.y, sqrt(max(0.0, 1.0 - d.x * d.x - d.y * d.y)));
}

// TS: sampleStudioPathtraceGgxVndf (Heitz 2018)
fn pt_sample_ggx_vndf(wo: vec3<f32>, alpha: f32, u1: f32, u2: f32) -> vec3<f32> {
  var vh: vec3<f32> = vec3<f32>(alpha * wo.x, alpha * wo.y, wo.z);
  let vlen: f32 = length(vh);
  if (vlen > 0.0) { vh = vh / vlen; } else { vh = vec3<f32>(0.0, 0.0, 1.0); }
  let lensq: f32 = vh.x * vh.x + vh.y * vh.y;
  var t1: vec3<f32> = vec3<f32>(1.0, 0.0, 0.0);
  if (lensq > 0.0) { t1 = vec3<f32>(-vh.y, vh.x, 0.0) * inverseSqrt(lensq); }
  let t2: vec3<f32> = cross(vh, t1);
  let r: f32 = sqrt(u1);
  let phi: f32 = 2.0 * PT_PI * u2;
  let p1: f32 = r * cos(phi);
  var p2: f32 = r * sin(phi);
  let s: f32 = 0.5 * (1.0 + vh.z);
  p2 = (1.0 - s) * sqrt(max(0.0, 1.0 - p1 * p1)) + s * p2;
  let nz: f32 = sqrt(max(0.0, 1.0 - p1 * p1 - p2 * p2));
  let nh: vec3<f32> = p1 * t1 + p2 * t2 + nz * vh;
  return normalize(vec3<f32>(alpha * nh.x, alpha * nh.y, max(1e-9, nh.z)));
}

// TS: buildStudioPathtraceOnb (Duff et al.)
fn pt_onb_tangent(n: vec3<f32>) -> vec3<f32> {
  var sgn: f32 = 1.0;
  if (n.z < 0.0) { sgn = -1.0; }
  let a: f32 = -1.0 / (sgn + n.z);
  return vec3<f32>(1.0 + sgn * n.x * n.x * a, sgn * n.x * n.y * a, -sgn * n.x);
}

fn pt_onb_bitangent(n: vec3<f32>) -> vec3<f32> {
  var sgn: f32 = 1.0;
  if (n.z < 0.0) { sgn = -1.0; }
  let a: f32 = -1.0 / (sgn + n.z);
  return vec3<f32>(n.x * n.y * a, sgn + n.y * n.y * a, -n.y);
}

// TS: studioPathtraceAlphaFromRoughness
fn pt_alpha(roughness: f32) -> f32 {
  let r: f32 = clamp(roughness, 0.0, 1.0);
  return max(PT_MIN_ALPHA, r * r);
}

// TS: studioPathtraceDistributionGgx
fn pt_d_ggx(cos_h: f32, alpha: f32) -> f32 {
  if (cos_h <= 0.0) { return 0.0; }
  let a2: f32 = alpha * alpha;
  let d: f32 = cos_h * cos_h * (a2 - 1.0) + 1.0;
  return a2 / (PT_PI * d * d);
}

// TS: studioPathtraceSmithG2 (height-correlated)
fn pt_g2(cos_o: f32, cos_i: f32, alpha: f32) -> f32 {
  if (cos_o <= 0.0 || cos_i <= 0.0) { return 0.0; }
  let a2: f32 = alpha * alpha;
  let lo: f32 = cos_i * sqrt(a2 + (1.0 - a2) * cos_o * cos_o);
  let li: f32 = cos_o * sqrt(a2 + (1.0 - a2) * cos_i * cos_i);
  let denom: f32 = lo + li;
  if (denom <= 0.0) { return 0.0; }
  return (2.0 * cos_o * cos_i) / denom;
}

// TS: studioPathtraceSmithG1
fn pt_g1(cos_o: f32, alpha: f32) -> f32 {
  if (cos_o <= 0.0) { return 0.0; }
  let a2: f32 = alpha * alpha;
  return (2.0 * cos_o) / (cos_o + sqrt(a2 + (1.0 - a2) * cos_o * cos_o));
}

struct PtMaterial {
  base: vec3<f32>,
  roughness: f32,
  emissive: vec3<f32>,
  metallic: f32,
  ior: f32,
}

fn pt_load_material(index: u32) -> PtMaterial {
  let v0: vec4<f32> = pt_materials[index * 3u];
  let v1: vec4<f32> = pt_materials[index * 3u + 1u];
  let v2: vec4<f32> = pt_materials[index * 3u + 2u];
  var m: PtMaterial;
  m.base = v0.xyz;
  m.roughness = v0.w;
  m.emissive = v1.xyz;
  m.metallic = v1.w;
  m.ior = v2.x;
  return m;
}

struct PtTerms {
  f0: vec3<f32>,
  diffuse: vec3<f32>,
  alpha: f32,
  spec_enabled: bool,
}

// TS: deriveMaterialTerms + studioPathtraceDielectricF0
fn pt_terms(m: PtMaterial) -> PtTerms {
  let metal: f32 = clamp(m.metallic, 0.0, 1.0);
  let k: f32 = (m.ior - 1.0) / (m.ior + 1.0);
  let dielectric: f32 = k * k;
  var t: PtTerms;
  t.f0 = vec3<f32>(dielectric) * (1.0 - metal) + m.base * metal;
  t.diffuse = m.base * (1.0 - metal);
  t.alpha = pt_alpha(m.roughness);
  t.spec_enabled = t.f0.x > 0.0 || t.f0.y > 0.0 || t.f0.z > 0.0;
  return t;
}

fn pt_pow5(x: f32) -> f32 {
  let x2: f32 = x * x;
  return x2 * x2 * x;
}

// TS: studioPathtraceSpecularLobeProbability
fn pt_spec_prob(m: PtMaterial, cos_o: f32) -> f32 {
  let t: PtTerms = pt_terms(m);
  if (!t.spec_enabled) { return 0.0; }
  let f0lum: f32 = dot(t.f0, PT_LUMA);
  let c: f32 = clamp(cos_o, 0.0, 1.0);
  let fr: f32 = f0lum + (1.0 - f0lum) * pt_pow5(1.0 - c);
  let dw: f32 = dot(t.diffuse, PT_LUMA);
  let denom: f32 = fr + dw;
  if (denom <= 0.0) { return 0.0; }
  return fr / denom;
}

// TS: evalStudioPathtraceBsdf
fn pt_eval_bsdf(m: PtMaterial, wo: vec3<f32>, wi: vec3<f32>) -> vec3<f32> {
  if (wo.z <= 0.0 || wi.z <= 0.0) { return vec3<f32>(0.0); }
  let t: PtTerms = pt_terms(m);
  var fres: vec3<f32> = vec3<f32>(0.0);
  var spec: vec3<f32> = vec3<f32>(0.0);
  if (t.spec_enabled) {
    let hv: vec3<f32> = wo + wi;
    let hlen: f32 = length(hv);
    if (hlen > 0.0) {
      let h: vec3<f32> = hv / hlen;
      let dot_wo_h: f32 = dot(wo, h);
      if (dot_wo_h > 0.0) {
        let schlick: f32 = pt_pow5(1.0 - min(1.0, dot_wo_h));
        fres = t.f0 + (vec3<f32>(1.0) - t.f0) * schlick;
        let d: f32 = pt_d_ggx(h.z, t.alpha);
        let g: f32 = pt_g2(wo.z, wi.z, t.alpha);
        spec = fres * (d * g / (4.0 * wo.z * wi.z));
      }
    }
  }
  return t.diffuse * (1.0 / PT_PI) * (vec3<f32>(1.0) - fres) + spec;
}

// TS: pdfStudioPathtraceBsdf
fn pt_pdf_bsdf(m: PtMaterial, wo: vec3<f32>, wi: vec3<f32>) -> f32 {
  if (wo.z <= 0.0 || wi.z <= 0.0) { return 0.0; }
  let p_spec: f32 = pt_spec_prob(m, wo.z);
  let alpha: f32 = pt_alpha(m.roughness);
  let pdf_diffuse: f32 = wi.z / PT_PI;
  var pdf_spec: f32 = 0.0;
  if (p_spec > 0.0) {
    let hv: vec3<f32> = wo + wi;
    let hlen: f32 = length(hv);
    if (hlen > 0.0) {
      let h: vec3<f32> = hv / hlen;
      if (dot(wo, h) > 0.0) {
        pdf_spec = (pt_g1(wo.z, alpha) * pt_d_ggx(h.z, alpha)) / (4.0 * wo.z);
      }
    }
  }
  return p_spec * pdf_spec + (1.0 - p_spec) * pdf_diffuse;
}

struct PtBsdfSample {
  wi: vec3<f32>,
  f: vec3<f32>,
  pdf: f32,
  valid: bool,
}

// TS: sampleStudioPathtraceBsdf
fn pt_sample_bsdf(m: PtMaterial, wo: vec3<f32>, u_lobe: f32, u1: f32, u2: f32) -> PtBsdfSample {
  var s: PtBsdfSample;
  s.wi = vec3<f32>(0.0, 0.0, 1.0);
  s.f = vec3<f32>(0.0);
  s.pdf = 0.0;
  s.valid = false;
  if (wo.z <= 0.0) { return s; }
  let p_spec: f32 = pt_spec_prob(m, wo.z);
  let alpha: f32 = pt_alpha(m.roughness);
  var wi: vec3<f32>;
  if (u_lobe < p_spec) {
    let h: vec3<f32> = pt_sample_ggx_vndf(wo, alpha, u1, u2);
    wi = 2.0 * dot(wo, h) * h - wo;
  } else {
    wi = pt_sample_cosine(u1, u2);
  }
  if (wi.z <= 0.0) { return s; }
  let pdf: f32 = pt_pdf_bsdf(m, wo, wi);
  if (pdf <= 0.0) { return s; }
  s.wi = wi;
  s.f = pt_eval_bsdf(m, wo, wi);
  s.pdf = pdf;
  s.valid = true;
  return s;
}

// TS: studioPathtracePowerHeuristic
fn pt_power_heuristic(a: f32, b: f32) -> f32 {
  let a2: f32 = a * a;
  let b2: f32 = b * b;
  let denom: f32 = a2 + b2;
  if (denom <= 0.0) { return 0.0; }
  return a2 / denom;
}

struct PtRay {
  o: vec3<f32>,
  d: vec3<f32>,
  inv: vec3<f32>,
  kx: u32,
  ky: u32,
  kz: u32,
  s: vec3<f32>,
}

fn pt_axis(v: vec3<f32>, a: u32) -> f32 {
  if (a == 0u) { return v.x; }
  if (a == 1u) { return v.y; }
  return v.z;
}

// TS: setStudioPathtraceRay
fn pt_make_ray(o: vec3<f32>, d: vec3<f32>) -> PtRay {
  var r: PtRay;
  r.o = o;
  r.d = d;
  // TS: saturateInverse — ±Inf 를 포화시켜 0 * Inf = NaN 으로 히트가 사라지는 것을 막는다.
  r.inv = clamp(vec3<f32>(1.0 / d.x, 1.0 / d.y, 1.0 / d.z), vec3<f32>(-PT_INV_LIMIT), vec3<f32>(PT_INV_LIMIT));
  let a: vec3<f32> = abs(d);
  var kz: u32 = 0u;
  if (a.y > a.x) { kz = 1u; }
  if (a.z > pt_axis(a, kz)) { kz = 2u; }
  var kx: u32 = kz + 1u;
  if (kx == 3u) { kx = 0u; }
  var ky: u32 = kx + 1u;
  if (ky == 3u) { ky = 0u; }
  let dkz: f32 = pt_axis(d, kz);
  if (dkz < 0.0) {
    let tmp: u32 = kx;
    kx = ky;
    ky = tmp;
  }
  r.kx = kx;
  r.ky = ky;
  r.kz = kz;
  r.s = vec3<f32>(pt_axis(d, kx) / dkz, pt_axis(d, ky) / dkz, 1.0 / dkz);
  return r;
}

// TS: intersectStudioPathtraceAabb
fn pt_hit_aabb(r: PtRay, lo: vec3<f32>, hi: vec3<f32>, t_min: f32, t_max: f32) -> f32 {
  let t1: vec3<f32> = (lo - r.o) * r.inv;
  let t2: vec3<f32> = (hi - r.o) * r.inv;
  let near: vec3<f32> = min(t1, t2);
  let far: vec3<f32> = max(t1, t2);
  let entry: f32 = max(max(near.x, max(near.y, near.z)), t_min);
  let exit: f32 = min(min(far.x, min(far.y, far.z)) * PT_TFAR_SCALE, t_max);
  if (entry <= exit) { return entry; }
  return -1.0;
}

struct PtTriHit {
  t: f32,
  u: f32,
  v: f32,
}

// TS: intersectStudioPathtraceTriangle (Woop watertight)
fn pt_hit_triangle(r: PtRay, a: vec3<f32>, b: vec3<f32>, c: vec3<f32>, t_min: f32, t_max: f32) -> PtTriHit {
  var out: PtTriHit;
  out.t = -1.0;
  out.u = 0.0;
  out.v = 0.0;
  let pa: vec3<f32> = a - r.o;
  let pb: vec3<f32> = b - r.o;
  let pc: vec3<f32> = c - r.o;
  let akz: f32 = pt_axis(pa, r.kz);
  let bkz: f32 = pt_axis(pb, r.kz);
  let ckz: f32 = pt_axis(pc, r.kz);
  let ax: f32 = pt_axis(pa, r.kx) - r.s.x * akz;
  let ay: f32 = pt_axis(pa, r.ky) - r.s.y * akz;
  let bx: f32 = pt_axis(pb, r.kx) - r.s.x * bkz;
  let by: f32 = pt_axis(pb, r.ky) - r.s.y * bkz;
  let cx: f32 = pt_axis(pc, r.kx) - r.s.x * ckz;
  let cy: f32 = pt_axis(pc, r.ky) - r.s.y * ckz;
  let eu: f32 = cx * by - cy * bx;
  let ev: f32 = ax * cy - ay * cx;
  let ew: f32 = bx * ay - by * ax;
  if ((eu < 0.0 || ev < 0.0 || ew < 0.0) && (eu > 0.0 || ev > 0.0 || ew > 0.0)) { return out; }
  let det: f32 = eu + ev + ew;
  if (det == 0.0) { return out; }
  let t_scaled: f32 = eu * (r.s.z * akz) + ev * (r.s.z * bkz) + ew * (r.s.z * ckz);
  var det_sign: f32 = 1.0;
  if (det < 0.0) { det_sign = -1.0; }
  let abs_det: f32 = det * det_sign;
  let t_signed: f32 = t_scaled * det_sign;
  if (t_signed <= t_min * abs_det || t_signed >= t_max * abs_det) { return out; }
  let inv_det: f32 = 1.0 / det;
  out.t = t_scaled * inv_det;
  out.u = ev * inv_det;
  out.v = ew * inv_det;
  return out;
}

// TS: intersectStudioPathtraceParallelogram
fn pt_hit_parallelogram(r: PtRay, origin: vec3<f32>, eu: vec3<f32>, ev: vec3<f32>, t_min: f32, t_max: f32) -> f32 {
  let p: vec3<f32> = cross(r.d, ev);
  let det: f32 = dot(eu, p);
  if (det == 0.0) { return -1.0; }
  let inv_det: f32 = 1.0 / det;
  let tv: vec3<f32> = r.o - origin;
  let s: f32 = dot(tv, p) * inv_det;
  if (s < 0.0 || s > 1.0) { return -1.0; }
  let q: vec3<f32> = cross(tv, eu);
  let tt: f32 = dot(r.d, q) * inv_det;
  if (tt < 0.0 || tt > 1.0) { return -1.0; }
  let hit: f32 = dot(ev, q) * inv_det;
  if (hit <= t_min || hit >= t_max) { return -1.0; }
  return hit;
}

// TS: generateStudioPathtraceCameraRay + studioPathtraceStratifiedPixelSample
fn pt_camera_ray(pixel: u32, samp: u32) -> PtRay {
  let strata: u32 = pt_strata(pt_u.samplesPerPixel);
  let cells: u32 = strata * strata;
  let cell: u32 = samp % cells;
  let cx: f32 = f32(cell % strata);
  let cy: f32 = f32(cell / strata);
  let jx: f32 = pt_rand01(pixel, samp, 0u, PT_DIM_JITTER_X, pt_u.seed);
  let jy: f32 = pt_rand01(pixel, samp, 0u, PT_DIM_JITTER_Y, pt_u.seed);
  let ju: f32 = (cx + jx) / f32(strata);
  let jv: f32 = (cy + jy) / f32(strata);
  let px: f32 = f32(pixel % pt_u.width);
  let py: f32 = f32(pixel / pt_u.width);
  let sx: f32 = ((2.0 * (px + ju)) / f32(pt_u.width) - 1.0) * pt_u.tanHalfFovY * pt_u.aspect;
  let sy: f32 = (1.0 - (2.0 * (py + jv)) / f32(pt_u.height)) * pt_u.tanHalfFovY;
  let dir: vec3<f32> = normalize(pt_u.camForward + pt_u.camRight * sx + pt_u.camUp * sy);
  return pt_make_ray(pt_u.camPos, dir);
}`;
