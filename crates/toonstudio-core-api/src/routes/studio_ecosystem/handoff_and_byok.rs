#![forbid(unsafe_code)]
//! 납품 권리 확인서(SHA-256), 무가입 외부 검수 링크(해시 저장·핀), 작업방 BYOK 정책 핸들러.
//!
//! ## PG17 영속화 공백 (마이그레이션 `0001..0171` 대조 완료 — PR `#4246` 이후 별도 마이그레이션 필요)
//! 현재 마이그레이션(`0001..0171`)에는 아래 3개 영속 테이블이 존재하지 않는다(NestJS도 인메모리 `Map` 사용):
//! - **BYOK 정책:** `studio_ecosystem_byok_policy` 제안 스펙
//!   - `workspace_id text PRIMARY KEY REFERENCES production_team_workspace(id) ON DELETE CASCADE`
//!   - `owner_user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT`
//!   - `enabled boolean NOT NULL DEFAULT false`
//!   - `provider text NOT NULL CHECK (provider IN ('openai', 'anthropic', 'gemini', 'local'))`
//!   - `masked_key_hint text CHECK (masked_key_hint IS NULL OR (char_length(masked_key_hint) <= 9 AND masked_key_hint ~ '^\\*{4}-[A-Za-z0-9X]{4}$'))`
//!   - `platform_token_charge_krw integer NOT NULL DEFAULT 0 CHECK (platform_token_charge_krw = 0)`
//!   - `version integer NOT NULL DEFAULT 1 CHECK (version > 0)`
//!   - `updated_at timestamptz NOT NULL DEFAULT now()` (`REVOKE ALL FROM PUBLIC`)
//! - **납품 권리 확인서:** `studio_ecosystem_rights_certificate` (동일 `0001..0171` 부재; `certificate_id PK`, `issuer_user_id FK`, `sha256_digest`, `verified_assets jsonb`, `issued_at timestamptz`)
//! - **외부 검수 링크·핀:** `studio_ecosystem_guest_review_link` / `studio_ecosystem_guest_review_pin` (동일 부재; `token_hash PK`, `workspace_id FK`, `status`, `expires_at timestamptz`)
//!
//! 따라서 PG17 테이블 생성 전까지 인메모리 위장 영속화나 미적용 마이그레이션을 추가하지 않는다.

use std::collections::HashSet;
use std::sync::Mutex;

use serde::Serialize;
use serde_json::{json, Value};

use super::types::{
    DeliveryRightsCertificateRecord, GuestReviewPinEntry, StoredByokPolicy, StoredGuestReviewLink,
    StudioEcosystemLedger, VerifiedAssetEntry, ASSET_CATEGORIES, BYOK_PROVIDERS,
    GUEST_REVIEW_PIN_MAX_ENTRIES, HANDOFF_PROOF_STORE_MAX_ENTRIES,
};
use super::{
    bounded_integer, bounded_text, conflict_error, no_store_json, now_iso, parse_json_object,
    random_hex, require_actor, service_unavailable, with_ledger,
};
use crate::crypto::{
    base64url_encode, constant_time_eq, format_iso8601_utc, parse_iso8601_ms, random_bytes,
    sha256_hex, unix_timestamp_ms,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::{studio_ecosystem_byok as pg_byok, PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const DEFAULT_BYOK_UPDATED_AT: &str = "2026-11-26T00:00:00.000Z";
const BYOK_CAPABILITY: &str = "studio-ecosystem";
const BYOK_CACHE_CONTROL: &str = "private, no-store, max-age=0";

fn byok_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", BYOK_CACHE_CONTROL);
    res
}

fn byok_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), BYOK_CACHE_CONTROL.into()));
    err
}

fn map_byok_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(code.as_deref().unwrap_or("conflict"), &message, details),
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503(BYOK_CAPABILITY)
        }
    };
    byok_no_store_err(mapped)
}

