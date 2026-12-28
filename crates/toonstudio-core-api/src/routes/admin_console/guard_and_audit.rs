#![forbid(unsafe_code)]
//! 관리자 콘솔 fail-closed 인증·권한 계층, 감사 로그, 공용 입력 파서 및 CSV/캐시 응답 유틸리티.

use std::collections::{BTreeMap, BTreeSet};
use std::net::IpAddr;

use serde_json::{json, Map, Value};

use super::types::{
    is_session_valid_for_epoch, sync_user_from_storage, AdminConsoleLedger, AuditLogRecord,
    UserAdminOverlay, MAX_AUDIT_LOGS,
};
use crate::crypto::{parse_iso8601_ms, random_uuid_v4, sha256_hex};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

pub(super) const CACHE_NO_STORE: &str = "no-store, max-age=0";
pub(super) const CACHE_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
pub(super) const DAY_MS: u64 = 24 * 60 * 60 * 1_000;

#[derive(Debug, Clone)]
pub(super) struct AdminActor {
    pub id: String,
    pub name: Option<String>,
    pub email: Option<String>,
    pub role: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum AdminAccessTier {
    Staff,
    AdminMutation,
    MemberMutationAdmin,
    CloudWorkboardAdmin,
    AiOpsRead,
    AiOpsWrite,
}

#[derive(Debug, Clone)]
pub(super) struct ResolvedUserView {
    pub id: String,
    pub name: Option<String>,
    pub email: String,
    pub bio: Option<String>,
    pub role: String,
    pub status: String,
    pub is_test_account: bool,
    pub suspended_at: Option<String>,
    pub suspension_reason: Option<String>,
    pub deleted_at: Option<String>,
    pub merged_into_user_id: Option<String>,
    pub created_at: Option<String>,
    pub linked_providers: Vec<String>,
    pub has_creator_profile: bool,
}

pub(super) fn normalize_role(raw: &str) -> &'static str {
    match raw.to_ascii_lowercase().as_str() {
        "admin" => "admin",
        "operator" => "operator",
        "creator" => "creator",
        _ => "user",
    }
}

pub(super) fn parse_role_strict(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "admin" => Some("admin"),
        "operator" => Some("operator"),
        "creator" => Some("creator"),
        "user" => Some("user"),
        _ => None,
    }
}

pub(super) fn normalize_member_status(raw: &str) -> &'static str {
    match raw.to_ascii_lowercase().as_str() {
        "suspended" => "suspended",
        "deleted" => "deleted",
        "merged" => "merged",
        _ => "active",
    }
}

pub(super) fn parse_member_status(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "active" => Some("active"),
        "suspended" => Some("suspended"),
        "deleted" => Some("deleted"),
        "merged" => Some("merged"),
        _ => None,
    }
}

pub(super) fn parse_revenue_status(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "pending" => Some("pending"),
        "approved" => Some("approved"),
        "paid" => Some("paid"),
        "rejected" => Some("rejected"),
        "revoked" => Some("revoked"),
        _ => None,
    }
}

pub(super) fn revenue_status_label(status: &str) -> &'static str {
    match status {
        "pending" => "대기",
        "approved" => "승인",
        "paid" => "지급",
        "rejected" => "거절",
        _ => "회수",
    }
}

pub(super) fn forbidden_with_error(msg: &str) -> ApiError {
    ApiError::new(
        403,
        json!({ "statusCode": 403, "error": msg, "message": msg }),
    )
}

pub(super) fn bad_request_with_error(msg: &str) -> ApiError {
    ApiError::new(
        400,
        json!({ "statusCode": 400, "error": msg, "message": msg }),
    )
}

