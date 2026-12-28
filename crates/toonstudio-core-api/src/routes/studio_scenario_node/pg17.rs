#![forbid(unsafe_code)]
//! 시나리오 노드 파이프라인 PG17 직접 읽기/쓰기 어댑터 (`0156`).
//!
//! - `save_project`의 `revision`/`graph_hash` 멱등 재전송과 `claim_dispatch`의 60초 만료 `submitting -> unknown`
//!   판정은 `crate::pg_rw::studio_ai::scenario_projects`가 원자적으로 수행한다.
//! - 모든 외부 ComfyUI HTTP 호출(`upload_comfy_input_image`, `submit_comfy_workflow`)은 DB 트랜잭션 밖에서 실행한다.

use serde_json::{json, Value};

use super::super::CoreState;
use super::comfy_runtime::{
    probe_all_configured_runtimes, submit_comfy_workflow, upload_comfy_input_image,
    validate_scenario_runtime_base_url,
};
use super::comfy_templates::{
    build_comfy_template_workflow, export_comfyui_conti_workflow_json, ComfyTemplateOptions,
};
use super::edit_engine::{
    append_shot_retake, apply_scoped_scene_chat_edit, batch_generate_conti_cuts,
    batch_generate_writer_beats, compute_yield_metrics, select_shot_retake,
};
use super::graph_validation::validate_graph_referential_integrity;
use super::ledger::{not_found_code, MAX_PROJECTS_PER_USER};
use super::parser_engine::{analyze_synopsis_into_blueprint, parse_scenario_to_node_graph};
use super::request_validation::{
    parse_chat_edit_req, parse_conti_batch_req, parse_dispatch_comfy_req, parse_retake_req,
    parse_save_project_req, parse_scenario_parse_req, parse_synopsis_req, parse_upload_comfy_req,
    parse_writer_batch_req, RetakeAction,
};
use super::types::{
    invalid_input, is_idempotency_key, is_scenario_id, ScenarioNodeGraphDocument,
    SCENARIO_GRAPH_MAX_BYTES,
};
use super::{bad_op, extract_tail_segment};
use crate::crypto::sha256_hex;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_ai::scenario_projects::{
    claim_dispatch, complete_dispatch, get_dispatch, get_project, list_projects, save_project,
    ClaimScenarioDispatchInput, CompleteScenarioDispatchInput, SaveScenarioProjectInput,
    ScenarioProjectRecord,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

pub(super) const SCENARIO_NODE_DOMAIN: &str = "studio-scenario-node";
const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";

fn with_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), PRIVATE_NO_STORE.into()));
    err
}

fn private_no_store_json(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", PRIVATE_NO_STORE);
    res
}

fn require_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| with_no_store_err(database_unavailable_503(SCENARIO_NODE_DOMAIN)))
}

fn map_err(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => not_found_code("SCENARIO_DISPATCH_NOT_FOUND", &m),
        PgRwError::BadRequest(m) => invalid_input(&m),
        PgRwError::Conflict {
            code: Some(ref c),
            message,
            ..
        } => match c.as_str() {
            "project-missing" => not_found_code("SCENARIO_PROJECT_NOT_FOUND", &message),
            "revision-conflict" => ApiError::conflict("SCENARIO_REVISION_CONFLICT", &message, None),
            "project-limit" => ApiError::conflict("SCENARIO_PROJECT_LIMIT", &message, None),
            "key-reused" => ApiError::conflict("SCENARIO_KEY_REUSED", &message, None),
            "dispatch-busy" => ApiError::conflict("SCENARIO_DISPATCH_BUSY", &message, None),
            "dispatch-limit" => ApiError::conflict("SCENARIO_DISPATCH_LIMIT", &message, None),
            other => ApiError::conflict(other, &message, None),
        },
        PgRwError::Conflict {
            code: None,
            message,
            details,
        } => {
            let mut body = json!({
                "statusCode": 409,
                "error": "Conflict",
                "message": message,
            });
            if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                map.extend(extra);
            }
            ApiError::new(409, body)
        }
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": m,
            }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503(SCENARIO_NODE_DOMAIN)
        }
    };
    with_no_store_err(mapped)
}

fn pg_project_to_json(p: &ScenarioProjectRecord) -> Value {
    json!({
        "graph": p.graph,
        "revision": p.revision,
        "updatedAtIso": p.updated_at_iso,
    })
}