fn verify_pg17_byok_owner(
    pool: Option<&PgRwPool>,
    actor: &str,
    workspace_id: &str,
) -> Result<bool, ApiError> {
    let Some(pool) = pool else {
        return Err(byok_no_store_err(database_unavailable_503(BYOK_CAPABILITY)));
    };
    let verified = pg_byok::verify_workspace_owner(pool, actor, workspace_id)
        .map_err(map_byok_pg_rw_error)?;
    if !verified {
        return Err(byok_no_store_err(database_unavailable_503(BYOK_CAPABILITY)));
    }
    Ok(true)
}

fn resolve_byok_owner_for_mode(
    state: &CoreState,
    pg17_enabled: bool,
    pg17_pool: Option<&PgRwPool>,
    actor: &str,
    workspace_id_param: &str,
) -> Result<(String, bool), ApiError> {
    if pg17_enabled {
        let verified = verify_pg17_byok_owner(pg17_pool, actor, workspace_id_param)?;
        let clean_id = pg_byok::normalize_workspace_id(workspace_id_param)
            .map_err(map_byok_pg_rw_error)?;
        return Ok((clean_id, verified));
    }
    let clean_id = bounded_text(
        Some(&Value::String(workspace_id_param.to_string())),
        "작업방 ID",
        128,
        true,
    )
    .map_err(byok_no_store_err)?;
    let verified = verify_pg_workspace_owner(state, actor, &clean_id).map_err(byok_no_store_err)?;
    Ok((clean_id, verified))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CertificateDigestInput<'a> {
    issuer_user_id: &'a str,
    work_title: &'a str,
    episode_label: &'a str,
    creator_name: &'a str,
    zero_unauthorized_ai_confirmed: bool,
    attestation_basis: &'a str,
    assets: &'a [VerifiedAssetEntry],
    issued_at: &'a str,
}

fn assert_store_capacity(size: usize, has_key: bool, label: &str) -> Result<(), ApiError> {
    if !has_key && size >= HANDOFF_PROOF_STORE_MAX_ENTRIES {
        return Err(service_unavailable(&format!(
            "{label} 저장 공간이 가득 차 지금은 새로 만들 수 없어요."
        )));
    }
    Ok(())
}

pub(crate) fn mask_key_hint(raw_hint: Option<&Value>) -> Result<Option<String>, ApiError> {
    let Some(raw) = raw_hint.and_then(Value::as_str) else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > 128 {
        return Err(ApiError::bad_request(
            "키 힌트는 마지막 네 자리만 입력해 주세요.",
        ));
    }
    let chars: Vec<char> = trimmed.chars().collect();
    let tail_start = chars.len().saturating_sub(4);
    let mut masked = String::with_capacity(4);
    let tail_len = chars.len() - tail_start;
    for _ in 0..4usize.saturating_sub(tail_len) {
        masked.push('X');
    }
    for &ch in &chars[tail_start..] {
        if ch.is_ascii_alphanumeric() {
            masked.push(ch);
        } else {
            masked.push('X');
        }
    }
    Ok(Some(format!("****-{masked}")))
}

fn to_guest_view(link: &StoredGuestReviewLink, include_token: Option<&str>) -> Value {
    match include_token {
        Some(token) => json!({
            "token": token,
            "workspaceId": link.workspace_id,
            "episodeCutLabel": link.episode_cut_label,
            "status": link.status,
            "expiresAt": link.expires_at,
            "pins": link.pins,
            "createdAt": link.created_at,
        }),
        None => json!({
            "workspaceId": link.workspace_id,
            "episodeCutLabel": link.episode_cut_label,
            "status": link.status,
            "expiresAt": link.expires_at,
            "pins": link.pins,
            "createdAt": link.created_at,
        }),
    }
}

fn to_byok_view(policy: &StoredByokPolicy) -> Value {
    json!({
        "workspaceId": policy.workspace_id,
        "enabled": policy.enabled,
        "provider": policy.provider,
        "maskedKeyHint": policy.masked_key_hint,
        "platformTokenChargeKrw": 0,
        "updatedAt": policy.updated_at,
    })
}

fn default_byok_view(workspace_id: &str) -> Value {
    json!({
        "workspaceId": workspace_id,
        "enabled": false,
        "provider": "local",
        "maskedKeyHint": Value::Null,
        "platformTokenChargeKrw": 0,
        "updatedAt": DEFAULT_BYOK_UPDATED_AT,
    })
}

