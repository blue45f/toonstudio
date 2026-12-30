/**
 * WebGPU 16x16 workgroup (`256x256` core + `8px` halo = `272x272`) 38-band Kubelka-Munk tile
 * compute shader and Display-P3 OKLab soft-knee gamut adaptation helpers.
 */

import {
  SPECTRAL_38BAND_KM_WGSL_SNIPPET,
  compressDisplayP3ToLinearSrgbOklabSoftKnee,
} from "@toonstudio/studio-brush-platform";

import type {
  StudioCanonicalWebGpuAnalyticBatch,
  StudioCanonicalWebGpuAnalyticDab,
} from "../brush/canonical-brush-webgpu-lowering";
import type { StudioEngineWebGpuBrushPlan } from "./studio-engine-webgpu-brush-runtime";
import type { StudioGpuFabricCapabilities } from "./studio-gpu-fabric";
import {
  acquireStudioWebGpuSpectralKmLut,
  buildSpectralKmLut32WgslSnippet,
  probeStudioWebGpuShaderF16Capabilities,
  type StudioWebGpuSpectralKmLutResource,
} from "./studio-webgpu-spectral-lut-resource";
import {
  selectSpectralKm7BrushShader,
  type SpectralKm7ShaderSelection,
} from "./webgpu-subgroups/webgpu-runtime-bridge";

/**
 * Opt-in Display-P3 -> 선형 sRGB OKLab 등색상(`0.88 * C_max`) 소프트 색역 변환 헬퍼.
 */
export function mapDisplayP3DabToWorkingLinearSrgb(
  dab: StudioCanonicalWebGpuAnalyticDab,
  kneeRatio = 0.88,
): StudioCanonicalWebGpuAnalyticDab {
  if (dab.color.space !== "linear-display-p3") return dab;
  const [r, g, b, a] = dab.color.components;
  const mapped = compressDisplayP3ToLinearSrgbOklabSoftKnee({ r, g, b }, kneeRatio);
  return {
    ...dab,
    color: {
      space: "linear-srgb",
      alphaMode: dab.color.alphaMode,
      components: [mapped.r, mapped.g, mapped.b, a],
    },
  };
}

export function mapDisplayP3BatchToWorkingLinearSrgb(
  batch: StudioCanonicalWebGpuAnalyticBatch,
): StudioCanonicalWebGpuAnalyticBatch {
  if (batch.colorSpace !== "linear-display-p3") return batch;
  return {
    ...batch,
    colorSpace: "linear-srgb",
  };
}

export function adaptDisplayP3PlanOklabSoftGamut(
  plan: StudioEngineWebGpuBrushPlan,
  kneeRatio = 0.88,
): StudioEngineWebGpuBrushPlan {
  return {
    ...plan,
    dabs: plan.dabs.map((d) => mapDisplayP3DabToWorkingLinearSrgb(d, kneeRatio)),
    batches: plan.batches.map(mapDisplayP3BatchToWorkingLinearSrgb),
  };
}

/**
 * `16x16` 워크그룹 WGSL `256x256` 코어 + `8px` 헤일로(`272x272`) 타일 컴퓨트 셰이더.
 * - 스트로크-격리 워시 버퍼 max-블렌딩(`D05`)
 * - 월드 고정 2-레이어 종이 그레인(`T30/T31`, 팬·줌·회전 불변)
 * - `T19` 투명 검정(`rgba(0,0,0,0)`) 무오염 광학 두께 픽업 게이트
 * - 2-Flux 유한 도막 38밴드 Kubelka-Munk 글레이징(`D06`) + `var<workgroup>` Sobel 임파스토 + OKLab P3 소프트 니
 */
