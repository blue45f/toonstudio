#![forbid(unsafe_code)]
//! `studio-project-persistence` PG 17 직접 R/W 라우트 핸들러 (16개 엔드포인트).
//!
//! - `state.config.is_pg17_domain_enabled("studio-project-persistence")`가 활성일 때만 진입한다.
//! - `state.pg_rw` 미연결 또는 `PgRwError::Unavailable`/`InvalidConfig` 시 인메모리 원장으로
//!   폴백하지 않고 고정 메시지의 `503 DATABASE_UNAVAILABLE`(`private, no-store, max-age=0`)로 fail-closed 한다.
//! - 인증(`401`)·식별자 검증(`400`)·접근 권한 확인(`403`/`503`)을 문서 본문 검증보다 먼저 수행한다.

use serde::Deserialize;
use serde_json::{json, Value};

use super::documents::{validate_save_envelope, validate_trimmed_id, DocumentKind};
use super::handlers::{
    forbidden_doc, parse_project_id, parse_respond_invite_body, parse_save_member_body,
    parse_user_id, private_no_store_json, require_actor, resolve_owner_id,
};
use super::{RouteAction, PG17_DOMAIN};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::{studio_project_persistence as pg_spp, PgRwError, PgRwPool};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";

#[derive(Deserialize)]
struct ExpectedOwnerPeek {
    #[serde(rename = "expectedOwnerId")]
    expected_owner_id: Option<String>,
}

fn with_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), PRIVATE_NO_STORE.into()));
    err
}

fn unavailable_503() -> ApiError {
    with_no_store_err(database_unavailable_503(PG17_DOMAIN))
}

fn to_json_value<T: serde::Serialize>(value: &T) -> Result<Value, ApiError> {
    serde_json::to_value(value).map_err(|_| unavailable_503())
}

pub(super) fn to_pg_kind(kind: DocumentKind) -> pg_spp::ProjectDocKind {
    match kind {
        DocumentKind::StoryStructureMap => pg_spp::ProjectDocKind::StoryStructureMap,
        DocumentKind::SceneCards => pg_spp::ProjectDocKind::SceneCards,
        DocumentKind::StoryStagePipeline => pg_spp::ProjectDocKind::StoryStagePipeline,
        DocumentKind::CandidateDecisions => pg_spp::ProjectDocKind::CandidateDecisions,
        DocumentKind::IdentityAnchorBible => pg_spp::ProjectDocKind::IdentityAnchorBible,
    }
}

pub(super) fn map_pg_rw_err(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(msg) => ApiError::unauthorized(None, &msg),
        PgRwError::Forbidden(msg) => forbidden_doc(&msg),
        PgRwError::NotFound(msg) => {
            let code = match msg.as_str() {
                "철회할 멤버를 찾지 못했어요." => "project_member_not_found",
                "응답할 초대를 찾지 못했어요." => "project_member_invite_not_found",
                _ => "project_member_target_not_found",
            };
            ApiError::new(
                404,
                json!({
                    "statusCode": 404,
                    "error": "Not Found",
                    "code": code,
                    "message": msg,
                }),
            )
        }
        PgRwError::BadRequest(msg) => {
            let code = match msg.as_str() {
                "프로젝트 식별자를 확인해 주세요." => Some("invalid_project_id"),
                "사용자 식별자를 확인해 주세요." => Some("invalid_user_id"),
                "문서 형식과 크기를 확인해 주세요." => Some("invalid_project_document"),
                "단계 파이프라인의 작품 식별자가 프로젝트와 달라요." => {
                    Some("pipeline_work_mismatch")
                }
                "소유자는 멤버로 다시 초대할 수 없어요." => Some("project_member_owner"),
                "게스트 만료 시각은 앞으로 정해 주세요." => Some("project_member_expiry"),
                "멤버 역할과 만료 시각을 확인해 주세요." => Some("invalid_project_member"),
                _ => None,
            };
            let mut body = json!({
                "statusCode": 400,
                "error": "Bad Request",
                "message": msg,
            });
            if let (Some(c), Some(obj)) = (code, body.as_object_mut()) {
                obj.insert("code".into(), json!(c));
            }
            ApiError::new(400, body)
        }
        PgRwError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(
            code.as_deref()
                .unwrap_or("project_document_revision_conflict"),
            &message,
            details,
        ),
        PgRwError::RateLimited(msg) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": msg,
            }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => return unavailable_503(),
    };
    with_no_store_err(mapped)
}

pub(super) fn peek_expected_owner_id(body: &[u8]) -> Option<String> {
    let peek: ExpectedOwnerPeek = serde_json::from_slice(body).ok()?;
    let raw = peek.expected_owner_id?;
    validate_trimmed_id(&raw, pg_spp::PROJECT_ID_MAX_CHARS)
}