pub(super) fn handle_issue_rights_certificate(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let issuer_user_id = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let work_title = bounded_text(body.get("workTitle"), "작품명", 120, true)?;
    let episode_label = bounded_text(body.get("episodeLabel"), "회차", 80, true)?;
    let creator_name = bounded_text(body.get("creatorName"), "작성자", 80, true)?;
    if body.get("zeroUnauthorizedAiConfirmed") != Some(&Value::Bool(true)) {
        return Err(ApiError::bad_request(
            "무단 학습·미허가 생성물 미혼입 확인이 필요해요.",
        ));
    }
    let Some(raw_assets) = body.get("verifiedAssets").and_then(Value::as_array) else {
        return Err(ApiError::bad_request(
            "소재 목록은 200개 이내로 입력해 주세요.",
        ));
    };
    if raw_assets.len() > 200 {
        return Err(ApiError::bad_request(
            "소재 목록은 200개 이내로 입력해 주세요.",
        ));
    }

    let mut seen_names = HashSet::with_capacity(raw_assets.len());
    let mut assets = Vec::with_capacity(raw_assets.len());
    for raw in raw_assets {
        let obj = raw.as_object();
        let asset_name = bounded_text(obj.and_then(|m| m.get("assetName")), "소재명", 160, true)?;
        let license_type = bounded_text(
            obj.and_then(|m| m.get("licenseType")),
            "사용권 종류",
            120,
            true,
        )?;
        let Some(cat) = obj.and_then(|m| m.get("category")).and_then(Value::as_str) else {
            return Err(ApiError::bad_request("소재 종류를 확인해 주세요."));
        };
        if !ASSET_CATEGORIES.contains(&cat) {
            return Err(ApiError::bad_request("소재 종류를 확인해 주세요."));
        }
        if obj.and_then(|m| m.get("licenseVerified")) != Some(&Value::Bool(true)) {
            return Err(ApiError::bad_request(&format!(
                "사용권 미확인 소재({asset_name})가 남아 확인서를 발급할 수 없어요."
            )));
        }
        if !seen_names.insert(asset_name.clone()) {
            return Err(ApiError::bad_request(&format!(
                "소재({asset_name})가 중복됐어요."
            )));
        }
        assets.push(VerifiedAssetEntry {
            asset_name,
            category: cat.to_string(),
            license_type,
            license_verified: true,
        });
    }

    let issued_at = now_iso();
    let digest_input = CertificateDigestInput {
        issuer_user_id: &issuer_user_id,
        work_title: &work_title,
        episode_label: &episode_label,
        creator_name: &creator_name,
        zero_unauthorized_ai_confirmed: true,
        attestation_basis: "issuer-declared",
        assets: &assets,
        issued_at: &issued_at,
    };
    let canonical = serde_json::to_string(&digest_input)
        .map_err(|_| ApiError::bad_request("확인서 직렬화에 실패했어요."))?;
    let sha256_digest = sha256_hex(canonical.as_bytes());
    let certificate_id = format!("cert_{}", &sha256_digest[..32]);
    let short_verify_code = sha256_digest[..8].to_ascii_uppercase();

    let record = DeliveryRightsCertificateRecord {
        certificate_id: certificate_id.clone(),
        issuer_user_id,
        work_title,
        episode_label,
        creator_name,
        asset_count: assets.len(),
        verified_assets: assets,
        zero_unauthorized_ai_confirmed: true,
        attestation_basis: "issuer-declared".to_string(),
        sha256_digest,
        short_verify_code,
        issued_at,
    };

    let val = with_ledger(state, ledger, false, |data| {
        assert_store_capacity(
            data.certificates.len(),
            data.certificates.contains_key(&certificate_id),
            "납품 권리 확인서",
        )?;
        data.certificates.insert(certificate_id, record.clone());
        Ok(json!(record))
    })?;
    Ok(no_store_json(201, &val))
}

