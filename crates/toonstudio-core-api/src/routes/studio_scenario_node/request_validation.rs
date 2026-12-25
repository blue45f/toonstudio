#![forbid(unsafe_code)]
//! 시나리오 노드 API 요청 본문 엄격 파서 모음 (unknown 키·문자열 강제변환 거부).

use serde_json::{Map, Value};

use super::graph_validation::parse_graph_document;
use super::types::{
    check_allowed, invalid_input, is_safe_comfy_asset_name, parse_tone_profile, req_enum, req_id,
    req_str, req_u64, resolve_tone_profile, ScenarioNodeGraphDocument, ToneStyleProfile, CAMERAS,
    COMFY_TARGETS, GENRES, MAX_SAFE_REVISION, SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES,
    SCENARIO_MAX_RETAKES, TEMPLATE_IDS,
};
use crate::security_middleware::ApiError;

pub(super) struct ParseReqInput {
    pub title: String,
    pub raw_scenario_text: String,
    pub genre: Option<String>,
    pub tone_profile: ToneStyleProfile,
    pub default_camera_rule: Option<String>,
    pub directing_rule_ko: Option<String>,
}

pub(super) struct ChatEditInput {
    pub project_id: String,
    pub expected_revision: u64,
    pub chat_instruction: String,
    pub explicit_scene_number: Option<u32>,
    pub tone_profile: Option<ToneStyleProfile>,
}

pub(super) struct WriterBatchInput {
    pub project_id: String,
    pub expected_revision: u64,
    pub tone_profile: ToneStyleProfile,
}

pub(super) struct ContiBatchInput {
    pub project_id: String,
    pub expected_revision: u64,
    pub camera_rule: Option<String>,
    pub directing_rule_ko: Option<String>,
    pub comfy_workflow_target: Option<String>,
}

pub(super) enum RetakeAction {
    Append(Option<String>),
    Select(usize),
}

pub(super) struct RetakeInput {
    pub project_id: String,
    pub expected_revision: u64,
    pub shot_id: String,
    pub action: RetakeAction,
}

pub(super) struct UploadComfyInput {
    pub project_id: String,
    pub expected_revision: u64,
    pub file_name: String,
    pub image_base64: String,
}

pub(super) struct DispatchComfyInput {
    pub project_id: String,
    pub expected_revision: u64,
    pub cut_id: String,
    pub template_id: Option<String>,
    pub control_net_name: Option<String>,
    pub guide_image_name: Option<String>,
    pub face_reference_image_name: Option<String>,
    pub wan_unet_name: Option<String>,
}

fn parse_body_map(body: &[u8]) -> Result<Map<String, Value>, ApiError> {
    let parsed: Value = serde_json::from_slice(body).map_err(|_| invalid_input("시나리오 입력 형식을 확인해 주세요."))?;
    match parsed {
        Value::Object(m) => Ok(m),
        _ => Err(invalid_input("시나리오 입력 형식을 확인해 주세요.")),
    }
}

pub(super) fn parse_save_project_req(body: &[u8]) -> Result<(ScenarioNodeGraphDocument, u64), ApiError> {
    let m = parse_body_map(body)?;
    check_allowed(&m, &["graph", "expectedRevision"])?;
    let expected = req_u64(&m, "expectedRevision", 0, MAX_SAFE_REVISION)?;
    let graph_val = m.get("graph").ok_or_else(|| invalid_input("시나리오 그래프가 필요해요."))?;
    Ok((parse_graph_document(graph_val)?, expected))
}

pub(super) fn parse_scenario_parse_req(body: &[u8]) -> Result<ParseReqInput, ApiError> {
    let m = parse_body_map(body)?;
    check_allowed(&m, &["title", "rawScenarioText", "genre", "toneProfileId", "customToneProfile", "defaultCameraRule", "directingRuleKo"])?;
    let title = match m.get("title") {
        None => "새 시나리오 프로젝트".to_string(),
        Some(v) => v
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 120)
            .ok_or_else(|| invalid_input("제목을 1~120자로 입력해 주세요."))?
            .to_string(),
    };
    let raw_scenario_text = m
        .get("rawScenarioText")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 250_000)
        .ok_or_else(|| invalid_input("시나리오 원고를 입력해 주세요."))?
        .to_string();
    let genre = if m.contains_key("genre") { Some(req_enum(&m, "genre", GENRES)?.to_string()) } else { None };
    let tid = if m.contains_key("toneProfileId") { Some(req_id(&m, "toneProfileId")?) } else { None };
    let custom = match m.get("customToneProfile") { None => None, Some(v) => Some(parse_tone_profile(v)?) };
    let tone_profile = resolve_tone_profile(tid, custom.as_ref())?;
    let default_camera_rule = if m.contains_key("defaultCameraRule") { Some(req_enum(&m, "defaultCameraRule", CAMERAS)?.to_string()) } else { None };
    let directing_rule_ko = if m.contains_key("directingRuleKo") { Some(req_str(&m, "directingRuleKo", 0, 300)?.to_string()) } else { None };
    Ok(ParseReqInput { title, raw_scenario_text, genre, tone_profile, default_camera_rule, directing_rule_ko })
}

