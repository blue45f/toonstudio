#![forbid(unsafe_code)]
//! 창작 스튜디오 PG17 직접 읽기/쓰기 공용 헬퍼(경로 정규화, 오류 비식별화, 보안 투영 필터, 권한 조회).

use serde_json::{json, Value};

use super::WorkAccess;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator::{collaborators as pg_collab, works_and_revisions as pg_works};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

pub(crate) const CREATOR_DOMAIN: &str = "creator";
pub(crate) const CACHE_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
pub(crate) const CACHE_PUBLIC_READ: &str =
    "public, max-age=60, s-maxage=300, stale-while-revalidate=900, stale-if-error=86400";
pub(crate) const VARY_AUTH: &str = "Authorization, Cookie, X-User-Id";

const FORBIDDEN_TEAM_MEMBER_KEYS: [&str; 10] = [
    "payoutHandle",
    "objectPath",
    "deleteToken",
    "tokenHash",
    "passwordHash",
    "invitationId",
    "providerId",
    "inviteToken",
    "recipientBindingHash",
    "ciphertext",
];

// 본인 초대함(`GET /api/creator/team/invitations`) 응답만 수락/거절에 필요한 `invitationId`를 보존한다.
const FORBIDDEN_PERSONAL_INVITATION_KEYS: [&str; 9] = [
    "payoutHandle",
    "objectPath",
    "deleteToken",
    "tokenHash",
    "passwordHash",
    "providerId",
    "inviteToken",
    "recipientBindingHash",
    "ciphertext",
];

#[inline]
pub(crate) fn kw(seg: &str, expected_lower: &str) -> bool {
    seg.eq_ignore_ascii_case(expected_lower)
}

/// `//`를 병합하고 `req.path` 원문의 대소문자(ID·토큰·슬러그)를 그대로 보존한다.
pub(crate) fn collapsed_segments(path: &str) -> Vec<&str> {
    path.split('/').filter(|s| !s.is_empty()).collect()
}

pub(crate) fn with_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_PRIVATE_NO_STORE.into()));
    err
}

pub(crate) fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

pub(crate) fn public_or_private_read_json(
    req: &HttpRequest,
    ctx: &RequestContext,
    value: &Value,
) -> HttpResponse {
    let mut res = HttpResponse::json(200, value);
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && ctx.auth_user.is_none()
        && !crate::routes::native_dispatch::has_sensitive_auth_headers(req)
    {
        res.set_header("Cache-Control", CACHE_PUBLIC_READ);
    } else {
        res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    }
    res.set_header("Vary", VARY_AUTH);
    res
}

pub(crate) fn require_pg_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| with_no_store_err(database_unavailable_503(CREATOR_DOMAIN)))
}

pub(crate) fn map_production_save_err(err: PgRwError) -> ApiError {
    if let PgRwError::Conflict { code: Some(ref c), ref message, .. } = err {
        if c == crate::pg_rw::creator::production_guards::REVIEW_REF_INVALID_CODE
            || c == crate::pg_rw::creator::production_guards::REVIEW_ASSIGNEES_INVALID_CODE
        {
            return with_no_store_err(ApiError::new(
                400,
                json!({
                    "statusCode": 400,
                    "error": "Bad Request",
                    "code": c,
                    "message": message,
                }),
            ));
        }
    }
    map_pg_rw_err(err)
}

pub(crate) fn map_pg_rw_err(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => {
            use crate::pg_rw::creator::scoped_write_effects::ScopedWriteDeniedCode;
            let matched = [
                ScopedWriteDeniedCode::Scope,
                ScopedWriteDeniedCode::Context,
                ScopedWriteDeniedCode::Policy,
                ScopedWriteDeniedCode::Ambiguous,
                ScopedWriteDeniedCode::Unresolved,
            ]
            .into_iter()
            .find(|c| c.message() == m);
            if let Some(code) = matched {
                ApiError::new(
                    403,
                    json!({
                        "statusCode": 403,
                        "error": "Forbidden",
                        "code": code.full_code(),
                        "message": m,
                    }),
                )
            } else {
                ApiError::forbidden(&m)
            }
        }
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => {
            if let Some(c) = code {
                ApiError::conflict(&c, &message, details)
            } else {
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
            database_unavailable_503(CREATOR_DOMAIN)
        }
    };
    with_no_store_err(mapped)
}

pub(crate) fn require_actor_401(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.trim())
        .filter(|id| !id.is_empty() && !id.contains('\0'))
        .ok_or_else(|| with_no_store_err(ApiError::unauthorized(None, "로그인이 필요해요.")))
}