pub(super) fn handle_verify_rights_certificate(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_object(req)?;
    let cert_id = bounded_text(body.get("certificateId"), "확인서 식별자", 80, true)?;
    let expected = body
        .get("digest")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();

    let val = with_ledger(state, ledger, true, |data| {
        let Some(cert) = data.certificates.get(&cert_id) else {
            return Err(ApiError::not_found(
                "발급된 납품 권리 확인서를 찾을 수 없어요.",
            ));
        };
        let hex_ok = expected.len() == 64
            && expected
                .bytes()
                .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
        let valid = hex_ok
            && constant_time_eq(cert.sha256_digest.as_bytes(), expected.as_bytes());
        Ok(json!({ "valid": valid, "certificate": cert }))
    })?;
    Ok(no_store_json(201, &val))
}

fn prune_expired_guest_links(data: &mut StudioEcosystemLedger, now_ms: i64) {
    data.guest_links.retain(|_, link| {
        parse_iso8601_ms(&link.expires_at).is_some_and(|exp| exp > now_ms)
    });
}

fn find_active_guest_link<'a>(
    data: &'a mut StudioEcosystemLedger,
    raw_token: &str,
    now_ms: i64,
) -> Result<&'a mut StoredGuestReviewLink, ApiError> {
    let token_hash = sha256_hex(raw_token.as_bytes());
    let Some(link) = data.guest_links.get_mut(&token_hash) else {
        return Err(ApiError::not_found("유효하지 않은 외부 검수 링크예요."));
    };
    if link.status != "active" {
        return Err(ApiError::forbidden("회수된 외부 검수 링크예요."));
    }
    if parse_iso8601_ms(&link.expires_at).is_none_or(|exp| exp <= now_ms) {
        return Err(ApiError::forbidden("열람 기한이 만료된 외부 검수 링크예요."));
    }
    Ok(link)
}

pub(super) fn handle_create_guest_link(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let created_by = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let workspace_id = bounded_text(body.get("workspaceId"), "작업방 ID", 128, true)?;
    let episode_cut_label = bounded_text(body.get("episodeCutLabel"), "검수 대상", 160, true)?;
    let ttl_hours = match body.get("ttlHours") {
        None => 48_u64,
        Some(v) => bounded_integer(Some(v), "열람 기한(시간)", 1, 168)? as u64,
    };
    let rand = random_bytes(32)
        .map_err(|_| service_unavailable("보안 난수 생성기를 사용할 수 없어요."))?;
    let token = format!("grv_{}", base64url_encode(&rand));
    let token_hash = sha256_hex(token.as_bytes());
    let now_ms = unix_timestamp_ms();
    let expires_ms = now_ms.saturating_add(ttl_hours * 3_600_000);

    let stored = StoredGuestReviewLink {
        token_hash: token_hash.clone(),
        workspace_id,
        episode_cut_label,
        created_by_user_id: created_by,
        status: "active".to_string(),
        expires_at: format_iso8601_utc(expires_ms),
        pins: Vec::new(),
        created_at: format_iso8601_utc(now_ms),
    };

    let val = with_ledger(state, ledger, false, |data| {
        prune_expired_guest_links(data, now_ms as i64);
        assert_store_capacity(data.guest_links.len(), false, "외부 검수 링크")?;
        let view = to_guest_view(&stored, Some(&token));
        data.guest_links.insert(token_hash, stored);
        Ok(view)
    })?;
    Ok(no_store_json(201, &val))
}

pub(super) fn handle_get_guest_session(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_object(req)?;
    let raw_token = bounded_text(body.get("token"), "외부 검수 링크", 160, true)?;
    let now_ms = unix_timestamp_ms() as i64;
    let val = with_ledger(state, ledger, true, |data| {
        let link = find_active_guest_link(data, &raw_token, now_ms)?;
        Ok(to_guest_view(link, None))
    })?;
    Ok(no_store_json(201, &val))
}