pub(super) fn parse_synopsis_req(body: &[u8]) -> Result<(String, Option<String>), ApiError> {
    let m = parse_body_map(body)?;
    check_allowed(&m, &["synopsisText", "genre"])?;
    let text = m
        .get("synopsisText")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 20_000)
        .ok_or_else(|| invalid_input("시놉시스를 1~20000자로 입력해 주세요."))?
        .to_string();
    let genre = if m.contains_key("genre") { Some(req_enum(&m, "genre", GENRES)?.to_string()) } else { None };
    Ok((text, genre))
}

pub(super) fn parse_chat_edit_req(body: &[u8]) -> Result<ChatEditInput, ApiError> {
    let m = parse_body_map(body)?;
    check_allowed(&m, &["projectId", "expectedRevision", "chatInstruction", "explicitSceneNumber", "toneProfileId", "customToneProfile"])?;
    let project_id = req_id(&m, "projectId")?.to_string();
    let expected_revision = req_u64(&m, "expectedRevision", 1, MAX_SAFE_REVISION)?;
    let chat_instruction = m
        .get("chatInstruction")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 600)
        .ok_or_else(|| invalid_input("씬 지시는 1~600자로 입력해 주세요."))?
        .to_string();
    let explicit_scene_number = if m.contains_key("explicitSceneNumber") {
        Some(req_u64(&m, "explicitSceneNumber", 1, 10_000)? as u32)
    } else {
        None
    };
    let tid = if m.contains_key("toneProfileId") { Some(req_id(&m, "toneProfileId")?) } else { None };
    let custom = match m.get("customToneProfile") { None => None, Some(v) => Some(parse_tone_profile(v)?) };
    let tone_profile = if tid.is_some() || custom.is_some() { Some(resolve_tone_profile(tid, custom.as_ref())?) } else { None };
    Ok(ChatEditInput { project_id, expected_revision, chat_instruction, explicit_scene_number, tone_profile })
}

pub(super) fn parse_writer_batch_req(body: &[u8]) -> Result<WriterBatchInput, ApiError> {
    let m = parse_body_map(body)?;
    check_allowed(&m, &["projectId", "expectedRevision", "toneProfileId", "customToneProfile"])?;
    let project_id = req_id(&m, "projectId")?.to_string();
    let expected_revision = req_u64(&m, "expectedRevision", 1, MAX_SAFE_REVISION)?;
    let tid = if m.contains_key("toneProfileId") { Some(req_id(&m, "toneProfileId")?) } else { None };
    let custom = match m.get("customToneProfile") { None => None, Some(v) => Some(parse_tone_profile(v)?) };
    let tone_profile = resolve_tone_profile(tid, custom.as_ref())?;
    Ok(WriterBatchInput { project_id, expected_revision, tone_profile })
}

pub(super) fn parse_conti_batch_req(body: &[u8]) -> Result<ContiBatchInput, ApiError> {
    let m = parse_body_map(body)?;
    check_allowed(&m, &["projectId", "expectedRevision", "cameraRule", "directingRuleKo", "comfyWorkflowTarget"])?;
    let project_id = req_id(&m, "projectId")?.to_string();
    let expected_revision = req_u64(&m, "expectedRevision", 1, MAX_SAFE_REVISION)?;
    let camera_rule = if m.contains_key("cameraRule") { Some(req_enum(&m, "cameraRule", CAMERAS)?.to_string()) } else { None };
    let directing_rule_ko = if m.contains_key("directingRuleKo") { Some(req_str(&m, "directingRuleKo", 0, 300)?.to_string()) } else { None };
    let comfy_workflow_target = if m.contains_key("comfyWorkflowTarget") { Some(req_enum(&m, "comfyWorkflowTarget", COMFY_TARGETS)?.to_string()) } else { None };
    Ok(ContiBatchInput { project_id, expected_revision, camera_rule, directing_rule_ko, comfy_workflow_target })
}

