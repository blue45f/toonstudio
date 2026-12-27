#![forbid(unsafe_code)]
//! `StudioProjectPersistenceModule` 16개 엔드포인트 HTTP 핸들러.

use serde_json::{json, Value};
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::creation_docs::sanitize_stage_pipeline_save;
use super::documents::{validate_save_envelope, validate_trimmed_id, DocumentKind};
use super::ledger::StudioProjectPersistenceLedger;
use super::RouteAction;
use crate::crypto::{parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

pub(super) fn require_actor(ctx: &RequestContext) -> Result<String, ApiError> {
    let raw = ctx
        .auth_user
        .as_ref()
        .map(|s| s.user_id.trim())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            ApiError::unauthorized(None, "로그인하면 프로젝트 문서를 동기화할 수 있어요.")
        })?;
    Ok(raw.to_string())
}

pub(super) fn parse_project_id(raw: &str) -> Result<String, ApiError> {
    validate_trimmed_id(raw, 160).ok_or_else(|| {
        ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "invalid_project_id",
                "message": "프로젝트 식별자를 확인해 주세요.",
            }),
        )
    })
}

pub(super) fn parse_user_id(raw: &str, label: &str) -> Result<String, ApiError> {
    validate_trimmed_id(raw, 160).ok_or_else(|| {
        ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "invalid_user_id",
                "message": format!("{label} 식별자를 확인해 주세요."),
            }),
        )
    })
}

pub(super) fn resolve_owner_id(req: &HttpRequest, actor_id: &str) -> Result<String, ApiError> {
    match req.query_first("ownerId") {
        Some(raw) if !raw.is_empty() => parse_user_id(raw, "소유자"),
        _ => Ok(actor_id.to_string()),
    }
}

