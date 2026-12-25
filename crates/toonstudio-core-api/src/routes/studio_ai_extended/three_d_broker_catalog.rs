#![forbid(unsafe_code)]
//! 3D 스마트 브로커 7대 의도 · 5대 교차 MCP 파이프라인 정본 카탈로그 및 단계 해상도/옵션 계산.

use serde_json::{json, Map, Value};

pub(super) const SMART_3D_BROKER_SCHEMA_VERSION: &str = "toonstudio.smart-3d-broker/1";
pub(super) const CROSS_MCP_PIPELINE_SCHEMA_VERSION: &str = "toonstudio.cross-mcp-3d-pipeline/1";
pub(super) const RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION: &str =
    "toonstudio.rights-bom.3d.attestation/1";
pub(super) const MESHY_3D_PROVIDER_ID: &str = "meshy-3d";
pub(super) const TRIPO_3D_PROVIDER_ID: &str = "tripo-3d";
pub(super) const DEFAULT_SINGLE_USER_MONOPOLY_CAP_RATIO: f64 = 0.05;

pub(super) const STUDIO_3D_SMART_INTENTS: &[&str] = &[
    "part-prop-background",
    "character-rig-vrm",
    "skin-retexture",
    "uv-white-paint",
    "merch-3d-prototype",
    "quad-hero-architecture",
    "simple-parametric-furniture",
];

pub(super) const CROSS_MCP_PIPELINE_IDS: &[&str] = &[
    "multiview-character-rig",
    "scene-split-smart-props",
    "parts-retopo-delight-retexture",
    "uv-white-to-ultra-upscale",
    "motion-vrma-and-printable-merch",
];

#[derive(Debug, Clone, Copy)]
pub(super) struct IntentDefaults {
    pub meshy: u64,
    pub tripo: u64,
    pub meshy_model: &'static str,
    pub tripo_model: &'static str,
}

pub(super) fn intent_defaults(intent: &str) -> Option<IntentDefaults> {
    match intent {
        "part-prop-background" => Some(IntentDefaults {
            meshy: 5,
            tripo: 15,
            meshy_model: "smart-topology",
            tripo_model: "P1-20260311",
        }),
        "character-rig-vrm" => Some(IntentDefaults {
            meshy: 25,
            tripo: 25,
            meshy_model: "meshy-6",
            tripo_model: "v3.1-20260211",
        }),
        "skin-retexture" => Some(IntentDefaults {
            meshy: 10,
            tripo: 10,
            meshy_model: "meshy-6-retexture",
            tripo_model: "v3.5-20260815",
        }),
        "uv-white-paint" => Some(IntentDefaults {
            meshy: 5,
            tripo: 10,
            meshy_model: "uv-unwrap",
            tripo_model: "v3.1-20260211",
        }),
        "merch-3d-prototype" => Some(IntentDefaults {
            meshy: 36,
            tripo: 36,
            meshy_model: "creative-lab",
            tripo_model: "v3.1-20260211",
        }),
        "quad-hero-architecture" => Some(IntentDefaults {
            meshy: 20,
            tripo: 20,
            meshy_model: "meshy-7",
            tripo_model: "P2-20260801",
        }),
        "simple-parametric-furniture" => Some(IntentDefaults {
            meshy: 0,
            tripo: 0,
            meshy_model: "local-parametric",
            tripo_model: "local-parametric",
        }),
        _ => None,
    }
}

pub(super) fn intent_to_cross_mcp(intent: &str) -> Option<&'static str> {
    match intent {
        "character-rig-vrm" => Some("multiview-character-rig"),
        "part-prop-background" => Some("scene-split-smart-props"),
        "skin-retexture" => Some("parts-retopo-delight-retexture"),
        "uv-white-paint" => Some("uv-white-to-ultra-upscale"),
        "merch-3d-prototype" => Some("motion-vrma-and-printable-merch"),
        "quad-hero-architecture" => Some("parts-retopo-delight-retexture"),
        _ => None,
    }
}