pub(super) fn dispatch(
    pool_opt: Option<&PgRwPool>,
    req: &HttpRequest,
    ctx: &RequestContext,
    action: RouteAction<'_>,
) -> Result<HttpResponse, ApiError> {
    let Some(pool) = pool_opt else {
        return Err(unavailable_503());
    };
    dispatch_with_pool(pool, req, ctx, action).map_err(with_no_store_err)
}

fn dispatch_with_pool(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    action: RouteAction<'_>,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_actor(ctx)?;
    match action {
        RouteAction::SharedProjects => {
            let items = pg_spp::list_shared_projects(pool, &actor_id).map_err(map_pg_rw_err)?;
            let val = to_json_value(&items)?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::GetAccess { project_id } => {
            let project_id = parse_project_id(project_id)?;
            let owner_id = resolve_owner_id(req, &actor_id)?;
            let view = pg_spp::get_project_access(pool, &actor_id, &project_id, Some(&owner_id))
                .map_err(map_pg_rw_err)?;
            let val = to_json_value(&view)?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::GetDocument { project_id, kind } => {
            let project_id = parse_project_id(project_id)?;
            let owner_id = resolve_owner_id(req, &actor_id)?;
            let view = pg_spp::get_project_document(
                pool,
                to_pg_kind(kind),
                &actor_id,
                &project_id,
                Some(&owner_id),
            )
            .map_err(map_pg_rw_err)?;
            let val = to_json_value(&view)?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::SaveDocument { project_id, kind } => {
            let project_id = parse_project_id(project_id)?;
            if let Some(peek_owner) = peek_expected_owner_id(&req.body) {
                let access =
                    pg_spp::get_project_access(pool, &actor_id, &project_id, Some(&peek_owner))
                        .map_err(map_pg_rw_err)?;
                let allowed = if kind == DocumentKind::StoryStagePipeline {
                    access.permissions.write_documents || access.permissions.decide_review
                } else {
                    access.permissions.write_documents
                };
                if !allowed {
                    return Err(forbidden_doc("이 프로젝트 문서를 저장할 권한이 없어요."));
                }
            }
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
            let base_revision = i32::try_from(env.base_revision).map_err(|_| {
                ApiError::new(
                    400,
                    json!({
                        "statusCode": 400,
                        "error": "Bad Request",
                        "code": "invalid_project_document",
                        "message": format!("{} 문서 형식을 확인해 주세요.", kind.label_ko()),
                    }),
                )
            })?;
            let saved = pg_spp::save_project_document(
                pool,
                to_pg_kind(kind),
                &actor_id,
                pg_spp::SaveProjectDocumentInput {
                    project_id,
                    expected_owner_id: env.expected_owner_id,
                    base_revision,
                    document: env.document,
                },
            )
            .map_err(map_pg_rw_err)?;
            let val = to_json_value(&saved)?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::ListMembers { project_id } => {
            let project_id = parse_project_id(project_id)?;
            let owner_id = resolve_owner_id(req, &actor_id)?;
            let list = pg_spp::list_project_members(pool, &actor_id, &project_id, Some(&owner_id))
                .map_err(map_pg_rw_err)?;
            let val = to_json_value(&list)?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::SaveMember {
            project_id,
            member_id,
        } => {
            let project_id = parse_project_id(project_id)?;
            let member_id = parse_user_id(member_id, "멤버")?;
            let (role, expires_at) = parse_save_member_body(&req.body)?;
            let saved = pg_spp::save_project_member(
                pool,
                &actor_id,
                &project_id,
                &member_id,
                pg_spp::SaveProjectMemberInput { role, expires_at },
            )
            .map_err(map_pg_rw_err)?;
            let val = to_json_value(&saved)?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::RevokeMember {
            project_id,
            member_id,
        } => {
            let project_id = parse_project_id(project_id)?;
            let member_id = parse_user_id(member_id, "멤버")?;
            let revoked = pg_spp::revoke_project_member(pool, &actor_id, &project_id, &member_id)
                .map_err(map_pg_rw_err)?;
            let val = to_json_value(&revoked)?;
            Ok(private_no_store_json(200, &val))
        }
        RouteAction::RespondMemberInvite { project_id } => {
            let project_id = parse_project_id(project_id)?;
            let (owner_id, accept) = parse_respond_invite_body(&req.body)?;
            let owner_id = parse_user_id(&owner_id, "소유자")?;
            let updated = pg_spp::respond_project_member_invite(
                pool,
                &actor_id,
                &project_id,
                &owner_id,
                accept,
            )
            .map_err(map_pg_rw_err)?;
            let val = to_json_value(&updated)?;
            Ok(private_no_store_json(201, &val))
        }
    }
}
