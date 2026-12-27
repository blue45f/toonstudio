#![forbid(unsafe_code)]
//! 시나리오 노드 파이프라인 13개 라우트 (`/api/studio-ai/scenario-node/*`) 독립 모듈.

mod comfy_runtime;
mod comfy_templates;
mod edit_engine;
mod graph_validation;
mod ledger;
mod parser_engine;
mod pg17;
mod raster_inspector;
mod request_validation;
mod types;

#[cfg(test)]
mod tests;

pub use ledger::{ScenarioNodeLedger, StoredScenarioDispatch, StoredScenarioProject};

use serde_json::{json, Value};
use std::sync::Mutex;

use super::domain_store::run_ledger;
use super::CoreState;
use comfy_runtime::{
    probe_all_configured_runtimes, submit_comfy_workflow, upload_comfy_input_image,
    validate_scenario_runtime_base_url,
};
use comfy_templates::{build_comfy_template_workflow, export_comfyui_conti_workflow_json, ComfyTemplateOptions};
use edit_engine::{
    append_shot_retake, apply_scoped_scene_chat_edit, batch_generate_conti_cuts,
    batch_generate_writer_beats, compute_yield_metrics, select_shot_retake,
};
use graph_validation::validate_graph_referential_integrity;
use ledger::{
    claim_dispatch_in_ledger, complete_dispatch_in_ledger, load_project_clone, not_found_code,
    project_to_json, save_project_in_ledger, ClaimDispatchParams, MAX_PROJECTS_PER_USER,
};
use parser_engine::{analyze_synopsis_into_blueprint, parse_scenario_to_node_graph};
use request_validation::{
    parse_chat_edit_req, parse_conti_batch_req, parse_dispatch_comfy_req, parse_retake_req,
    parse_save_project_req, parse_scenario_parse_req, parse_synopsis_req, parse_upload_comfy_req,
    parse_writer_batch_req, RetakeAction,
};
use types::{invalid_input, is_idempotency_key, is_scenario_id};
use crate::crypto::{format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{check_csrf_protection, ApiError, AuthSource, RequestContext};

pub fn matches_path(path: &str) -> bool {
    let p = path.trim_end_matches('/');
    if matches!(
        p,
        "/api/studio-ai/scenario-node/projects"
            | "/api/studio-ai/scenario-node/parse"
            | "/api/studio-ai/scenario-node/synopsis-assist"
            | "/api/studio-ai/scenario-node/chat-edit"
            | "/api/studio-ai/scenario-node/writer-batch"
            | "/api/studio-ai/scenario-node/conti-batch"
            | "/api/studio-ai/scenario-node/retake"
            | "/api/studio-ai/scenario-node/runtime-status"
            | "/api/studio-ai/scenario-node/upload-comfy-input"
            | "/api/studio-ai/scenario-node/dispatch-comfy"
    ) {
        return true;
    }
    for prefix in [
        "/api/studio-ai/scenario-node/projects/",
        "/api/studio-ai/scenario-node/dispatches/",
    ] {
        if let Some(rest) = p.strip_prefix(prefix) {
            return !rest.is_empty() && !rest.contains('/');
        }
    }
    false
}

pub fn handle(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let lower = req.normalized_lower_path.trim_end_matches('/');
    if !matches_path(lower) {
        return Ok(None);
    }
    let user_id = require_user(ctx)?;
    if req.method.is_csrf_protected() && ctx.auth_source == Some(AuthSource::Cookie) {
        if let Some(csrf) = check_csrf_protection(req, ctx.auth_source, &state.config, &ctx.request_id) {
            return Ok(Some(csrf));
        }
    }
    if state
        .config
        .is_pg17_domain_enabled(pg17::SCENARIO_NODE_DOMAIN)
    {
        return pg17::handle(state, user_id, req, ctx);
    }
    if lower == "/api/studio-ai/scenario-node/projects" && req.method == HttpMethod::Get {
        return handle_list_projects(state, ledger, user_id).map(Some);
    }
    if let Some(pid) = extract_tail_segment(
        &req.normalized_lower_path,
        &req.path,
        &["api", "studio-ai", "scenario-node", "projects"],
    ) {
        return match req.method {
            HttpMethod::Get => handle_get_project(state, ledger, user_id, pid).map(Some),
            HttpMethod::Put => handle_save_project(state, ledger, user_id, pid, &req.body).map(Some),
            _ => Ok(None),
        };
    }
    if req.method == HttpMethod::Get {
        if let Some(did) = extract_tail_segment(
            &req.normalized_lower_path,
            &req.path,
            &["api", "studio-ai", "scenario-node", "dispatches"],
        ) {
            return handle_get_dispatch(state, ledger, user_id, did).map(Some);
        }
    }
    match (req.method.clone(), lower) {
        (HttpMethod::Get, "/api/studio-ai/scenario-node/runtime-status") => {
            Ok(Some(json_no_store(200, &probe_all_configured_runtimes(state))))
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/parse") => {
            handle_parse(state, ledger, user_id, &req.body).map(Some)
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/synopsis-assist") => {
            let (text, genre) = parse_synopsis_req(&req.body)?;
            Ok(Some(json_no_store(200, &analyze_synopsis_into_blueprint(&text, genre.as_deref()))))
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/chat-edit") => {
            handle_chat_edit(state, ledger, user_id, &req.body).map(Some)
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/writer-batch") => {
            handle_writer_batch(state, ledger, user_id, &req.body).map(Some)
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/conti-batch") => {
            handle_conti_batch(state, ledger, user_id, &req.body).map(Some)
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/retake") => {
            handle_retake(state, ledger, user_id, &req.body).map(Some)
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/upload-comfy-input") => {
            handle_upload_comfy(state, ledger, user_id, &req.body).map(Some)
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/dispatch-comfy") => {
            handle_dispatch_comfy(state, ledger, user_id, req).map(Some)
        }
        _ => Ok(None),
    }
}

pub(super) fn extract_tail_segment<'a>(lower: &'a str, raw: &'a str, prefix_segments: &[&str]) -> Option<&'a str> {
    let lower_trimmed = lower.trim_end_matches('/');
    let lower_segs: Vec<&str> = lower_trimmed.strip_prefix('/')?.split('/').collect();
    if lower_segs.len() != prefix_segments.len() + 1
        || lower_segs[..prefix_segments.len()] != *prefix_segments
        || lower_segs[prefix_segments.len()].is_empty()
    {
        return None;
    }
    let raw_trimmed = raw.trim_end_matches('/');
    if let Some(raw_rest) = raw_trimmed.strip_prefix('/') {
        let raw_segs: Vec<&str> = raw_rest.split('/').collect();
        if raw_segs.len() == lower_segs.len()
            && raw_segs[..prefix_segments.len()]
                .iter()
                .zip(prefix_segments.iter())
                .all(|(r, p)| r.eq_ignore_ascii_case(p))
            && !raw_segs[prefix_segments.len()].is_empty()
        {
            return Some(raw_segs[prefix_segments.len()]);
        }
    }
    Some(lower_segs[prefix_segments.len()])
}

fn json_no_store(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

fn require_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.trim())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::unauthorized(Some("AUTH_REQUIRED"), "시나리오를 저장하거나 실행하려면 로그인해 주세요."))
}

