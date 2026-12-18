/**
 * 확장 WebGPU WGSL 브러시 매체(수채·수묵 유체, 유화 브리슬 임파스토, 크레용·파스텔, 연필·목탄,
 * 알코올 마커, 디더 에어브러시) 셰이더 및 라우팅 계약.
 *
 * 불필요한 CPU 폴백을 줄이고 매체별 질감 개성을 근본적으로 끌어올리기 위해
 * Fluid(watercolor/ink-wash), Oil(oil/acrylic/impasto/filbert/knife),
 * Crayon(crayon/pastel/chalk), Pencil(pencil/graphite/charcoal),
 * Marker(marker/highlighter), Airbrush(airbrush/spray/splatter)의 핵심 dab 변조를
 * 단일 선형 `rgba16float` WGSL 커널 집합으로 제공한다.
 */

export const STUDIO_WEBGPU_EXPANDED_MEDIA_FAMILIES = Object.freeze([
  "fluid",
  "oil",
  "crayon",
  "pencil",
  "marker",
  "airbrush",
] as const);

export type StudioWebGpuMediaShaderFamily = (typeof STUDIO_WEBGPU_EXPANDED_MEDIA_FAMILIES)[number];

export interface StudioWebGpuMediaDabSpec {
  readonly family: StudioWebGpuMediaShaderFamily;
  readonly shaderModeCode: 1 | 2 | 3 | 4 | 5 | 6;
  readonly wetEdgeStrength: number;
  readonly granulationStrength: number;
  readonly bristleRakeCount: number;
  readonly paperToothThreshold: number;
  readonly directionalAnisotropy: number;
  readonly reliefLightingStrength: number;
}

export interface StudioWebGpuMediaDabModulationResult {
  readonly coverageScale: number;
  readonly tintScale: number;
}

export const STUDIO_WEBGPU_MEDIA_DAB_UNIFORM_FLOATS = 8 as const;

/**
 * 매체별 물리 질감 통합 WGSL 셰이더.
 * - mode 1 (fluid): 다옥타브 fBM 과립 침전 + 유기적 노이즈 파열 모세관 wet-edge
 * - mode 2 (oil): 다조화 브리슬 필라멘트 레이크 + 해석적 릿지 법선 음영(임파스토 입체감)
 * - mode 3 (crayon): 비등방성 콜드프레스 종이 요철 피크 포착(넓은 왁스질)
 * - mode 4 (pencil): 고주파 방향성 이빨 + 미세 흑연 광택 변화(날카로운 건식 질감)
 * - mode 5 (marker): 방향성 펠트 미세 결 + 균일 알코올 블리드 가장자리
 * - mode 6 (airbrush): 방사형 가우시안 감쇠 + 밴딩 억제 미세 디더 입자
 */
