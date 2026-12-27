#![forbid(unsafe_code)]
//! 원고 스냅샷 및 버전 공유(`0099`) PostgreSQL 17 직접 R/W 라우트 핸들러.
//!
//! - 비밀번호 해싱·검증은 `crate::pg_rw::auth::password`의 RFC 7914 `scrypt`를 라우트 계층에서 수행한다.
//! - `VersionShareAuthChallenge.password_verifier_hash`와 `tokenHash`는 어떤 응답·오류·로그에도 노출하지 않는다.
//! - 모든 응답과 오류에 `Cache-Control: private, no-store, max-age=0`, `Referrer-Policy: no-referrer`,
//!   `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`를 부여한다.

use std::collections::BTreeMap;
use std::net::IpAddr;
use std::sync::{Mutex, OnceLock};

use serde_json::{json, Value};

use super::pg17::{
    map_pg_err, parse_json_object_no_store, require_pg17_actor, with_no_store_err,
};
use super::version_shares::{is_valid_token, next_snapshot_name, PasswordFailureWindow};
use super::{cap_map, err_code, is_read_method, new_id, now_iso, require_entity_id, CACHE_PRIVATE_NO_STORE};
use crate::crypto::{
    base64url_encode, format_iso8601_utc, parse_iso8601_ms, random_bytes, sha256_hex,
    unix_timestamp_ms,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::auth::password::{
    hash_password as scrypt_hash_password, verify_password as scrypt_verify_password,
};
use crate::pg_rw::studio_project_graph::shares::{
    self as pg_shares, CreateManuscriptSnapshotInput, CreateVersionShareInput,
    ManuscriptSnapshotRecord, ManuscriptVersionShareRecord,
};
use crate::pg_rw::PgRwPool;
use crate::routes::shared_rate_limit::resolve_rate_limit_client_ip;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const PASSWORD_MAX_FAILURES: u32 = 5;
const PASSWORD_WINDOW_MS: u64 = 60_000;
const MAX_FAILURE_WINDOWS: usize = 2_048;

fn failure_windows() -> &'static Mutex<BTreeMap<String, PasswordFailureWindow>> {
    static MAP: OnceLock<Mutex<BTreeMap<String, PasswordFailureWindow>>> = OnceLock::new();
    MAP.get_or_init(|| Mutex::new(BTreeMap::new()))
}

pub(super) fn dispatch(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (m, ["artifacts", _, "manuscript-snapshots"]) if is_read_method(m) => {
            list_snapshots(pool, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["artifacts", _, "manuscript-snapshots"]) => {
            create_snapshot(pool, req, ctx, sub_o[1]).map(Some)
        }
        (m, ["artifacts", _, "manuscript-snapshots", _]) if is_read_method(m) => {
            get_snapshot(pool, ctx, sub_o[1], sub_o[3]).map(Some)
        }
        (HttpMethod::Patch, ["artifacts", _, "manuscript-snapshots", _]) => {
            update_snapshot_memo(pool, req, ctx, sub_o[1], sub_o[3]).map(Some)
        }
        (m, ["artifacts", _, "version-shares"]) if is_read_method(m) => {
            list_shares(pool, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["artifacts", _, "version-shares"]) => {
            create_share(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Delete, ["artifacts", _, "version-shares", _])
        | (HttpMethod::Post, ["artifacts", _, "version-shares", _, "revoke"]) => {
            revoke_share(pool, ctx, sub_o[1], sub_o[3]).map(Some)
        }
        (m, ["version-shares", _]) if is_read_method(m) => {
            resolve_share(state, pool, req, peer, sub_o[1]).map(Some)
        }
        _ => Ok(None),
    }
}

fn private_res(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res.set_header("Referrer-Policy", "no-referrer");
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("X-Robots-Tag", "noindex, nofollow");
    res
}

fn with_private_headers(err: ApiError) -> ApiError {
    let mut out = with_no_store_err(err);
    out.headers.push(("Referrer-Policy".into(), "no-referrer".into()));
    out.headers.push(("X-Content-Type-Options".into(), "nosniff".into()));
    out.headers.push(("X-Robots-Tag".into(), "noindex, nofollow".into()));
    out
}

fn snapshot_dto(s: &ManuscriptSnapshotRecord) -> Value {
    json!({
        "id": s.id,
        "artifactId": s.artifact_id,
        "name": s.name,
        "memo": s.memo,
        "revisionId": s.revision_id,
        "rootGraphHash": s.root_graph_hash,
        "revisionKind": s.revision_kind,
        "revisionMessage": s.revision_message,
        "createdBy": s.created_by,
        "createdAt": s.created_at,
    })
}

pub(super) fn share_public_dto(s: &ManuscriptVersionShareRecord) -> Value {
    json!({
        "id": s.id,
        "artifactId": s.artifact_id,
        "snapshotId": s.snapshot_id,
        "snapshotName": s.snapshot_name,
        "tokenSuffix": s.token_suffix,
        "permission": s.permission,
        "watermark": s.watermark,
        "hasPassword": s.has_password,
        "createdBy": s.created_by,
        "createdAt": s.created_at,
        "expiresAt": s.expires_at,
        "revokedAt": s.revoked_at,
    })
}

fn list_snapshots(
    pool: &PgRwPool,
    ctx: &RequestContext,
    raw_aid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_private_headers)?;
    let rows = pg_shares::list_manuscript_snapshots(pool, &actor.id, aid)
        .map_err(|e| with_private_headers(map_pg_err(e)))?;
    Ok(private_res(200, &Value::Array(rows.iter().map(snapshot_dto).collect())))
}

fn get_snapshot(
    pool: &PgRwPool,
    ctx: &RequestContext,
    raw_aid: &str,
    raw_sid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_private_headers)?;
    let sid = require_entity_id(raw_sid, "snapshotId").map_err(with_private_headers)?;
    let rows = pg_shares::list_manuscript_snapshots(pool, &actor.id, aid)
        .map_err(|e| with_private_headers(map_pg_err(e)))?;
    let snap = rows
        .iter()
        .find(|s| s.id == sid)
        .ok_or_else(|| with_private_headers(ApiError::not_found("스냅샷을 찾을 수 없어요.")))?;
    Ok(private_res(200, &snapshot_dto(snap)))
}