pub(super) fn require_admin_actor(
    state: &CoreState,
    ledger: &AdminConsoleLedger,
    ctx: &RequestContext,
    tier: AdminAccessTier,
) -> Result<AdminActor, ApiError> {
    let anon_msg = match tier {
        AdminAccessTier::AiOpsRead | AdminAccessTier::AiOpsWrite => "관리자 로그인이 필요해요.",
        _ => "로그인이 필요해요.",
    };
    let Some(session) = ctx.auth_user.as_ref() else {
        return Err(ApiError::forbidden(anon_msg));
    };
    let uid = session.user_id.as_str();
    if uid.trim().is_empty() || uid.len() > 256 {
        return Err(ApiError::forbidden(anon_msg));
    }
    if !state.storage.is_ready() {
        return Err(database_unavailable_503(AdminConsoleLedger::NAME));
    }

    let stored = state.storage.find_user_by_id(uid);
    let overlay = ledger.user_overlays.get(uid);
    let Some(user) = stored else {
        return Err(match tier {
            AdminAccessTier::CloudWorkboardAdmin => {
                ApiError::forbidden("활성 관리자 계정만 개인 작업 보드를 사용할 수 있어요.")
            }
            AdminAccessTier::AiOpsRead => ApiError::forbidden("관리자 권한을 확인할 수 없어요."),
            AdminAccessTier::AiOpsWrite => {
                ApiError::forbidden("운영 보드 수정은 관리자만 할 수 있어요.")
            }
            _ => ApiError::forbidden("사용자 정보를 확인할 수 없어요."),
        });
    };

    if user.session_version.max(1) != session.session_version.max(1)
        || !is_session_valid_for_epoch(ledger, uid, session.session_version)
    {
        return Err(ApiError::forbidden("유효한 로그인 세션이 필요해요."));
    }

    let merged = state.auth_extended.is_user_merged(uid)
        || overlay.and_then(|o| o.merged_into_user_id.as_deref()).is_some();
    let effective_status = if merged {
        "merged"
    } else {
        normalize_member_status(
            overlay
                .and_then(|o| o.status.as_deref())
                .unwrap_or(user.status.as_str()),
        )
    };
    let effective_role = normalize_role(
        overlay
            .and_then(|o| o.role.as_deref())
            .unwrap_or(user.role.as_str()),
    );

    if effective_status != "active" {
        return Err(match tier {
            AdminAccessTier::CloudWorkboardAdmin => {
                ApiError::forbidden("활성 관리자 계정만 개인 작업 보드를 사용할 수 있어요.")
            }
            AdminAccessTier::AiOpsRead => ApiError::forbidden("관리자 권한을 확인할 수 없어요."),
            AdminAccessTier::AiOpsWrite => {
                ApiError::forbidden("운영 보드 수정은 관리자만 할 수 있어요.")
            }
            _ => ApiError::forbidden("비활성 계정은 관리자 권한을 사용할 수 없어요."),
        });
    }

    let is_staff = matches!(effective_role, "admin" | "operator");
    let is_admin = effective_role == "admin";

    match tier {
        AdminAccessTier::Staff => {
            if !is_staff {
                return Err(ApiError::forbidden("관리자 전용 페이지예요."));
            }
        }
        AdminAccessTier::AdminMutation => {
            if !is_staff {
                return Err(ApiError::forbidden("관리자 전용 페이지예요."));
            }
            if !is_admin {
                return Err(forbidden_with_error(
                    "이 고위험 변경은 관리자만 실행할 수 있어요.",
                ));
            }
        }
        AdminAccessTier::MemberMutationAdmin => {
            if !is_staff {
                return Err(ApiError::forbidden("관리자 전용 페이지예요."));
            }
            if !is_admin {
                return Err(forbidden_with_error(
                    "회원 권한과 계정 상태는 관리자만 변경할 수 있어요.",
                ));
            }
        }
        AdminAccessTier::CloudWorkboardAdmin => {
            if !is_admin {
                return Err(ApiError::forbidden(
                    "활성 관리자 계정만 개인 작업 보드를 사용할 수 있어요.",
                ));
            }
        }
        AdminAccessTier::AiOpsRead => {
            if !is_staff {
                return Err(ApiError::forbidden("관리자 권한을 확인할 수 없어요."));
            }
        }
        AdminAccessTier::AiOpsWrite => {
            if !is_admin {
                return Err(ApiError::forbidden(
                    "운영 보드 수정은 관리자만 할 수 있어요.",
                ));
            }
        }
    }

    Ok(AdminActor {
        id: user.id,
        name: overlay.and_then(|o| o.name.clone()).or(user.name),
        email: overlay
            .and_then(|o| o.email.clone())
            .or_else(|| (!user.email.is_empty()).then_some(user.email)),
        role: effective_role.to_string(),
    })
}