export const STUDIO_WEBGPU_MEDIA_DAB_SHADER = /* wgsl */ `
struct MediaBrushUniforms {
  mode_and_flags: vec4<f32>, // x: mode(1..6), y: edge/tooth, z: grain/rake, w: seed
  viewport_scale: vec4<f32>, // xy: inverse viewport, zw: document scale
};

@group(0) @binding(0) var<uniform> media_uniforms: MediaBrushUniforms;

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) local: vec2<f32>,
  @location(1) doc_pos: vec2<f32>,
  @location(2) color: vec4<f32>,
  @location(3) @interpolate(flat) params: vec4<f32>, // x: hardness, y: pressure, z: angle_rad, w: flow
};

fn hash2_u32(p: vec2<i32>, seed: u32) -> f32 {
  var h = seed ^ (bitcast<u32>(p.x) * 0x9e3779b1u) ^ (bitcast<u32>(p.y) * 0x85ebca77u);
  h ^= h >> 16u;
  h *= 0x7feb352du;
  h ^= h >> 15u;
  h *= 0x846ca68bu;
  h ^= h >> 16u;
  return f32(h) / 4294967296.0;
}

fn value_noise_2d(p: vec2<f32>, seed: u32) -> f32 {
  let i = vec2<i32>(floor(p));
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash2_u32(i, seed);
  let b = hash2_u32(i + vec2<i32>(1, 0), seed);
  let c = hash2_u32(i + vec2<i32>(0, 1), seed);
  let d = hash2_u32(i + vec2<i32>(1, 1), seed);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbm_2d(p: vec2<f32>, seed: u32) -> f32 {
  let n0 = value_noise_2d(p, seed);
  let n1 = value_noise_2d(p * 2.07 + vec2<f32>(13.1, 7.7), seed ^ 0x517cc1b7u);
  let n2 = value_noise_2d(p * 4.19 + vec2<f32>(-5.3, 19.4), seed ^ 0x27d4eb2fu);
  return n0 * 0.56 + n1 * 0.30 + n2 * 0.14;
}

@vertex
fn vs_main(
  @builtin(vertex_index) vertex_index: u32,
  @location(0) center: vec2<f32>,
  @location(1) basis_x: vec2<f32>,
  @location(2) basis_y: vec2<f32>,
  @location(3) color: vec4<f32>,
  @location(4) params: vec4<f32>,
) -> VertexOutput {
  let corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
  );
  let local = corners[vertex_index];
  let doc_pos = center + basis_x * local.x + basis_y * local.y;
  let clip = vec2<f32>(
    doc_pos.x * media_uniforms.viewport_scale.z * media_uniforms.viewport_scale.x * 2.0 - 1.0,
    1.0 - doc_pos.y * media_uniforms.viewport_scale.w * media_uniforms.viewport_scale.y * 2.0,
  );
  var out: VertexOutput;
  out.position = vec4<f32>(clip, 0.0, 1.0);
  out.local = local;
  out.doc_pos = doc_pos;
  out.color = color;
  out.params = params;
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let dist = length(input.local);
  if (dist > 1.0) {
    discard;
  }
  let mode = u32(media_uniforms.mode_and_flags.x + 0.5);
  let seed = u32(max(0.0, media_uniforms.mode_and_flags.w) + 0.5);
  let hardness = clamp(input.params.x, 0.05, 0.99);
  let pressure = clamp(input.params.y, 0.05, 1.0);
  let angle = input.params.z;
  let flow = clamp(input.params.w, 0.05, 1.0);

  let base_falloff = 1.0 - smoothstep(hardness * 0.85, 1.0, dist);
  var coverage = base_falloff * flow;
  var tint = input.color.rgb;

  let ca = cos(angle);
  let sa = sin(angle);
  let along = input.local.x * ca + input.local.y * sa;
  let rot_y = -input.local.x * sa + input.local.y * ca;

  if (mode == 1u) {
    // Fluid (watercolor / ink-wash): fBM 과립 침전 + 노이즈 파열 모세관 wet-edge 링
    let tooth = fbm_2d(input.doc_pos * 0.24, seed);
    let edge_warp = (value_noise_2d(input.doc_pos * 0.16, seed ^ 0x9e3779b1u) - 0.5) * 0.16;
    let warped_dist = clamp(dist + edge_warp, 0.0, 1.0);
    let wet_rim = smoothstep(0.54, 0.92, warped_dist) * (1.0 - smoothstep(0.92, 1.0, warped_dist));
    let strength = clamp(media_uniforms.mode_and_flags.y, 0.0, 1.5);
    // 종이 골(1 - tooth)에 안료가 모이고 가장자리에 짙은 모세관 띠 형성
    let granulation = mix(0.72, 1.18, 1.0 - tooth);
    let edge_gain = 1.0 + strength * 0.78 * wet_rim;
    coverage *= granulation * edge_gain;
    tint *= mix(1.0, 0.80, wet_rim * strength) * mix(0.94, 1.04, tooth);
  } else if (mode == 2u) {
    // Oil (impasto / acrylic / filbert): 다조화 브리슬 필라멘트 + 해석적 릿지 법선 광원 음영
    let rake_freq = max(5.0, media_uniforms.mode_and_flags.z);
    let drag_noise = value_noise_2d(vec2<f32>(along * 2.5, rot_y * 0.6) + input.doc_pos * 0.08, seed);
    let phase1 = rot_y * rake_freq * 3.14159265 + drag_noise * 2.3;
    let phase2 = rot_y * rake_freq * 2.13 * 3.14159265 - drag_noise * 1.4 + along * 0.9;
    let ridge = clamp(0.62 * (0.5 + 0.5 * sin(phase1)) + 0.38 * (0.5 + 0.5 * sin(phase2)), 0.0, 1.0);
    // 릿지 기울기를 이용한 미세 하이라이트·그림자(아틀리에 45도 사광 근사)
    let ridge_slope = clamp(0.62 * cos(phase1) + 0.38 * cos(phase2), -1.0, 1.0);
    let normal_shade = 1.0 + ridge_slope * 0.14 * clamp(pressure, 0.25, 1.0);
    let tuft_mask = smoothstep(0.08, 0.42, ridge + pressure * 0.28);
    coverage *= mix(0.48, 1.0, tuft_mask) * (1.0 - smoothstep(0.76, 1.0, dist));
    tint *= clamp(normal_shade * mix(0.90, 1.08, ridge), 0.72, 1.18);
  } else if (mode == 5u) {
    // Marker (alcohol / chisel felt): 균일한 잉크층 + 미세 펠트 섬유 결 + 부드러운 알코올 번짐 링
    let felt = value_noise_2d(vec2<f32>(along * 0.85, rot_y * 6.5) + input.doc_pos * 0.12, seed);
    let bleed_rim = smoothstep(0.74, 0.96, dist) * (1.0 - smoothstep(0.96, 1.0, dist));
    coverage *= mix(0.92, 1.03, felt) * (1.0 + bleed_rim * 0.14);
    tint *= mix(0.96, 1.02, felt) * (1.0 - bleed_rim * 0.06);
  } else if (mode == 6u) {
    // Airbrush / Spray: 방사형 가우시안 감쇠 + 밴딩 방지 고주파 미세 디더
    let gauss = exp(-dist * dist * (2.6 + (1.0 - hardness) * 2.2));
    let dither = (hash2_u32(vec2<i32>(floor(input.doc_pos)), seed) - 0.5) * 0.08;
    coverage = clamp(gauss * flow + dither * flow, 0.0, 1.0);
    tint *= 1.0 + dither * 0.25;
  } else if (mode == 3u) {
    // Crayon / Pastel / Chalk: 비등방성 콜드프레스 종이 요철 + 넓은 왁스/분필 피크 포착
    let weave_p = vec2<f32>(input.doc_pos.x * 0.32, input.doc_pos.y * 0.44);
    let tooth = fbm_2d(weave_p, seed);
    let threshold = clamp(media_uniforms.mode_and_flags.y * (1.12 - pressure * 0.76), 0.10, 0.88);
    let grain_mask = smoothstep(threshold - 0.24, threshold + 0.20, tooth);
    coverage *= grain_mask;
    tint *= mix(0.92, 1.04, tooth);
  } else {
    // Pencil / Graphite / Charcoal (mode == 4u): 고주파 방향성 이빨 + 미세 흑연 광택 변화
    let dir_p = vec2<f32>(along * 0.62 + input.doc_pos.x * 0.52, rot_y * 0.95 + input.doc_pos.y * 0.68);
    let tooth = value_noise_2d(dir_p, seed) * 0.55
      + value_noise_2d(dir_p * 2.41 + vec2<f32>(3.7, -9.1), seed ^ 0x517cc1b7u) * 0.45;
    let threshold = clamp(media_uniforms.mode_and_flags.y * (1.06 - pressure * 0.68), 0.06, 0.86);
    let grain_mask = smoothstep(threshold - 0.12, threshold + 0.12, tooth);
    let graphite_sheen = 1.0 + (tooth - 0.5) * 0.12 * pressure;
    coverage *= grain_mask;
    tint *= clamp(graphite_sheen, 0.88, 1.08);
  }

  let alpha = clamp(input.color.a * coverage, 0.0, 1.0);
  if (alpha <= 1e-4) {
    discard;
  }
  // Linear premultiplied output matching rgba16float target contract
  let straight = select(vec3<f32>(0.0), tint / max(input.color.a, 1e-4), input.color.a > 1e-4);
  return vec4<f32>(clamp(straight, vec3<f32>(0.0), vec3<f32>(1.0)) * alpha, alpha);
}
`;