pub(super) fn bad_op(msg: &str) -> ApiError {
    ApiError::new(
        400,
        json!({ "statusCode": 400, "error": "Bad Request", "code": "INVALID_SCENARIO_OPERATION", "message": msg }),
    )
}

fn handle_list_projects(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
) -> Result<HttpResponse, ApiError> {
    let val = run_ledger(state, ledger, true, |data| {
        let mut items: Vec<&StoredScenarioProject> = data
            .projects
            .get(user_id)
            .map(|m| m.values().collect())
            .unwrap_or_default();
        items.sort_by(|a, b| b.updated_at_ms.cmp(&a.updated_at_ms).then_with(|| a.graph.project_id.cmp(&b.graph.project_id)));
        let list: Vec<Value> = items
            .into_iter()
            .take(MAX_PROJECTS_PER_USER)
            .map(|p| json!({
                "projectId": p.graph.project_id,
                "title": p.graph.title,
                "revision": p.revision,
                "updatedAtIso": format_iso8601_utc(p.updated_at_ms),
            }))
            .collect();
        Ok(json!({ "projects": list }))
    })?;
    Ok(json_no_store(200, &val))
}

fn handle_get_project(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    project_id: &str,
) -> Result<HttpResponse, ApiError> {
    if !is_scenario_id(project_id) {
        return Err(invalid_input("프로젝트 ID 형식을 확인해 주세요."));
    }
    let proj = load_project_clone(state, ledger, user_id, project_id)?;
    Ok(json_no_store(200, &project_to_json(&proj)))
}

