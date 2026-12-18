/**
 * 확장 WebGPU WGSL 브러시 매체(수채·수묵 유체, 유화 브리슬 임파스토, 크레용·연필 종이 요철) 셰이더
 * 및 라우팅 계약.
 *
 * 불필요한 CPU 폴백을 줄이기 위해 Fluid(watercolor/ink-wash), Oil(oil/oil-filbert),
 * Crayon/Pencil(crayon/pencil/pencil-grain) 브러시의 핵심 dab 래스터라이제이션을
 * 단일 선형 `rgba16float` WGSL 커널 집합으로 제공한다.
 */

export const STUDIO_WEBGPU_EXPANDED_MEDIA_FAMILIES = Object.freeze([
  "fluid",
  "oil",
  "crayon",
  "pencil",
] as const);

export type StudioWebGpuMediaShaderFamily = (typeof STUDIO_WEBGPU_EXPANDED_MEDIA_FAMILIES)[number];

export interface StudioWebGpuMediaDabSpec {
  readonly family: StudioWebGpuMediaShaderFamily;
  readonly shaderModeCode: 1 | 2 | 3 | 4;
  readonly wetEdgeStrength: number;
  readonly granulationStrength: number;
  readonly bristleRakeCount: number;
  readonly paperToothThreshold: number;
  readonly directionalAnisotropy: number;
}

export const STUDIO_WEBGPU_MEDIA_DAB_UNIFORM_FLOATS = 8 as const;

/**
 * Fluid(수채·수묵 백런 엣지), Oil(브리슬 레이크·안료 적재), Crayon/Pencil(종이 요철 임계) 통합 WGSL 셰이더.
 */
export const STUDIO_WEBGPU_MEDIA_DAB_SHADER = /* wgsl */ `
struct MediaBrushUniforms {
  mode_and_flags: vec4<f32>, // x: mode(1=fluid,2=oil,3=crayon,4=pencil), y: edge/tooth, z: grain/rake, w: seed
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

  if (mode == 1u) {
    // Fluid (watercolor / ink-wash): 습식 경계 안료 쏠림(wet-edge) + 모세관 과립감
    let wet_rim = smoothstep(0.58, 0.96, dist) * (1.0 - smoothstep(0.96, 1.0, dist));
    let grain = value_noise_2d(input.doc_pos * 0.28, seed);
    let edge_gain = 1.0 + media_uniforms.mode_and_flags.y * 0.65 * wet_rim;
    coverage *= mix(0.78, 1.12, grain) * edge_gain;
    tint *= mix(1.0, 0.86, wet_rim * media_uniforms.mode_and_flags.y);
  } else if (mode == 2u) {
    // Oil: 회전 정렬 브리슬 레이크 릿지 + 임파스토 능선
    let ca = cos(angle);
    let sa = sin(angle);
    let rot_y = -input.local.x * sa + input.local.y * ca;
    let rake_freq = max(4.0, media_uniforms.mode_and_flags.z);
    let ridge = 0.5 + 0.5 * sin(rot_y * rake_freq * 3.14159265 + value_noise_2d(input.doc_pos * 0.12, seed) * 2.1);
    coverage *= mix(0.62, 1.0, ridge) * (1.0 - smoothstep(0.75, 1.0, dist));
    tint *= mix(0.92, 1.06, ridge);
  } else {
    // Crayon (mode==3) / Pencil (mode==4): 종이 이빨(tooth) 임계치 기반 건식 피크 포착
    let freq = select(0.55, 0.36, mode == 3u);
    let tooth = value_noise_2d(input.doc_pos * freq, seed) * 0.7
      + value_noise_2d(input.doc_pos * (freq * 2.1), seed ^ 0x517cc1b7u) * 0.3;
    let threshold = clamp(media_uniforms.mode_and_flags.y * (1.08 - pressure * 0.72), 0.08, 0.88);
    let feather = select(0.14, 0.22, mode == 3u);
    let grain_mask = smoothstep(threshold - feather, threshold + feather, tooth);
    coverage *= grain_mask;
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
  if (id.includes("oil") || id.includes("acrylic") || id.includes("impasto") || id.includes("filbert")) {
    return "oil";
  }
  if (id.includes("crayon") || id.includes("pastel") || id.includes("chalk")) {
    return "crayon";
  }
  if (id.includes("pencil") || id.includes("graphite") || id.includes("charcoal")) {
    return "pencil";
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
        wetEdgeStrength: 0.65,
        granulationStrength: 0.45,
        bristleRakeCount: 0,
        paperToothThreshold: 0.2,
        directionalAnisotropy: 0.15,
      };
    case "oil":
      return {
        family,
        shaderModeCode: 2,
        wetEdgeStrength: 0.12,
        granulationStrength: 0.2,
        bristleRakeCount: 9,
        paperToothThreshold: 0.15,
        directionalAnisotropy: 0.85,
      };
    case "crayon":
      return {
        family,
        shaderModeCode: 3,
        wetEdgeStrength: 0,
        granulationStrength: 0.72,
        bristleRakeCount: 0,
        paperToothThreshold: 0.56,
        directionalAnisotropy: 0.4,
      };
    case "pencil":
      return {
        family,
        shaderModeCode: 4,
        wetEdgeStrength: 0,
        granulationStrength: 0.62,
        bristleRakeCount: 0,
        paperToothThreshold: 0.48,
        directionalAnisotropy: 0.35,
      };
  }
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
    label: "Studio WebGPU Media Dab Shader (Fluid/Oil/Crayon/Pencil)",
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
      : "wgsl-dry-grain";
  return Object.freeze({ supportedOnWgsl: true, family: spec.family, providerCapability });
}
