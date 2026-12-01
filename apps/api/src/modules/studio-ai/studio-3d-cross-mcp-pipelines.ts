import { MESHY_3D_PROVIDER_ID } from "./studio-meshy-provider";
import { TRIPO_3D_PROVIDER_ID } from "./studio-tripo3d-provider";

export const CROSS_MCP_PIPELINE_SCHEMA_VERSION = "toonstudio.cross-mcp-3d-pipeline/1" as const;

export const CROSS_MCP_PIPELINE_IDS = [
  "multiview-character-rig",
  "scene-split-smart-props",
  "parts-retopo-delight-retexture",
  "uv-white-to-ultra-upscale",
  "motion-vrma-and-printable-merch",
] as const;

export type CrossMcpPipelineId = (typeof CROSS_MCP_PIPELINE_IDS)[number];

export type CrossMcpProviderId = typeof TRIPO_3D_PROVIDER_ID | typeof MESHY_3D_PROVIDER_ID;

export interface CrossMcpStageStep {
  readonly stage: 1 | 2;
  readonly providerId: CrossMcpProviderId;
  readonly mcpTool: string;
  readonly zeroCredit: boolean;
  readonly estimatedCredits: number;
  readonly outputArtifact: string;
  readonly roleKo: string;
}

export interface CrossMcpPipelinePreset {
  readonly id: CrossMcpPipelineId;
  readonly titleKo: string;
  readonly intent:
    | "part-prop-background"
    | "character-rig-vrm"
    | "skin-retexture"
    | "uv-white-paint"
    | "merch-3d-prototype"
    | "quad-hero-architecture";
  readonly steps: readonly CrossMcpStageStep[];
  readonly zeroCreditStepsCount: number;
  readonly defaultTotalCredits: number;
  readonly summaryKo: string;
}

const freezeSteps = (steps: readonly CrossMcpStageStep[]): readonly CrossMcpStageStep[] =>
  Object.freeze(steps.map((s) => Object.freeze(s)));

function definePreset(
  id: CrossMcpPipelineId,
  titleKo: string,
  intent: CrossMcpPipelinePreset["intent"],
  summaryKo: string,
  steps: readonly CrossMcpStageStep[],
): CrossMcpPipelinePreset {
  const frozen = freezeSteps(steps);
  return Object.freeze({
    id,
    titleKo,
    intent,
    steps: frozen,
    zeroCreditStepsCount: frozen.filter((s) => s.zeroCredit).length,
    defaultTotalCredits: frozen.reduce((acc, s) => acc + s.estimatedCredits, 0),
    summaryKo,
  });
}

/**
 * Tripo Studio(0cr 전처리·파츠·모션·업스케일) × Meshy(멀티뷰 생성·리깅·De-light·UV·굿즈 3MF)
 * 5대 교차 MCP 2단계 조합 정본 카탈로그.
 */