#[derive(Debug, Clone)]
pub(super) struct CrossMcpStageStep {
    pub stage: u8,
    pub provider_id: &'static str,
    pub mcp_tool: &'static str,
    pub zero_credit: bool,
    pub estimated_credits: u64,
    pub output_artifact: &'static str,
    pub role_ko: &'static str,
}

pub(super) struct CrossMcpPresetDef {
    pub id: &'static str,
    pub title_ko: &'static str,
    pub intent: &'static str,
    pub summary_ko: &'static str,
    pub steps: &'static [CrossMcpStageStepSpec],
}

pub(super) struct CrossMcpStageStepSpec {
    pub stage: u8,
    pub provider_id: &'static str,
    pub mcp_tool: &'static str,
    pub zero_credit: bool,
    pub estimated_credits: u64,
    pub output_artifact: &'static str,
    pub role_ko: &'static str,
}

const STEPS_MULTIVIEW_CHAR: &[CrossMcpStageStepSpec] = &[
    CrossMcpStageStepSpec {
        stage: 1,
        provider_id: TRIPO_3D_PROVIDER_ID,
        mcp_tool: "tripo_generate_multiview_images",
        zero_credit: true,
        estimated_credits: 0,
        output_artifact: "multiview-sheet-4x.png",
        role_ko: "정면 캐릭터 원화 1장을 4방향 일관 멀티뷰 시트로 0크레딧 확장",
    },
    CrossMcpStageStepSpec {
        stage: 2,
        provider_id: MESHY_3D_PROVIDER_ID,
        mcp_tool: "meshy_multi_image_to_3d",
        zero_credit: false,
        estimated_credits: 30,
        output_artifact: "character-tpose.glb",
        role_ko: "4방향 멀티뷰 기반 고정밀 T-Pose 캐릭터 메시·텍스처 생성",
    },
    CrossMcpStageStepSpec {
        stage: 2,
        provider_id: MESHY_3D_PROVIDER_ID,
        mcp_tool: "meshy_rig",
        zero_credit: false,
        estimated_credits: 5,
        output_artifact: "character-rigged.glb",
        role_ko: "휴머노이드 스켈레톤 자동 리깅(VRM 1.0 변환 직전 단계)",
    },
];

const STEPS_SCENE_SPLIT: &[CrossMcpStageStepSpec] = &[
    CrossMcpStageStepSpec {
        stage: 1,
        provider_id: TRIPO_3D_PROVIDER_ID,
        mcp_tool: "tripo_split_image",
        zero_credit: true,
        estimated_credits: 0,
        output_artifact: "split-prop-crops.json",
        role_ko: "복합 씬 이미지에서 개별 가구·소품 컷아웃을 0크레딧 추출",
    },
    CrossMcpStageStepSpec {
        stage: 2,
        provider_id: MESHY_3D_PROVIDER_ID,
        mcp_tool: "meshy_image_to_3d",
        zero_credit: false,
        estimated_credits: 5,
        output_artifact: "smart-topology-prop.glb",
        role_ko: "Meshy smart-topology 저비용 경량 배경·소품 메시 생성",
    },
];

