#![forbid(unsafe_code)]
//! 외부 연동 플랫폼(`/api/integrations/*`) 및 런타임 커넥터(`/api/integrations/runtime-connectors*`) 도메인 모듈.
//!
//! 10개 엔드포인트 전체를 순수 안전 Rust로 제공하며, 외부 HTTP 실행 전에는 반드시 원장 락을 해제한다.

mod access_policy;
mod catalog_and_recipes;
mod catalog_definitions;
mod runtime_action_types;
mod runtime_connectors;
mod runtime_providers;
mod runtime_read_providers;
mod runtime_schema;
mod runtime_service;
mod runtime_transport;

#[cfg(test)]
mod pg17_tests;
#[cfg(test)]
mod runtime_tests;
#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use url::Url;

use super::domain_store::Ledger;
use super::CoreState;
use crate::crypto::{parse_iso8601_ms, sha256_hex, unix_timestamp_ms};
use crate::http_types::{percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::{integration_platform as pg_ip, PgRwError, PgRwPool};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use runtime_connectors::is_runtime_provider_id;

pub(super) type EnvLookup<'a> = &'a dyn Fn(&str) -> Option<String>;

pub(super) const PG17_DOMAIN: &str = "integration-platform";
const PRIVATE_NO_STORE_HEADER: &str = "private, no-store, max-age=0";
const ROOT_PATH: &str = "/api/integrations";
const WEEKDAY_NAMES: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RuntimeReceiptRecord {
    pub project_id: String,
    pub actor_user_id: String,
    pub mutation_id: String,
    pub provider: String,
    pub operation: String,
    pub request_digest: String,
    pub state: String,
    pub external_id: Option<String>,
    pub error_code: Option<String>,
    pub response: Option<Value>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StandaloneProjectMember {
    pub role: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StandaloneProjectRegistration {
    pub project_id: String,
    pub work_id: String,
    pub owner_user_id: String,
    #[serde(default)]
    pub members: BTreeMap<String, StandaloneProjectMember>,
}

#[derive(Default, Serialize, Deserialize, Clone, PartialEq)]
pub(crate) struct IntegrationPlatformLedger {
    #[serde(default)]
    pub(crate) receipts: BTreeMap<String, RuntimeReceiptRecord>,
    #[serde(default)]
    pub(crate) project_work_links: BTreeMap<String, String>,
    #[serde(default)]
    pub(crate) standalone_projects: BTreeMap<String, StandaloneProjectRegistration>,
}

impl IntegrationPlatformLedger {
    pub(crate) fn receipt_key(project_id: &str, actor_user_id: &str, mutation_id: &str) -> String {
        format!(
            "{}|{}|{}",
            percent_encode_component(project_id),
            percent_encode_component(actor_user_id),
            percent_encode_component(mutation_id),
        )
    }

    #[allow(dead_code)]
    pub(crate) fn link_project_work(
        &mut self,
        project_id: impl Into<String>,
        work_id: impl Into<String>,
    ) {
        self.project_work_links
            .insert(project_id.into(), work_id.into());
    }

    #[allow(dead_code)]
    pub(crate) fn register_standalone_project(
        &mut self,
        project_id: impl Into<String>,
        work_id: impl Into<String>,
        owner_user_id: impl Into<String>,
    ) {
        let project_id = project_id.into();
        let work_id = work_id.into();
        self.project_work_links
            .insert(project_id.clone(), work_id.clone());
        self.standalone_projects.insert(
            project_id.clone(),
            StandaloneProjectRegistration {
                project_id,
                work_id,
                owner_user_id: owner_user_id.into(),
                members: BTreeMap::new(),
            },
        );
    }

    #[allow(dead_code)]
    pub(crate) fn register_standalone_member(
        &mut self,
        project_id: &str,
        user_id: impl Into<String>,
        role: impl Into<String>,
        status: impl Into<String>,
    ) {
        if let Some(project) = self.standalone_projects.get_mut(project_id) {
            project.members.insert(
                user_id.into(),
                StandaloneProjectMember {
                    role: role.into(),
                    status: status.into(),
                },
            );
        }
    }
}

impl Ledger for IntegrationPlatformLedger {
    const NAME: &'static str = "integration_platform";

    fn valid(&self) -> bool {
        let receipts_ok = self.receipts.iter().all(|(key, rec)| {
            *key == Self::receipt_key(&rec.project_id, &rec.actor_user_id, &rec.mutation_id)
                && is_valid_project_id(&rec.project_id)
                && !rec.actor_user_id.is_empty()
                && rec.actor_user_id.len() <= 200
                && pg_ip::is_rfc_uuid_lower(&rec.mutation_id)
                && is_runtime_provider_id(&rec.provider)
                && !rec.operation.is_empty()
                && rec.operation.len() <= 80
                && is_valid_sha256_digest(&rec.request_digest)
                && matches!(
                    rec.state.as_str(),
                    "pending" | "succeeded" | "failed" | "uncertain"
                )
                && (rec.state != "succeeded" || rec.response.is_some())
        });
        let links_ok = self
            .project_work_links
            .iter()
            .all(|(pid, wid)| is_valid_project_id(pid) && !wid.is_empty() && wid.len() <= 160);
        let standalone_ok = self.standalone_projects.iter().all(|(pid, reg)| {
            reg.project_id == *pid
                && is_valid_project_id(pid)
                && !reg.work_id.is_empty()
                && reg.work_id.len() <= 160
                && !reg.owner_user_id.is_empty()
                && reg.owner_user_id.len() <= 200
                && reg.members.iter().all(|(uid, member)| {
                    !uid.is_empty()
                        && uid.len() <= 200
                        && matches!(
                            member.role.as_str(),
                            "owner" | "admin" | "editor" | "commenter" | "viewer"
                        )
                        && matches!(
                            member.status.as_str(),
                            "active" | "accepted" | "pending" | "declined"
                        )
                })
        });
        receipts_ok && links_ok && standalone_ok
    }
}

pub(crate) fn matches_path(lower_path: &str) -> bool {
    let collapsed = crate::routes::native_dispatch::collapsed_lower_path(lower_path);
    let trimmed = collapsed.trim_end_matches('/');
    trimmed == ROOT_PATH || trimmed.starts_with("/api/integrations/")
}

pub(crate) fn handle_public_developer_manifest(req: &HttpRequest) -> Option<HttpResponse> {
    crate::routes::integrations_developer_manifest::handle(req)
}

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<IntegrationPlatformLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let env = |key: &str| std::env::var(key).ok();
    handle_with_env(state, ledger, req, ctx, &env, unix_timestamp_ms())
}

pub(super) fn handle_with_env(
    state: &CoreState,
    ledger: &Mutex<IntegrationPlatformLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    env: EnvLookup<'_>,
    now_ms: u64,
) -> Result<Option<HttpResponse>, ApiError> {
    let collapsed = crate::routes::native_dispatch::collapsed_lower_path(&req.normalized_lower_path);
    if !matches_path(&collapsed) {
        return Ok(None);
    }
    if let Some(res) = handle_public_developer_manifest(req) {
        return Ok(Some(res));
    }
    let normalized = collapsed.trim_end_matches('/');
    let suffix = normalized.strip_prefix(ROOT_PATH).unwrap_or("");
    let segs: Vec<&str> = suffix.split('/').filter(|s| !s.is_empty()).collect();

    match (&req.method, segs.as_slice()) {
        (HttpMethod::Get | HttpMethod::Head, ["catalog"]) => {
            catalog_and_recipes::handle_catalog(ctx, env, now_ms).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["recipes"]) => {
            catalog_and_recipes::handle_recipes(ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["runtime"]) => {
            catalog_and_recipes::handle_runtime(state, ctx, env, now_ms).map(Some)
        }
        (HttpMethod::Post, ["automation", "validate"]) => {
            catalog_and_recipes::handle_validate_recipe(req, ctx, env).map(Some)
        }
        (HttpMethod::Post, ["publish", "package"]) => {
            catalog_and_recipes::handle_build_publish_package(req, ctx, env, now_ms).map(Some)
        }
        (HttpMethod::Post, ["feeds", "preview"]) => {
            catalog_and_recipes::handle_build_feed_preview(req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["runtime-connectors"]) => {
            runtime_service::handle_connectors(ctx, env, now_ms).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["runtime-connectors", "receipts"]) => {
            runtime_service::handle_list_receipts(state, ledger, req, ctx, now_ms).map(Some)
        }
        (HttpMethod::Post, ["runtime-connectors", "execute"]) => {
            runtime_service::handle_execute(state, ledger, req, ctx, env, now_ms).map(Some)
        }
        _ => Ok(None),
    }
    .map_err(private_no_store_err)
}

pub(super) fn is_pg17_enabled(state: &CoreState) -> bool {
    state.config.is_pg17_domain_enabled(PG17_DOMAIN)
}

pub(super) fn unavailable() -> ApiError {
    private_no_store_err(database_unavailable_503(IntegrationPlatformLedger::NAME))
}

pub(super) fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", PRIVATE_NO_STORE_HEADER);
    res
}

pub(super) fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), PRIVATE_NO_STORE_HEADER.into()));
    err
}