pub(super) fn parse_retake_req(body: &[u8]) -> Result<RetakeInput, ApiError> {
    let m = parse_body_map(body)?;
    let action_str = m.get("action").and_then(Value::as_str).ok_or_else(|| invalid_input("리테이크 action을 확인해 주세요."))?;
    let project_id = req_id(&m, "projectId")?.to_string();
    let expected_revision = req_u64(&m, "expectedRevision", 1, MAX_SAFE_REVISION)?;
    let shot_id = req_id(&m, "shotId")?.to_string();
    let action = match action_str {
        "append" => {
            check_allowed(&m, &["projectId", "expectedRevision", "shotId", "action", "variationNoteKo"])?;
            let note = if m.contains_key("variationNoteKo") { Some(req_str(&m, "variationNoteKo", 0, 200)?.to_string()) } else { None };
            RetakeAction::Append(note)
        }
        "select" => {
            check_allowed(&m, &["projectId", "expectedRevision", "shotId", "action", "versionIndex"])?;
            let idx = req_u64(&m, "versionIndex", 0, (SCENARIO_MAX_RETAKES - 1) as u64)? as usize;
            RetakeAction::Select(idx)
        }
        _ => return Err(invalid_input("지원하지 않는 리테이크 action이에요.")),
    };
    Ok(RetakeInput { project_id, expected_revision, shot_id, action })
}

pub(super) fn parse_upload_comfy_req(body: &[u8]) -> Result<UploadComfyInput, ApiError> {
    let m = parse_body_map(body)?;
    check_allowed(&m, &["projectId", "expectedRevision", "fileName", "imageBase64"])?;
    let project_id = req_id(&m, "projectId")?.to_string();
    let expected_revision = req_u64(&m, "expectedRevision", 1, MAX_SAFE_REVISION)?;
    let file_name = req_str(&m, "fileName", 1, 240)?.to_string();
    if file_name.chars().any(|c| c == '/' || c == '\\' || c.is_control()) {
        return Err(invalid_input("파일 이름에 경로나 제어 문자를 넣을 수 없어요."));
    }
    let max_b64 = SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES.div_ceil(3) * 4;
    let image_base64 = m
        .get("imageBase64")
        .and_then(Value::as_str)
        .filter(|s| s.len() >= 4 && s.len() <= max_b64 && s.len().is_multiple_of(4))
        .ok_or_else(|| invalid_input("이미지는 base64로 보내야 해요."))?
        .to_string();
    Ok(UploadComfyInput { project_id, expected_revision, file_name, image_base64 })
}

pub(super) fn parse_dispatch_comfy_req(body: &[u8]) -> Result<DispatchComfyInput, ApiError> {
    let m = parse_body_map(body)?;
    check_allowed(
        &m,
        &[
            "projectId", "expectedRevision", "cutId", "templateId",
            "controlNetName", "guideImageName", "faceReferenceImageName", "wanUnetName",
        ],
    )?;
    let project_id = req_id(&m, "projectId")?.to_string();
    let expected_revision = req_u64(&m, "expectedRevision", 1, MAX_SAFE_REVISION)?;
    let cut_id = req_id(&m, "cutId")?.to_string();
    let template_id = if m.contains_key("templateId") { Some(req_enum(&m, "templateId", TEMPLATE_IDS)?.to_string()) } else { None };
    let opt_asset = |key: &str| -> Result<Option<String>, ApiError> {
        let Some(v) = m.get(key) else { return Ok(None); };
        let s = v
            .as_str()
            .map(str::trim)
            .filter(|s| is_safe_comfy_asset_name(s))
            .ok_or_else(|| invalid_input("모델·입력 이미지 파일명 형식을 확인해 주세요."))?;
        Ok(Some(s.to_string()))
    };
    Ok(DispatchComfyInput {
        project_id,
        expected_revision,
        cut_id,
        template_id,
        control_net_name: opt_asset("controlNetName")?,
        guide_image_name: opt_asset("guideImageName")?,
        face_reference_image_name: opt_asset("faceReferenceImageName")?,
        wan_unet_name: opt_asset("wanUnetName")?,
    })
}