export const CROSS_MCP_PIPELINE_PRESETS: Readonly<Record<CrossMcpPipelineId, CrossMcpPipelinePreset>> =
  Object.freeze({
    "multiview-character-rig": definePreset(
      "multiview-character-rig",
      "0cr 멀티뷰 시트 → Meshy 멀티뷰 캐릭터 + 자동 리깅",
      "character-rig-vrm",
      "정면 1장 일러스트를 Tripo 0cr 멀티뷰로 확장한 뒤 Meshy 멀티뷰 3D 생성·자동 리깅으로 직결한다.",
      [
        {
          stage: 1,
          providerId: TRIPO_3D_PROVIDER_ID,
          mcpTool: "tripo_generate_multiview_images",
          zeroCredit: true,
          estimatedCredits: 0,
          outputArtifact: "multiview-sheet-4x.png",
          roleKo: "정면 캐릭터 원화 1장을 4방향 일관 멀티뷰 시트로 0크레딧 확장",
        },
        {
          stage: 2,
          providerId: MESHY_3D_PROVIDER_ID,
          mcpTool: "meshy_multi_image_to_3d",
          zeroCredit: false,
          estimatedCredits: 30,
          outputArtifact: "character-tpose.glb",
          roleKo: "4방향 멀티뷰 기반 고정밀 T-Pose 캐릭터 메시·텍스처 생성",
        },
        {
          stage: 2,
          providerId: MESHY_3D_PROVIDER_ID,
          mcpTool: "meshy_rig",
          zeroCredit: false,
          estimatedCredits: 5,
          outputArtifact: "character-rigged.glb",
          roleKo: "휴머노이드 스켈레톤 자동 리깅(VRM 1.0 변환 직전 단계)",
        },
      ],
    ),
    "scene-split-smart-props": definePreset(
      "scene-split-smart-props",
      "0cr 복합 씬 이미지 분리 → Meshy 스마트 토폴로지 소품",
      "part-prop-background",
      "복합 웹툰 배경·소품 시트를 Tripo 0cr 분할로 분리한 뒤 Meshy smart-topology로 경량 소품화한다.",
      [
        {
          stage: 1,
          providerId: TRIPO_3D_PROVIDER_ID,
          mcpTool: "tripo_split_image",
          zeroCredit: true,
          estimatedCredits: 0,
          outputArtifact: "split-prop-crops.json",
          roleKo: "복합 씬 이미지에서 개별 가구·소품 컷아웃을 0크레딧 추출",
        },
        {
          stage: 2,
          providerId: MESHY_3D_PROVIDER_ID,
          mcpTool: "meshy_image_to_3d",
          zeroCredit: false,
          estimatedCredits: 5,
          outputArtifact: "smart-topology-prop.glb",
          roleKo: "Meshy smart-topology 저비용 경량 배경·소품 메시 생성",
        },
      ],
    ),
    "parts-retopo-delight-retexture": definePreset(
      "parts-retopo-delight-retexture",
      "0cr 임포트·파츠 분할·0cr 보수·128파츠 로우폴리 → Meshy De-lit 리텍스처",
      "skin-retexture",
      "Tripo 파츠 분할·0cr 빈 면 메우기·최대 128파츠 로우폴리 후 Meshy 조명 제거 리텍스처를 적용한다.",
      [
        {
          stage: 1,
          providerId: TRIPO_3D_PROVIDER_ID,
          mcpTool: "tripo_import_model",
          zeroCredit: true,
          estimatedCredits: 0,
          outputArtifact: "imported-model-asset",
          roleKo: "기존 배경·소품 GLB를 Tripo Studio 작업 공간에 0크레딧 반입",
        },
        {
          stage: 1,
          providerId: TRIPO_3D_PROVIDER_ID,
          mcpTool: "tripo_segment_model",
          zeroCredit: false,
          estimatedCredits: 10,
          outputArtifact: "segmented-parts-asset",
          roleKo: "문짝·의상·무기·가구 단위로 의미론적 파츠 자동 분할",
        },
        {
          stage: 1,
          providerId: TRIPO_3D_PROVIDER_ID,
          mcpTool: "tripo_complete_model",
          zeroCredit: true,
          estimatedCredits: 0,
          outputArtifact: "watertight-parts-asset",
          roleKo: "파츠 분리로 드러난 내부 빈 면을 0크레딧으로 수밀 보수",
        },
        {
          stage: 1,
          providerId: TRIPO_3D_PROVIDER_ID,
          mcpTool: "tripo_smart_low_poly_model",
          zeroCredit: false,
          estimatedCredits: 15,
          outputArtifact: "lowpoly-128parts.glb",
          roleKo: "최대 128개 파츠 계층을 유지하며 쿼드/경량 토폴로지로 최적화",
        },
        {
          stage: 2,
          providerId: MESHY_3D_PROVIDER_ID,
          mcpTool: "meshy_retexture",
          zeroCredit: false,
          estimatedCredits: 10,
          outputArtifact: "delit-retextured.glb",
          roleKo: "Meshy De-lit 리텍스처로 웹툰 톤·계절 스킨 알베도 재도장",
        },
      ],
    ),
    "uv-white-to-ultra-upscale": definePreset(
      "uv-white-to-ultra-upscale",
      "Meshy 10cr UV 화이트모델 → Tripo 4K/8K 텍스처 업스케일",
      "uv-white-paint",
      "Meshy 10cr(메시 5cr + 비겹침 UV 5cr) 화이트모델에 Tripo 4K/8K 업스케일로 히어로 텍스처를 입힌다.",
      [
        {
          stage: 1,
          providerId: MESHY_3D_PROVIDER_ID,
          mcpTool: "meshy_image_to_3d",
          zeroCredit: false,
          estimatedCredits: 5,
          outputArtifact: "white-model-mesh.glb",
          roleKo: "Meshy smart-topology 무텍스처 화이트모델 베이스 생성(5cr)",
        },
        {
          stage: 1,
          providerId: MESHY_3D_PROVIDER_ID,
          mcpTool: "meshy_uv_unwrap",
          zeroCredit: false,
          estimatedCredits: 5,
          outputArtifact: "white-model-uv.glb",
          roleKo: "비겹침 UV 전개(≤40k faces, 5cr)로 3D 표면에 페인팅 가능 상태 확보",
        },
        {
          stage: 2,
          providerId: TRIPO_3D_PROVIDER_ID,
          mcpTool: "tripo_texture_upscale",
          zeroCredit: false,
          estimatedCredits: 10,
          outputArtifact: "upscaled-4k-8k-pbr.glb",
          roleKo: "Tripo 4K/8K 텍스처 업스케일로 클로즈업 웹툰 컷용 초고해상도 마감",
        },
      ],
    ),
    "motion-vrma-and-printable-merch": definePreset(
      "motion-vrma-and-printable-merch",
      "Tripo 텍스트 모션(.vrma) + Meshy 크리에이티브 랩 · 0cr 출력성 · 3MF",
      "merch-3d-prototype",
      "Tripo 1~5세그먼트 텍스트 모션(.vrma)과 Meshy 굿즈·0cr FDM 출력성 진단·멀티컬러 3MF를 통합 계획한다.",
      [
        {
          stage: 1,
          providerId: TRIPO_3D_PROVIDER_ID,
          mcpTool: "tripo_text_to_motion",
          zeroCredit: false,
          estimatedCredits: 10,
          outputArtifact: "hero-motion-segments.vrma",
          roleKo: "1~5 세그먼트 액션 모션 합성 및 .vrma 포즈 시퀀스 생성",
        },
        {
          stage: 1,
          providerId: TRIPO_3D_PROVIDER_ID,
          mcpTool: "tripo_export_model",
          zeroCredit: true,
          estimatedCredits: 0,
          outputArtifact: "hero-motion-export.vrma",
          roleKo: "VRM 포저 호환 .vrma / GLB 포맷 0크레딧 내보내기",
        },
        {
          stage: 2,
          providerId: MESHY_3D_PROVIDER_ID,
          mcpTool: "meshy_creative_lab",
          zeroCredit: false,
          estimatedCredits: 36,
          outputArtifact: "merch-prototype.glb",
          roleKo: "피규어·키체인·램프·키캡 3D 굿즈 시제품 메시 생성",
        },
        {
          stage: 2,
          providerId: MESHY_3D_PROVIDER_ID,
          mcpTool: "meshy_analyze_printability",
          zeroCredit: true,
          estimatedCredits: 0,
          outputArtifact: "printability-report.json",
          roleKo: "벽 두께·오버행·수밀 매니폴드 FDM 출력성 0크레딧 자동 진단",
        },
        {
          stage: 2,
          providerId: MESHY_3D_PROVIDER_ID,
          mcpTool: "meshy_process_multicolor",
          zeroCredit: false,
          estimatedCredits: 10,
          outputArtifact: "merch-multicolor.3mf",
          roleKo: "슬라이서 직결 멀티컬러 3MF 색분할 산출물 생성",
        },
      ],
    ),
  });