fn create_snapshot(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_aid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_private_headers)?;
    let body = parse_json_object_no_store(req).map_err(with_private_headers)?;
    let snapshot_id = match body.get("id") {
        None => new_id("snap"),
        Some(v) => require_entity_id(v.as_str().unwrap_or(""), "id")
            .map_err(with_private_headers)?
            .to_string(),
    };
    let revision_id = require_entity_id(
        body.get("revisionId").and_then(Value::as_str).unwrap_or(""),
        "revisionId",
    )
    .map_err(with_private_headers)?
    .to_string();
    let custom_name = match body.get("name") {
        None => None,
        Some(v) => Some(
            v.as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 120)
                .ok_or_else(|| with_private_headers(ApiError::bad_request("name은 1~120자여야 해요.")))?
                .to_string(),
        ),
    };
    let memo = match body.get("memo") {
        None => String::new(),
        Some(v) => v
            .as_str()
            .filter(|s| s.chars().count() <= 500)
            .ok_or_else(|| with_private_headers(ApiError::bad_request("memo는 500자 이내여야 해요.")))?
            .to_string(),
    };
    let created_at = match body.get("createdAt") {
        None => now_iso(),
        Some(v) => v
            .as_str()
            .filter(|s| parse_iso8601_ms(s).is_some())
            .ok_or_else(|| with_private_headers(ApiError::bad_request("createdAt 형식이 ISO-8601이 아니에요.")))?
            .to_string(),
    };
    let name = match custom_name {
        Some(n) => n,
        None => {
            let existing = pg_shares::list_manuscript_snapshots(pool, &actor.id, aid)
                .map_err(|e| with_private_headers(map_pg_err(e)))?;
            next_snapshot_name(existing.iter().map(|s| s.name.as_str()))
        }
    };
    let created = pg_shares::create_manuscript_snapshot(
        pool,
        &actor.id,
        CreateManuscriptSnapshotInput {
            artifact_id: aid.to_string(),
            snapshot_id,
            revision_id,
            name,
            memo,
            created_at,
        },
    )
    .map_err(|e| with_private_headers(map_pg_err(e)))?;
    Ok(private_res(201, &snapshot_dto(&created)))
}

fn update_snapshot_memo(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_aid: &str,
    raw_sid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_private_headers)?;
    let sid = require_entity_id(raw_sid, "snapshotId").map_err(with_private_headers)?;
    let body = parse_json_object_no_store(req).map_err(with_private_headers)?;
    let memo = body
        .get("memo")
        .and_then(Value::as_str)
        .filter(|s| s.chars().count() <= 500)
        .ok_or_else(|| with_private_headers(ApiError::bad_request("memo는 500자 이내의 문자열이어야 해요.")))?;
    let updated = pg_shares::update_manuscript_snapshot_memo(pool, &actor.id, aid, sid, memo)
        .map_err(|e| with_private_headers(map_pg_err(e)))?;
    Ok(private_res(200, &snapshot_dto(&updated)))
}