const STEPS_PARTS_RETOPO: &[CrossMcpStageStepSpec] = &[
    CrossMcpStageStepSpec {
        stage: 1,
        provider_id: TRIPO_3D_PROVIDER_ID,
        mcp_tool: "tripo_import_model",
        zero_credit: true,
        estimated_credits: 0,
        output_artifact: "imported-model-asset",
        role_ko: "기존 배경·소품 GLB를 Tripo Studio 작업 공간에 0크레딧 반입",
    },
    CrossMcpStageStepSpec {
        stage: 1,
        provider_id: TRIPO_3D_PROVIDER_ID,
        mcp_tool: "tripo_segment_model",
        zero_credit: false,
        estimated_credits: 10,
        output_artifact: "segmented-parts-asset",
        role_ko: "문짝·의상·무기·가구 단위로 의미론적 파츠 자동 분할",
    },
    CrossMcpStageStepSpec {
        stage: 1,
        provider_id: TRIPO_3D_PROVIDER_ID,
        mcp_tool: "tripo_complete_model",
        zero_credit: true,
        estimated_credits: 0,
        output_artifact: "watertight-parts-asset",
        role_ko: "파츠 분리로 드러난 내부 빈 면을 0크레딧으로 수밀 보수",
    },
    CrossMcpStageStepSpec {
        stage: 1,
        provider_id: TRIPO_3D_PROVIDER_ID,
        mcp_tool: "tripo_smart_low_poly_model",
        zero_credit: false,
        estimated_credits: 15,
        output_artifact: "lowpoly-128parts.glb",
        role_ko: "최대 128개 파츠 계층을 유지하며 쿼드/경량 토폴로지로 최적화",
    },
    CrossMcpStageStepSpec {
        stage: 2,
        provider_id: MESHY_3D_PROVIDER_ID,
        mcp_tool: "meshy_retexture",
        zero_credit: false,
        estimated_credits: 10,
        output_artifact: "delit-retextured.glb",
        role_ko: "Meshy De-lit 리텍스처로 웹툰 톤·계절 스킨 알베도 재도장",
    },
];

const STEPS_UV_WHITE: &[CrossMcpStageStepSpec] = &[
    CrossMcpStageStepSpec {
        stage: 1,
        provider_id: MESHY_3D_PROVIDER_ID,
        mcp_tool: "meshy_image_to_3d",
        zero_credit: false,
        estimated_credits: 5,
        output_artifact: "white-model-mesh.glb",
        role_ko: "Meshy smart-topology 무텍스처 화이트모델 베이스 생성(5cr)",
    },
    CrossMcpStageStepSpec {
        stage: 1,
        provider_id: MESHY_3D_PROVIDER_ID,
        mcp_tool: "meshy_uv_unwrap",
        zero_credit: false,
        estimated_credits: 5,
        output_artifact: "white-model-uv.glb",
        role_ko: "비겹침 UV 전개(≤40k faces, 5cr)로 3D 표면에 페인팅 가능 상태 확보",
    },
    CrossMcpStageStepSpec {
        stage: 2,
        provider_id: TRIPO_3D_PROVIDER_ID,
        mcp_tool: "tripo_texture_upscale",
        zero_credit: false,
        estimated_credits: 10,
        output_artifact: "upscaled-4k-8k-pbr.glb",
        role_ko: "Tripo 4K/8K 텍스처 업스케일로 클로즈업 웹툰 컷용 초고해상도 마감",
    },
];

const STEPS_MOTION_MERCH: &[CrossMcpStageStepSpec] = &[
    CrossMcpStageStepSpec {
        stage: 1,
        provider_id: TRIPO_3D_PROVIDER_ID,
        mcp_tool: "tripo_text_to_motion",
        zero_credit: false,
        estimated_credits: 10,
        output_artifact: "hero-motion-segments.vrma",
        role_ko: "1~5 세그먼트 액션 모션 합성 및 .vrma 포즈 시퀀스 생성",
    },
    CrossMcpStageStepSpec {
        stage: 1,
        provider_id: TRIPO_3D_PROVIDER_ID,
        mcp_tool: "tripo_export_model",
        zero_credit: true,
        estimated_credits: 0,
        output_artifact: "hero-motion-export.vrma",
        role_ko: "VRM 포저 호환 .vrma / GLB 포맷 0크레딧 내보내기",
    },
    CrossMcpStageStepSpec {
        stage: 2,
        provider_id: MESHY_3D_PROVIDER_ID,
        mcp_tool: "meshy_creative_lab",
        zero_credit: false,
        estimated_credits: 36,
        output_artifact: "merch-prototype.glb",
        role_ko: "피규어·키체인·램프·키캡 3D 굿즈 시제품 메시 생성",
    },
    CrossMcpStageStepSpec {
        stage: 2,
        provider_id: MESHY_3D_PROVIDER_ID,
        mcp_tool: "meshy_analyze_printability",
        zero_credit: true,
        estimated_credits: 0,
        output_artifact: "printability-report.json",
        role_ko: "벽 두께·오버행·수밀 매니폴드 FDM 출력성 0크레딧 자동 진단",
    },
    CrossMcpStageStepSpec {
        stage: 2,
        provider_id: MESHY_3D_PROVIDER_ID,
        mcp_tool: "meshy_process_multicolor",
        zero_credit: false,
        estimated_credits: 10,
        output_artifact: "merch-multicolor.3mf",
        role_ko: "슬라이서 직결 멀티컬러 3MF 색분할 산출물 생성",
    },
];