fn handle_save_project(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    project_id: &str,
    body: &[u8],
) -> Result<HttpResponse, ApiError> {
    if !is_scenario_id(project_id) {
        return Err(invalid_input("프로젝트 ID 형식을 확인해 주세요."));
    }
    let (graph, expected_rev) = parse_save_project_req(body)?;
    if graph.project_id != project_id {
        return Err(ApiError::new(
            400,
            json!({ "statusCode": 400, "error": "Bad Request", "code": "SCENARIO_PROJECT_ID_MISMATCH", "message": "원고와 저장 대상 ID가 달라요." }),
        ));
    }
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let saved = save_project_in_ledger(data, user_id, graph, expected_rev, now_ms)?;
        Ok(project_to_json(&saved))
    })?;
    Ok(json_no_store(200, &val))
}

fn handle_parse(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    body: &[u8],
) -> Result<HttpResponse, ApiError> {
    let input = parse_scenario_parse_req(body)?;
    let graph = parse_scenario_to_node_graph(&input)
        .map_err(|_| bad_op("씬·컷·샷 선택과 원고 크기, 문체 프로필을 확인해 주세요. 기존 저장본은 변경하지 않았어요."))?;
    let yield_metrics = compute_yield_metrics(&graph);
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let saved = save_project_in_ledger(data, user_id, graph, 0, now_ms)?;
        let mut obj = project_to_json(&saved).as_object().cloned().unwrap_or_default();
        obj.insert("yieldMetrics".into(), yield_metrics);
        Ok(Value::Object(obj))
    })?;
    Ok(json_no_store(200, &val))
}

fn handle_chat_edit(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    body: &[u8],
) -> Result<HttpResponse, ApiError> {
    let input = parse_chat_edit_req(body)?;
    let stored = load_project_clone(state, ledger, user_id, &input.project_id)?;
    let edited = apply_scoped_scene_chat_edit(
        &stored.graph,
        &input.chat_instruction,
        input.explicit_scene_number,
        input.tone_profile.as_ref(),
    )
    .map_err(|_| bad_op("씬·컷·샷 선택과 원고 크기, 문체 프로필을 확인해 주세요. 기존 저장본은 변경하지 않았어요."))?;
    validate_graph_referential_integrity(&edited.graph)?;
    let yield_metrics = compute_yield_metrics(&edited.graph);
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let saved = save_project_in_ledger(data, user_id, edited.graph, input.expected_revision, now_ms)?;
        Ok(json!({
            "graph": saved.graph,
            "mutatedSceneNumber": edited.mutated_scene_number,
            "untouchedSceneNumbers": edited.untouched_scene_numbers,
            "preservedDialogue": edited.preserved_dialogue,
            "revision": saved.revision,
            "updatedAtIso": format_iso8601_utc(saved.updated_at_ms),
            "yieldMetrics": yield_metrics,
        }))
    })?;
    Ok(json_no_store(200, &val))
}

fn handle_writer_batch(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    body: &[u8],
) -> Result<HttpResponse, ApiError> {
    let input = parse_writer_batch_req(body)?;
    let stored = load_project_clone(state, ledger, user_id, &input.project_id)?;
    let next_graph = batch_generate_writer_beats(&stored.graph, &input.tone_profile);
    validate_graph_referential_integrity(&next_graph)?;
    let now_ms = unix_timestamp_ms();
    let applied_tone = input.tone_profile;
    let val = run_ledger(state, ledger, false, |data| {
        let saved = save_project_in_ledger(data, user_id, next_graph, input.expected_revision, now_ms)?;
        let mut obj = project_to_json(&saved).as_object().cloned().unwrap_or_default();
        obj.insert("appliedToneProfile".into(), serde_json::to_value(&applied_tone).unwrap_or(Value::Null));
        Ok(Value::Object(obj))
    })?;
    Ok(json_no_store(200, &val))
}