pub(super) fn require_pg_rw(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state.pg_rw.as_deref().ok_or_else(unavailable)
}

pub(super) fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(
            code.as_deref()
                .unwrap_or("integration_runtime_mutation_conflict"),
            &message,
            details,
        ),
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": m,
            }),
        ),
        PgRwError::InvalidConfig(m) if m == "integration_runtime_daily_limit_invalid" => {
            ApiError::new(
                503,
                json!({
                    "statusCode": 503,
                    "error": "Service Unavailable",
                    "code": "integration_runtime_daily_limit_invalid",
                    "message": "외부 연동 일일 실행 한도 설정이 올바르지 않아요.",
                }),
            )
        }
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => unavailable(),
    };
    private_no_store_err(mapped)
}

pub(super) fn require_auth_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|session| session.user_id.as_str())
        .filter(|id| !id.is_empty())
        .ok_or_else(|| private_no_store_err(ApiError::unauthorized(None, "로그인이 필요해요.")))
}

pub(super) fn require_admin_actor_for_mode(
    state: &CoreState,
    ctx: &RequestContext,
    pg17_enabled: bool,
) -> Result<String, ApiError> {
    let actor_id = require_auth_user(ctx)?;
    if pg17_enabled {
        let pool = require_pg_rw(state)?;
        pg_ip::require_staff_role(pool, actor_id).map_err(map_pg_rw_error)?;
        return Ok(actor_id.to_string());
    }
    if state.pg_read.is_none() && !state.storage.is_ready() {
        return Err(unavailable());
    }
    let actor = state
        .domain_actor(ctx)
        .map_err(private_no_store_err)?
        .ok_or_else(|| private_no_store_err(ApiError::unauthorized(None, "로그인이 필요해요.")))?;
    if !actor.staff() {
        return Err(private_no_store_err(ApiError::forbidden(
            "관리자 권한이 필요해요.",
        )));
    }
    Ok(actor.id)
}