pub(super) const CROSS_MCP_DEFS: &[CrossMcpPresetDef] = &[
    CrossMcpPresetDef {
        id: "multiview-character-rig",
        title_ko: "0cr 멀티뷰 시트 → Meshy 멀티뷰 캐릭터 + 자동 리깅",
        intent: "character-rig-vrm",
        summary_ko: "정면 1장 일러스트를 Tripo 0cr 멀티뷰로 확장한 뒤 Meshy 멀티뷰 3D 생성·자동 리깅으로 직결한다.",
        steps: STEPS_MULTIVIEW_CHAR,
    },
    CrossMcpPresetDef {
        id: "scene-split-smart-props",
        title_ko: "0cr 복합 씬 이미지 분리 → Meshy 스마트 토폴로지 소품",
        intent: "part-prop-background",
        summary_ko: "복합 웹툰 배경·소품 시트를 Tripo 0cr 분할로 분리한 뒤 Meshy smart-topology로 경량 소품화한다.",
        steps: STEPS_SCENE_SPLIT,
    },
    CrossMcpPresetDef {
        id: "parts-retopo-delight-retexture",
        title_ko: "0cr 임포트·파츠 분할·0cr 보수·128파츠 로우폴리 → Meshy De-lit 리텍스처",
        intent: "skin-retexture",
        summary_ko: "Tripo 파츠 분할·0cr 빈 면 메우기·최대 128파츠 로우폴리 후 Meshy 조명 제거 리텍스처를 적용한다.",
        steps: STEPS_PARTS_RETOPO,
    },
    CrossMcpPresetDef {
        id: "uv-white-to-ultra-upscale",
        title_ko: "Meshy 10cr UV 화이트모델 → Tripo 4K/8K 텍스처 업스케일",
        intent: "uv-white-paint",
        summary_ko: "Meshy 10cr(메시 5cr + 비겹침 UV 5cr) 화이트모델에 Tripo 4K/8K 업스케일로 히어로 텍스처를 입힌다.",
        steps: STEPS_UV_WHITE,
    },
    CrossMcpPresetDef {
        id: "motion-vrma-and-printable-merch",
        title_ko: "Tripo 텍스트 모션(.vrma) + Meshy 크리에이티브 랩 · 0cr 출력성 · 3MF",
        intent: "merch-3d-prototype",
        summary_ko: "Tripo 1~5세그먼트 텍스트 모션(.vrma)과 Meshy 굿즈·0cr FDM 출력성 진단·멀티컬러 3MF를 통합 계획한다.",
        steps: STEPS_MOTION_MERCH,
    },
];

pub(super) fn find_cross_mcp_def(id: &str) -> Option<&'static CrossMcpPresetDef> {
    CROSS_MCP_DEFS.iter().find(|d| d.id == id)
}