pub(super) fn resolve_effective_user(
    state: &CoreState,
    ledger: &AdminConsoleLedger,
    user_id: &str,
) -> Option<ResolvedUserView> {
    let stored = state.storage.find_user_by_id(user_id);
    let overlay = ledger.user_overlays.get(user_id);
    if stored.is_none() && overlay.is_none() {
        return None;
    }
    let merged = state.auth_extended.is_user_merged(user_id)
        || overlay
            .and_then(|o| o.merged_into_user_id.as_deref())
            .is_some();
    let role = normalize_role(
        overlay
            .and_then(|o| o.role.as_deref())
            .or_else(|| stored.as_ref().map(|u| u.role.as_str()))
            .unwrap_or("user"),
    )
    .to_string();
    let status = if merged {
        "merged".to_string()
    } else {
        normalize_member_status(
            overlay
                .and_then(|o| o.status.as_deref())
                .or_else(|| stored.as_ref().map(|u| u.status.as_str()))
                .unwrap_or("active"),
        )
        .to_string()
    };
    let linked_providers = stored
        .as_ref()
        .map(|u| {
            state
                .auth_extended
                .linked_providers_for(u)
                .into_iter()
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let has_creator_profile = stored
        .as_ref()
        .is_some_and(|u| u.creator_role_profile.is_some())
        || state
            .creator_studio
            .inner
            .read()
            .is_ok_and(|g| g.works.values().any(|w| w.author_id == user_id));
    let email = overlay
        .and_then(|o| o.email.clone())
        .or_else(|| stored.as_ref().map(|u| u.email.clone()))
        .unwrap_or_default();
    let name = overlay
        .and_then(|o| o.name.clone())
        .or_else(|| stored.as_ref().and_then(|u| u.name.clone()));
    let bio = overlay
        .and_then(|o| o.bio.clone())
        .or_else(|| stored.as_ref().and_then(|u| u.bio.clone()));
    let created_at = overlay
        .and_then(|o| o.created_at.clone())
        .or_else(|| stored.as_ref().map(|u| u.created_at.clone()));
    let deleted_at = overlay
        .and_then(|o| o.deleted_at.clone())
        .or_else(|| stored.as_ref().and_then(|u| u.deleted_at.clone()));

    Some(ResolvedUserView {
        id: user_id.to_string(),
        name,
        email,
        bio,
        role,
        status,
        is_test_account: overlay.and_then(|o| o.is_test_account).unwrap_or(false),
        suspended_at: overlay.and_then(|o| o.suspended_at.clone()),
        suspension_reason: overlay.and_then(|o| o.suspension_reason.clone()),
        deleted_at,
        merged_into_user_id: overlay.and_then(|o| o.merged_into_user_id.clone()),
        created_at,
        linked_providers,
        has_creator_profile,
    })
}

pub(super) fn ensure_user_overlay<'a>(
    state: &CoreState,
    ledger: &'a mut AdminConsoleLedger,
    user_id: &str,
) -> Option<&'a mut UserAdminOverlay> {
    if let Some(stored) = state.storage.find_user_by_id(user_id) {
        sync_user_from_storage(ledger, &stored);
    }
    ledger.user_overlays.get_mut(user_id)
}

pub(super) fn collect_known_user_ids(
    state: &CoreState,
    ledger: &AdminConsoleLedger,
    extra_ids: &[&str],
) -> BTreeSet<String> {
    let mut ids: BTreeSet<String> = ledger.user_overlays.keys().cloned().collect();
    for id in extra_ids {
        if !id.is_empty() && state.storage.find_user_by_id(id).is_some() {
            ids.insert((*id).to_string());
        }
    }
    for post in ledger.community_posts.values() {
        ids.insert(post.user_id.clone());
    }
    for rev in ledger.moderation_reviews.values() {
        ids.insert(rev.user_id.clone());
    }
    for ev in ledger.revenue_ledger.values() {
        ids.insert(ev.payer_id.clone());
        ids.insert(ev.recipient_id.clone());
    }
    for camp in ledger.campaigns.values() {
        ids.insert(camp.creator_id.clone());
    }
    if let Ok(g) = state.creator_studio.inner.read() {
        for w in g.works.values() {
            ids.insert(w.author_id.clone());
        }
    }
    ids
}