pub(crate) fn require_actor_403(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.trim())
        .filter(|id| !id.is_empty() && !id.contains('\0'))
        .ok_or_else(|| with_no_store_err(ApiError::forbidden("로그인이 필요해요.")))
}

pub(crate) fn optional_viewer(ctx: &RequestContext) -> Option<&str> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.trim())
        .filter(|id| !id.is_empty() && !id.contains('\0'))
}

pub(crate) fn parse_json_no_store(req: &HttpRequest) -> Result<Value, ApiError> {
    serde_json::from_slice(&req.body)
        .map_err(|_| with_no_store_err(ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요.")))
}

pub(crate) fn parse_optional_json_no_store(req: &HttpRequest) -> Result<Value, ApiError> {
    if req.body.is_empty() {
        Ok(json!({}))
    } else {
        parse_json_no_store(req)
    }
}

pub(crate) fn parse_query_i64(req: &HttpRequest, key: &str) -> Option<i64> {
    req.query_first(key)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|s| s.parse::<i64>().ok())
}

pub(crate) fn parse_bool_flag(body: &Value, keys: &[&str], msg: &str) -> Result<bool, ApiError> {
    for key in keys {
        if let Some(v) = body.get(*key).and_then(Value::as_bool) {
            return Ok(v);
        }
    }
    Err(with_no_store_err(ApiError::bad_request(msg)))
}

fn sanitize_creator_json_with_keys(
    val: &mut Value,
    forbidden_keys: &[&str],
    allow_review_token: bool,
) {
    match val {
        Value::Object(map) => {
            for key in forbidden_keys {
                map.remove(*key);
            }
            if !allow_review_token {
                map.remove("reviewToken");
            }
            for child in map.values_mut() {
                sanitize_creator_json_with_keys(child, forbidden_keys, allow_review_token);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                sanitize_creator_json_with_keys(item, forbidden_keys, allow_review_token);
            }
        }
        _ => {}
    }
}

/// 외부 응답에서 금지 필드(`FORBIDDEN_TEAM_MEMBER_KEYS`, `invitationId` 포함)를 재귀 제거한다.
/// `reviewToken`은 `create_review_link` 최초 발급 응답(`allow_review_token = true`)에서만 유지한다.
pub(crate) fn sanitize_creator_json(val: &mut Value, allow_review_token: bool) {
    sanitize_creator_json_with_keys(val, &FORBIDDEN_TEAM_MEMBER_KEYS, allow_review_token);
}

/// 본인 초대함(`GET /api/creator/team/invitations`) 응답에서 `invitationId`를 유지하고 나머지 금지 필드를 제거한다.
pub(crate) fn sanitize_personal_invitation_json(val: &mut Value) {
    sanitize_creator_json_with_keys(val, &FORBIDDEN_PERSONAL_INVITATION_KEYS, false);
}

pub(crate) fn clean_json_resp(status: u16, mut value: Value) -> HttpResponse {
    sanitize_creator_json(&mut value, false);
    private_no_store_json(status, &value)
}

pub(crate) fn clean_personal_invitation_json_resp(status: u16, mut value: Value) -> HttpResponse {
    sanitize_personal_invitation_json(&mut value);
    private_no_store_json(status, &value)
}

pub(crate) struct PgWorkSnapshot {
    pub title: String,
    pub revision: i32,
    pub raw: Value,
    pub access: WorkAccess,
}

/// PG17에서 작품 존재 여부(`deletedAt IS NULL`)와 협업자 권한을 조회한다.
/// 인메모리 `state.creator_studio`는 절대 읽지 않으며, DB 장애는 `503`으로 fail-closed 한다.
pub(crate) fn load_work_access_pg17(
    pool: &PgRwPool,
    work_id: &str,
    actor_id: &str,
) -> Result<Option<PgWorkSnapshot>, ApiError> {
    let work = match pg_works::get_work_detail(pool, work_id, Some(actor_id)) {
        Ok(w) => w,
        Err(PgRwError::NotFound(_)) => return Ok(None),
        Err(err) => return Err(map_pg_rw_err(err)),
    };
    if work.get("deletedAt").is_some_and(|v| !v.is_null()) {
        return Ok(None);
    }
    let owner_id = work
        .get("userId")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let title = work
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let revision = work
        .get("revision")
        .and_then(Value::as_i64)
        .and_then(|v| i32::try_from(v).ok())
        .unwrap_or(1);
    let access = if !actor_id.is_empty() && owner_id == actor_id {
        WorkAccess {
            role: Some("owner"),
            view: true,
            comment: true,
            edit: true,
            manage_members: true,
        }
    } else {
        match pg_collab::list_collaborators(pool, actor_id, work_id) {
            Ok(resp) => {
                let role = resp
                    .get("items")
                    .and_then(Value::as_array)
                    .and_then(|arr| {
                        arr.iter().find(|m| {
                            m.get("userId").and_then(Value::as_str) == Some(actor_id)
                                && m.get("status").and_then(Value::as_str) == Some("active")
                        })
                    })
                    .and_then(|m| m.get("role").and_then(Value::as_str));
                match role {
                    Some("admin") => WorkAccess {
                        role: Some("admin"),
                        view: true,
                        comment: true,
                        edit: true,
                        manage_members: true,
                    },
                    Some("editor") => WorkAccess {
                        role: Some("editor"),
                        view: true,
                        comment: true,
                        edit: true,
                        manage_members: false,
                    },
                    Some("commenter") => WorkAccess {
                        role: Some("commenter"),
                        view: true,
                        comment: true,
                        edit: false,
                        manage_members: false,
                    },
                    Some("viewer") => WorkAccess {
                        role: Some("viewer"),
                        view: true,
                        comment: false,
                        edit: false,
                        manage_members: false,
                    },
                    _ => WorkAccess::default(),
                }
            }
            Err(PgRwError::Forbidden(_) | PgRwError::NotFound(_)) => WorkAccess::default(),
            Err(err) => return Err(map_pg_rw_err(err)),
        }
    };
    Ok(Some(PgWorkSnapshot {
        title,
        revision,
        raw: work,
        access,
    }))
}

pub(crate) fn require_visible_work_pg17(
    pool: &PgRwPool,
    work_id: &str,
    viewer_id: Option<&str>,
) -> Result<Value, ApiError> {
    let work = pg_works::get_work_detail(pool, work_id, viewer_id).map_err(map_pg_rw_err)?;
    if work.get("deletedAt").is_some_and(|v| !v.is_null()) {
        return Err(with_no_store_err(ApiError::not_found(
            "작품을 찾을 수 없어요.",
        )));
    }
    Ok(work)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_invitation_id_filter_between_team_members_and_personal_inbox() {
        let sample = json!({
            "items": [{
                "workId": "work-1",
                "invitationId": "inv-123",
                "payoutHandle": "secret-bank",
                "objectPath": "private/path",
                "deleteToken": "del-tok",
                "tokenHash": "tok-hash",
                "passwordHash": "pw-hash",
                "providerId": "r2",
                "inviteToken": "inv-tok",
                "recipientBindingHash": "bind-hash",
                "ciphertext": "cipher-blob",
                "reviewToken": "rev-tok"
            }]
        });

        let mut team_payload = sample.clone();
        sanitize_creator_json(&mut team_payload, false);
        let team_item = &team_payload["items"][0];
        assert!(team_item.get("invitationId").is_none());
        for forbidden in FORBIDDEN_TEAM_MEMBER_KEYS {
            assert!(team_item.get(forbidden).is_none(), "team leaked {forbidden}");
        }
        assert!(team_item.get("reviewToken").is_none());
        assert_eq!(team_item["workId"], json!("work-1"));

        let mut inbox_payload = sample;
        sanitize_personal_invitation_json(&mut inbox_payload);
        let inbox_item = &inbox_payload["items"][0];
        assert_eq!(inbox_item["invitationId"], json!("inv-123"));
        for forbidden in FORBIDDEN_PERSONAL_INVITATION_KEYS {
            assert!(inbox_item.get(forbidden).is_none(), "inbox leaked {forbidden}");
        }
        assert!(inbox_item.get("reviewToken").is_none());
        assert_eq!(inbox_item["workId"], json!("work-1"));

        let mut inbox_array_payload = json!([{
            "workId": "work-2",
            "invitationId": "inv-456",
            "payoutHandle": "secret-bank",
            "objectPath": "private/path",
            "deleteToken": "del-tok",
            "tokenHash": "tok-hash",
            "passwordHash": "pw-hash",
            "providerId": "r2",
            "inviteToken": "inv-tok",
            "recipientBindingHash": "bind-hash",
            "ciphertext": "cipher-blob",
            "reviewToken": "rev-tok"
        }]);
        sanitize_personal_invitation_json(&mut inbox_array_payload);
        let inbox_arr = inbox_array_payload.as_array().expect("root array");
        assert_eq!(inbox_arr.len(), 1);
        assert_eq!(inbox_arr[0]["invitationId"], json!("inv-456"));
        assert_eq!(inbox_arr[0]["workId"], json!("work-2"));
        for forbidden in FORBIDDEN_PERSONAL_INVITATION_KEYS {
            assert!(inbox_arr[0].get(forbidden).is_none(), "inbox array leaked {forbidden}");
        }
        assert!(inbox_arr[0].get("reviewToken").is_none());
    }
}