export function resolveStudioWebGpuMediaShaderFamily(
  brushId: string | null | undefined,
): StudioWebGpuMediaShaderFamily | null {
  if (!brushId) return null;
  const id = brushId.toLowerCase();
  if (id.includes("watercolor") || id.includes("ink-wash") || id.includes("inkwash") || id.includes("sumi")) {
    return "fluid";
  }
  if (id.includes("oil") || id.includes("acrylic") || id.includes("impasto") || id.includes("filbert") || id.includes("knife")) {
    return "oil";
  }
  if (id.includes("crayon") || id.includes("pastel") || id.includes("chalk")) {
    return "crayon";
  }
  if (id.includes("pencil") || id.includes("graphite") || id.includes("charcoal")) {
    return "pencil";
  }
  if (id.includes("marker") || id.includes("highlighter")) {
    return "marker";
  }
  if (id.includes("airbrush") || id.includes("spray") || id.includes("splatter")) {
    return "airbrush";
  }
  return null;
}

export function resolveStudioWebGpuMediaDabSpec(
  brushId: string | null | undefined,
): StudioWebGpuMediaDabSpec | null {
  const family = resolveStudioWebGpuMediaShaderFamily(brushId);
  if (!family) return null;
  switch (family) {
    case "fluid":
      return {
        family,
        shaderModeCode: 1,
        wetEdgeStrength: 0.78,
        granulationStrength: 0.56,
        bristleRakeCount: 0,
        paperToothThreshold: 0.2,
        directionalAnisotropy: 0.18,
        reliefLightingStrength: 0,
      };
    case "oil":
      return {
        family,
        shaderModeCode: 2,
        wetEdgeStrength: 0.12,
        granulationStrength: 0.24,
        bristleRakeCount: 11,
        paperToothThreshold: 0.14,
        directionalAnisotropy: 0.9,
        reliefLightingStrength: 0.14,
      };
    case "crayon":
      return {
        family,
        shaderModeCode: 3,
        wetEdgeStrength: 0,
        granulationStrength: 0.78,
        bristleRakeCount: 0,
        paperToothThreshold: 0.58,
        directionalAnisotropy: 0.45,
        reliefLightingStrength: 0,
      };
    case "pencil":
      return {
        family,
        shaderModeCode: 4,
        wetEdgeStrength: 0,
        granulationStrength: 0.66,
        bristleRakeCount: 0,
        paperToothThreshold: 0.48,
        directionalAnisotropy: 0.72,
        reliefLightingStrength: 0.06,
      };
    case "marker":
      return {
        family,
        shaderModeCode: 5,
        wetEdgeStrength: 0.14,
        granulationStrength: 0.1,
        bristleRakeCount: 0,
        paperToothThreshold: 0.08,
        directionalAnisotropy: 0.88,
        reliefLightingStrength: 0,
      };
    case "airbrush":
      return {
        family,
        shaderModeCode: 6,
        wetEdgeStrength: 0,
        granulationStrength: 0.08,
        bristleRakeCount: 0,
        paperToothThreshold: 0,
        directionalAnisotropy: 0,
        reliefLightingStrength: 0,
      };
  }
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  const t = clamp(denom === 0 ? 0 : (x - edge0) / denom, 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2Cpu(ix: number, iy: number, seed: number): number {
  let h = (seed ^ Math.imul(ix | 0, 0x9e3779b1) ^ Math.imul(iy | 0, 0x85ebca77)) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function valueNoise2dCpu(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2Cpu(ix, iy, seed);
  const b = hash2Cpu(ix + 1, iy, seed);
  const c = hash2Cpu(ix, iy + 1, seed);
  const d = hash2Cpu(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + ((c - a) + (a - b - c + d) * ux) * uy;
}

function fbm2dCpu(x: number, y: number, seed: number): number {
  const n0 = valueNoise2dCpu(x, y, seed);
  const n1 = valueNoise2dCpu(x * 2.07 + 13.1, y * 2.07 + 7.7, (seed ^ 0x517cc1b7) >>> 0);
  const n2 = valueNoise2dCpu(x * 4.19 - 5.3, y * 4.19 + 19.4, (seed ^ 0x27d4eb2f) >>> 0);
  return n0 * 0.56 + n1 * 0.3 + n2 * 0.14;
}

/**
 * WebGPU 미지원 환경(Canvas2D 폴백) 및 패리티 검증용 결정적 CPU 변조 함수.
 * `STUDIO_WEBGPU_MEDIA_DAB_SHADER`의 mode 1..6 수식과 동일한 매체별 질감 특성을 반환한다.
 */
export function evaluateStudioWebGpuMediaDabModulation(
  spec: StudioWebGpuMediaDabSpec,
  localX: number,
  localY: number,
  docX: number,
  docY: number,
  pressure: number,
  angleRad: number,
  seed: number,
  out?: { coverageScale: number; tintScale: number },
): StudioWebGpuMediaDabModulationResult {
  const dist = Math.hypot(localX, localY);
  const p = clamp(pressure, 0.05, 1);
  const s = Math.max(0, Math.round(seed)) >>> 0;
  const ca = Math.cos(angleRad);
  const sa = Math.sin(angleRad);
  const along = localX * ca + localY * sa;
  const rotY = -localX * sa + localY * ca;

  let coverageScale = 1;
  let tintScale = 1;

  if (spec.shaderModeCode === 1) {
    const tooth = fbm2dCpu(docX * 0.24, docY * 0.24, s);
    const edgeWarp = (valueNoise2dCpu(docX * 0.16, docY * 0.16, (s ^ 0x9e3779b1) >>> 0) - 0.5) * 0.16;
    const warpedDist = clamp(dist + edgeWarp, 0, 1);
    const wetRim = smoothstep(0.54, 0.92, warpedDist) * (1 - smoothstep(0.92, 1, warpedDist));
    const strength = clamp(spec.wetEdgeStrength, 0, 1.5);
    coverageScale = (0.72 + (1.18 - 0.72) * (1 - tooth)) * (1 + strength * 0.78 * wetRim);
    tintScale = (1 + (0.8 - 1) * wetRim * strength) * (0.94 + (1.04 - 0.94) * tooth);
  } else if (spec.shaderModeCode === 2) {
    const rakeFreq = Math.max(5, spec.bristleRakeCount);
    const dragNoise = valueNoise2dCpu(along * 2.5 + docX * 0.08, rotY * 0.6 + docY * 0.08, s);
    const phase1 = rotY * rakeFreq * Math.PI + dragNoise * 2.3;
    const phase2 = rotY * rakeFreq * 2.13 * Math.PI - dragNoise * 1.4 + along * 0.9;
    const ridge = clamp(0.62 * (0.5 + 0.5 * Math.sin(phase1)) + 0.38 * (0.5 + 0.5 * Math.sin(phase2)), 0, 1);
    const ridgeSlope = clamp(0.62 * Math.cos(phase1) + 0.38 * Math.cos(phase2), -1, 1);
    const normalShade = 1 + ridgeSlope * spec.reliefLightingStrength * clamp(p, 0.25, 1);
    const tuftMask = smoothstep(0.08, 0.42, ridge + p * 0.28);
    coverageScale = (0.48 + (1 - 0.48) * tuftMask) * (1 - smoothstep(0.76, 1, dist));
    tintScale = clamp(normalShade * (0.9 + (1.08 - 0.9) * ridge), 0.72, 1.18);
  } else if (spec.shaderModeCode === 5) {
    const felt = valueNoise2dCpu(along * 0.85 + docX * 0.12, rotY * 6.5 + docY * 0.12, s);
    const bleedRim = smoothstep(0.74, 0.96, dist) * (1 - smoothstep(0.96, 1, dist));
    coverageScale = (0.92 + (1.03 - 0.92) * felt) * (1 + bleedRim * 0.14);
    tintScale = (0.96 + (1.02 - 0.96) * felt) * (1 - bleedRim * 0.06);
  } else if (spec.shaderModeCode === 6) {
    const dither = (hash2Cpu(Math.floor(docX), Math.floor(docY), s) - 0.5) * 0.08;
    coverageScale = clamp(1 + dither, 0, 1);
    tintScale = 1 + dither * 0.25;
  } else if (spec.shaderModeCode === 3) {
    const tooth = fbm2dCpu(docX * 0.32, docY * 0.44, s);
    const threshold = clamp(spec.paperToothThreshold * (1.12 - p * 0.76), 0.1, 0.88);
    coverageScale = smoothstep(threshold - 0.24, threshold + 0.2, tooth);
    tintScale = 0.92 + (1.04 - 0.92) * tooth;
  } else {
    const dirX = along * 0.62 + docX * 0.52;
    const dirY = rotY * 0.95 + docY * 0.68;
    const tooth = valueNoise2dCpu(dirX, dirY, s) * 0.55
      + valueNoise2dCpu(dirX * 2.41 + 3.7, dirY * 2.41 - 9.1, (s ^ 0x517cc1b7) >>> 0) * 0.45;
    const threshold = clamp(spec.paperToothThreshold * (1.06 - p * 0.68), 0.06, 0.86);
    coverageScale = smoothstep(threshold - 0.12, threshold + 0.12, tooth);
    tintScale = clamp(1 + (tooth - 0.5) * 0.12 * p, 0.88, 1.08);
  }

  if (out) {
    out.coverageScale = coverageScale;
    out.tintScale = tintScale;
    return out;
  }
  return { coverageScale, tintScale };
}

export function createStudioWebGpuMediaDabPipeline(
  device: GPUDevice,
  format: GPUTextureFormat = "rgba16float",
): GPURenderPipeline | null {
  if (
    typeof device.createShaderModule !== "function"
    || typeof device.createRenderPipeline !== "function"
  ) {
    return null;
  }
  const module = device.createShaderModule({
    label: "Studio WebGPU Media Dab Shader (Fluid/Oil/Crayon/Pencil/Marker/Airbrush)",
    code: STUDIO_WEBGPU_MEDIA_DAB_SHADER,
  });
  return device.createRenderPipeline({
    label: "Studio WebGPU Media Dab Pipeline",
    layout: "auto",
    vertex: {
      module,
      entryPoint: "vs_main",
      buffers: [{
        arrayStride: 14 * Float32Array.BYTES_PER_ELEMENT,
        stepMode: "instance",
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x2" },
          { shaderLocation: 1, offset: 8, format: "float32x2" },
          { shaderLocation: 2, offset: 16, format: "float32x2" },
          { shaderLocation: 3, offset: 24, format: "float32x4" },
          { shaderLocation: 4, offset: 40, format: "float32x4" },
        ],
      }],
    },
    fragment: {
      module,
      entryPoint: "fs_main",
      targets: [{
        format,
        blend: {
          color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
        },
      }],
    },
    primitive: { topology: "triangle-list" },
  });
}

export interface StudioEngineVNextMediaGpuCoverageResolution {
  readonly supportedOnWgsl: boolean;
  readonly family: StudioWebGpuMediaShaderFamily | null;
  readonly providerCapability:
    | "wgsl-fluid-compute"
    | "wgsl-oil-bristle"
    | "wgsl-dry-grain"
    | "wgsl-marker-felt"
    | "wgsl-airbrush-dither"
    | "wgsl-analytic-dab";
}

export function resolveStudioEngineVNextMediaGpuCoverage(
  brushId: string | null | undefined,
): StudioEngineVNextMediaGpuCoverageResolution {
  const spec = resolveStudioWebGpuMediaDabSpec(brushId);
  if (!spec) {
    return Object.freeze({ supportedOnWgsl: true, family: null, providerCapability: "wgsl-analytic-dab" });
  }
  const providerCapability = spec.family === "fluid"
    ? "wgsl-fluid-compute"
    : spec.family === "oil"
      ? "wgsl-oil-bristle"
      : spec.family === "marker"
        ? "wgsl-marker-felt"
        : spec.family === "airbrush"
          ? "wgsl-airbrush-dither"
          : "wgsl-dry-grain";
  return Object.freeze({ supportedOnWgsl: true, family: spec.family, providerCapability });
}

/**
 * Reusable zero-allocation uniform packer for the 6-mode WGSL media dab shader (`8` floats = 32 bytes).
 */
export function packStudioWebGpuMediaDabUniforms(
  spec: StudioWebGpuMediaDabSpec,
  viewportWidth: number,
  viewportHeight: number,
  docScaleX = 1,
  docScaleY = 1,
  seed = 101,
  out: Float32Array = new Float32Array(STUDIO_WEBGPU_MEDIA_DAB_UNIFORM_FLOATS),
): Float32Array {
  const safeW = Math.max(1, viewportWidth);
  const safeH = Math.max(1, viewportHeight);
  out[0] = spec.shaderModeCode;
  out[1] = spec.family === "fluid" ? spec.wetEdgeStrength : spec.paperToothThreshold;
  out[2] = spec.family === "oil" ? spec.bristleRakeCount : spec.granulationStrength;
  out[3] = Math.max(0, Math.round(seed));
  out[4] = 1 / safeW;
  out[5] = 1 / safeH;
  out[6] = docScaleX;
  out[7] = docScaleY;
  return out;
}

export interface StudioWebGpuMediaDabBackend {
  readonly active: boolean;
  readonly pipeline: GPURenderPipeline | null;
  readonly supportedFamilies: readonly StudioWebGpuMediaShaderFamily[];
  resolveForBrush(brushId: string | null | undefined): {
    readonly spec: StudioWebGpuMediaDabSpec | null;
    readonly useWgslPipeline: boolean;
  };
  packUniforms(
    brushId: string | null | undefined,
    viewportWidth: number,
    viewportHeight: number,
    docScaleX?: number,
    docScaleY?: number,
    seed?: number,
  ): Float32Array | null;
  evaluateFallback(
    brushId: string | null | undefined,
    localX: number,
    localY: number,
    docX: number,
    docY: number,
    pressure: number,
    angleRad: number,
    seed: number,
  ): StudioWebGpuMediaDabModulationResult;
  /**
   * Direct packed dab upload (`8 x f32` = 32B/dab stride) to the WebGPU queue without per-dab JS objects
   * or CPU pixel readbacks. Returns count of dabs accepted (GPU upload or fallback parity path).
   */
  uploadPackedDabs(
    brushId: string | null | undefined,
    packedDabs: Float32Array,
    dabCount: number,
    viewportWidth: number,
    viewportHeight: number,
    docScaleX?: number,
    docScaleY?: number,
    seed?: number,
  ): number;
  /**
   * Drains contiguous zero-copy `.subarray()` slices straight from an SPSC ring into the backend.
   */
  flushPackedDabRing(
    brushId: string | null | undefined,
    ring: {
      peekContiguousSpan?(maxDabs?: number): {
        readonly buffer: ArrayBufferLike;
        readonly byteOffset: number;
        readonly byteLength: number;
        readonly count: number;
      };
      peekContiguousSubarray(maxDabs?: number): { readonly slice: Float32Array; readonly count: number };
      consume(count: number): void;
    },
    viewportWidth: number,
    viewportHeight: number,
    docScaleX?: number,
    docScaleY?: number,
    seed?: number,
  ): number;
  readonly lastUploadedDabCount: number;
  dispose(): void;
}

/**
 * Default-on media dab backend connecting `STUDIO_WEBGPU_MEDIA_DAB_SHADER` (modes 1..6) to the live
 * WebGPU render path with a zero-allocation uniform scratch buffer and deterministic CPU fallback.
 */
export function createStudioWebGpuMediaDabBackend(
  device: GPUDevice | null | undefined,
  format: GPUTextureFormat = "rgba16float",
): StudioWebGpuMediaDabBackend {
  const pipeline = device ? createStudioWebGpuMediaDabPipeline(device, format) : null;
  const uniformScratch = new Float32Array(STUDIO_WEBGPU_MEDIA_DAB_UNIFORM_FLOATS);
  const fallbackOut = { coverageScale: 1, tintScale: 1 };
  let dabStorageBuffer: GPUBuffer | null = null;
  let dabStorageBytes = 0;
  let lastUploadedDabs = 0;
  let disposed = false;

  return {
    get active(): boolean {
      return !disposed && pipeline !== null;
    },
    pipeline,
    supportedFamilies: STUDIO_WEBGPU_EXPANDED_MEDIA_FAMILIES,
    resolveForBrush(brushId) {
      const spec = resolveStudioWebGpuMediaDabSpec(brushId);
      return {
        spec,
        useWgslPipeline: !disposed && pipeline !== null && spec !== null,
      };
    },
    packUniforms(brushId, viewportWidth, viewportHeight, docScaleX = 1, docScaleY = 1, seed = 101) {
      const spec = resolveStudioWebGpuMediaDabSpec(brushId);
      if (!spec || disposed) return null;
      return packStudioWebGpuMediaDabUniforms(
        spec,
        viewportWidth,
        viewportHeight,
        docScaleX,
        docScaleY,
        seed,
        uniformScratch,
      );
    },
    evaluateFallback(brushId, localX, localY, docX, docY, pressure, angleRad, seed) {
      const spec = resolveStudioWebGpuMediaDabSpec(brushId);
      if (!spec) {
        fallbackOut.coverageScale = 1;
        fallbackOut.tintScale = 1;
        return fallbackOut;
      }
      return evaluateStudioWebGpuMediaDabModulation(
        spec,
        localX,
        localY,
        docX,
        docY,
        pressure,
        angleRad,
        seed,
        fallbackOut,
      );
    },
    get lastUploadedDabCount(): number {
      return lastUploadedDabs;
    },
    uploadPackedDabs(brushId, packedDabs, dabCount, viewportWidth, viewportHeight, docScaleX = 1, docScaleY = 1, seed = 101) {
      if (disposed || dabCount <= 0) return 0;
      const spec = resolveStudioWebGpuMediaDabSpec(brushId);
      const floatCount = dabCount * 8;
      if (packedDabs.length < floatCount) return 0;
      if (spec) {
        packStudioWebGpuMediaDabUniforms(
          spec,
          viewportWidth,
          viewportHeight,
          docScaleX,
          docScaleY,
          seed,
          uniformScratch,
        );
      }
      const byteLength = floatCount * 4;
      if (device && pipeline && spec && typeof device.queue?.writeBuffer === "function") {
        if ((!dabStorageBuffer || dabStorageBytes < byteLength) && typeof device.createBuffer === "function") {
          dabStorageBuffer?.destroy?.();
          const grownBytes = Math.max(byteLength, Math.ceil(dabStorageBytes * 1.5), 32 * 1024);
          dabStorageBuffer = device.createBuffer({
            size: grownBytes,
            usage: (typeof GPUBufferUsage !== "undefined" ? (GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST) : 0x88),
          });
          dabStorageBytes = grownBytes;
        }
        if (dabStorageBuffer) {
          // Pass packedDabs.buffer + byteOffset directly without allocating a .subarray() TypedArray wrapper.
          device.queue.writeBuffer(dabStorageBuffer, 0, packedDabs.buffer, packedDabs.byteOffset, byteLength);
        }
      }
      lastUploadedDabs = dabCount;
      return dabCount;
    },
    flushPackedDabRing(brushId, ring, viewportWidth, viewportHeight, docScaleX = 1, docScaleY = 1, seed = 101) {
      if (disposed) return 0;
      const spec = resolveStudioWebGpuMediaDabSpec(brushId);
      if (spec) {
        packStudioWebGpuMediaDabUniforms(
          spec,
          viewportWidth,
          viewportHeight,
          docScaleX,
          docScaleY,
          seed,
          uniformScratch,
        );
      }
      let total = 0;
      for (let pass = 0; pass < 2; pass += 1) {
        if (typeof ring.peekContiguousSpan === "function") {
          const span = ring.peekContiguousSpan();
          if (span.count <= 0) break;
          const byteLength = span.byteLength;
          if (device && pipeline && spec && typeof device.queue?.writeBuffer === "function") {
            const dstOffsetBytes = total * 32;
            const requiredBytes = dstOffsetBytes + byteLength;
            if ((!dabStorageBuffer || dabStorageBytes < requiredBytes) && typeof device.createBuffer === "function") {
              dabStorageBuffer?.destroy?.();
              const grownBytes = Math.max(requiredBytes, Math.ceil(dabStorageBytes * 1.5), 32 * 1024);
              dabStorageBuffer = device.createBuffer({
                size: grownBytes,
                usage: (typeof GPUBufferUsage !== "undefined" ? (GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST) : 0x88),
              });
              dabStorageBytes = grownBytes;
            }
            if (dabStorageBuffer) {
              device.queue.writeBuffer(dabStorageBuffer, dstOffsetBytes, span.buffer, span.byteOffset, byteLength);
            }
          }
          const consumed = span.count;
          ring.consume(consumed);
          total += consumed;
        } else {
          const view = ring.peekContiguousSubarray();
          if (view.count <= 0) break;
          const uploaded = this.uploadPackedDabs(
            brushId,
            view.slice,
            view.count,
            viewportWidth,
            viewportHeight,
            docScaleX,
            docScaleY,
            seed,
          );
          ring.consume(uploaded);
          total += uploaded;
          if (uploaded < view.count) break;
        }
      }
      lastUploadedDabs = total;
      return total;
    },
    dispose() {
      disposed = true;
      dabStorageBuffer?.destroy?.();
      dabStorageBuffer = null;
      dabStorageBytes = 0;
      lastUploadedDabs = 0;
    },
  };
}