pub(super) fn append_audit(
    ledger: &mut AdminConsoleLedger,
    actor: &AdminActor,
    action: &str,
    target_type: &str,
    target_id: Option<&str>,
    details: Value,
    now_iso: &str,
) {
    ledger.audit_logs.push(AuditLogRecord {
        id: random_uuid_v4(),
        admin_id: actor.id.clone(),
        admin_email: actor.email.clone(),
        action: action.to_string(),
        target_type: target_type.to_string(),
        target_id: target_id.map(str::to_string),
        details,
        created_at: now_iso.to_string(),
    });
    if ledger.audit_logs.len() > MAX_AUDIT_LOGS {
        let excess = ledger.audit_logs.len() - MAX_AUDIT_LOGS;
        ledger.audit_logs.drain(0..excess);
    }
}

pub(super) fn require_body_object(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    if req.body.is_empty() {
        return Err(ApiError::bad_request("요청 본문(JSON 객체)이 필요해요."));
    }
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문(JSON 객체)이 필요해요."))?;
    match val {
        Value::Object(map) => Ok(map),
        _ => Err(ApiError::bad_request("요청 본문(JSON 객체)이 필요해요.")),
    }
}

pub(super) fn optional_body_object(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    if req.body.is_empty() {
        return Ok(Map::new());
    }
    require_body_object(req)
}

pub(super) fn require_command_bool(val: Option<&Value>, field: &str) -> Result<bool, ApiError> {
    match val {
        Some(Value::Bool(b)) => Ok(*b),
        _ => Err(bad_request_with_error(&format!(
            "{field} 값은 true 또는 false여야 해요."
        ))),
    }
}

pub(super) fn parse_positive_usize(
    raw: Option<&str>,
    fallback: usize,
    min: usize,
    max: usize,
) -> usize {
    let Some(s) = raw else {
        return fallback;
    };
    let Ok(parsed) = s.trim().parse::<f64>() else {
        return fallback;
    };
    if !parsed.is_finite() {
        return fallback;
    }
    let floored = parsed.floor();
    if floored < (min as f64) || floored > (max as f64) {
        return fallback;
    }
    floored as usize
}

pub(super) fn parse_positive_i64(
    val: Option<&Value>,
    fallback: i64,
    min: i64,
    max: i64,
) -> i64 {
    let parsed = match val {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse::<f64>().ok(),
        _ => None,
    };
    let Some(num) = parsed.filter(|n| n.is_finite()) else {
        return fallback;
    };
    let floored = num.floor() as i64;
    if floored < min || floored > max {
        fallback
    } else {
        floored
    }
}

pub(super) fn parse_string_bounded(
    val: Option<&Value>,
    fallback: &str,
    max_chars: usize,
) -> String {
    let Some(s) = val.and_then(Value::as_str) else {
        return fallback.to_string();
    };
    let trimmed = s.trim();
    if trimmed.chars().count() <= max_chars {
        trimmed.to_string()
    } else {
        trimmed.chars().take(max_chars).collect()
    }
}

pub(super) fn parse_bool_lenient(val: Option<&Value>, fallback: bool) -> bool {
    match val {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64() == Some(1) || n.as_f64() == Some(1.0),
        Some(Value::String(s)) => matches!(
            s.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "on" | "yes" | "y"
        ),
        _ => fallback,
    }
}

pub(super) fn parse_bool_query_opt(raw: Option<&str>) -> Option<bool> {
    let norm = raw?.trim().to_ascii_lowercase();
    match norm.as_str() {
        "1" | "true" | "on" | "yes" | "y" => Some(true),
        "0" | "false" | "off" | "no" | "n" => Some(false),
        _ => None,
    }
}