pub(super) fn require_admin_actor(
    state: &CoreState,
    ctx: &RequestContext,
) -> Result<String, ApiError> {
    require_admin_actor_for_mode(state, ctx, is_pg17_enabled(state))
}

pub(super) fn parse_json_object(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
    match val {
        Value::Object(map) => Ok(map),
        _ => Err(ApiError::bad_request("요청 본문은 JSON 객체여야 해요.")),
    }
}

pub(super) fn validation_error(path: &str, message: &str) -> ApiError {
    ApiError::new(
        400,
        json!({
            "statusCode": 400,
            "error": "Bad Request",
            "message": message,
            "issues": [{ "path": path, "message": message }],
        }),
    )
}

pub(super) fn canonical_json(value: &Value) -> String {
    match value {
        Value::Null => "null".to_string(),
        Value::Bool(b) => if *b { "true" } else { "false" }.to_string(),
        Value::Number(n) => n.to_string(),
        Value::String(s) => serde_json::to_string(s).unwrap_or_else(|_| "\"\"".to_string()),
        Value::Array(items) => {
            let mut out = String::from("[");
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                out.push_str(&canonical_json(item));
            }
            out.push(']');
            out
        }
        Value::Object(map) => {
            let mut entries: Vec<(&String, &Value)> = map.iter().collect();
            entries.sort_by_key(|(left, _)| *left);
            let mut out = String::from("{");
            for (idx, (key, item)) in entries.into_iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                out.push_str(&serde_json::to_string(key).unwrap_or_else(|_| "\"\"".to_string()));
                out.push(':');
                out.push_str(&canonical_json(item));
            }
            out.push('}');
            out
        }
    }
}