export const INTENT_TO_CROSS_MCP_PIPELINE: Readonly<Record<string, CrossMcpPipelineId | null>> =
  Object.freeze({
    "character-rig-vrm": "multiview-character-rig",
    "part-prop-background": "scene-split-smart-props",
    "skin-retexture": "parts-retopo-delight-retexture",
    "uv-white-paint": "uv-white-to-ultra-upscale",
    "merch-3d-prototype": "motion-vrma-and-printable-merch",
    "quad-hero-architecture": "parts-retopo-delight-retexture",
    "simple-parametric-furniture": null,
  });

export interface CrossMcpPipelineOptions {
  readonly textured?: boolean;
  readonly upscaleResolution?: "4k" | "8k";
  readonly merchType?: "figure" | "keycap";
  readonly motionSegments?: number;
}

export function resolveCrossMcpPipelineSteps(
  pipelineId: CrossMcpPipelineId,
  options?: CrossMcpPipelineOptions,
): readonly CrossMcpStageStep[] {
  const preset = CROSS_MCP_PIPELINE_PRESETS[pipelineId];
  if (!preset) {
    throw new RangeError(`지원하지 않는 교차 MCP 파이프라인 ID입니다: ${String(pipelineId)}`);
  }
  if (options?.motionSegments !== undefined) {
    const seg = options.motionSegments;
    if (!Number.isInteger(seg) || seg < 1 || seg > 5) {
      throw new RangeError("motionSegments는 1~5 사이의 정수여야 합니다(Fail-Closed).");
    }
  }
  return Object.freeze(
    preset.steps.map((step) => {
      if (pipelineId === "multiview-character-rig" && step.mcpTool === "meshy_multi_image_to_3d") {
        return Object.freeze({ ...step, estimatedCredits: options?.textured === false ? 20 : 30 });
      }
      if (pipelineId === "scene-split-smart-props" && step.mcpTool === "meshy_image_to_3d") {
        return Object.freeze({ ...step, estimatedCredits: options?.textured === true ? 15 : 5 });
      }
      if (pipelineId === "parts-retopo-delight-retexture" && step.mcpTool === "meshy_retexture") {
        return Object.freeze({
          ...step,
          estimatedCredits: options?.upscaleResolution === "8k" ? 15 : 10,
        });
      }
      if (pipelineId === "uv-white-to-ultra-upscale" && step.mcpTool === "tripo_texture_upscale") {
        return Object.freeze({
          ...step,
          estimatedCredits: options?.upscaleResolution === "8k" ? 15 : 10,
        });
      }
      if (pipelineId === "motion-vrma-and-printable-merch" && step.mcpTool === "meshy_creative_lab") {
        return Object.freeze({
          ...step,
          estimatedCredits: options?.merchType === "keycap" ? 62 : 36,
        });
      }
      return step;
    }),
  );
}