fn handle_conti_batch(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    body: &[u8],
) -> Result<HttpResponse, ApiError> {
    let input = parse_conti_batch_req(body)?;
    let stored = load_project_clone(state, ledger, user_id, &input.project_id)?;
    let next_graph = batch_generate_conti_cuts(
        &stored.graph,
        input.camera_rule.as_deref(),
        input.directing_rule_ko.as_deref(),
        input.comfy_workflow_target.as_deref(),
    );
    validate_graph_referential_integrity(&next_graph)?;
    let all_comfy = next_graph.scenes.iter().all(|s| s.cuts.iter().all(|c| c.comfy_workflow_target == "comfyui-sdxl-controlnet"));
    let comfy_json = if all_comfy {
        let opts = ComfyTemplateOptions {
            template_id: None, control_net_name: None, guide_image_name: None,
            face_reference_image_name: None, wan_unet_name: None,
        };
        Some(export_comfyui_conti_workflow_json(&next_graph, None, &opts)
            .map_err(|_| bad_op("ComfyUI 워크플로를 생성할 수 없어요."))?)
    } else {
        None
    };
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let saved = save_project_in_ledger(data, user_id, next_graph, input.expected_revision, now_ms)?;
        let mut obj = project_to_json(&saved).as_object().cloned().unwrap_or_default();
        obj.insert("comfyWorkflowJson".into(), match comfy_json { Some(s) => Value::String(s), None => Value::Null });
        Ok(Value::Object(obj))
    })?;
    Ok(json_no_store(200, &val))
}

fn handle_retake(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    body: &[u8],
) -> Result<HttpResponse, ApiError> {
    let input = parse_retake_req(body)?;
    let stored = load_project_clone(state, ledger, user_id, &input.project_id)?;
    let next_graph = match input.action {
        RetakeAction::Append(ref note) => append_shot_retake(&stored.graph, &input.shot_id, note.as_deref()),
        RetakeAction::Select(idx) => select_shot_retake(&stored.graph, &input.shot_id, idx),
    }
    .map_err(|_| bad_op("씬·컷·샷 선택과 원고 크기, 문체 프로필을 확인해 주세요. 기존 저장본은 변경하지 않았어요."))?;
    validate_graph_referential_integrity(&next_graph)?;
    let yield_metrics = compute_yield_metrics(&next_graph);
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |data| {
        let saved = save_project_in_ledger(data, user_id, next_graph, input.expected_revision, now_ms)?;
        let mut obj = project_to_json(&saved).as_object().cloned().unwrap_or_default();
        obj.insert("yieldMetrics".into(), yield_metrics);
        Ok(Value::Object(obj))
    })?;
    Ok(json_no_store(200, &val))
}

fn handle_upload_comfy(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    body: &[u8],
) -> Result<HttpResponse, ApiError> {
    let input = parse_upload_comfy_req(body)?;
    let stored = load_project_clone(state, ledger, user_id, &input.project_id)?;
    if stored.revision != input.expected_revision {
        return Err(ApiError::conflict(
            "SCENARIO_REVISION_CONFLICT",
            "다른 창에서 원고를 변경했어요. 저장본을 확인한 뒤 이미지를 올려 주세요.",
            None,
        ));
    }
    let res = upload_comfy_input_image(state, &input.file_name, &input.image_base64)?;
    Ok(json_no_store(200, &res))
}

fn handle_get_dispatch(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    request_id: &str,
) -> Result<HttpResponse, ApiError> {
    if !is_scenario_id(request_id) {
        return Err(invalid_input("실행 영수증 ID 형식을 확인해 주세요."));
    }
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, true, |data| {
        let found = data
            .dispatches
            .get(request_id)
            .filter(|d| d.user_id == user_id)
            .ok_or_else(|| not_found_code("SCENARIO_DISPATCH_NOT_FOUND", "이 계정의 실행 영수증을 찾을 수 없어요."))?;
        Ok(found.to_response_json(now_ms, true, true))
    })?;
    Ok(json_no_store(200, &val))
}