pub(super) fn sha256_canonical(value: &Value) -> String {
    sha256_hex(canonical_json(value).as_bytes())
}

pub(super) fn is_valid_sha256_digest(raw: &str) -> bool {
    raw.strip_prefix("sha256:").is_some_and(|hex| {
        hex.len() == 64 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    })
}

pub(super) fn is_valid_project_id(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.is_empty() || bytes.len() > 160 || !bytes[0].is_ascii_alphanumeric() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-'))
}

fn is_leap_year(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap_year(year) => 29,
        2 => 28,
        _ => 0,
    }
}

pub(super) fn is_valid_local_date(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    let Ok(year) = raw[0..4].parse::<i64>() else {
        return false;
    };
    let Ok(month) = raw[5..7].parse::<u32>() else {
        return false;
    };
    let Ok(day) = raw[8..10].parse::<u32>() else {
        return false;
    };
    (1..=12).contains(&month) && day >= 1 && day <= days_in_month(year, month)
}

pub(super) fn parse_strict_iso8601_ms(raw: &str) -> Option<i64> {
    if raw.len() < 20 || !is_valid_local_date(raw.get(0..10)?) {
        return None;
    }
    parse_iso8601_ms(raw)
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year, m as u32, d as u32)
}

pub(super) fn format_rfc2822_utc(ms: i64) -> String {
    let total_secs = ms.div_euclid(1_000);
    let days = total_secs.div_euclid(86_400);
    let rem = total_secs.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    let weekday = (days + 4).rem_euclid(7) as usize;
    let hour = rem / 3_600;
    let min = (rem % 3_600) / 60;
    let sec = rem % 60;
    let month_name = MONTH_NAMES[(month.saturating_sub(1) as usize).min(11)];
    format!(
        "{}, {day:02} {month_name} {year:04} {hour:02}:{min:02}:{sec:02} GMT",
        WEEKDAY_NAMES[weekday]
    )
}

pub(super) fn is_valid_url(raw: &str, max_chars: usize) -> bool {
    raw.chars().count() <= max_chars && Url::parse(raw).is_ok()
}

pub(super) fn public_https_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let parsed = Url::parse(trimmed).ok()?;
    (parsed.scheme() == "https").then(|| parsed.as_str().to_string())
}

pub(super) fn is_valid_https_url(raw: &str, max_chars: usize) -> bool {
    raw.chars().count() <= max_chars
        && Url::parse(raw)
            .map(|u| u.scheme() == "https")
            .unwrap_or(false)
}

pub(super) fn dedup_preserve_order(items: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::with_capacity(items.len());
    let mut out = Vec::with_capacity(items.len());
    for item in items {
        if seen.insert(item.clone()) {
            out.push(item);
        }
    }
    out
}

pub(super) fn env_non_empty(env: EnvLookup<'_>, key: &str) -> Option<String> {
    env(key)
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}