pub(super) fn handle_submit_guest_pin(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_object(req)?;
    let raw_token = bounded_text(body.get("token"), "외부 검수 링크", 160, true)?;
    let reviewer_raw = bounded_text(body.get("reviewerLabel"), "검수자 이름", 60, false)?;
    let cut_number = bounded_integer(body.get("cutNumber"), "컷 번호", 1, 100_000)? as u32;
    let note_ko = bounded_text(body.get("noteKo"), "수정 요청 내용", 2_000, true)?;
    let mandatory = body.get("mandatory") != Some(&Value::Bool(false));
    let now_ms = unix_timestamp_ms() as i64;

    let val = with_ledger(state, ledger, false, |data| {
        let link = find_active_guest_link(data, &raw_token, now_ms)?;
        if link.pins.len() >= GUEST_REVIEW_PIN_MAX_ENTRIES {
            return Err(conflict_error(
                "이 검수 링크에 남길 수 있는 수정 요청 수를 넘었어요.",
            ));
        }
        link.pins.push(GuestReviewPinEntry {
            pin_id: format!("gpin_{}", random_hex(12)),
            reviewer_label: if reviewer_raw.is_empty() {
                "외부 검수자".to_string()
            } else {
                reviewer_raw
            },
            cut_number,
            note_ko,
            mandatory,
            created_at: now_iso(),
        });
        Ok(to_guest_view(link, None))
    })?;
    Ok(no_store_json(201, &val))
}

pub(super) fn handle_revoke_guest_link(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let raw_token = bounded_text(body.get("token"), "외부 검수 링크", 160, true)?;
    let token_hash = sha256_hex(raw_token.as_bytes());

    let val = with_ledger(state, ledger, false, |data| {
        let Some(link) = data.guest_links.get_mut(&token_hash) else {
            return Err(ApiError::not_found("유효하지 않은 외부 검수 링크예요."));
        };
        if link.created_by_user_id != actor {
            return Err(ApiError::forbidden("링크를 만든 사람만 회수할 수 있어요."));
        }
        link.status = "revoked".to_string();
        Ok(to_guest_view(link, None))
    })?;
    Ok(no_store_json(201, &val))
}

fn verify_pg_workspace_owner(
    state: &CoreState,
    actor: &str,
    workspace_id: &str,
) -> Result<bool, ApiError> {
    let Some(pg) = state.pg_read.as_deref() else {
        return Ok(false);
    };
    let unavailable = || database_unavailable_503("studio_ecosystem.byok");
    let user_row = pg
        .query_opt(
            r#"SELECT id::text FROM "user" WHERE id::text = $1 AND status = 'active'"#,
            &[&actor],
        )
        .map_err(|_| unavailable())?;
    if user_row.is_none() {
        return Err(ApiError::forbidden("유효한 로그인이 필요해요."));
    }
    let ws_row = pg
        .query_opt(
            r#"SELECT w.owner_user_id::text, m.role::text
               FROM production_team_workspace w
               JOIN production_team_member m ON m.workspace_id = w.id AND m.user_id::text = $1
               WHERE w.id::text = $2"#,
            &[&actor, &workspace_id],
        )
        .map_err(|_| unavailable())?;
    let Some(row) = ws_row else {
        return Err(ApiError::not_found("접근 가능한 워크스페이스가 없어요."));
    };
    let owner_user_id: String = row.try_get(0).map_err(|_| unavailable())?;
    let role: String = row.try_get(1).map_err(|_| unavailable())?;
    if role != "owner" || owner_user_id != actor {
        return Err(ApiError::forbidden(
            "작업방 소유자만 이 설정을 관리할 수 있어요.",
        ));
    }
    Ok(true)
}

fn assert_standalone_workspace_owner(
    state: &CoreState,
    data: &StudioEcosystemLedger,
    actor: &str,
    workspace_id: &str,
) -> Result<(), ApiError> {
    let stored_user = state.storage.find_user_by_id(actor);
    if stored_user.as_ref().is_some_and(|u| u.status != "active") {
        return Err(ApiError::forbidden("유효한 로그인이 필요해요."));
    }
    if let Some(explicit_owner) = data.workspace_owners.get(workspace_id) {
        if explicit_owner != actor {
            return Err(ApiError::forbidden(
                "작업방 소유자만 이 설정을 관리할 수 있어요.",
            ));
        }
        return Ok(());
    }
    if let Some(existing) = data.byok_policies.get(workspace_id) {
        if existing.owner_user_id == actor
            || data.is_studio_owner_for_workspace(actor, workspace_id)
        {
            return Ok(());
        }
        return Err(ApiError::forbidden(
            "작업방 소유자만 이 설정을 관리할 수 있어요.",
        ));
    }
    if data.is_studio_owner_for_workspace(actor, workspace_id) {
        return Ok(());
    }
    if stored_user
        .as_ref()
        .is_some_and(|u| u.status == "active" && matches!(u.role.as_str(), "admin" | "operator"))
    {
        return Ok(());
    }
    Err(ApiError::forbidden(
        "작업방 소유자만 이 설정을 관리할 수 있어요.",
    ))
}