fn handle_dispatch_comfy(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    req: &HttpRequest,
) -> Result<HttpResponse, ApiError> {
    let input = parse_dispatch_comfy_req(&req.body)?;
    let raw_key = req.single_header("idempotency-key").unwrap_or("");
    if !is_idempotency_key(raw_key) {
        return Err(invalid_input("유효한 Idempotency-Key가 필요해요."));
    }
    let stored = load_project_clone(state, ledger, user_id, &input.project_id)?;
    let built_wf = if stored.revision == input.expected_revision {
        let opts = ComfyTemplateOptions {
            template_id: input.template_id.as_deref(),
            control_net_name: input.control_net_name.as_deref(),
            guide_image_name: input.guide_image_name.as_deref(),
            face_reference_image_name: input.face_reference_image_name.as_deref(),
            wan_unet_name: input.wan_unet_name.as_deref(),
        };
        Some(
            build_comfy_template_workflow(&stored.graph, Some(&input.cut_id), &opts)
                .map_err(|_| bad_op("씬·컷·샷 선택과 원고 크기, 문체 프로필을 확인해 주세요. 기존 저장본은 변경하지 않았어요."))?
                .workflow,
        )
    } else {
        None
    };

    let raw_url = std::env::var("STUDIO_COMFYUI_API_URL").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let Some(raw_url) = raw_url else {
        return Err(ApiError::new(
            503,
            json!({ "statusCode": 503, "error": "Service Unavailable", "code": "SCENARIO_RUNTIME_UNCONFIGURED", "message": "서버 ComfyUI 주소가 설정되지 않았어요." }),
        ));
    };
    let allow_local = std::env::var("STUDIO_ALLOW_LOCAL_INFERENCE").ok().is_some_and(|v| v.trim().eq_ignore_ascii_case("true"));
    let (base_url, is_loopback) =
        validate_scenario_runtime_base_url(&raw_url, state.config.is_production(), allow_local)?;

    let key_hash = sha256_hex(raw_key.as_bytes());
    let request_hash = sha256_hex(
        serde_json::to_string(&json!([
            input.project_id, input.expected_revision, input.cut_id, input.template_id,
            input.control_net_name, input.guide_image_name, input.face_reference_image_name, input.wan_unet_name,
        ]))
        .unwrap_or_default()
        .as_bytes(),
    );
    let dispatch_id = format!("sn_{}", sha256_hex(format!("{user_id}:{key_hash}").as_bytes()));
    let now_ms = unix_timestamp_ms();

    let claim_params = ClaimDispatchParams {
        user_id,
        project_id: &input.project_id,
        expected_revision: input.expected_revision,
        dispatch_id: &dispatch_id,
        key_hash: &key_hash,
        request_hash: &request_hash,
        now_ms,
    };
    let claim_val = run_ledger(state, ledger, false, |data| {
        claim_dispatch_in_ledger(data, &claim_params)
    })?;

    if claim_val["replayed"].as_bool() == Some(true) {
        return Ok(json_no_store(200, &claim_val["receipt"]));
    }

    let submitted = built_wf.and_then(|wf| submit_comfy_workflow(state, &base_url, is_loopback, wf, &dispatch_id));
    let done_ms = unix_timestamp_ms();
    let final_res = run_ledger(state, ledger, false, |data| {
        complete_dispatch_in_ledger(data, &dispatch_id, submitted.as_ref(), done_ms)
    });
    match final_res {
        Ok(val) => Ok(json_no_store(200, &val)),
        Err(_) => Ok(json_no_store(200, &json!({
            "requestId": dispatch_id,
            "state": if submitted.is_some() { "accepted" } else { "unknown" },
            "promptId": submitted.as_ref().map(|(p, _)| p.clone()),
            "origin": submitted.as_ref().map(|(_, o)| o.clone()),
            "replayed": false, "receiptStored": false,
        }))),
    }
}