export const STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER: string = /* wgsl */ `
${SPECTRAL_38BAND_KM_WGSL_SNIPPET}

struct TileKmUniforms {
  tile_origin_doc_px: vec2<f32>,
  pigment_p3_or_srgb: vec3<f32>,
  color_is_p3: u32,
  stroke_opacity: f32,
  film_thickness: f32,
  pickup_strength: f32,
  grain_strength: f32,
  impasto_strength: f32,
  knee_ratio: f32,
};

@group(0) @binding(0) var<uniform> params: TileKmUniforms;
@group(0) @binding(1) var base_tile: texture_2d<f32>;
@group(0) @binding(2) var<storage, read> previous_stroke_wash_padded: array<f32>;
@group(0) @binding(3) var<storage, read> dab_coverage_padded: array<f32>;
@group(0) @binding(4) var out_tile: texture_storage_2d<rgba16float, write>;
// Use distinct ping-pong buffers per dispatch; workgroups cannot synchronize with each other.
@group(0) @binding(5) var<storage, read_write> next_stroke_wash_padded: array<f32>;

// 16x16 코어 + 상하좌우 1px 로컬 Sobel 헤일로 = 18x18 = 324 floats 공유 메모리
var<workgroup> shared_impasto_height: array<f32, 324>;

fn hash21_doc(p: vec2<f32>) -> f32 {
  let h = dot(p, vec2<f32>(127.1, 311.7));
  return fract(sin(h) * 43758.5453123);
}

fn world_locked_dual_paper_grain(doc_xy: vec2<f32>) -> f32 {
  let macro_cell = floor(doc_xy * 0.125);
  let micro_cell = floor(doc_xy * 0.75);
  let cold_press = hash21_doc(macro_cell);
  let cotton_fiber = hash21_doc(micro_cell);
  return clamp(0.65 * cold_press + 0.35 * cotton_fiber, 0.0, 1.0);
}

fn merged_wash_at(p: vec2<u32>) -> f32 {
  let index = p.y * 272u + p.x;
  let doc_xy = params.tile_origin_doc_px + vec2<f32>(p) - vec2<f32>(7.5);
  let grain = mix(1.0, world_locked_dual_paper_grain(doc_xy), clamp(params.grain_strength, 0.0, 1.0));
  let incoming = clamp(dab_coverage_padded[index] * grain, 0.0, 1.0);
  return max(previous_stroke_wash_padded[index], incoming);
}

@compute @workgroup_size(16, 16, 1)
fn cs_tile_km_main(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let core_x = gid.x;
  let core_y = gid.y;
  let pad_x = core_x + 8u;
  let pad_y = core_y + 8u;
  let pad_idx = pad_y * 272u + pad_x;

  // Each invocation writes only its core pixel and derives halo values from the same immutable inputs.
  let merged_wash = merged_wash_at(vec2<u32>(pad_x, pad_y));
  if (core_x < 256u && core_y < 256u) {
    next_stroke_wash_padded[pad_idx] = merged_wash;
  }
  let sx = lid.x + 1u;
  let sy = lid.y + 1u;
  shared_impasto_height[sy * 18u + sx] = merged_wash * params.film_thickness;
  if (lid.x == 0u) {
    shared_impasto_height[sy * 18u] = merged_wash_at(vec2<u32>(pad_x - 1u, pad_y)) * params.film_thickness;
  }
  if (lid.x == 15u) {
    shared_impasto_height[sy * 18u + 17u] = merged_wash_at(vec2<u32>(pad_x + 1u, pad_y)) * params.film_thickness;
  }
  if (lid.y == 0u) {
    shared_impasto_height[sx] = merged_wash_at(vec2<u32>(pad_x, pad_y - 1u)) * params.film_thickness;
  }
  if (lid.y == 15u) {
    shared_impasto_height[17u * 18u + sx] = merged_wash_at(vec2<u32>(pad_x, pad_y + 1u)) * params.film_thickness;
  }
  workgroupBarrier();

  if (core_x >= 256u || core_y >= 256u) {
    return;
  }

  let base_px = textureLoad(base_tile, vec2<i32>(i32(core_x), i32(core_y)), 0);
  let base_alpha = clamp(base_px.a, 0.0, 1.0);
  let base_straight = select(vec3<f32>(1.0), clamp(base_px.rgb / max(base_alpha, 0.00001), vec3<f32>(0.0), vec3<f32>(1.0)), base_alpha > 0.00001);

  let working_pigment = select(
    clamp(params.pigment_p3_or_srgb, vec3<f32>(0.0), vec3<f32>(1.0)),
    spectral38_p3_lin_to_srgb_lin_soft_knee(params.pigment_p3_or_srgb, params.knee_ratio),
    params.color_is_p3 != 0u,
  );

  // T19: 투명 검정(alpha == 0) 그을음 유입이 0인 광학 두께 게이트 픽업
  let loaded_pigment = spectral38_wet_pickup_safe_lin(
    working_pigment,
    base_px.rgb,
    base_alpha,
    base_alpha * 1.5,
    params.pickup_strength,
  );

  // D06: 2-Flux 유한 도막 38밴드 Kubelka-Munk 글레이징
  let glazed_lin = spectral38_glaze_over_substrate_lin(
    loaded_pigment,
    base_straight,
    merged_wash,
    params.stroke_opacity,
    params.film_thickness,
  );

  // 2.5D Sobel 임파스토 미세 법선 조명
  let h_l = shared_impasto_height[sy * 18u + (sx - 1u)];
  let h_r = shared_impasto_height[sy * 18u + (sx + 1u)];
  let h_u = shared_impasto_height[(sy - 1u) * 18u + sx];
  let h_d = shared_impasto_height[(sy + 1u) * 18u + sx];
  let n_impasto = normalize(vec3<f32>((h_l - h_r) * params.impasto_strength, (h_u - h_d) * params.impasto_strength, 1.0));
  let light_dir = normalize(vec3<f32>(-0.45, -0.55, 0.703));
  let relief = clamp(dot(n_impasto, light_dir) / 0.703, 0.88, 1.14);

  let out_alpha = clamp(base_alpha + merged_wash * params.stroke_opacity * (1.0 - base_alpha), 0.0, 1.0);
  let lit_lin = clamp(glazed_lin * mix(1.0, relief, clamp(params.impasto_strength, 0.0, 1.0)), vec3<f32>(0.0), vec3<f32>(1.0));
  textureStore(out_tile, vec2<i32>(i32(core_x), i32(core_y)), vec4<f32>(lit_lin * out_alpha, out_alpha));
}
`;