pub(super) fn handle_get_byok_policy(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    ctx: &RequestContext,
    workspace_id_param: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx).map_err(byok_no_store_err)?;
    let (clean_id, pg_verified) = resolve_byok_owner_for_mode(
        state,
        state.config.is_pg17_domain_enabled(BYOK_CAPABILITY),
        state.pg_rw.as_deref(),
        &actor,
        workspace_id_param,
    )?;
    let val = with_ledger(state, ledger, true, |data| {
        if !pg_verified {
            assert_standalone_workspace_owner(state, data, &actor, &clean_id)?;
        }
        match data.byok_policies.get(&clean_id) {
            Some(existing)
                if existing.owner_user_id == actor
                    || (!pg_verified
                        && !data.workspace_owners.contains_key(&clean_id)
                        && data.is_studio_owner_for_workspace(&actor, &clean_id)) =>
            {
                Ok(to_byok_view(existing))
            }
            _ => Ok(default_byok_view(&clean_id)),
        }
    })
    .map_err(byok_no_store_err)?;
    Ok(byok_no_store_json(200, &val))
}

pub(super) fn handle_configure_byok_policy(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    workspace_id_param: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx).map_err(byok_no_store_err)?;
    // 본문 workspaceId 대신 검증된 경로 workspaceId를 정본으로 사용하고, 본문 파싱 전에 소유권을 검증한다.
    let (clean_id, pg_verified) = resolve_byok_owner_for_mode(
        state,
        state.config.is_pg17_domain_enabled(BYOK_CAPABILITY),
        state.pg_rw.as_deref(),
        &actor,
        workspace_id_param,
    )?;
    if !pg_verified {
        with_ledger(state, ledger, true, |data| {
            assert_standalone_workspace_owner(state, data, &actor, &clean_id)
        })
        .map_err(byok_no_store_err)?;
    }
    let body = parse_json_object(req).map_err(byok_no_store_err)?;
    let Some(enabled) = body.get("enabled").and_then(Value::as_bool) else {
        return Err(byok_no_store_err(ApiError::bad_request(
            "자체 AI 키 설정을 확인해 주세요.",
        )));
    };
    let Some(provider) = body.get("provider").and_then(Value::as_str) else {
        return Err(byok_no_store_err(ApiError::bad_request(
            "자체 AI 키 설정을 확인해 주세요.",
        )));
    };
    if !BYOK_PROVIDERS.contains(&provider) {
        return Err(byok_no_store_err(ApiError::bad_request(
            "자체 AI 키 설정을 확인해 주세요.",
        )));
    }
    let masked_key_hint = if enabled {
        mask_key_hint(body.get("keyTailHint")).map_err(byok_no_store_err)?
    } else {
        None
    };

    let val = with_ledger(state, ledger, false, |data| {
        if !pg_verified {
            assert_standalone_workspace_owner(state, data, &actor, &clean_id)?;
        }
        assert_store_capacity(
            data.byok_policies.len(),
            data.byok_policies.contains_key(&clean_id),
            "자체 AI 키 정책",
        )?;
        let existing_owner = data
            .byok_policies
            .get(&clean_id)
            .map(|existing| existing.owner_user_id.clone());
        let owner_user_id = if pg_verified
            || data
                .workspace_owners
                .get(&clean_id)
                .is_some_and(|explicit| explicit == &actor)
        {
            actor
        } else {
            existing_owner.unwrap_or(actor)
        };
        let stored = StoredByokPolicy {
            workspace_id: clean_id.clone(),
            owner_user_id,
            enabled,
            provider: provider.to_string(),
            masked_key_hint,
            platform_token_charge_krw: 0,
            updated_at: now_iso(),
        };
        let view = to_byok_view(&stored);
        data.byok_policies.insert(clean_id, stored);
        Ok(view)
    })
    .map_err(byok_no_store_err)?;
    Ok(byok_no_store_json(201, &val))
}