fn serialize_checked_graph(graph: &ScenarioNodeGraphDocument) -> Result<Value, ApiError> {
    let bytes = serde_json::to_vec(graph)
        .map_err(|_| with_no_store_err(invalid_input("시나리오 그래프 직렬화에 실패했어요.")))?;
    if bytes.len() > SCENARIO_GRAPH_MAX_BYTES {
        return Err(with_no_store_err(invalid_input(
            "시나리오 그래프는 UTF-8 512KiB 이하로 저장해 주세요.",
        )));
    }
    serde_json::to_value(graph)
        .map_err(|_| with_no_store_err(invalid_input("시나리오 그래프 직렬화에 실패했어요.")))
}

fn load_project_doc(
    pool: &PgRwPool,
    user_id: &str,
    project_id: &str,
) -> Result<(ScenarioProjectRecord, ScenarioNodeGraphDocument), ApiError> {
    let rec = get_project(pool, user_id, project_id)
        .map_err(map_err)?
        .ok_or_else(|| {
            with_no_store_err(not_found_code(
                "SCENARIO_PROJECT_NOT_FOUND",
                "이 계정의 저장된 시나리오를 찾을 수 없어요.",
            ))
        })?;
    let doc: ScenarioNodeGraphDocument = serde_json::from_value(rec.graph.clone())
        .map_err(|_| with_no_store_err(invalid_input("저장된 시나리오 그래프를 복원하지 못했어요.")))?;
    Ok((rec, doc))
}

fn save_doc(
    pool: &PgRwPool,
    user_id: &str,
    graph: &ScenarioNodeGraphDocument,
    expected_revision: u64,
) -> Result<ScenarioProjectRecord, ApiError> {
    let expected_i64 = i64::try_from(expected_revision)
        .map_err(|_| with_no_store_err(invalid_input("expectedRevision 범위를 초과했어요.")))?;
    let graph_val = serialize_checked_graph(graph)?;
    save_project(
        pool,
        SaveScenarioProjectInput {
            user_id: user_id.to_string(),
            project_id: graph.project_id.clone(),
            graph: graph_val,
            expected_revision: expected_i64,
        },
    )
    .map_err(map_err)
}