pub(super) fn resolve_cross_mcp_steps(
    def: &'static CrossMcpPresetDef,
    options: Option<&Map<String, Value>>,
) -> Result<Vec<CrossMcpStageStep>, &'static str> {
    let textured = options.and_then(|o| o.get("textured")).and_then(Value::as_bool);
    let upscale = options.and_then(|o| o.get("upscaleResolution")).and_then(Value::as_str);
    let merch = options.and_then(|o| o.get("merchType")).and_then(Value::as_str);
    if let Some(seg_val) = options.and_then(|o| o.get("motionSegments")) {
        let Some(seg) = seg_val.as_u64() else {
            return Err("motionSegments는 1~5 사이의 정수여야 합니다(Fail-Closed).");
        };
        if !(1..=5).contains(&seg) {
            return Err("motionSegments는 1~5 사이의 정수여야 합니다(Fail-Closed).");
        }
    }
    Ok(def
        .steps
        .iter()
        .map(|s| {
            let credits = match (def.id, s.mcp_tool) {
                ("multiview-character-rig", "meshy_multi_image_to_3d") => {
                    if textured == Some(false) { 20 } else { 30 }
                }
                ("scene-split-smart-props", "meshy_image_to_3d") => {
                    if textured == Some(true) { 15 } else { 5 }
                }
                ("parts-retopo-delight-retexture", "meshy_retexture") => {
                    if upscale == Some("8k") { 15 } else { 10 }
                }
                ("uv-white-to-ultra-upscale", "tripo_texture_upscale") => {
                    if upscale == Some("8k") { 15 } else { 10 }
                }
                ("motion-vrma-and-printable-merch", "meshy_creative_lab") => {
                    if merch == Some("keycap") { 62 } else { 36 }
                }
                _ => s.estimated_credits,
            };
            CrossMcpStageStep {
                stage: s.stage,
                provider_id: s.provider_id,
                mcp_tool: s.mcp_tool,
                zero_credit: s.zero_credit,
                estimated_credits: credits,
                output_artifact: s.output_artifact,
                role_ko: s.role_ko,
            }
        })
        .collect())
}

pub(super) fn presets_catalog_json() -> Value {
    let mut presets_map = Map::new();
    for def in CROSS_MCP_DEFS {
        let steps_json: Vec<Value> = def
            .steps
            .iter()
            .map(|s| {
                json!({
                    "stage": s.stage,
                    "providerId": s.provider_id,
                    "mcpTool": s.mcp_tool,
                    "zeroCredit": s.zero_credit,
                    "estimatedCredits": s.estimated_credits,
                    "outputArtifact": s.output_artifact,
                    "roleKo": s.role_ko,
                })
            })
            .collect();
        let zero_cnt = def.steps.iter().filter(|s| s.zero_credit).count();
        let total_cr: u64 = def.steps.iter().map(|s| s.estimated_credits).sum();
        presets_map.insert(
            def.id.to_string(),
            json!({
                "id": def.id,
                "titleKo": def.title_ko,
                "intent": def.intent,
                "steps": steps_json,
                "zeroCreditStepsCount": zero_cnt,
                "defaultTotalCredits": total_cr,
                "summaryKo": def.summary_ko,
            }),
        );
    }
    let mut intent_map = Map::new();
    for &intent in STUDIO_3D_SMART_INTENTS {
        intent_map.insert(
            intent.to_string(),
            match intent_to_cross_mcp(intent) {
                Some(id) => Value::String(id.to_string()),
                None => Value::Null,
            },
        );
    }
    json!({
        "schemaVersion": SMART_3D_BROKER_SCHEMA_VERSION,
        "crossMcpSchemaVersion": CROSS_MCP_PIPELINE_SCHEMA_VERSION,
        "intents": STUDIO_3D_SMART_INTENTS,
        "crossMcpPipelineIds": CROSS_MCP_PIPELINE_IDS,
        "crossMcpPresets": Value::Object(presets_map),
        "intentToCrossMcpPipeline": Value::Object(intent_map),
    })
}
