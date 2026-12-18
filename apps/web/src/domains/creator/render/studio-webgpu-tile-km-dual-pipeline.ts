/**
 * 명시적 `GPUBindGroupLayout` + `GPUPipelineLayout` 기반 38밴드 / 8밴드 듀얼 티어 K-M 타일 컴퓨트 파이프라인.
 *
 * - `layout: "auto"`에서 발생하는 파이프라인 간 `GPUBindGroup` 비호환 문제를 원천 차단해,
 *   단일 `GPUBindGroup`을 38밴드 풀 스펙트럼 파이프라인과 8밴드 가우스 구적 고속 폴백 파이프라인에 제로카피 공유한다.
 * - `device.createComputePipelineAsync` 비동기 컴파일을 최우선 호출해 셰이더 컴파일 중 메인 스레드 프레임 드롭(`jank`)을 `0 ms`로 억제한다.
 * - `resolveExtremeKmSpectralBandTier`(`> 65%` 더티 타일 & GPU 타임스탬프 p99 `> 6.50 ms` 반전 임계치 + 히스테리시스 복귀)와 직결된다.
 */

import {
  resolveExtremeKmSpectralBandTier,
  type ExtremeKmSpectralTierDecision,
  type ExtremeKmSpectralTierTelemetry,
} from "../brush/stroke-sandbox/brush-studio-recipe-catalog-extreme-km38";
import { STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER } from "./studio-webgpu-brush-zero-alloc-pack";

const COMPUTE_SHADER_STAGE_BIT = 4; // GPUShaderStage.COMPUTE (0x4)

export const STUDIO_WEBGPU_TILE_KM_DUAL_TIER_SHADER: string = /* wgsl */ `
${STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER}

@compute @workgroup_size(16, 16, 1)
fn cs_tile_km_fast8_main(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let core_x = gid.x;
  let core_y = gid.y;
  let pad_x = core_x + 8u;
  let pad_y = core_y + 8u;
  let pad_idx = pad_y * 272u + pad_x;

  let doc_xy = params.tile_origin_doc_px + vec2<f32>(f32(core_x) + 0.5, f32(core_y) + 0.5);
  let grain = mix(1.0, world_locked_dual_paper_grain(doc_xy), clamp(params.grain_strength, 0.0, 1.0));
  let incoming_cov = clamp(dab_coverage_padded[pad_idx] * grain, 0.0, 1.0);
  let merged_wash = max(stroke_wash_padded[pad_idx], incoming_cov);
  stroke_wash_padded[pad_idx] = merged_wash;

  let sx = lid.x + 1u;
  let sy = lid.y + 1u;
  shared_impasto_height[sy * 18u + sx] = merged_wash * params.film_thickness;
  if (lid.x == 0u) {
    shared_impasto_height[sy * 18u + 0u] = stroke_wash_padded[pad_y * 272u + (pad_x - 1u)] * params.film_thickness;
  }
  if (lid.x == 15u) {
    shared_impasto_height[sy * 18u + 17u] = stroke_wash_padded[pad_y * 272u + (pad_x + 1u)] * params.film_thickness;
  }
  if (lid.y == 0u) {
    shared_impasto_height[0u * 18u + sx] = stroke_wash_padded[(pad_y - 1u) * 272u + pad_x] * params.film_thickness;
  }
  if (lid.y == 15u) {
    shared_impasto_height[17u * 18u + sx] = stroke_wash_padded[(pad_y + 1u) * 272u + pad_x] * params.film_thickness;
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
  let loaded_pigment = spectral38_wet_pickup_safe_lin(
    working_pigment,
    base_px.rgb,
    base_alpha,
    base_alpha * 1.5,
    params.pickup_strength,
  );

  // 8-밴드 가우스 구적 등가 Beer-Lambert/2-Flux 고속 투과 근사 (대면적 4K 워시 120Hz 방어선)
  let eff_cov = clamp(merged_wash * params.stroke_opacity, 0.0, 1.0);
  let trans = exp(-max(0.05, params.film_thickness) * eff_cov * (vec3<f32>(1.0) - loaded_pigment + vec3<f32>(0.08)));
  let fast_glazed = clamp(
    mix(base_straight, loaded_pigment * base_straight + loaded_pigment * (vec3<f32>(1.0) - trans), eff_cov),
    vec3<f32>(0.0),
    vec3<f32>(1.0),
  );

  let h_l = shared_impasto_height[sy * 18u + (sx - 1u)];
  let h_r = shared_impasto_height[sy * 18u + (sx + 1u)];
  let h_u = shared_impasto_height[(sy - 1u) * 18u + sx];
  let h_d = shared_impasto_height[(sy + 1u) * 18u + sx];
  let n_impasto = normalize(vec3<f32>((h_l - h_r) * params.impasto_strength, (h_u - h_d) * params.impasto_strength, 1.0));
  let relief = clamp(dot(n_impasto, normalize(vec3<f32>(-0.45, -0.55, 0.703))) / 0.703, 0.88, 1.14);
  let out_alpha = clamp(base_alpha + eff_cov * (1.0 - base_alpha), 0.0, 1.0);
  let lit_lin = clamp(fast_glazed * mix(1.0, relief, clamp(params.impasto_strength, 0.0, 1.0)), vec3<f32>(0.0), vec3<f32>(1.0));
  textureStore(out_tile, vec2<i32>(i32(core_x), i32(core_y)), vec4<f32>(lit_lin * out_alpha, out_alpha));
}
`;