pub(super) fn handle(
    state: &CoreState,
    user_id: &str,
    req: &HttpRequest,
    _ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let lower = req.normalized_lower_path.trim_end_matches('/');
    if lower == "/api/studio-ai/scenario-node/runtime-status" && req.method == HttpMethod::Get {
        return Ok(Some(private_no_store_json(200, &probe_all_configured_runtimes(state))));
    }
    if lower == "/api/studio-ai/scenario-node/synopsis-assist" && req.method == HttpMethod::Post {
        let (text, genre) = parse_synopsis_req(&req.body).map_err(with_no_store_err)?;
        return Ok(Some(private_no_store_json(
            200,
            &analyze_synopsis_into_blueprint(&text, genre.as_deref()),
        )));
    }
    let pool = require_pool(state)?;
    if lower == "/api/studio-ai/scenario-node/projects" && req.method == HttpMethod::Get {
        let items = list_projects(pool, user_id, MAX_PROJECTS_PER_USER as i64).map_err(map_err)?;
        return Ok(Some(private_no_store_json(200, &json!({ "projects": items }))));
    }
    if let Some(pid) = extract_tail_segment(
        &req.normalized_lower_path,
        &req.path,
        &["api", "studio-ai", "scenario-node", "projects"],
    ) {
        return match req.method {
            HttpMethod::Get => {
                if !is_scenario_id(pid) {
                    return Err(with_no_store_err(invalid_input("프로젝트 ID 형식을 확인해 주세요.")));
                }
                let rec = get_project(pool, user_id, pid)
                    .map_err(map_err)?
                    .ok_or_else(|| {
                        with_no_store_err(not_found_code(
                            "SCENARIO_PROJECT_NOT_FOUND",
                            "이 계정의 저장된 시나리오를 찾을 수 없어요.",
                        ))
                    })?;
                Ok(Some(private_no_store_json(200, &pg_project_to_json(&rec))))
            }
            HttpMethod::Put => {
                if !is_scenario_id(pid) {
                    return Err(with_no_store_err(invalid_input("프로젝트 ID 형식을 확인해 주세요.")));
                }
                let (graph, expected_rev) =
                    parse_save_project_req(&req.body).map_err(with_no_store_err)?;
                if graph.project_id != pid {
                    return Err(with_no_store_err(ApiError::new(
                        400,
                        json!({
                            "statusCode": 400,
                            "error": "Bad Request",
                            "code": "SCENARIO_PROJECT_ID_MISMATCH",
                            "message": "원고와 저장 대상 ID가 달라요.",
                        }),
                    )));
                }
                let saved = save_doc(pool, user_id, &graph, expected_rev)?;
                Ok(Some(private_no_store_json(200, &pg_project_to_json(&saved))))
            }
            _ => Ok(None),
        };
    }
    if req.method == HttpMethod::Get {
        if let Some(did) = extract_tail_segment(
            &req.normalized_lower_path,
            &req.path,
            &["api", "studio-ai", "scenario-node", "dispatches"],
        ) {
            if !is_scenario_id(did) {
                return Err(with_no_store_err(invalid_input("실행 영수증 ID 형식을 확인해 주세요.")));
            }
            let rec = get_dispatch(pool, user_id, did)
                .map_err(map_err)?
                .ok_or_else(|| {
                    with_no_store_err(not_found_code(
                        "SCENARIO_DISPATCH_NOT_FOUND",
                        "이 계정의 실행 영수증을 찾을 수 없어요.",
                    ))
                })?;
            return Ok(Some(private_no_store_json(200, &json!(rec))));
        }
    }

    match (req.method.clone(), lower) {
        (HttpMethod::Post, "/api/studio-ai/scenario-node/parse") => {
            let input = parse_scenario_parse_req(&req.body).map_err(with_no_store_err)?;
            let graph = parse_scenario_to_node_graph(&input).map_err(|_| {
                with_no_store_err(bad_op(
                    "씬·컷·샷 선택과 원고 크기, 문체 프로필을 확인해 주세요. 기존 저장본은 변경하지 않았어요.",
                ))
            })?;
            let yield_metrics = compute_yield_metrics(&graph);
            let saved = save_doc(pool, user_id, &graph, 0)?;
            let mut obj = pg_project_to_json(&saved).as_object().cloned().unwrap_or_default();
            obj.insert("yieldMetrics".into(), yield_metrics);
            Ok(Some(private_no_store_json(200, &Value::Object(obj))))
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/chat-edit") => {
            let input = parse_chat_edit_req(&req.body).map_err(with_no_store_err)?;
            let (_, doc) = load_project_doc(pool, user_id, &input.project_id)?;
            let edited = apply_scoped_scene_chat_edit(
                &doc,
                &input.chat_instruction,
                input.explicit_scene_number,
                input.tone_profile.as_ref(),
            )
            .map_err(|_| {
                with_no_store_err(bad_op(
                    "씬·컷·샷 선택과 원고 크기, 문체 프로필을 확인해 주세요. 기존 저장본은 변경하지 않았어요.",
                ))
            })?;
            validate_graph_referential_integrity(&edited.graph).map_err(with_no_store_err)?;
            let yield_metrics = compute_yield_metrics(&edited.graph);
            let saved = save_doc(pool, user_id, &edited.graph, input.expected_revision)?;
            Ok(Some(private_no_store_json(
                200,
                &json!({
                    "graph": saved.graph,
                    "mutatedSceneNumber": edited.mutated_scene_number,
                    "untouchedSceneNumbers": edited.untouched_scene_numbers,
                    "preservedDialogue": edited.preserved_dialogue,
                    "revision": saved.revision,
                    "updatedAtIso": saved.updated_at_iso,
                    "yieldMetrics": yield_metrics,
                }),
            )))
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/writer-batch") => {
            let input = parse_writer_batch_req(&req.body).map_err(with_no_store_err)?;
            let (_, doc) = load_project_doc(pool, user_id, &input.project_id)?;
            let next_graph = batch_generate_writer_beats(&doc, &input.tone_profile);
            validate_graph_referential_integrity(&next_graph).map_err(with_no_store_err)?;
            let saved = save_doc(pool, user_id, &next_graph, input.expected_revision)?;
            let mut obj = pg_project_to_json(&saved).as_object().cloned().unwrap_or_default();
            obj.insert(
                "appliedToneProfile".into(),
                serde_json::to_value(&input.tone_profile).unwrap_or(Value::Null),
            );
            Ok(Some(private_no_store_json(200, &Value::Object(obj))))
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/conti-batch") => {
            let input = parse_conti_batch_req(&req.body).map_err(with_no_store_err)?;
            let (_, doc) = load_project_doc(pool, user_id, &input.project_id)?;
            let next_graph = batch_generate_conti_cuts(
                &doc,
                input.camera_rule.as_deref(),
                input.directing_rule_ko.as_deref(),
                input.comfy_workflow_target.as_deref(),
            );
            validate_graph_referential_integrity(&next_graph).map_err(with_no_store_err)?;
            let all_comfy = next_graph
                .scenes
                .iter()
                .all(|s| s.cuts.iter().all(|c| c.comfy_workflow_target == "comfyui-sdxl-controlnet"));
            let comfy_json = if all_comfy {
                let opts = ComfyTemplateOptions {
                    template_id: None,
                    control_net_name: None,
                    guide_image_name: None,
                    face_reference_image_name: None,
                    wan_unet_name: None,
                };
                Some(export_comfyui_conti_workflow_json(&next_graph, None, &opts).map_err(|_| {
                    with_no_store_err(bad_op("ComfyUI 워크플로를 생성할 수 없어요."))
                })?)
            } else {
                None
            };
            let saved = save_doc(pool, user_id, &next_graph, input.expected_revision)?;
            let mut obj = pg_project_to_json(&saved).as_object().cloned().unwrap_or_default();
            obj.insert(
                "comfyWorkflowJson".into(),
                match comfy_json {
                    Some(s) => Value::String(s),
                    None => Value::Null,
                },
            );
            Ok(Some(private_no_store_json(200, &Value::Object(obj))))
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/retake") => {
            let input = parse_retake_req(&req.body).map_err(with_no_store_err)?;
            let (_, doc) = load_project_doc(pool, user_id, &input.project_id)?;
            let next_graph = match input.action {
                RetakeAction::Append(ref note) => {
                    append_shot_retake(&doc, &input.shot_id, note.as_deref())
                }
                RetakeAction::Select(idx) => select_shot_retake(&doc, &input.shot_id, idx),
            }
            .map_err(|_| {
                with_no_store_err(bad_op(
                    "씬·컷·샷 선택과 원고 크기, 문체 프로필을 확인해 주세요. 기존 저장본은 변경하지 않았어요.",
                ))
            })?;
            validate_graph_referential_integrity(&next_graph).map_err(with_no_store_err)?;
            let yield_metrics = compute_yield_metrics(&next_graph);
            let saved = save_doc(pool, user_id, &next_graph, input.expected_revision)?;
            let mut obj = pg_project_to_json(&saved).as_object().cloned().unwrap_or_default();
            obj.insert("yieldMetrics".into(), yield_metrics);
            Ok(Some(private_no_store_json(200, &Value::Object(obj))))
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/upload-comfy-input") => {
            let input = parse_upload_comfy_req(&req.body).map_err(with_no_store_err)?;
            let (rec, _) = load_project_doc(pool, user_id, &input.project_id)?;
            let expected_i64 = i64::try_from(input.expected_revision)
                .map_err(|_| with_no_store_err(invalid_input("expectedRevision 범위를 초과했어요.")))?;
            if rec.revision != expected_i64 {
                return Err(with_no_store_err(ApiError::conflict(
                    "SCENARIO_REVISION_CONFLICT",
                    "다른 창에서 원고를 변경했어요. 저장본을 확인한 뒤 이미지를 올려 주세요.",
                    None,
                )));
            }
            // 외부 ComfyUI 업로드는 DB 트랜잭션 밖에서 실행한다.
            let res = upload_comfy_input_image(state, &input.file_name, &input.image_base64)
                .map_err(with_no_store_err)?;
            Ok(Some(private_no_store_json(200, &res)))
        }
        (HttpMethod::Post, "/api/studio-ai/scenario-node/dispatch-comfy") => {
            handle_dispatch_comfy_pg17(state, pool, user_id, req).map(Some)
        }
        _ => Ok(None),
    }
}

