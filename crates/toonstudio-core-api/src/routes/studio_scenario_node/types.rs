#![forbid(unsafe_code)]
//! 시나리오 노드 그래프 데이터 모델·상수·문체 프로필 및 기본 식별자 검증기.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::security_middleware::ApiError;

pub(super) const SCENARIO_GRAPH_MAX_BYTES: usize = 512 * 1024;
pub(super) const SCENARIO_MAX_SCENES: usize = 200;
pub(super) const SCENARIO_MAX_RETAKES: usize = 32;
pub(super) const SCENARIO_MAX_NODES: usize = 5_000;
pub(super) const SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES: usize = 8 * 1024 * 1024;
pub(super) const MAX_SAFE_REVISION: u64 = 9_007_199_254_740_990;

pub(super) const GENRES: &[&str] = &[
    "romance-fantasy",
    "modern-thriller",
    "academy-action",
    "historical-martial",
    "sf-mystery",
];
pub(super) const TIMES_OF_DAY: &[&str] = &["day", "sunset", "night", "dawn", "indoor"];
pub(super) const MOODS: &[&str] = &[
    "calm",
    "uneasy-dark",
    "tense-battle",
    "warm-romantic",
    "melancholic",
    "mysterious",
];
pub(super) const CAMERAS: &[&str] = &[
    "character-and-bg-balanced",
    "extreme-closeup",
    "two-shot-dialogue",
    "wide-landscape-establishing",
    "low-angle-dynamic",
    "over-the-shoulder",
];
pub(super) const COMFY_TARGETS: &[&str] = &["comfyui-sdxl-controlnet", "managed-t2i-backbone"];
pub(super) const CAMERA_MOTIONS: &[&str] = &["zoom-in", "zoom-out", "pan-left", "pan-right", "shake", "static"];
pub(super) const TEMPLATE_IDS: &[&str] = &[
    "sdxl-base",
    "controlnet-lineart",
    "ipadapter-faceid",
    "controlnet-ipadapter-hybrid",
    "wanvideo-i2v",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToneStyleProfile {
    pub id: String,
    pub file_name: String,
    pub label_ko: String,
    pub sentence_cadence: String,
    pub ending_register: String,
    pub sensory_density: f64,
    pub signature_directives_ko: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioCharacterNode {
    pub id: String,
    pub name: String,
    pub visual_anchor_prompt: String,
    pub personality_note: String,
    pub consistency_seed: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioLocationNode {
    pub id: String,
    pub name: String,
    pub architecture_prompt: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioDialogueTurn {
    pub speaker: String,
    pub line: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioBeatNode {
    pub id: String,
    pub scene_id: String,
    pub order: u32,
    pub summary: String,
    pub generated_prose: String,
    pub tone_profile_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioContiCutNode {
    pub id: String,
    pub scene_id: String,
    pub order: u32,
    pub camera_rule: String,
    pub directing_rule_ko: String,
    pub t2i_prompt: String,
    pub comfy_workflow_target: String,
    pub consistency_score: f64,
    pub refinement_loops_run: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShotRetakeVersion {
    pub version_index: usize,
    pub seed: u32,
    pub video_prompt: String,
    pub camera_motion: String,
    pub duration_sec: f64,
    pub adopted: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioDirectorShotNode {
    pub id: String,
    pub scene_id: String,
    pub cut_id: String,
    pub order: u32,
    pub generation_mode: String,
    pub active_retake_index: usize,
    pub retakes: Vec<ShotRetakeVersion>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioSceneNode {
    pub id: String,
    pub scene_number: u32,
    pub title: String,
    pub location_id: String,
    pub location_name: String,
    pub time_of_day: String,
    pub mood: String,
    pub character_ids: Vec<String>,
    pub action_lines: Vec<String>,
    pub dialogues: Vec<ScenarioDialogueTurn>,
    pub beats: Vec<ScenarioBeatNode>,
    pub cuts: Vec<ScenarioContiCutNode>,
    pub shots: Vec<ScenarioDirectorShotNode>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioGraphEdge {
    pub from_id: String,
    pub to_id: String,
    pub relation: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatorIpOwnershipCertificate {
    pub ip_owner_role: String,
    pub scenario_derived: bool,
    pub image_ownership: String,
    pub video_ownership: String,
    pub statement_ko: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioNodeGraphDocument {
    pub source_text: String,
    pub project_id: String,
    pub title: String,
    pub genre: String,
    pub synopsis: String,
    pub world_setting: String,
    pub characters: Vec<ScenarioCharacterNode>,
    pub locations: Vec<ScenarioLocationNode>,
    pub scenes: Vec<ScenarioSceneNode>,
    pub edges: Vec<ScenarioGraphEdge>,
    pub ip_certificate: CreatorIpOwnershipCertificate,
}

pub(super) fn default_tone_style_profiles() -> Vec<ToneStyleProfile> {
    vec![
        ToneStyleProfile {
            id: "ton-webnovel-fast".into(),
            file_name: "webnovel-paced.ton".into(),
            label_ko: "속도감 있는 웹소설체 (webnovel-paced.ton)".into(),
            sentence_cadence: "webnovel-fast-dialogue".into(),
            ending_register: "plain-narrative".into(),
            sensory_density: 0.55,
            signature_directives_ko: "짧은 호흡의 행동 묘사와 대사 위주로 장면 전환을 빠르게 밀어붙인다.".into(),
        },
        ToneStyleProfile {
            id: "ton-noir-thriller".into(),
            file_name: "dark-cinema.ton".into(),
            label_ko: "묵직한 영화 시나리오·누아르체 (dark-cinema.ton)".into(),
            sentence_cadence: "concise-hardboiled".into(),
            ending_register: "plain-narrative".into(),
            sensory_density: 0.78,
            signature_directives_ko: "빛과 그림자, 공간의 공기감을 건조하고 긴장감 있는 단문으로 포착한다.".into(),
        },
        ToneStyleProfile {
            id: "ton-romance-lyrical".into(),
            file_name: "lyrical-emotion.ton".into(),
            label_ko: "섬세한 감정선 서정체 (lyrical-emotion.ton)".into(),
            sentence_cadence: "lyrical-descriptive".into(),
            ending_register: "polite-warm".into(),
            sensory_density: 0.85,
            signature_directives_ko: "인물의 미세한 시선 흔들림과 계절·조명의 온도감을 풍부하게 묘사한다.".into(),
        },
    ]
}

pub(super) fn invalid_input(msg: &str) -> ApiError {
    ApiError::new(
        400,
        json!({ "statusCode": 400, "error": "Bad Request", "code": "INVALID_SCENARIO_INPUT", "message": msg }),
    )
}

pub(super) fn is_scenario_id(raw: &str) -> bool {
    !raw.is_empty()
        && raw.len() <= 100
        && raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(super) fn is_idempotency_key(raw: &str) -> bool {
    (8..=128).contains(&raw.len())
        && raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(super) fn is_safe_comfy_asset_name(raw: &str) -> bool {
    let b = raw.as_bytes();
    (1..=199).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|&c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'.' | b'-'))
        && !raw.contains("..")
}

pub(super) fn check_allowed(obj: &Map<String, Value>, allowed: &[&str]) -> Result<(), ApiError> {
    if obj.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(invalid_input("허용되지 않은 입력 필드가 포함되어 있어요."));
    }
    Ok(())
}

pub(super) fn req_str<'a>(obj: &'a Map<String, Value>, key: &str, min: usize, max: usize) -> Result<&'a str, ApiError> {
    let s = obj
        .get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| invalid_input("시나리오 입력 형식을 확인해 주세요."))?;
    let len = s.chars().count();
    if len < min || len > max {
        return Err(invalid_input("문자열 길이가 허용 범위를 벗어났어요."));
    }
    Ok(s)
}

pub(super) fn req_id<'a>(obj: &'a Map<String, Value>, key: &str) -> Result<&'a str, ApiError> {
    obj.get(key)
        .and_then(Value::as_str)
        .filter(|v| is_scenario_id(v))
        .ok_or_else(|| invalid_input("식별자 형식을 확인해 주세요."))
}

pub(super) fn req_enum<'a>(obj: &'a Map<String, Value>, key: &str, allowed: &[&str]) -> Result<&'a str, ApiError> {
    obj.get(key)
        .and_then(Value::as_str)
        .filter(|v| allowed.contains(v))
        .ok_or_else(|| invalid_input("허용되지 않은 선택 값이에요."))
}

pub(super) fn req_u64(obj: &Map<String, Value>, key: &str, min: u64, max: u64) -> Result<u64, ApiError> {
    obj.get(key)
        .and_then(Value::as_u64)
        .filter(|&n| n >= min && n <= max)
        .ok_or_else(|| invalid_input("정수 범위 또는 형식을 확인해 주세요."))
}

pub(super) fn parse_tone_profile(val: &Value) -> Result<ToneStyleProfile, ApiError> {
    let obj = val.as_object().ok_or_else(|| invalid_input("문체 프로필 형식을 확인해 주세요."))?;
    check_allowed(
        obj,
        &["id", "fileName", "labelKo", "sentenceCadence", "endingRegister", "sensoryDensity", "signatureDirectivesKo"],
    )?;
    let id = req_id(obj, "id")?.to_string();
    let file_name = req_str(obj, "fileName", 3, 120)?.to_string();
    if !file_name.to_ascii_lowercase().ends_with(".ton") {
        return Err(invalid_input("문체 프로필 파일 확장자는 .ton 이어야 해요."));
    }
    let label_ko = req_str(obj, "labelKo", 1, 80)?.to_string();
    let sentence_cadence = req_enum(
        obj,
        "sentenceCadence",
        &["concise-hardboiled", "lyrical-descriptive", "webnovel-fast-dialogue"],
    )?
    .to_string();
    let ending_register = req_enum(
        obj,
        "endingRegister",
        &["plain-narrative", "polite-warm", "classical-epic"],
    )?
    .to_string();
    let sensory_density = obj
        .get("sensoryDensity")
        .and_then(Value::as_f64)
        .filter(|v| v.is_finite() && *v >= 0.0 && *v <= 1.0)
        .ok_or_else(|| invalid_input("감각 밀도는 0~1 사이여야 해요."))?;
    let signature_directives_ko = req_str(obj, "signatureDirectivesKo", 1, 600)?.to_string();
    Ok(ToneStyleProfile {
        id,
        file_name,
        label_ko,
        sentence_cadence,
        ending_register,
        sensory_density,
        signature_directives_ko,
    })
}

pub(super) fn resolve_tone_profile(
    tone_profile_id: Option<&str>,
    custom: Option<&ToneStyleProfile>,
) -> Result<ToneStyleProfile, ApiError> {
    if let Some(supplied) = custom {
        if let Some(tid) = tone_profile_id {
            if tid != supplied.id {
                return Err(invalid_input("선택한 문체 ID와 전달한 프로필이 일치하지 않아요."));
            }
        }
        return Ok(supplied.clone());
    }
    let defaults = default_tone_style_profiles();
    if let Some(tid) = tone_profile_id {
        defaults
            .into_iter()
            .find(|p| p.id == tid)
            .ok_or_else(|| invalid_input("선택한 문체 프로필을 찾을 수 없어요."))
    } else {
        Ok(defaults.into_iter().next().expect("default tone profile"))
    }
}