pub(super) fn parse_optional_timestamp_ms(
    val: Option<&Value>,
    err_msg: &str,
) -> Result<Option<i64>, ApiError> {
    match val {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => {
            let f = n.as_f64().filter(|x| x.is_finite()).ok_or_else(|| ApiError::bad_request(err_msg))?;
            Ok(Some(f.floor() as i64))
        }
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                return Ok(None);
            }
            parse_iso8601_ms(trimmed)
                .map(Some)
                .ok_or_else(|| ApiError::bad_request(err_msg))
        }
        _ => Err(ApiError::bad_request(err_msg)),
    }
}

pub(super) fn parse_ip_address(val: Option<&Value>) -> Result<String, ApiError> {
    let Some(raw) = val.and_then(Value::as_str) else {
        return Err(ApiError::bad_request("IP 주소는 문자열로 입력해 주세요."));
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ApiError::bad_request("IP 주소를 입력해 주세요."));
    }
    if let Some((addr_str, rest)) = trimmed.split_once('/') {
        if addr_str.is_empty() || rest.contains('/') {
            return Err(ApiError::bad_request("유효한 IP/CIDR 형식이 아니에요."));
        }
        let ip: IpAddr = addr_str
            .parse()
            .map_err(|_| ApiError::bad_request("유효한 IP 주소를 입력해 주세요."))?;
        if rest.is_empty() || rest.len() > 3 || !rest.bytes().all(|b| b.is_ascii_digit()) {
            return Err(ApiError::bad_request("CIDR 범위가 유효하지 않아요."));
        }
        let prefix: u16 = rest
            .parse()
            .map_err(|_| ApiError::bad_request("CIDR 범위가 유효하지 않아요."))?;
        let max_prefix = match ip {
            IpAddr::V4(_) => 32,
            IpAddr::V6(_) => 128,
        };
        if prefix == 0 || prefix > max_prefix {
            return Err(ApiError::bad_request("CIDR 범위가 유효하지 않아요."));
        }
        return Ok(format!("{ip}/{prefix}"));
    }
    let ip: IpAddr = trimmed
        .parse()
        .map_err(|_| ApiError::bad_request("유효한 IP 주소를 입력해 주세요."))?;
    Ok(ip.to_string())
}

pub(super) fn spreadsheet_safe_csv_cell(raw: &str) -> String {
    let starts_ctrl = raw.starts_with(['\t', '\r', '\n']);
    let first_non_ws = raw
        .chars()
        .find(|ch| !ch.is_whitespace() && *ch != '\u{FEFF}');
    let needs_prefix = starts_ctrl || matches!(first_non_ws, Some('=' | '+' | '-' | '@'));
    let escaped = raw.replace('"', "\"\"");
    if needs_prefix {
        format!("\"'{escaped}\"")
    } else {
        format!("\"{escaped}\"")
    }
}

pub(super) fn json_no_store(status: u16, value: &impl serde::Serialize) -> HttpResponse {
    let mut res = HttpResponse::serializable_json(status, value);
    res.set_header("Cache-Control", CACHE_NO_STORE);
    res
}

pub(super) fn json_private_no_store(status: u16, value: &impl serde::Serialize) -> HttpResponse {
    let mut res = HttpResponse::serializable_json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

pub(super) fn csv_response(filename: &str, with_bom: bool, body: String) -> HttpResponse {
    let payload = if with_bom {
        format!("\u{FEFF}{body}")
    } else {
        body
    };
    let mut res = HttpResponse::text(200, "text/csv; charset=utf-8", payload.into_bytes());
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res.set_header("Pragma", "no-cache");
    res.set_header(
        "Content-Disposition",
        &format!("attachment; filename=\"{filename}\""),
    );
    res
}

pub(super) fn canonical_json(v: &Value) -> Value {
    match v {
        Value::Array(arr) => Value::Array(arr.iter().map(canonical_json).collect()),
        Value::Object(obj) => {
            let sorted: BTreeMap<String, Value> = obj
                .iter()
                .map(|(k, val)| (k.clone(), canonical_json(val)))
                .collect();
            let mut out = Map::with_capacity(sorted.len());
            for (k, val) in sorted {
                out.insert(k, val);
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

pub(super) fn canonical_digest(v: &Value) -> String {
    let serialized = serde_json::to_string(&canonical_json(v)).unwrap_or_default();
    sha256_hex(serialized.as_bytes())
}