fn handle_dispatch_comfy_pg17(
    state: &CoreState,
    pool: &PgRwPool,
    user_id: &str,
    req: &HttpRequest,
) -> Result<HttpResponse, ApiError> {
    let input = parse_dispatch_comfy_req(&req.body).map_err(with_no_store_err)?;
    let raw_key = req.single_header("idempotency-key").unwrap_or("");
    if !is_idempotency_key(raw_key) {
        return Err(with_no_store_err(invalid_input(
            "유효한 Idempotency-Key가 필요해요.",
        )));
    }
    let expected_i64 = i64::try_from(input.expected_revision)
        .map_err(|_| with_no_store_err(invalid_input("expectedRevision 범위를 초과했어요.")))?;
    let (rec, doc) = load_project_doc(pool, user_id, &input.project_id)?;
    let built_wf = if rec.revision == expected_i64 {
        let opts = ComfyTemplateOptions {
            template_id: input.template_id.as_deref(),
            control_net_name: input.control_net_name.as_deref(),
            guide_image_name: input.guide_image_name.as_deref(),
            face_reference_image_name: input.face_reference_image_name.as_deref(),
            wan_unet_name: input.wan_unet_name.as_deref(),
        };
        Some(
            build_comfy_template_workflow(&doc, Some(&input.cut_id), &opts)
                .map_err(|_| {
                    with_no_store_err(bad_op(
                        "씬·컷·샷 선택과 원고 크기, 문체 프로필을 확인해 주세요. 기존 저장본은 변경하지 않았어요.",
                    ))
                })?
                .workflow,
        )
    } else {
        None
    };

    let raw_url = std::env::var("STUDIO_COMFYUI_API_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            with_no_store_err(ApiError::new(
                503,
                json!({
                    "statusCode": 503,
                    "error": "Service Unavailable",
                    "code": "SCENARIO_RUNTIME_UNCONFIGURED",
                    "message": "서버 ComfyUI 주소가 설정되지 않았어요.",
                }),
            ))
        })?;
    let allow_local = std::env::var("STUDIO_ALLOW_LOCAL_INFERENCE")
        .ok()
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("true"));
    let (base_url, is_loopback) =
        validate_scenario_runtime_base_url(&raw_url, state.config.is_production(), allow_local)
            .map_err(with_no_store_err)?;

    let key_hash = sha256_hex(raw_key.as_bytes());
    let request_hash = sha256_hex(
        serde_json::to_string(&json!([
            input.project_id,
            input.expected_revision,
            input.cut_id,
            input.template_id,
            input.control_net_name,
            input.guide_image_name,
            input.face_reference_image_name,
            input.wan_unet_name,
        ]))
        .unwrap_or_default()
        .as_bytes(),
    );

    // 짧은 tx 1: 멱등 영수증·60s 만료 판정·시간당 한도 검사·`submitting` 커밋.
    let claimed = claim_dispatch(
        pool,
        ClaimScenarioDispatchInput {
            user_id: user_id.to_string(),
            project_id: input.project_id,
            revision: expected_i64,
            key_hash,
            request_hash,
        },
    )
    .map_err(map_err)?;
    if claimed.replayed {
        return Ok(private_no_store_json(200, &json!(claimed)));
    }

    // 외부 ComfyUI 호출은 DB 트랜잭션 밖에서 실행한다.
    let submitted = built_wf
        .and_then(|wf| submit_comfy_workflow(state, &base_url, is_loopback, wf, &claimed.request_id));
    let (prompt_id, origin) = match submitted.as_ref() {
        Some((p, o)) => (Some(p.clone()), Some(o.clone())),
        None => (None, None),
    };

    // 짧은 tx 2: 영수증 확정 (`accepted` 또는 `unknown`).
    match complete_dispatch(
        pool,
        CompleteScenarioDispatchInput {
            user_id: user_id.to_string(),
            dispatch_id: claimed.request_id.clone(),
            prompt_id: prompt_id.clone(),
            origin: origin.clone(),
        },
    ) {
        Ok(done) => Ok(private_no_store_json(200, &json!(done))),
        Err(_) => Ok(private_no_store_json(
            200,
            &json!({
                "requestId": claimed.request_id,
                "state": if submitted.is_some() { "accepted" } else { "unknown" },
                "promptId": prompt_id,
                "origin": origin,
                "replayed": false,
                "receiptStored": false,
            }),
        )),
    }
}