#[cfg(test)]
mod tests {
    use std::net::TcpListener;

    use super::*;
    use crate::http_types::HttpMethod;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::routes::studio_ecosystem::tests::{header_val, make_ctx, make_harness, make_req};

    fn err_header<'a>(err: &'a ApiError, name: &str) -> Option<&'a str> {
        err.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    fn closed_port_pool(secret: &str) -> PgRwPool {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("postgres://byok:{secret}@127.0.0.1:{port}/app?sslmode=disable"),
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap()
    }

    #[test]
    fn pg17_byok_fails_closed_without_standalone_fallback_and_sets_no_store() {
        let (state, ledger, runtime) = make_harness();
        ledger.lock().unwrap().set_workspace_owner("ws-pg17", "owner-1");

        let no_pool = resolve_byok_owner_for_mode(&state, true, None, "owner-1", "ws-pg17")
            .unwrap_err();
        assert_eq!((no_pool.status, no_pool.body["code"].as_str()), (503, Some("DATABASE_UNAVAILABLE")));
        assert_eq!(no_pool.body["capability"], BYOK_CAPABILITY);
        assert_eq!(err_header(&no_pool, "cache-control"), Some(BYOK_CACHE_CONTROL));

        let secret = "byokHiddenPw777";
        let pool = closed_port_pool(secret);
        let db_down = resolve_byok_owner_for_mode(&state, true, Some(&pool), "owner-1", "ws-pg17")
            .unwrap_err();
        assert_eq!((db_down.status, db_down.body["code"].as_str()), (503, Some("DATABASE_UNAVAILABLE")));
        assert!(!db_down.body.to_string().contains(secret));
        assert_eq!(err_header(&db_down, "cache-control"), Some(BYOK_CACHE_CONTROL));

        let bad_ws = resolve_byok_owner_for_mode(&state, true, Some(&pool), "owner-1", "ws\nbad")
            .unwrap_err();
        assert_eq!((bad_ws.status, err_header(&bad_ws, "cache-control")), (400, Some(BYOK_CACHE_CONTROL)));

        let bad_req = make_req(HttpMethod::Post, "/api/studio-ecosystem/handoff/byok/ws-pg17", vec![], Some(json!({ "enabled": "invalid" })));
        let unauth_err = handle_configure_byok_policy(&state, &ledger, &bad_req, &make_ctx(None), "ws-pg17")
            .err().expect("expected 401");
        assert_eq!((unauth_err.status, err_header(&unauth_err, "cache-control")), (401, Some(BYOK_CACHE_CONTROL)));

        let forb_err = handle_configure_byok_policy(&state, &ledger, &bad_req, &make_ctx(Some("stranger-1")), "ws-pg17")
            .err().expect("expected 403");
        assert_eq!((forb_err.status, err_header(&forb_err, "cache-control")), (403, Some(BYOK_CACHE_CONTROL)));

        let ok_get = handle_get_byok_policy(&state, &ledger, &make_ctx(Some("owner-1")), "ws-pg17").unwrap();
        assert_eq!((ok_get.status, header_val(&ok_get, "cache-control")), (200, Some(BYOK_CACHE_CONTROL)));

        let mapped_forb = map_byok_pg_rw_error(PgRwError::Forbidden("denied".into()));
        assert_eq!((mapped_forb.status, err_header(&mapped_forb, "cache-control")), (403, Some(BYOK_CACHE_CONTROL)));
        assert_eq!(map_byok_pg_rw_error(PgRwError::NotFound("missing".into())).status, 404);
        let mapped_unavail = map_byok_pg_rw_error(PgRwError::Unavailable(format!("postgres://u:{secret}@host/db")));
        assert_eq!(mapped_unavail.status, 503);
        assert!(!mapped_unavail.body.to_string().contains(secret));
        runtime.shutdown();
    }
}