pub(super) fn forbidden_doc(message: &str) -> ApiError {
    ApiError::new(
        403,
        json!({
            "statusCode": 403,
            "error": "Forbidden",
            "code": "project_document_forbidden",
            "message": message,
        }),
    )
}

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectPersistenceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    action: RouteAction<'_>,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_actor(ctx)?;
    let now_ms = unix_timestamp_ms();
    match action {
        RouteAction::SharedProjects => {
            let val = run_ledger(state, ledger, true, |data| {
                let items = data.list_shared_projects(&actor_id);
                Ok(serde_json::to_value(items).unwrap_or_else(|_| json!([])))
            })?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::GetAccess { project_id } => {
            let project_id = parse_project_id(project_id)?;
            let owner_id = resolve_owner_id(req, &actor_id)?;
            let val = run_ledger(state, ledger, true, |data| {
                let access = data.access_for(&actor_id, &owner_id, &project_id, now_ms);
                Ok(json!({
                    "ownerId": owner_id,
                    "projectId": project_id,
                    "actorId": actor_id,
                    "role": access.role,
                    "permissions": access.permissions,
                }))
            })?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::GetDocument { project_id, kind } => {
            let project_id = parse_project_id(project_id)?;
            let owner_id = resolve_owner_id(req, &actor_id)?;
            let val = run_ledger(state, ledger, true, |data| {
                let access = data.access_for(&actor_id, &owner_id, &project_id, now_ms);
                if !access.permissions.read {
                    return Err(forbidden_doc("이 프로젝트 문서를 읽을 권한이 없어요."));
                }
                Ok(data.snapshot_view(kind, &owner_id, &project_id, access))
            })?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::SaveDocument { project_id, kind } => {
            let project_id = parse_project_id(project_id)?;
            let env = validate_save_envelope(kind, &req.body)?;
            if kind == DocumentKind::StoryStagePipeline
                && env.document.get("workId").and_then(Value::as_str) != Some(project_id.as_str())
            {
                return Err(ApiError::new(
                    400,
                    json!({
                        "statusCode": 400,
                        "error": "Bad Request",
                        "code": "pipeline_work_mismatch",
                        "message": "단계 파이프라인의 작품 식별자가 프로젝트와 달라요.",
                    }),
                ));
            }
            let owner_id = env.expected_owner_id;
            let base_rev = env.base_revision;
            let incoming_doc = env.document;
            let val = run_ledger(state, ledger, false, |data| {
                let access = data.access_for(&actor_id, &owner_id, &project_id, now_ms);
                let allowed = if kind == DocumentKind::StoryStagePipeline {
                    access.permissions.write_documents || access.permissions.decide_review
                } else {
                    access.permissions.write_documents
                };
                if !allowed {
                    return Err(forbidden_doc("이 프로젝트 문서를 저장할 권한이 없어요."));
                }
                if data.current_revision(kind, &owner_id, &project_id) != base_rev {
                    let latest = data.snapshot_view(kind, &owner_id, &project_id, access);
                    return Err(ApiError::conflict(
                        "project_document_revision_conflict",
                        &format!(
                            "다른 화면에서 {} 문서가 변경됐어요. 보관할 버전을 선택해 주세요.",
                            kind.label_ko()
                        ),
                        Some(json!({ "latest": latest })),
                    ));
                }
                let final_doc = if kind == DocumentKind::StoryStagePipeline {
                    let current = data.current_document(kind, &owner_id, &project_id);
                    sanitize_stage_pipeline_save(
                        &current,
                        &incoming_doc,
                        &actor_id,
                        access.permissions.write_documents,
                        access.permissions.decide_review,
                        now_ms,
                    )?
                } else {
                    incoming_doc
                };
                if data
                    .save_doc_cas(kind, &owner_id, &project_id, base_rev, final_doc, now_ms)
                    .is_some()
                {
                    return Ok(data.snapshot_view(kind, &owner_id, &project_id, access));
                }
                let latest = data.snapshot_view(kind, &owner_id, &project_id, access);
                Err(ApiError::conflict(
                    "project_document_revision_conflict",
                    &format!(
                        "다른 화면에서 {} 문서가 변경됐어요. 보관할 버전을 선택해 주세요.",
                        kind.label_ko()
                    ),
                    Some(json!({ "latest": latest })),
                ))
            })?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::ListMembers { project_id } => {
            let project_id = parse_project_id(project_id)?;
            let owner_id = resolve_owner_id(req, &actor_id)?;
            let val = run_ledger(state, ledger, true, |data| {
                let access = data.access_for(&actor_id, &owner_id, &project_id, now_ms);
                if !access.permissions.read {
                    return Err(forbidden_doc("이 프로젝트 멤버를 볼 권한이 없어요."));
                }
                let list = data.list_members(&owner_id, &project_id);
                Ok(serde_json::to_value(list).unwrap_or_else(|_| json!([])))
            })?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::SaveMember {
            project_id,
            member_id,
        } => {
            let project_id = parse_project_id(project_id)?;
            let member_id = parse_user_id(member_id, "멤버")?;
            let (role, expires_at) = parse_save_member_body(&req.body)?;
            if member_id == actor_id {
                return Err(ApiError::new(
                    400,
                    json!({
                        "statusCode": 400,
                        "error": "Bad Request",
                        "code": "project_member_owner",
                        "message": "소유자는 멤버로 다시 초대할 수 없어요.",
                    }),
                ));
            }
            if let Some(exp_str) = expires_at.as_deref() {
                let Some(exp_ms) = parse_iso8601_ms(exp_str) else {
                    return Err(invalid_member_err());
                };
                if exp_ms <= now_ms as i64 {
                    return Err(ApiError::new(
                        400,
                        json!({
                            "statusCode": 400,
                            "error": "Bad Request",
                            "code": "project_member_expiry",
                            "message": "게스트 만료 시각은 앞으로 정해 주세요.",
                        }),
                    ));
                }
            }
            let val = run_ledger(state, ledger, false, |data| {
                let saved = data.save_member(super::ledger::SaveMemberInput {
                    owner_id: &actor_id,
                    project_id: &project_id,
                    member_id: &member_id,
                    invited_by: &actor_id,
                    role: &role,
                    expires_at,
                    now_ms,
                });
                Ok(serde_json::to_value(saved).unwrap_or(Value::Null))
            })?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::RevokeMember {
            project_id,
            member_id,
        } => {
            let project_id = parse_project_id(project_id)?;
            let member_id = parse_user_id(member_id, "멤버")?;
            let val = run_ledger(state, ledger, false, |data| {
                let revoked = data
                    .revoke_member(&actor_id, &project_id, &member_id, now_ms)
                    .ok_or_else(|| {
                        ApiError::new(
                            404,
                            json!({
                                "statusCode": 404,
                                "error": "Not Found",
                                "code": "project_member_not_found",
                                "message": "철회할 멤버를 찾지 못했어요.",
                            }),
                        )
                    })?;
                Ok(serde_json::to_value(revoked).unwrap_or(Value::Null))
            })?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::RespondMemberInvite { project_id } => {
            let project_id = parse_project_id(project_id)?;
            let (owner_id, accept) = parse_respond_invite_body(&req.body)?;
            let owner_id = parse_user_id(&owner_id, "소유자")?;
            let val = run_ledger(state, ledger, false, |data| {
                let updated = data
                    .respond_member_invite(&owner_id, &project_id, &actor_id, accept, now_ms)
                    .ok_or_else(|| {
                        ApiError::new(
                            404,
                            json!({
                                "statusCode": 404,
                                "error": "Not Found",
                                "code": "project_member_invite_not_found",
                                "message": "응답할 초대를 찾지 못했어요.",
                            }),
                        )
                    })?;
                Ok(serde_json::to_value(updated).unwrap_or(Value::Null))
            })?;
            Ok(private_no_store_json(201, &val))
        }
    }
}

fn invalid_member_err() -> ApiError {
    ApiError::new(
        400,
        json!({
            "statusCode": 400,
            "error": "Bad Request",
            "code": "invalid_project_member",
            "message": "멤버 역할과 만료 시각을 확인해 주세요.",
        }),
    )
}

pub(super) fn parse_save_member_body(body: &[u8]) -> Result<(String, Option<String>), ApiError> {
    let parsed: Value = serde_json::from_slice(body).map_err(|_| invalid_member_err())?;
    let obj = parsed.as_object().ok_or_else(invalid_member_err)?;
    if obj
        .keys()
        .any(|k| !matches!(k.as_str(), "role" | "expiresAt"))
    {
        return Err(invalid_member_err());
    }
    let role = obj
        .get("role")
        .and_then(Value::as_str)
        .filter(|r| matches!(*r, "editor" | "reviewer" | "guest"))
        .ok_or_else(invalid_member_err)?;
    let expires_at = match obj.get("expiresAt") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => {
            parse_iso8601_ms(s).ok_or_else(invalid_member_err)?;
            Some(s.clone())
        }
        _ => return Err(invalid_member_err()),
    };
    Ok((role.to_string(), expires_at))
}

pub(super) fn parse_respond_invite_body(body: &[u8]) -> Result<(String, bool), ApiError> {
    let err = || {
        ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "invalid_project_member_response",
                "message": "초대 응답을 확인해 주세요.",
            }),
        )
    };
    let parsed: Value = serde_json::from_slice(body).map_err(|_| err())?;
    let obj = parsed.as_object().ok_or_else(err)?;
    if obj
        .keys()
        .any(|k| !matches!(k.as_str(), "ownerId" | "accept"))
    {
        return Err(err());
    }
    let owner_id = obj
        .get("ownerId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 160)
        .ok_or_else(err)?;
    let accept = obj.get("accept").and_then(Value::as_bool).ok_or_else(err)?;
    Ok((owner_id.to_string(), accept))
}