export function createStudioWebGpuTileKmComputePipeline(device: GPUDevice): GPUComputePipeline {
  const module = device.createShaderModule({
    label: "Studio Engine Worker 16x16 38-band K-M tile compute shader",
    code: STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER,
  });
  return device.createComputePipeline({
    label: "Studio Engine Worker 16x16 38-band K-M tile compute pipeline",
    layout: "auto",
    compute: {
      module,
      entryPoint: "cs_tile_km_main",
    },
  });
}

/**
 * Appends the 32³ KM basis 3D LUT bindings (`@binding(6)` texture, optional `@binding(7)` sampler
 * when `filterable === true`) to the 16×16 tile KM compute shader.
 */
export function buildStudioWebGpuTileKmLutComputeShader(options: {
  readonly filterable: boolean;
}): string {
  const lutSnippet = buildSpectralKmLut32WgslSnippet({
    filterable: options.filterable,
    textureBinding: 6,
    samplerBinding: 7,
  });
  return `${STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER}\n${lutSnippet}`;
}

export interface StudioWebGpuTileKmLutPipelineBundle {
  readonly pipeline: GPUComputePipeline;
  readonly lut: StudioWebGpuSpectralKmLutResource;
  readonly shaderSelection: SpectralKm7ShaderSelection;
}

/**
 * Creates the KM tile compute pipeline bound to the per-device 32³ KM LUT and up-front
 * `selectSpectralKm7BrushShader` precision selection (zero silent post-failure downgrade).
 */
export function createStudioWebGpuTileKmLutComputePipeline(
  device: GPUDevice,
  capabilities?: Pick<StudioGpuFabricCapabilities, "shaderF16"> | null,
  deviceEpoch?: number,
): StudioWebGpuTileKmLutPipelineBundle {
  const resolvedCaps = capabilities ?? probeStudioWebGpuShaderF16Capabilities(device);
  const shaderSelection = selectSpectralKm7BrushShader(resolvedCaps, {
    preferredPrecision: "auto",
  });
  const lut = acquireStudioWebGpuSpectralKmLut(device, {
    capabilities: resolvedCaps,
    deviceEpoch,
  });
  const module = device.createShaderModule({
    label: `Studio Engine Worker 16x16 K-M LUT tile shader (${lut.format}, ${lut.filterable ? "linear" : "nearest"})`,
    code: buildStudioWebGpuTileKmLutComputeShader({ filterable: lut.filterable }),
  });
  const pipeline = device.createComputePipeline({
    label: `Studio Engine Worker 16x16 K-M LUT tile pipeline (${shaderSelection.precisionMode})`,
    layout: "auto",
    compute: {
      module,
      entryPoint: "cs_tile_km_main",
    },
  });
  return Object.freeze({ pipeline, lut, shaderSelection });
}