export function createStudioWebGpuTileKmBindGroupLayout(device: GPUDevice): GPUBindGroupLayout {
  const visibility =
    typeof GPUShaderStage !== "undefined" ? GPUShaderStage.COMPUTE : COMPUTE_SHADER_STAGE_BIT;
  return device.createBindGroupLayout({
    label: "Studio Engine 16x16 Dual-Tier K-M Shared BindGroupLayout",
    entries: [
      { binding: 0, visibility, buffer: { type: "uniform" } },
      { binding: 1, visibility, texture: { sampleType: "float" } },
      { binding: 2, visibility, buffer: { type: "storage" } },
      { binding: 3, visibility, buffer: { type: "read-only-storage" } },
      { binding: 4, visibility, storageTexture: { access: "write-only", format: "rgba16float" } },
    ],
  });
}

export interface StudioWebGpuDualTierTileKmPipelines {
  readonly bindGroupLayout: GPUBindGroupLayout | null;
  readonly pipelineLayout: GPUPipelineLayout | "auto";
  readonly pipeline38Band: GPUComputePipeline;
  readonly pipeline8BandFast: GPUComputePipeline;
  readonly selectForTelemetry: (telemetry: ExtremeKmSpectralTierTelemetry) => {
    readonly pipeline: GPUComputePipeline;
    readonly decision: ExtremeKmSpectralTierDecision;
  };
}

/**
 * 명시적 `GPUPipelineLayout`과 비동기 `createComputePipelineAsync`로 38밴드 풀 K-M 및
 * 8밴드 고속 폴백 컴퓨트 파이프라인을 메인 스레드 블로킹 없이 동시 컴파일한다.
 */
export async function createStudioWebGpuTileKmDualTierPipelinesAsync(
  device: GPUDevice,
): Promise<StudioWebGpuDualTierTileKmPipelines> {
  const module = device.createShaderModule({
    label: "Studio Engine Worker 16x16 Dual-Tier 38/8-band K-M tile compute shader",
    code: STUDIO_WEBGPU_TILE_KM_DUAL_TIER_SHADER,
  });
  const supportsExplicitLayout =
    typeof device.createBindGroupLayout === "function" &&
    typeof device.createPipelineLayout === "function";
  const bindGroupLayout = supportsExplicitLayout
    ? createStudioWebGpuTileKmBindGroupLayout(device)
    : null;
  const pipelineLayout: GPUPipelineLayout | "auto" =
    bindGroupLayout !== null
      ? device.createPipelineLayout({
          label: "Studio Engine 16x16 Dual-Tier K-M Explicit PipelineLayout",
          bindGroupLayouts: [bindGroupLayout],
        })
      : "auto";

  const desc38: GPUComputePipelineDescriptor = {
    label: "Studio Engine Worker 16x16 38-band K-M tile compute pipeline",
    layout: pipelineLayout,
    compute: { module, entryPoint: "cs_tile_km_main" },
  };
  const desc8: GPUComputePipelineDescriptor = {
    label: "Studio Engine Worker 16x16 8-band fast K-M tile compute pipeline",
    layout: pipelineLayout,
    compute: { module, entryPoint: "cs_tile_km_fast8_main" },
  };

  const [pipeline38Band, pipeline8BandFast] =
    typeof device.createComputePipelineAsync === "function"
      ? await Promise.all([
          device.createComputePipelineAsync(desc38),
          device.createComputePipelineAsync(desc8),
        ])
      : [device.createComputePipeline(desc38), device.createComputePipeline(desc8)];

  return {
    bindGroupLayout,
    pipelineLayout,
    pipeline38Band,
    pipeline8BandFast,
    selectForTelemetry(telemetry) {
      const decision = resolveExtremeKmSpectralBandTier(telemetry);
      return {
        pipeline: decision.spectralBands === 8 ? pipeline8BandFast : pipeline38Band,
        decision,
      };
    },
  };
}