fn list_shares(
    pool: &PgRwPool,
    ctx: &RequestContext,
    raw_aid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_private_headers)?;
    let rows = pg_shares::list_version_shares(pool, &actor.id, aid)
        .map_err(|e| with_private_headers(map_pg_err(e)))?;
    Ok(private_res(200, &Value::Array(rows.iter().map(share_public_dto).collect())))
}

fn create_share(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_aid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_private_headers)?;
    let body = parse_json_object_no_store(req).map_err(with_private_headers)?;
    let id = match body.get("id") {
        None => new_id("share"),
        Some(v) => require_entity_id(v.as_str().unwrap_or(""), "id")
            .map_err(with_private_headers)?
            .to_string(),
    };
    let snapshot_id = require_entity_id(
        body.get("snapshotId").and_then(Value::as_str).unwrap_or(""),
        "snapshotId",
    )
    .map_err(with_private_headers)?
    .to_string();
    let (token, generated) = match body.get("token") {
        Some(v) => {
            let t = v.as_str().map(str::trim).unwrap_or("");
            if !is_valid_token(t) {
                return Err(with_private_headers(ApiError::bad_request(
                    "token 형식이 올바르지 않아요.",
                )));
            }
            (t.to_string(), None)
        }
        None => {
            let rnd = random_bytes(24)
                .map_err(|_| with_private_headers(database_unavailable_503("studio_project_graph")))?;
            let t = base64url_encode(&rnd);
            (t.clone(), Some(t))
        }
    };
    let permission = match body.get("permission") {
        None => "view",
        Some(v) => v
            .as_str()
            .filter(|p| matches!(*p, "view" | "comment" | "edit"))
            .ok_or_else(|| with_private_headers(ApiError::bad_request("permission 값이 올바르지 않아요.")))?,
    };
    let exp_days = match body.get("expiresInDays") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let n = v
                .as_u64()
                .filter(|&d| d <= 3_650)
                .ok_or_else(|| {
                    with_private_headers(ApiError::bad_request("expiresInDays는 0~3650 정수여야 해요."))
                })?;
            (n > 0).then_some(n)
        }
    };
    let watermark = match body.get("watermark") {
        None => false,
        Some(Value::Bool(b)) => *b,
        _ => {
            return Err(with_private_headers(ApiError::bad_request(
                "watermark는 불리언이어야 해요.",
            )));
        }
    };
    let password_hash = match body.get("password") {
        None | Some(Value::Null) => None,
        Some(Value::String(pw))
            if !pw.is_empty() && pw.chars().count() <= 128 && !pw.contains('\0') =>
        {
            Some(
                scrypt_hash_password(pw)
                    .map_err(|_| with_private_headers(database_unavailable_503("studio_project_graph")))?,
            )
        }
        _ => {
            return Err(with_private_headers(ApiError::bad_request(
                "password는 1~128자여야 해요.",
            )));
        }
    };
    let token_hash = sha256_hex(token.as_bytes());
    let token_suffix = token[token.len().saturating_sub(4)..].to_string();
    let now_ms = unix_timestamp_ms();
    let expires_at = exp_days.map(|d| format_iso8601_utc(now_ms.saturating_add(d.saturating_mul(86_400_000))));

    let created = pg_shares::create_version_share(
        pool,
        &actor.id,
        CreateVersionShareInput {
            id,
            artifact_id: aid.to_string(),
            snapshot_id,
            token_hash,
            token_suffix,
            permission: permission.to_string(),
            watermark,
            password_hash,
            created_at: format_iso8601_utc(now_ms),
            expires_at,
        },
    )
    .map_err(|e| with_private_headers(map_pg_err(e)))?;
    let mut dto = share_public_dto(&created);
    if let (Some(gen), Some(obj)) = (generated, dto.as_object_mut()) {
        obj.insert("token".into(), json!(gen));
    }
    Ok(private_res(201, &dto))
}

fn revoke_share(
    pool: &PgRwPool,
    ctx: &RequestContext,
    raw_aid: &str,
    raw_sid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId").map_err(with_private_headers)?;
    let sid = require_entity_id(raw_sid, "shareId").map_err(with_private_headers)?;
    let revoked = pg_shares::revoke_version_share(pool, &actor.id, aid, sid)
        .map_err(|e| with_private_headers(map_pg_err(e)))?;
    Ok(private_res(200, &share_public_dto(&revoked)))
}

