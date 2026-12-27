//! 원고 스냅샷 및 버전 공유 링크(7개 라우트 + PATCH/DELETE) 순수 Rust 원장 핸들러.

use std::net::IpAddr;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{
    cap_map, err_code, is_read_method, is_sha256_hex, is_studio_entity_id, new_id, now_iso,
    parse_json_object, require_entity_id, resolve_actor, with_ledger, ActorInfo,
    StudioProjectGraphLedger, CACHE_PRIVATE_NO_STORE,
};
use crate::crypto::{
    base64url_encode, constant_time_eq, format_iso8601_utc, hex_encode, hmac_sha256,
    parse_iso8601_ms, random_bytes, sha256_hex, unix_timestamp_ms,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::shared_rate_limit::resolve_rate_limit_client_ip;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage_types::StorageError;

const MAX_SNAPSHOTS_PER_ARTIFACT: usize = 60;
const PASSWORD_SCHEME: &str = "hmac-sha256";
const PASSWORD_MAX_FAILURES: u32 = 5;
const PASSWORD_WINDOW_MS: u64 = 60_000;
const MAX_FAILURE_WINDOWS: usize = 2_048;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct ManuscriptSnapshotRecord {
    pub id: String,
    pub artifact_id: String,
    pub owner_id: String,
    pub name: String,
    pub memo: String,
    pub revision_id: String,
    pub root_graph_hash: String,
    pub revision_kind: String,
    pub revision_message: Option<String>,
    pub device_id: String,
    pub created_by: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct VersionShareRecord {
    pub id: String,
    pub artifact_id: String,
    pub snapshot_id: String,
    pub snapshot_name: String,
    pub token_hash: String,
    pub token_suffix: String,
    pub permission: String,
    pub watermark: bool,
    /// `hmac-sha256$<32-hex-salt>$<64-hex-mac>` 형식만 저장한다(평문 저장·DTO 노출 금지).
    pub password_hash: Option<String>,
    pub created_by: String,
    pub created_at: String,
    pub expires_at: Option<String>,
    pub expires_at_ms: Option<u64>,
    pub revoked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct PasswordFailureWindow {
    pub failures: u32,
    pub ends_at_ms: u64,
}

pub(super) fn validate_ledger(ledger: &StudioProjectGraphLedger) -> bool {
    ledger.manuscript_snapshots.iter().all(|(id, s)| {
        id == &s.id && is_studio_entity_id(&s.id) && is_studio_entity_id(&s.artifact_id) && is_sha256_hex(&s.root_graph_hash)
    }) && ledger.version_shares.iter().all(|(id, s)| {
        id == &s.id
            && is_studio_entity_id(&s.id)
            && is_sha256_hex(&s.token_hash)
            && matches!(s.permission.as_str(), "view" | "comment" | "edit")
            && s.password_hash.as_deref().is_none_or(is_valid_password_hash_format)
    }) && ledger.version_share_password_failures.len() <= MAX_FAILURE_WINDOWS
}

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (m, ["artifacts", _, "manuscript-snapshots"]) if is_read_method(m) => {
            list_snapshots(state, ledger, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["artifacts", _, "manuscript-snapshots"]) => {
            create_snapshot(state, ledger, req, ctx, sub_o[1]).map(Some)
        }
        (m, ["artifacts", _, "manuscript-snapshots", _]) if is_read_method(m) => {
            get_snapshot(state, ledger, ctx, sub_o[1], sub_o[3]).map(Some)
        }
        (HttpMethod::Patch, ["artifacts", _, "manuscript-snapshots", _]) => {
            update_snapshot_memo(state, ledger, req, ctx, sub_o[1], sub_o[3]).map(Some)
        }
        (m, ["artifacts", _, "version-shares"]) if is_read_method(m) => {
            list_shares(state, ledger, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["artifacts", _, "version-shares"]) => {
            create_share(state, ledger, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Delete, ["artifacts", _, "version-shares", _])
        | (HttpMethod::Post, ["artifacts", _, "version-shares", _, "revoke"]) => {
            revoke_share(state, ledger, ctx, sub_o[1], sub_o[3]).map(Some)
        }
        (m, ["version-shares", _]) if is_read_method(m) => {
            resolve_share(state, ledger, req, peer, sub_o[1]).map(Some)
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

fn with_private_headers(mut err: ApiError) -> ApiError {
    err.headers.push(("Cache-Control".into(), CACHE_PRIVATE_NO_STORE.into()));
    err.headers.push(("Referrer-Policy".into(), "no-referrer".into()));
    err.headers.push(("X-Content-Type-Options".into(), "nosniff".into()));
    err.headers.push(("X-Robots-Tag".into(), "noindex, nofollow".into()));
    err
}

pub(super) fn is_valid_token(raw: &str) -> bool {
    (16..=128).contains(&raw.len())
        && raw.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn is_valid_password_hash_format(stored: &str) -> bool {
    let mut p = stored.split('$');
    matches!(
        (p.next(), p.next(), p.next(), p.next()),
        (Some(PASSWORD_SCHEME), Some(s), Some(m), None)
            if s.len() == 32 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) && is_sha256_hex(m)
    )
}

fn decode_hex(hex: &str) -> Option<Vec<u8>> {
    if !hex.len().is_multiple_of(2) { return None; }
    hex.as_bytes().as_chunks::<2>().0.iter().map(|p| {
        Some((((p[0] as char).to_digit(16)? << 4) | (p[1] as char).to_digit(16)?) as u8)
    }).collect()
}

fn hash_share_password(password: &str) -> Result<String, ApiError> {
    let salt = random_bytes(16).map_err(|_| database_unavailable_503("studio_project_graph"))?;
    let mac = hmac_sha256(&salt, password.as_bytes());
    Ok(format!("{PASSWORD_SCHEME}${}${}", hex_encode(&salt), hex_encode(&mac)))
}

fn verify_share_password(candidate: &str, stored: &str) -> bool {
    if !is_valid_password_hash_format(stored) { return false; }
    let mut p = stored.split('$');
    let (_, Some(s_hex), Some(m_hex)) = (p.next(), p.next(), p.next()) else { return false; };
    let (Some(salt), Some(expected)) = (decode_hex(s_hex), decode_hex(m_hex)) else { return false; };
    if salt.len() != 16 || expected.len() != 32 { return false; }
    constant_time_eq(&hmac_sha256(&salt, candidate.as_bytes()), &expected)
}

fn check_artifact_access(
    state: &CoreState,
    ledger: &StudioProjectGraphLedger,
    actor: &ActorInfo,
    artifact_id: &str,
) -> Result<Option<String>, ApiError> {
    match state.storage.list_revisions(&actor.id, artifact_id) {
        Ok(_) => return Ok(Some(actor.id.clone())),
        Err(StorageError::Forbidden(_)) => {
            return if actor.is_admin { Ok(Some(actor.id.clone())) }
            else { Err(ApiError::forbidden("이 아티팩트에 대한 권한이 없어요.")) };
        }
        Err(StorageError::NotFound(_)) => {}
        Err(_) => return Err(database_unavailable_503("studio_project_graph")),
    }
    if let Some(owner) = ledger.artifact_owners.get(artifact_id) {
        return if owner == &actor.id || actor.is_admin { Ok(Some(owner.clone())) }
        else { Err(ApiError::forbidden("이 아티팩트에 대한 권한이 없어요.")) };
    }
    Ok(None)
}

pub(super) fn next_snapshot_name<'a>(names: impl Iterator<Item = &'a str>) -> String {
    let max_n = names
        .filter_map(|n| n.trim().strip_prefix('v')?.parse::<u64>().ok())
        .max()
        .unwrap_or(0);
    format!("v{}", max_n + 1)
}

fn snapshot_dto(s: &ManuscriptSnapshotRecord) -> Value {
    json!({
        "id": s.id, "artifactId": s.artifact_id, "name": s.name, "memo": s.memo,
        "revisionId": s.revision_id, "rootGraphHash": s.root_graph_hash,
        "revisionKind": s.revision_kind, "revisionMessage": s.revision_message,
        "createdBy": s.created_by, "createdAt": s.created_at,
    })
}

fn share_dto(s: &VersionShareRecord) -> Value {
    json!({
        "id": s.id, "artifactId": s.artifact_id, "snapshotId": s.snapshot_id,
        "snapshotName": s.snapshot_name, "tokenSuffix": s.token_suffix,
        "permission": s.permission, "watermark": s.watermark,
        "hasPassword": s.password_hash.is_some(),
        "createdBy": s.created_by, "createdAt": s.created_at,
        "expiresAt": s.expires_at, "revokedAt": s.revoked_at,
    })
}

fn list_snapshots(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    ctx: &RequestContext,
    raw_aid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId")?;
    let list = with_ledger(state, ledger, true, |data| {
        let _ = check_artifact_access(state, data, &actor, aid)?;
        let mut rows: Vec<_> = data.manuscript_snapshots.values().filter(|s| s.artifact_id == aid).collect();
        rows.sort_by(|a, b| a.created_at.cmp(&b.created_at).then_with(|| a.id.cmp(&b.id)));
        Ok(rows.into_iter().map(snapshot_dto).collect::<Vec<_>>())
    })?;
    Ok(private_res(200, &Value::Array(list)))
}

fn get_snapshot(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    ctx: &RequestContext,
    raw_aid: &str,
    raw_sid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId")?;
    let sid = require_entity_id(raw_sid, "snapshotId")?;
    let dto = with_ledger(state, ledger, true, |data| {
        let _ = check_artifact_access(state, data, &actor, aid)?;
        let snap = data.manuscript_snapshots.get(sid).filter(|s| s.artifact_id == aid)
            .ok_or_else(|| ApiError::not_found("스냅샷을 찾을 수 없어요."))?;
        Ok(snapshot_dto(snap))
    })?;
    Ok(private_res(200, &dto))
}

fn create_snapshot(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_aid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId")?;
    let body = parse_json_object(req)?;
    let id = match body.get("id") {
        None => new_id("snap"),
        Some(v) => require_entity_id(v.as_str().unwrap_or(""), "id")?.into(),
    };
    let rev_id = require_entity_id(body.get("revisionId").and_then(Value::as_str).unwrap_or(""), "revisionId")?.to_string();
    let custom_name = match body.get("name") {
        None => None,
        Some(v) => Some(v.as_str().map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 120)
            .ok_or_else(|| ApiError::bad_request("name은 1~120자여야 해요."))?.to_string()),
    };
    let memo = match body.get("memo") {
        None => String::new(),
        Some(v) => v.as_str().filter(|s| s.chars().count() <= 500)
            .ok_or_else(|| ApiError::bad_request("memo는 500자 이내여야 해요."))?.to_string(),
    };
    let created_at = match body.get("createdAt") {
        None => now_iso(),
        Some(v) => v.as_str().filter(|s| parse_iso8601_ms(s).is_some())
            .ok_or_else(|| ApiError::bad_request("createdAt 형식이 ISO-8601이 아니에요."))?.into(),
    };
    let (root_hash, rev_kind, rev_msg, dev_id) = state.storage.list_revisions(&actor.id, aid).ok()
        .and_then(|l| l.into_iter().find(|r| r.id == rev_id))
        .map(|r| (r.root_graph_hash, r.kind, r.message, r.device_id))
        .unwrap_or_else(|| (sha256_hex(format!("{aid}:{rev_id}").as_bytes()), "checkpoint".into(), None, "studio-ledger-v1".into()));

    let dto = with_ledger(state, ledger, false, |data| {
        let owner = match check_artifact_access(state, data, &actor, aid)? {
            Some(o) => o,
            None => { data.artifact_owners.insert(aid.into(), actor.id.clone()); actor.id.clone() }
        };
        if let Some(ex) = data.manuscript_snapshots.get(&id) {
            if ex.artifact_id != aid || ex.revision_id != rev_id {
                return Err(ApiError::conflict("manuscript_snapshot_conflict", "같은 id의 스냅샷이 다른 내용으로 이미 있어요.", None));
            }
            return Ok(snapshot_dto(ex));
        }
        let existing: Vec<_> = data.manuscript_snapshots.values().filter(|s| s.artifact_id == aid).collect();
        if existing.len() >= MAX_SNAPSHOTS_PER_ARTIFACT {
            return Err(ApiError::conflict("manuscript_snapshot_limit", "스냅샷은 아티팩트당 최대 60개까지 만들 수 있어요.", None));
        }
        let name = custom_name.unwrap_or_else(|| next_snapshot_name(existing.iter().map(|s| s.name.as_str())));
        let rec = ManuscriptSnapshotRecord {
            id: id.clone(), artifact_id: aid.into(), owner_id: owner, name, memo,
            revision_id: rev_id, root_graph_hash: root_hash, revision_kind: rev_kind,
            revision_message: rev_msg, device_id: dev_id, created_by: actor.id.clone(), created_at,
        };
        let out = snapshot_dto(&rec);
        data.manuscript_snapshots.insert(id, rec);
        Ok(out)
    })?;
    Ok(private_res(201, &dto))
}

fn update_snapshot_memo(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_aid: &str,
    raw_sid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId")?;
    let sid = require_entity_id(raw_sid, "snapshotId")?;
    let body = parse_json_object(req)?;
    let memo = body.get("memo").and_then(Value::as_str).filter(|s| s.chars().count() <= 500)
        .ok_or_else(|| ApiError::bad_request("memo는 500자 이내의 문자열이어야 해요."))?.to_string();
    let dto = with_ledger(state, ledger, false, |data| {
        let _ = check_artifact_access(state, data, &actor, aid)?;
        let snap = data.manuscript_snapshots.get_mut(sid).filter(|s| s.artifact_id == aid)
            .ok_or_else(|| ApiError::not_found("스냅샷을 찾을 수 없어요."))?;
        snap.memo = memo;
        Ok(snapshot_dto(snap))
    })?;
    Ok(private_res(200, &dto))
}

fn list_shares(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    ctx: &RequestContext,
    raw_aid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId")?;
    let list = with_ledger(state, ledger, true, |data| {
        let _ = check_artifact_access(state, data, &actor, aid)?;
        let mut rows: Vec<_> = data.version_shares.values().filter(|s| s.artifact_id == aid).collect();
        rows.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| b.id.cmp(&a.id)));
        Ok(rows.into_iter().map(share_dto).collect::<Vec<_>>())
    })?;
    Ok(private_res(200, &Value::Array(list)))
}

fn create_share(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_aid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId")?;
    let body = parse_json_object(req)?;
    let id = match body.get("id") {
        None => new_id("share"),
        Some(v) => require_entity_id(v.as_str().unwrap_or(""), "id")?.into(),
    };
    let snap_id = require_entity_id(body.get("snapshotId").and_then(Value::as_str).unwrap_or(""), "snapshotId")?.to_string();
    let (token, generated) = match body.get("token") {
        Some(v) => {
            let t = v.as_str().map(str::trim).unwrap_or("");
            if !is_valid_token(t) { return Err(ApiError::bad_request("token 형식이 올바르지 않아요.")); }
            (t.to_string(), None)
        }
        None => {
            let rnd = random_bytes(24).map_err(|_| database_unavailable_503("studio_project_graph"))?;
            let t = base64url_encode(&rnd);
            (t.clone(), Some(t))
        }
    };
    let permission = match body.get("permission") {
        None => "view",
        Some(v) => v.as_str().filter(|p| matches!(*p, "view" | "comment" | "edit"))
            .ok_or_else(|| ApiError::bad_request("permission 값이 올바르지 않아요."))?,
    };
    let exp_days = match body.get("expiresInDays") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let n = v.as_u64().filter(|&d| d <= 3_650).ok_or_else(|| ApiError::bad_request("expiresInDays는 0~3650 정수여야 해요."))?;
            (n > 0).then_some(n)
        }
    };
    let watermark = match body.get("watermark") {
        None => false,
        Some(Value::Bool(b)) => *b,
        _ => return Err(ApiError::bad_request("watermark는 불리언이어야 해요.")),
    };
    let password_hash = match body.get("password") {
        None | Some(Value::Null) => None,
        Some(Value::String(pw)) if !pw.is_empty() && pw.chars().count() <= 128 && !pw.contains('\0') => {
            Some(hash_share_password(pw)?)
        }
        _ => return Err(ApiError::bad_request("password는 1~128자여야 해요.")),
    };
    let token_hash = sha256_hex(token.as_bytes());
    let token_suffix = token[token.len().saturating_sub(4)..].to_string();
    let now_ms = unix_timestamp_ms();
    let exp_ms = exp_days.map(|d| now_ms.saturating_add(d.saturating_mul(86_400_000)));
    let mut dto = with_ledger(state, ledger, false, |data| {
        let _ = check_artifact_access(state, data, &actor, aid)?;
        let snap_name = data.manuscript_snapshots.get(&snap_id).filter(|s| s.artifact_id == aid)
            .map(|s| s.name.clone()).ok_or_else(|| ApiError::not_found("공유할 스냅샷을 찾을 수 없어요."))?;
        if let Some(ex) = data.version_shares.values().find(|s| s.token_hash == token_hash) {
            if ex.artifact_id != aid || ex.snapshot_id != snap_id {
                return Err(ApiError::conflict("version_share_token_conflict", "이 공유 토큰은 이미 다른 버전에 쓰이고 있어요.", None));
            }
            return Ok(share_dto(ex));
        }
        if data.version_shares.contains_key(&id) {
            return Err(ApiError::conflict("version_share_id_conflict", "같은 id의 공유 링크가 이미 있어요.", None));
        }
        let rec = VersionShareRecord {
            id: id.clone(), artifact_id: aid.into(), snapshot_id: snap_id, snapshot_name: snap_name,
            token_hash, token_suffix, permission: permission.into(), watermark, password_hash,
            created_by: actor.id.clone(), created_at: format_iso8601_utc(now_ms),
            expires_at: exp_ms.map(format_iso8601_utc), expires_at_ms: exp_ms, revoked_at: None,
        };
        let out = share_dto(&rec);
        data.version_shares.insert(id, rec);
        Ok(out)
    })?;
    if let (Some(gen), Some(obj)) = (generated, dto.as_object_mut()) {
        obj.insert("token".into(), json!(gen));
    }
    Ok(private_res(201, &dto))
}

fn revoke_share(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    ctx: &RequestContext,
    raw_aid: &str,
    raw_sid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let aid = require_entity_id(raw_aid, "artifactId")?;
    let sid = require_entity_id(raw_sid, "shareId")?;
    let dto = with_ledger(state, ledger, false, |data| {
        let art_owner = check_artifact_access(state, data, &actor, aid)?;
        let owner = data.version_shares.get(sid).filter(|s| s.artifact_id == aid)
            .map(|s| s.created_by.clone()).ok_or_else(|| ApiError::not_found("공유 링크를 찾을 수 없어요."))?;
        if !actor.is_admin && owner != actor.id && art_owner.as_deref() != Some(actor.id.as_str()) {
            return Err(ApiError::forbidden("이 공유 링크를 회수할 권한이 없어요."));
        }
        let share = data.version_shares.get_mut(sid).unwrap();
        if share.revoked_at.is_none() { share.revoked_at = Some(now_iso()); }
        Ok(share_dto(share))
    })?;
    Ok(private_res(200, &dto))
}

enum ResolveOutcome {
    Ok(Value),
    Missing,
    Revoked,
    Expired,
    PasswordRequired,
    PasswordInvalid,
    PasswordLocked(u64),
}

fn resolve_share(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    peer: Option<IpAddr>,
    raw_token: &str,
) -> Result<HttpResponse, ApiError> {
    let token = raw_token.trim();
    if !is_valid_token(token) {
        return Err(with_private_headers(ApiError::bad_request("공유 토큰 형식이 올바르지 않아요.")));
    }
    let token_hash = sha256_hex(token.as_bytes());
    let supplied_pw = req.single_header("x-version-share-password");
    let peer_ip = resolve_rate_limit_client_ip(req, peer, &state.config).unwrap_or_else(|| "unknown".into());
    let fail_key = sha256_hex(format!("{token_hash}\0{peer_ip}").as_bytes());
    let now_ms = unix_timestamp_ms();

    // 오답 카운터가 롤백되지 않도록 클로저는 항상 Ok(ResolveOutcome)을 반환해 WAL에 커밋한다.
    let outcome = with_ledger(state, ledger, false, |data| {
        let Some(share) = data.version_shares.values().find(|s| s.token_hash == token_hash).cloned() else {
            return Ok(ResolveOutcome::Missing);
        };
        if share.revoked_at.is_some() { return Ok(ResolveOutcome::Revoked); }
        if share.expires_at_ms.is_some_and(|exp| exp <= now_ms) { return Ok(ResolveOutcome::Expired); }
        if let Some(ref stored_hash) = share.password_hash {
            let Some(cand) = supplied_pw else { return Ok(ResolveOutcome::PasswordRequired); };
            if let Some(win) = data.version_share_password_failures.get(&fail_key) {
                if win.ends_at_ms > now_ms && win.failures >= PASSWORD_MAX_FAILURES {
                    return Ok(ResolveOutcome::PasswordLocked(win.ends_at_ms.saturating_sub(now_ms).div_ceil(1_000).max(1)));
                }
            }
            if !verify_share_password(cand, stored_hash) {
                if data.version_share_password_failures.get(&fail_key).is_none_or(|w| w.ends_at_ms <= now_ms) {
                    data.version_share_password_failures.remove(&fail_key);
                    data.version_share_password_failures.retain(|_, w| w.ends_at_ms > now_ms);
                    cap_map(&mut data.version_share_password_failures, MAX_FAILURE_WINDOWS);
                    data.version_share_password_failures.insert(fail_key.clone(), PasswordFailureWindow {
                        failures: 1, ends_at_ms: now_ms.saturating_add(PASSWORD_WINDOW_MS),
                    });
                } else if let Some(w) = data.version_share_password_failures.get_mut(&fail_key) {
                    w.failures = w.failures.saturating_add(1);
                }
                return Ok(ResolveOutcome::PasswordInvalid);
            }
            data.version_share_password_failures.remove(&fail_key);
        }
        let Some(snap) = data.manuscript_snapshots.get(&share.snapshot_id) else {
            return Ok(ResolveOutcome::Missing);
        };
        Ok(ResolveOutcome::Ok(json!({
            "kind": "ok", "permission": share.permission, "watermark": share.watermark,
            "workId": format!("work-{}", share.artifact_id), "projectId": format!("project-{}", share.artifact_id),
            "artifactId": share.artifact_id, "artifactTitle": snap.name, "workTitle": snap.name,
            "snapshot": snapshot_dto(snap),
            "revision": {
                "id": snap.revision_id, "artifactId": snap.artifact_id, "kind": snap.revision_kind,
                "parentIds": [], "rootGraphHash": snap.root_graph_hash,
                "operationFirst": Value::Null, "operationLast": Value::Null,
                "createdBy": snap.created_by, "deviceId": snap.device_id,
                "createdAt": snap.created_at, "message": snap.revision_message,
            },
        })))
    })?;

    match outcome {
        ResolveOutcome::Ok(body) => Ok(private_res(200, &body)),
        ResolveOutcome::Missing => Err(with_private_headers(err_code(404, "version_share_not_found", "공유 링크를 찾을 수 없어요."))),
        ResolveOutcome::Revoked => Err(with_private_headers(err_code(410, "version_share_revoked", "회수된 공유 링크예요. 공유한 사람에게 새 링크를 요청해 주세요."))),
        ResolveOutcome::Expired => Err(with_private_headers(err_code(410, "version_share_expired", "만료된 공유 링크예요. 공유한 사람에게 새 링크를 요청해 주세요."))),
        ResolveOutcome::PasswordRequired => Err(with_private_headers(ApiError::unauthorized(Some("version_share_password_required"), "이 링크는 비밀번호가 필요해요."))),
        ResolveOutcome::PasswordInvalid => Err(with_private_headers(ApiError::unauthorized(Some("version_share_password_invalid"), "비밀번호가 맞지 않아요."))),
        ResolveOutcome::PasswordLocked(secs) => {
            let mut e = ApiError::new(429, json!({
                "statusCode": 429, "error": "Too Many Requests",
                "code": "version_share_password_locked",
                "message": "비밀번호를 여러 번 틀려 잠시 잠겼어요. 잠시 후 다시 시도해 주세요.",
                "retryAfterSeconds": secs,
            }));
            e.headers.push(("Retry-After".into(), secs.to_string()));
            Err(with_private_headers(e))
        }
    }
}