fn check_locked(fail_key: &str, now_ms: u64) -> Option<u64> {
    let guard = failure_windows().lock().ok()?;
    let win = guard.get(fail_key)?;
    (win.ends_at_ms > now_ms && win.failures >= PASSWORD_MAX_FAILURES)
        .then(|| win.ends_at_ms.saturating_sub(now_ms).div_ceil(1_000).max(1))
}

fn record_failure(fail_key: String, now_ms: u64) {
    if let Ok(mut guard) = failure_windows().lock() {
        if guard.get(&fail_key).is_none_or(|w| w.ends_at_ms <= now_ms) {
            guard.remove(&fail_key);
            guard.retain(|_, w| w.ends_at_ms > now_ms);
            cap_map(&mut guard, MAX_FAILURE_WINDOWS);
            guard.insert(
                fail_key,
                PasswordFailureWindow {
                    failures: 1,
                    ends_at_ms: now_ms.saturating_add(PASSWORD_WINDOW_MS),
                },
            );
        } else if let Some(w) = guard.get_mut(&fail_key) {
            w.failures = w.failures.saturating_add(1);
        }
    }
}

fn clear_failure(fail_key: &str) {
    if let Ok(mut guard) = failure_windows().lock() {
        guard.remove(fail_key);
    }
}

fn resolve_share(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    peer: Option<IpAddr>,
    raw_token: &str,
) -> Result<HttpResponse, ApiError> {
    let token = raw_token.trim();
    if !is_valid_token(token) {
        return Err(with_private_headers(ApiError::bad_request(
            "공유 토큰 형식이 올바르지 않아요.",
        )));
    }
    let token_hash = sha256_hex(token.as_bytes());
    let challenge = pg_shares::resolve_version_share_for_auth(pool, &token_hash)
        .map_err(|e| with_private_headers(map_pg_err(e)))?
        .ok_or_else(|| {
            with_private_headers(err_code(
                404,
                "version_share_not_found",
                "공유 링크를 찾을 수 없어요.",
            ))
        })?;
    if challenge.revoked {
        return Err(with_private_headers(err_code(
            410,
            "version_share_revoked",
            "회수된 공유 링크예요. 공유한 사람에게 새 링크를 요청해 주세요.",
        )));
    }
    if challenge.expired {
        return Err(with_private_headers(err_code(
            410,
            "version_share_expired",
            "만료된 공유 링크예요. 공유한 사람에게 새 링크를 요청해 주세요.",
        )));
    }
    if let Some(ref stored_hash) = challenge.password_verifier_hash {
        let Some(cand) = req.single_header("x-version-share-password") else {
            return Err(with_private_headers(ApiError::unauthorized(
                Some("version_share_password_required"),
                "이 링크는 비밀번호가 필요해요.",
            )));
        };
        let peer_ip = resolve_rate_limit_client_ip(req, peer, &state.config)
            .unwrap_or_else(|| "unknown".into());
        let fail_key = sha256_hex(format!("{token_hash}\0{peer_ip}").as_bytes());
        let now_ms = unix_timestamp_ms();
        if let Some(secs) = check_locked(&fail_key, now_ms) {
            let mut e = ApiError::new(
                429,
                json!({
                    "statusCode": 429,
                    "error": "Too Many Requests",
                    "code": "version_share_password_locked",
                    "message": "비밀번호를 여러 번 틀려 잠시 잠겼어요. 잠시 후 다시 시도해 주세요.",
                    "retryAfterSeconds": secs,
                }),
            );
            e.headers.push(("Retry-After".into(), secs.to_string()));
            return Err(with_private_headers(e));
        }
        if !scrypt_verify_password(cand, Some(stored_hash)).valid {
            record_failure(fail_key, now_ms);
            return Err(with_private_headers(ApiError::unauthorized(
                Some("version_share_password_invalid"),
                "비밀번호가 맞지 않아요.",
            )));
        }
        clear_failure(&fail_key);
    }
    Ok(private_res(
        200,
        &json!({
            "kind": "ok",
            "permission": challenge.permission,
            "watermark": challenge.watermark,
            "workId": challenge.work_id,
            "projectId": challenge.project_id,
            "artifactId": challenge.artifact_id,
            "artifactTitle": challenge.artifact_title,
            "workTitle": challenge.work_title,
            "snapshot": {
                "id": challenge.snapshot_id,
                "artifactId": challenge.artifact_id,
                "name": challenge.snapshot_name,
                "revisionId": challenge.revision_id,
                "rootGraphHash": challenge.root_graph_hash,
            },
            "revision": {
                "id": challenge.revision_id,
                "artifactId": challenge.artifact_id,
                "rootGraphHash": challenge.root_graph_hash,
            },
        }),
    ))
}
