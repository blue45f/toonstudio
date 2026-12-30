#![forbid(unsafe_code)]
//! 제작 협업 외부 연동 — 산출물(Calendar/ICS/C2PA/Backup/Signing/Tax CSV/Mailto),
//! Google Workspace OAuth/Calendar/Gmail/Drive(14개 라우트), 일일 무료 예산 및 영수증 펜싱.

use std::collections::BTreeSet;
use std::sync::Mutex;
use bytes::Bytes;
use serde_json::{json, Map, Value};
use url::{Host, Url};

use super::ledger::{
    canonical_digest, canonical_json_string, cap_receipt_map, no_store_json, now_ms,
    parse_json_object, require_identity, require_uuid, resolve_production_actor,
    resolve_work_access, GoogleConnectionRecord, GoogleOAuthStateRecord, IntegrationFencedReceipt,
    ProductionActor, ProductionCollaborationLedger, WorkAccess,
};
use super::web_push_crypto::decode_b64_flex;
use crate::aes_gcm::{aes256_gcm_decrypt, aes256_gcm_encrypt};
use crate::crypto::{
    base64_encode, base64url_decode, base64url_encode, format_iso8601_utc, next_utc_midnight_ms,
    parse_iso8601_ms, random_bytes, sha256_hex, utc_day_key,
};
use crate::http_types::{percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundError, OutboundRequest};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) const GOOGLE_SCOPES: [&str; 5] = [
    "openid", "email", "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/gmail.compose", "https://www.googleapis.com/auth/drive.file",
];
pub(super) const DRIVE_ARTIFACTS: [&str; 5] = [
    "project-backup", "calendar-ics", "provenance-json", "tax-invoice-csv", "tax-invoice-sheet",
];

#[derive(Debug, Clone, Copy)]
pub(super) struct DailyLimits {
    pub google_calendar_syncs: u64, pub gmail_drafts: u64, pub drive_uploads: u64,
    pub notifications: u64, pub documenso_envelopes: u64,
}

pub(super) const PRODUCTION_INTEGRATION_FREE_DAILY_LIMITS: DailyLimits = DailyLimits {
    google_calendar_syncs: 20, gmail_drafts: 100, drive_uploads: 50, notifications: 200, documenso_envelopes: 20,
};

#[derive(Debug, Clone)]
pub(super) struct IntegrationConfig {
    pub public_origin: Option<String>, pub timeout_ms: u64, pub cost_policy: &'static str, pub daily_limits: DailyLimits,
    pub google_configured: bool, pub google_client_id: Option<String>, pub google_client_secret: Option<String>,
    pub google_redirect_uri: Option<String>, pub google_encryption_key: Option<[u8; 32]>,
    pub documenso_configured: bool, pub documenso_base_url: Option<String>, pub documenso_api_token: Option<String>,
    pub documenso_self_hosted: bool, pub documenso_hosted_allowed: bool,
    pub toss_configured: bool, pub toss_api_base_url: String, pub toss_secret_key: Option<String>,
    pub toss_test_mode: bool, pub toss_live_allowed: bool,
    pub generic_webhook_url: Option<String>, pub generic_webhook_secret: Option<String>,
    pub discord_webhook_url: Option<String>, pub ntfy_base_url: Option<String>, pub ntfy_topic: Option<String>,
    pub ntfy_token: Option<String>, pub vapid_subject: Option<String>, pub vapid_public_key: Option<String>,
    pub vapid_private_key: Option<String>,
}

pub(super) fn env_trim(key: &str) -> Option<String> {
    std::env::var(key).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

pub(super) fn env_bounded_u64(key: &str, fallback: u64, min: u64, max: u64) -> u64 {
    env_trim(key).and_then(|s| s.parse::<f64>().ok()).filter(|v| v.is_finite())
        .map(|v| (v.floor() as i64).clamp(min as i64, max as i64) as u64).unwrap_or(fallback)
}

pub(super) fn safe_external_base_url(raw: Option<String>, allow_loopback: bool) -> Option<String> {
    let url = Url::parse(raw.as_deref()?).ok()?;
    let loopback = matches!(url.host_str().unwrap_or(""), "localhost" | "127.0.0.1" | "[::1]");
    if (url.scheme() != "https" && !(allow_loopback && url.scheme() == "http" && loopback))
        || !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some()
    { return None; }
    Some(url.as_str().trim_end_matches('/').to_string())
}

pub(super) fn load_integration_config(state: &CoreState) -> IntegrationConfig {
    let (lb, d) = (!state.config.is_production(), PRODUCTION_INTEGRATION_FREE_DAILY_LIMITS);
    let explicit = env_trim("PRODUCTION_INTEGRATION_COST_POLICY").as_deref() == Some("explicit-cost-enabled");
    let (g_cid, g_sec, g_red) = (env_trim("PRODUCTION_GOOGLE_OAUTH_CLIENT_ID"), env_trim("PRODUCTION_GOOGLE_OAUTH_CLIENT_SECRET"), safe_external_base_url(env_trim("PRODUCTION_GOOGLE_OAUTH_REDIRECT_URI"), lb));
    let g_key: Option<[u8; 32]> = env_trim("PRODUCTION_INTEGRATION_ENCRYPTION_KEY").and_then(|r| decode_b64_flex(&r)).and_then(|b| b.try_into().ok());
    let (doc_base, doc_tok) = (safe_external_base_url(Some(env_trim("DOCUMENSO_BASE_URL").unwrap_or_else(|| "https://app.documenso.com/api/v2".into())), lb), env_trim("DOCUMENSO_API_TOKEN"));
    let doc_self = doc_base.as_deref().is_some_and(|u| Url::parse(u).ok().and_then(|p| p.host_str().map(|h| !h.trim_end_matches('.').eq_ignore_ascii_case("app.documenso.com"))).unwrap_or(false));
    let doc_allowed = doc_self || (explicit && env_trim("PRODUCTION_DOCUMENSO_ALLOW_HOSTED").as_deref() == Some("true"));
    let toss_key = env_trim("TOSS_PAYMENTS_SECRET_KEY");
    IntegrationConfig {
        public_origin: safe_external_base_url(env_trim("PRODUCTION_PUBLIC_ORIGIN"), lb),
        timeout_ms: env_bounded_u64("PRODUCTION_INTEGRATION_TIMEOUT_MS", 15_000, 1_000, 60_000),
        cost_policy: if explicit { "explicit-cost-enabled" } else { "zero-cost-only" },
        daily_limits: DailyLimits {
            google_calendar_syncs: env_bounded_u64("PRODUCTION_DAILY_GOOGLE_CALENDAR_SYNCS", d.google_calendar_syncs, 0, 1_000),
            gmail_drafts: env_bounded_u64("PRODUCTION_DAILY_GMAIL_DRAFTS", d.gmail_drafts, 0, 10_000),
            drive_uploads: env_bounded_u64("PRODUCTION_DAILY_GOOGLE_DRIVE_UPLOADS", d.drive_uploads, 0, 10_000),
            notifications: env_bounded_u64("PRODUCTION_DAILY_NOTIFICATIONS", d.notifications, 0, 10_000),
            documenso_envelopes: env_bounded_u64("PRODUCTION_DAILY_DOCUMENSO_ENVELOPES", d.documenso_envelopes, 0, 1_000),
        },
        google_configured: g_cid.is_some() && g_sec.is_some() && g_red.is_some() && g_key.is_some(),
        google_client_id: g_cid, google_client_secret: g_sec, google_redirect_uri: g_red, google_encryption_key: g_key,
        documenso_configured: doc_base.is_some() && doc_tok.is_some() && doc_allowed,
        documenso_base_url: doc_base, documenso_api_token: doc_tok, documenso_self_hosted: doc_self, documenso_hosted_allowed: doc_allowed,
        toss_configured: toss_key.is_some(), toss_test_mode: toss_key.as_deref().is_some_and(|k| k.starts_with("test_")),
        toss_live_allowed: explicit && env_trim("PRODUCTION_TOSS_ALLOW_LIVE").as_deref() == Some("true"), toss_secret_key: toss_key,
        toss_api_base_url: safe_external_base_url(env_trim("TOSS_PAYMENTS_API_BASE_URL"), false).unwrap_or_else(|| "https://api.tosspayments.com".into()),
        generic_webhook_url: safe_external_base_url(env_trim("PRODUCTION_GENERIC_WEBHOOK_URL"), lb), generic_webhook_secret: env_trim("PRODUCTION_GENERIC_WEBHOOK_SECRET"),
        discord_webhook_url: safe_external_base_url(env_trim("PRODUCTION_DISCORD_WEBHOOK_URL"), lb),
        ntfy_base_url: safe_external_base_url(env_trim("PRODUCTION_NTFY_BASE_URL"), lb), ntfy_topic: env_trim("PRODUCTION_NTFY_TOPIC"), ntfy_token: env_trim("PRODUCTION_NTFY_TOKEN"),
        vapid_subject: env_trim("PRODUCTION_WEB_PUSH_VAPID_SUBJECT"), vapid_public_key: env_trim("PRODUCTION_WEB_PUSH_VAPID_PUBLIC_KEY"), vapid_private_key: env_trim("PRODUCTION_WEB_PUSH_VAPID_PRIVATE_KEY"),
    }
}

pub(super) fn sha256_prefixed(data: &[u8]) -> String { format!("sha256:{}", sha256_hex(data)) }
pub(super) fn gs<'a>(v: &'a Value, k: &str) -> &'a str { v.get(k).and_then(Value::as_str).unwrap_or("") }

pub(super) fn is_valid_email(raw: &str) -> bool {
    if raw.is_empty() || raw.len() > 320 || raw.chars().any(|c| c.is_whitespace() || c.is_control()) { return false; }
    let Some((local, domain)) = raw.split_once('@') else { return false; };
    !local.is_empty() && local.len() <= 64 && !domain.contains('@') && domain.contains('.')
        && domain.split('.').all(|l| !l.is_empty() && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
}

pub(super) fn load_project_with_access(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, actor_id: &str, project_id: &str, capability: &str,
) -> Result<(Value, WorkAccess), ApiError> {
    let agg = run_ledger(state, ledger, true, |g| g.projects.get(project_id).cloned().ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요.")))?;
    let work_id = agg.get("workId").and_then(Value::as_str).ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요."))?;
    let access = resolve_work_access(state, work_id, actor_id).filter(|a| a.view).ok_or_else(|| ApiError::forbidden("이 제작 프로젝트를 볼 권한이 없어요."))?;
    if capability == "edit" && !access.edit { return Err(ApiError::forbidden("프로젝트 편집 권한이 필요해요.")); }
    if capability == "manage" && !access.manage_members { return Err(ApiError::forbidden("프로젝트 운영 권한이 필요해요.")); }
    Ok((agg, access))
}

pub(super) fn auth_project(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, ctx: &RequestContext, project_id: &str, cap: &str,
) -> Result<(ProductionActor, Value), ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let (agg, _) = load_project_with_access(state, ledger, &actor.id, project_id, cap)?;
    Ok((actor, agg))
}

#[derive(Debug, Clone)]
pub(super) struct ExternalCallError {
    pub uncertain: bool, pub code: String, pub external_id: Option<String>,
    pub http_status: Option<u16>, pub preflight_err: Option<ApiError>,
}

impl ExternalCallError {
    pub fn deterministic(code: impl Into<String>) -> Self { Self { uncertain: false, code: code.into(), external_id: None, http_status: None, preflight_err: None } }
    pub fn uncertain(code: impl Into<String>, external_id: Option<String>) -> Self { Self { uncertain: true, code: code.into(), external_id, http_status: None, preflight_err: None } }
    pub fn to_api_error(&self) -> ApiError {
        if let Some(err) = &self.preflight_err { return err.clone(); }
        if self.code.ends_with("_not_configured") || matches!(self.code.as_str(), "toss_live_payment_disabled" | "invalid_pdf_upload" | "google_workspace_not_connected" | "google_refresh_token_missing" | "google_drive_artifact_size_exceeded") {
            return ApiError::bad_request(&self.code);
        }
        if self.code == "zero_cost_daily_limit_reached" { return daily_limit_429(now_ms()); }
        if self.uncertain {
            ApiError::new(503, json!({ "statusCode": 503, "error": "Service Unavailable", "message": "외부 서비스 처리 결과가 불확실해요.", "code": self.code, "externalId": self.external_id }))
        } else {
            ApiError::new(502, json!({ "statusCode": 502, "error": "Bad Gateway", "message": "외부 서비스 요청이 실패했어요.", "code": self.code }))
        }
    }
}

pub(super) fn daily_limit_429(now: u64) -> ApiError {
    ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "code": "zero_cost_daily_limit_reached",
        "message": "오늘의 외부 연동 한도에 도달했어요. 무료 운영을 지키려고 정한 한도예요.", "resetsAt": format_iso8601_utc(next_utc_midnight_ms(now)) }))
}

pub(super) fn external_fetch_json(
    state: &CoreState, method: &str, url: &str, headers: Vec<(String, String)>, body: Option<Bytes>, timeout_ms: u64,
) -> Result<Value, ExternalCallError> {
    let res = state.outbound.execute(&OutboundRequest { method: method.into(), url: url.into(), headers, body, timeout_ms, max_response_bytes: 1_048_576 }).map_err(|err| match err {
        OutboundError::Timeout => ExternalCallError::uncertain("external_timeout", None),
        OutboundError::TooLarge => ExternalCallError::uncertain("external_response_too_large", None),
        OutboundError::Network => ExternalCallError::uncertain("external_network_error", None),
        OutboundError::InvalidUrl(_) => ExternalCallError::deterministic("external_url_invalid"),
    })?;
    if (300..400).contains(&res.status) { return Err(ExternalCallError { uncertain: true, code: "external_redirect_blocked".into(), external_id: None, http_status: Some(res.status), preflight_err: None }); }
    if !(200..300).contains(&res.status) { return Err(ExternalCallError { uncertain: res.status >= 500 || res.status == 429, code: format!("external_http_{}", res.status), external_id: None, http_status: Some(res.status), preflight_err: None }); }
    if res.body.is_empty() { return Ok(crate::http_types::json_empty_object()); }
    Ok(serde_json::from_slice(&res.body).unwrap_or_else(|_| json!({ "text": String::from_utf8_lossy(&res.body).chars().take(4_096).collect::<String>() })))
}

pub(super) fn check_and_consume_daily_budget(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, project_id: &str, metric: &str, limit: u64,
) -> Result<String, ApiError> {
    let now = now_ms();
    let key = format!("{}:{project_id}:{metric}", utc_day_key(now));
    run_ledger(state, ledger, false, |g| {
        let used = *g.integration_daily_usage.get(&key).unwrap_or(&0);
        if limit == 0 || used >= limit { return Err(daily_limit_429(now)); }
        g.integration_daily_usage.insert(key.clone(), used + 1);
        Ok(Value::Null)
    })?;
    Ok(key)
}

fn refund_daily_budget(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, key: &str) {
    let _ = run_ledger(state, ledger, false, |g| {
        if let Some(used) = g.integration_daily_usage.get_mut(key) { *used = used.saturating_sub(1); if *used == 0 { g.integration_daily_usage.remove(key); } }
        Ok(Value::Null)
    });
}

pub(super) fn begin_fenced_receipt(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, project_id: &str,
    actor_user_id: &str, mutation_id: &str, request_digest: &str,
) -> Result<Option<Value>, ApiError> {
    let (key, now_iso) = (format!("{project_id}:{actor_user_id}:{mutation_id}"), format_iso8601_utc(now_ms()));
    let val = run_ledger(state, ledger, false, |g| {
        if let Some(ex) = g.integration_receipts.get_mut(&key) {
            if ex.request_digest != request_digest { return Err(ApiError::conflict("production_integration_mutation_conflict", "같은 외부 연동 요청 식별자가 다른 내용에 사용됐어요.", None)); }
            if ex.state == "succeeded" { return Ok(json!({ "replay": ex.response.clone().ok_or_else(|| ExternalCallError::uncertain("succeeded_receipt_missing_response", None).to_api_error())? })); }
            if ex.state == "pending" || ex.state == "uncertain" {
                let (c, m) = if ex.state == "uncertain" { ("production_integration_mutation_uncertain", "외부 서비스 처리 결과가 불확실해요. 공급자 상태를 확인한 뒤 재조정해 주세요.") }
                else { ("production_integration_mutation_pending", "같은 외부 연동 요청이 아직 처리 중이에요.") };
                return Err(ApiError::conflict(c, m, Some(json!({ "state": ex.state, "externalId": ex.external_id }))));
            }
            ex.state = "pending".into(); ex.external_id = None; ex.response = None; ex.error_code = None; ex.updated_at = now_iso;
            return Ok(Value::Null);
        }
        cap_receipt_map(&mut g.integration_receipts);
        g.integration_receipts.insert(key, IntegrationFencedReceipt {
            request_digest: request_digest.into(), state: "pending".into(), response: None,
            external_id: None, error_code: None, created_at: now_iso.clone(), updated_at: now_iso,
        });
        Ok(Value::Null)
    })?;
    Ok(val.get("replay").cloned())
}

pub(super) fn finish_fenced_receipt(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, project_id: &str,
    actor_user_id: &str, mutation_id: &str, outcome: Result<(Value, Option<String>), ExternalCallError>,
) -> Result<Value, ApiError> {
    let (key, now_iso) = (format!("{project_id}:{actor_user_id}:{mutation_id}"), format_iso8601_utc(now_ms()));
    let save = |st: &str, resp: Option<Value>, ext: Option<String>, ec: Option<String>| {
        run_ledger(state, ledger, false, |g| {
            if let Some(r) = g.integration_receipts.get_mut(&key) {
                r.state = st.into(); r.response = resp; r.external_id = ext; r.error_code = ec; r.updated_at = now_iso.clone();
            }
            Ok(Value::Null)
        })
    };
    match outcome {
        Ok((resp, ext_id)) => {
            if save("succeeded", Some(resp.clone()), ext_id.clone(), None).is_err() {
                let _ = save("uncertain", None, ext_id.clone(), Some("external_receipt_persistence_failed".into()));
                return Err(ExternalCallError::uncertain("external_receipt_persistence_failed", ext_id).to_api_error());
            }
            Ok(resp)
        }
        Err(err) => { let _ = save(if err.uncertain { "uncertain" } else { "failed" }, None, err.external_id.clone(), Some(err.code.chars().take(160).collect())); Err(err.to_api_error()) }
    }
}

#[allow(clippy::too_many_arguments)]
pub(super) fn run_fenced<F>(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, project_id: &str, actor_user_id: &str,
    mutation_id: &str, request_payload: &Value, daily_budget: Option<(&str, u64)>, op: F,
) -> Result<Value, ApiError>
where F: FnOnce() -> Result<(Value, Option<String>), ExternalCallError> {
    let digest = format!("sha256:{}", canonical_digest(request_payload));
    if let Some(replay) = begin_fenced_receipt(state, ledger, project_id, actor_user_id, mutation_id, &digest)? { return Ok(replay); }
    let budget_key = if let Some((metric, limit)) = daily_budget {
        match check_and_consume_daily_budget(state, ledger, project_id, metric, limit) {
            Ok(k) => Some(k),
            Err(err) => {
                let ext = ExternalCallError { uncertain: false, code: "zero_cost_daily_limit_reached".into(), external_id: None, http_status: Some(err.status), preflight_err: Some(err) };
                return finish_fenced_receipt(state, ledger, project_id, actor_user_id, mutation_id, Err(ext));
            }
        }
    } else { None };
    let outcome = op();
    if let (Some(ref key), Err(ref err)) = (&budget_key, &outcome) {
        if err.preflight_err.is_some() { refund_daily_budget(state, ledger, key); }
    }
    finish_fenced_receipt(state, ledger, project_id, actor_user_id, mutation_id, outcome)
}

// --- 산출물 빌더 ---

fn format_thousands(n: i64) -> String {
    let d = n.unsigned_abs().to_string();
    let mut out = String::with_capacity(d.len() + d.len() / 3 + 1);
    if n < 0 { out.push('-'); }
    for (i, ch) in d.chars().enumerate() { if i > 0 && (d.len() - i).is_multiple_of(3) { out.push(','); } out.push(ch); }
    out
}

fn compact_utc_date(iso: &str) -> String {
    let n = format_iso8601_utc(parse_iso8601_ms(iso).and_then(|v| u64::try_from(v).ok()).unwrap_or_else(now_ms));
    format!("{}{}{}T{}{}{}Z", &n[0..4], &n[5..7], &n[8..10], &n[11..13], &n[14..16], &n[17..19])
}

fn one_hour_after(iso: &str) -> String {
    format_iso8601_utc(parse_iso8601_ms(iso).and_then(|v| u64::try_from(v).ok()).unwrap_or_else(now_ms).saturating_add(3_600_000))
}

pub(super) fn build_calendar_events(agg: &Value, public_origin: Option<&str>) -> Vec<Value> {
    let (pid, title) = (gs(agg, "projectId"), gs(agg, "title"));
    let path = format!("/production/projects/{}/overview", percent_encode_component(pid));
    let url = public_origin.map_or(path.clone(), |o| format!("{o}{path}"));
    let mut rows: Vec<(String, String, String, String)> = Vec::new();
    for h in agg.get("handoffs").and_then(Value::as_array).into_iter().flatten() {
        let (st, due) = (gs(h, "status"), gs(h, "dueAt"));
        if !due.is_empty() && !matches!(st, "superseded" | "cancelled") { rows.push((format!("handoff:{}", gs(h, "id")), format!("[{title}] {} 인수인계", gs(h, "episodeId")), format!("Story → Art 인수인계 마감 · 상태 {st}"), due.into())); }
    }
    for t in agg.get("tasks").and_then(Value::as_array).into_iter().flatten() {
        let (st, due) = (gs(t, "status"), gs(t, "dueAt"));
        if !due.is_empty() && !matches!(st, "done" | "cancelled" | "out-of-scope") { rows.push((format!("task:{}", gs(t, "id")), format!("[{title}] {}", gs(t, "title")), format!("제작 작업 마감 · {} · 상태 {st}", gs(t, "processKey")), due.into())); }
    }
    for m in agg.get("contractMilestones").and_then(Value::as_array).into_iter().flatten() {
        let (st, due) = (gs(m, "status"), gs(m, "dueAt"));
        if !due.is_empty() && !matches!(st, "paid" | "cancelled") { rows.push((format!("milestone:{}", gs(m, "id")), format!("[{title}] 계약 마일스톤 · {}", gs(m, "title")), format!("계약 마일스톤 {} · 상태 {st}", m["sequence"].as_i64().unwrap_or(0)), due.into())); }
    }
    for inv in agg.get("invoices").and_then(Value::as_array).into_iter().flatten() {
        let (st, due) = (gs(inv, "status"), gs(inv, "dueAt"));
        if !due.is_empty() && !matches!(st, "settled" | "void") { rows.push((format!("invoice:{}", gs(inv, "id")), format!("[{title}] 청구서 지급 기한"), format!("{} {} · 상태 {st}", format_thousands(inv["amountMinor"].as_i64().unwrap_or(0)), inv["currency"].as_str().unwrap_or("KRW")), due.into())); }
    }
    rows.sort_by(|a, b| a.3.cmp(&b.3).then_with(|| a.0.cmp(&b.0)));
    rows.into_iter().map(|(key, ev_title, desc, starts_at)| {
        let ends_at = one_hour_after(&starts_at);
        let dates = format!("{}/{}", compact_utc_date(&starts_at), compact_utc_date(&ends_at));
        let gcal = format!("https://calendar.google.com/calendar/render?action=TEMPLATE&text={}&dates={}&details={}",
            percent_encode_component(&ev_title), percent_encode_component(&dates), percent_encode_component(&format!("{desc}\n\n{url}")));
        json!({ "key": key, "title": ev_title, "description": desc, "startsAt": starts_at, "endsAt": ends_at, "url": url, "googleCalendarUrl": gcal })
    }).collect()
}

fn ics_escape(s: &str) -> String { s.replace('\\', "\\\\").replace(';', "\\;").replace(',', "\\,").replace("\r\n", "\\n").replace('\n', "\\n") }

fn fold_ics_line(line: &str) -> String {
    if line.len() <= 73 { return line.to_string(); }
    let (mut segs, mut cur) = (Vec::new(), String::new());
    for ch in line.chars() { if cur.len() + ch.len_utf8() > 73 { segs.push(std::mem::take(&mut cur)); } cur.push(ch); }
    if !cur.is_empty() { segs.push(cur); }
    segs.join("\r\n ")
}

pub(super) fn build_calendar_ics(agg: &Value, public_origin: Option<&str>) -> String {
    let (pid, title, stamp) = (gs(agg, "projectId"), gs(agg, "title"), compact_utc_date(&format_iso8601_utc(now_ms())));
    let mut lines = vec![
        "BEGIN:VCALENDAR".into(), "VERSION:2.0".into(), "CALSCALE:GREGORIAN".into(), "METHOD:PUBLISH".into(),
        "PRODID:-//ToonStudio//Production Co-Creator//KO".into(), format!("X-WR-CALNAME:{} 제작 일정", ics_escape(title)),
    ];
    for ev in build_calendar_events(agg, public_origin) {
        let uid = &sha256_hex(format!("{pid}:{}", gs(&ev, "key")).as_bytes())[..32];
        lines.extend([
            "BEGIN:VEVENT".into(), format!("UID:{uid}@toonstudio.production"), format!("DTSTAMP:{stamp}"),
            format!("DTSTART:{}", compact_utc_date(gs(&ev, "startsAt"))), format!("DTEND:{}", compact_utc_date(gs(&ev, "endsAt"))),
            format!("SUMMARY:{}", ics_escape(gs(&ev, "title"))), format!("DESCRIPTION:{}", ics_escape(gs(&ev, "description"))),
            format!("URL:{}", ics_escape(gs(&ev, "url"))), "END:VEVENT".into(),
        ]);
    }
    lines.push("END:VCALENDAR".into());
    format!("{}\r\n", lines.iter().map(|l| fold_ics_line(l)).collect::<Vec<_>>().join("\r\n"))
}

pub(super) fn build_provenance(agg: &Value) -> Value {
    let (mut seen, mut ingredients) = (BTreeSet::new(), Vec::new());
    let mut push_ref = |r: &Value| {
        if r.is_object() {
            let (lin, id, rev) = (gs(r, "lineage"), gs(r, "id"), r["revision"].as_i64().unwrap_or(0));
            if seen.insert(format!("{lin}:{id}:{rev}")) {
                ingredients.push(json!({ "title": id, "relationship": "parentOf", "lineage": lin, "revision": rev, "digest": r["digest"], "createdAt": r["createdAt"] }));
            }
        }
    };
    for ep in agg.get("episodes").and_then(Value::as_array).into_iter().flatten() {
        for k in ["narrativeRevisionRef", "visualRevisionRef", "integratedRevisionRef"] { if let Some(r) = ep.get(k) { push_ref(r); } }
    }
    for snap in agg.get("planningSnapshots").and_then(Value::as_array).into_iter().flatten() {
        for r in snap.get("sourceRevisionRefs").and_then(Value::as_array).into_iter().flatten() { push_ref(r); }
    }
    let rights: Vec<Value> = agg.get("rightsInterests").and_then(Value::as_array).into_iter().flatten().map(|e| json!({
        "id": e["id"], "type": e["type"], "partyId": e["partyId"], "status": e["status"],
        "agreementRevisionRef": e["agreementRevisionRef"], "evidenceRefs": e.get("evidenceRefs").cloned().unwrap_or_else(|| json!([])),
    })).collect();
    let ai_use: Vec<Value> = rights.iter().filter(|r| gs(r, "type").contains("ai-")).cloned().collect();
    let (agg_d, aud_d) = (format!("sha256:{}", canonical_digest(agg)), format!("sha256:{}", canonical_digest(agg.get("auditEvents").unwrap_or(&json!([])))));
    let title = agg.get("title").cloned().unwrap_or_else(|| json!(""));
    json!({
        "version": 1, "trust": "hash-only", "warning": "X.509 인증서로 서명되기 전에는 공개 신뢰 체인의 C2PA 서명이 아닙니다.",
        "claimGenerator": "ToonStudio Production Co-Creator", "claimGeneratorVersion": "1",
        "projectId": agg["projectId"], "workId": agg["workId"], "title": title,
        "aggregateRevision": agg.get("revision").cloned().unwrap_or_else(|| json!(0)), "aggregateDigest": agg_d,
        "generatedAt": format_iso8601_utc(now_ms()), "ingredients": ingredients,
        "assertions": { "credits": agg.get("creditManifests").cloned().unwrap_or_else(|| json!([])), "contributions": agg.get("contributions").cloned().unwrap_or_else(|| json!([])), "rights": rights, "aiUse": ai_use, "auditEventDigest": aud_d },
        "c2paDraft": { "claim_generator": "ToonStudio Production Co-Creator/1", "title": title, "format": "application/json", "ingredients": ingredients,
            "assertions": [{ "label": "toonstudio.production.aggregate", "data": { "digest": agg_d } }, { "label": "toonstudio.production.rights", "data": rights }] },
    })
}

pub(super) fn build_project_backup(agg: &Value) -> Value {
    let (now_iso, d) = (format_iso8601_utc(now_ms()), format!("sha256:{}", canonical_digest(agg)));
    json!({ "schema": "toonstudio.production.backup", "kind": "toonstudio.production.project-backup", "version": 1, "exportedAt": now_iso, "generatedAt": now_iso,
        "projectId": agg["projectId"], "workId": agg["workId"], "aggregateRevision": agg.get("revision").cloned().unwrap_or_else(|| json!(0)), "digest": d, "aggregateDigest": d, "aggregate": agg })
}

pub(super) fn build_signing_package(agg: &Value) -> Value {
    let (agg_d, aud_d) = (format!("sha256:{}", canonical_digest(agg)), format!("sha256:{}", canonical_digest(agg.get("auditEvents").unwrap_or(&json!([])))));
    let arr = |k: &str| agg.get(k).cloned().unwrap_or_else(|| json!([]));
    let mut payload = json!({
        "version": 1, "kind": "toonstudio.production.manual-signing-package", "legalSignatureApplied": false,
        "warning": "이 파일은 서명 대상과 해시를 정리한 수동 서명 보조 자료이며 전자서명 완료 증명이 아닙니다.",
        "generatedAt": format_iso8601_utc(now_ms()),
        "project": { "projectId": agg["projectId"], "workId": agg["workId"], "title": agg.get("title").cloned().unwrap_or_else(|| json!("")), "aggregateRevision": agg.get("revision").cloned().unwrap_or_else(|| json!(0)), "aggregateDigest": agg_d },
        "parties": arr("parties"), "assignments": arr("assignments"), "agreements": arr("agreements"),
        "scopePackages": arr("scopePackages"), "scopePackageAddenda": arr("scopePackageAddenda"),
        "rightsInterests": arr("rightsInterests"), "compensationPlans": arr("compensationPlans"), "auditEventDigest": aud_d,
        "instructions": ["서명할 PDF와 이 JSON을 같은 폴더에 보관합니다.", "PDF의 SHA-256 해시를 서명 기록 또는 서명자 확인 메모에 남깁니다.",
            "각 서명자의 서명 시각·이메일·역할과 서명 완료 파일을 별도 증빙으로 보존합니다.", "법적 전자서명이 필요하면 자체 호스팅 Documenso 등 검토된 공급자를 사용합니다."],
    });
    let pkg_d = format!("sha256:{}", canonical_digest(&payload));
    if let Value::Object(ref mut m) = payload { m.insert("packageDigest".into(), Value::String(pkg_d)); }
    payload
}

fn csv_cell(val: &str) -> String {
    let safe = if matches!(val.chars().next(), Some('=' | '+' | '-' | '@' | '\t' | '\r')) { format!("'{val}") } else { val.to_string() };
    format!("\"{}\"", safe.replace('"', "\"\""))
}

pub(super) fn build_tax_invoice_csv(agg: &Value) -> String {
    let vs = |v: Option<&Value>| match v { None | Some(Value::Null) => String::new(), Some(Value::String(s)) => s.clone(), Some(o) => o.to_string() };
    let hdr = ["invoiceId","agreementId","milestoneId","issuerPartyId","recipientPartyId","amountMinor","currency","status","issuedAt","dueAt","externalInvoiceRef","issuanceMode"];
    let mut rows = vec![hdr.iter().map(|c| csv_cell(c)).collect::<Vec<_>>().join(",")];
    for inv in agg.get("invoices").and_then(Value::as_array).into_iter().flatten() {
        let cells = [vs(inv.get("id")), vs(inv.get("agreementId")), vs(inv.get("milestoneId")), vs(inv.get("issuerPartyId")),
            vs(inv.get("recipientPartyId")), vs(inv.get("amountMinor")), vs(inv.get("currency")), vs(inv.get("status")),
            vs(inv.get("issuedAt")), vs(inv.get("dueAt")), vs(inv.get("externalInvoiceRef")), "manual-export-not-issued".into()];
        rows.push(cells.iter().map(|c| csv_cell(c)).collect::<Vec<_>>().join(","));
    }
    format!("\u{FEFF}{}\r\n", rows.join("\r\n"))
}

pub(super) struct EmailDraftInput { pub mutation_id: String, pub to: Vec<String>, pub cc: Vec<String>, pub subject: String, pub body: String }

pub(super) fn parse_email_draft(map: &Map<String, Value>) -> Result<EmailDraftInput, ApiError> {
    if map.keys().any(|k| !matches!(k.as_str(), "mutationId" | "to" | "cc" | "subject" | "body")) {
        return Err(ApiError::bad_request("허용되지 않은 필드가 포함되어 있어요."));
    }
    let mutation_id = require_uuid(map.get("mutationId"), "mutationId")?;
    let parse_list = |k: &str, req: bool| -> Result<Vec<String>, ApiError> {
        let Some(arr) = map.get(k).and_then(Value::as_array) else { return if req { Err(ApiError::bad_request("수신자 이메일 목록이 필요해요.")) } else { Ok(Vec::new()) }; };
        if (req && arr.is_empty()) || arr.len() > 20 { return Err(ApiError::bad_request("이메일 수신자는 1~20명 범위여야 해요.")); }
        arr.iter().map(|v| v.as_str().filter(|s| is_valid_email(s)).map(str::to_string).ok_or_else(|| ApiError::bad_request("올바른 이메일 주소가 아니에요."))).collect()
    };
    let (to, cc) = (parse_list("to", true)?, parse_list("cc", false)?);
    let subject = map.get("subject").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 200).ok_or_else(|| ApiError::bad_request("제목은 1~200자여야 해요."))?.to_string();
    let body = map.get("body").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 20_000).ok_or_else(|| ApiError::bad_request("본문은 1~20,000자여야 해요."))?.to_string();
    Ok(EmailDraftInput { mutation_id, to, cc, subject, body })
}

// --- Google OAuth & 자격증명 AES-256-GCM ---

pub(super) fn normalize_production_redirect_path(raw: &str) -> Option<String> {
    if raw.is_empty() || raw.len() > 512 || !raw.starts_with('/') || raw.starts_with("//") || raw.bytes().any(|b| b <= 0x1f || b == 0x7f || b == b'\\') { return None; }
    let u = Url::parse(&format!("https://toonstudio.invalid{raw}")).ok()?;
    if u.scheme() != "https" || u.host() != Some(Host::Domain("toonstudio.invalid")) || u.port().is_some() || !u.username().is_empty() || u.password().is_some() { return None; }
    let p = u.path();
    if p.starts_with("//") || (p != "/production" && !p.starts_with("/production/")) { return None; }
    Some(match u.query() { Some(q) => format!("{p}?{q}"), None => p.to_string() })
}

pub(super) fn append_redirect_query(path: &str, pairs: &[(&str, &str)]) -> String {
    let safe = normalize_production_redirect_path(path).unwrap_or_else(|| "/production".into());
    let Ok(mut u) = Url::parse(&format!("https://toonstudio.invalid{safe}")) else { return "/production".into(); };
    { let mut qp = u.query_pairs_mut(); for (k, v) in pairs { qp.append_pair(k, v); } }
    match u.query() { Some(q) => format!("{}?{q}", u.path()), None => u.path().to_string() }
}

pub(super) fn encrypt_google_cred(cred: &Value, key: &[u8; 32]) -> Result<String, ApiError> {
    let iv: [u8; 12] = random_bytes(12).ok().and_then(|b| b.try_into().ok()).ok_or_else(|| ApiError::static_json(503, br#"{"code":"entropy_error","statusCode":503}"#))?;
    let (ct, tag) = aes256_gcm_encrypt(key, &iv, &[], canonical_json_string(cred).as_bytes());
    Ok(format!("v1.{}.{}.{}", base64url_encode(&iv), base64url_encode(&tag), base64url_encode(&ct)))
}

pub(super) fn decrypt_google_cred(raw: &str, key: &[u8; 32]) -> Result<Value, ExternalCallError> {
    let bad = || ExternalCallError::deterministic("invalid_credential_envelope");
    let p: Vec<&str> = raw.split('.').collect();
    if p.len() != 4 || p[0] != "v1" { return Err(bad()); }
    let iv: [u8; 12] = base64url_decode(p[1]).and_then(|b| b.try_into().ok()).ok_or_else(bad)?;
    let tag: [u8; 16] = base64url_decode(p[2]).and_then(|b| b.try_into().ok()).ok_or_else(bad)?;
    let plain = aes256_gcm_decrypt(key, &iv, &[], &base64url_decode(p[3]).ok_or_else(bad)?, &tag).ok_or_else(bad)?;
    serde_json::from_slice(&plain).map_err(|_| ExternalCallError::deterministic("invalid_credential_payload"))
}

pub(super) fn credential_from_token_json(tok: &Value, fallback_refresh: Option<&str>) -> Result<Value, ExternalCallError> {
    let bad = || ExternalCallError::deterministic("invalid_google_token_response");
    let access = tok.get("access_token").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or_else(bad)?;
    let exp = tok.get("expires_in").and_then(Value::as_u64).ok_or_else(bad)?;
    Ok(json!({ "accessToken": access, "refreshToken": tok.get("refresh_token").and_then(Value::as_str).or(fallback_refresh),
        "expiresAt": format_iso8601_utc(now_ms().saturating_add(exp.max(60) * 1_000)),
        "tokenType": tok.get("token_type").and_then(Value::as_str).unwrap_or("Bearer"),
        "scope": tok.get("scope").and_then(Value::as_str).unwrap_or(&GOOGLE_SCOPES.join(" ")) }))
}

pub(super) fn google_token_post(state: &CoreState, form: String, timeout_ms: u64) -> Result<Value, ExternalCallError> {
    external_fetch_json(state, "POST", "https://oauth2.googleapis.com/token", vec![("Content-Type".into(), "application/x-www-form-urlencoded".into())], Some(Bytes::from(form)), timeout_ms)
}

fn preflight_google_connection(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, cfg: &IntegrationConfig, actor_id: &str, project_id: &str,
) -> Result<(), ApiError> {
    let key = cfg.google_encryption_key.as_ref().filter(|_| cfg.google_configured).ok_or_else(|| ApiError::bad_request("google_workspace_not_configured"))?;
    let conn_key = format!("{project_id}:{actor_id}");
    let enc = run_ledger(state, ledger, true, |g| Ok(g.google_connections.get(&conn_key).map(|c| Value::String(c.encrypted_tokens.clone())).unwrap_or(Value::Null)))?;
    let cur = decrypt_google_cred(enc.as_str().ok_or_else(|| ApiError::bad_request("google_workspace_not_connected"))?, key).map_err(|e| ApiError::bad_request(&e.code))?;
    if cur["expiresAt"].as_str().and_then(parse_iso8601_ms).unwrap_or(0) <= (now_ms() as i64) + 60_000 && cur["refreshToken"].as_str().is_none() {
        return Err(ApiError::bad_request("google_refresh_token_missing"));
    }
    Ok(())
}

fn load_or_refresh_google_cred(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, cfg: &IntegrationConfig, actor_id: &str, project_id: &str,
) -> Result<Value, ExternalCallError> {
    let key = cfg.google_encryption_key.as_ref().filter(|_| cfg.google_configured).ok_or_else(|| ExternalCallError::deterministic("google_workspace_not_configured"))?;
    let conn_key = format!("{project_id}:{actor_id}");
    let conn = run_ledger(state, ledger, true, |g| Ok(g.google_connections.get(&conn_key).and_then(|c| serde_json::to_value(c).ok()).unwrap_or(Value::Null)))
        .map_err(|_| ExternalCallError::uncertain("ledger_unavailable", None))?;
    let cur = decrypt_google_cred(conn.get("encryptedTokens").and_then(Value::as_str).ok_or_else(|| ExternalCallError::deterministic("google_workspace_not_connected"))?, key)?;
    if cur["expiresAt"].as_str().and_then(parse_iso8601_ms).unwrap_or(0) > (now_ms() as i64) + 60_000 { return Ok(cur); }
    let refresh = cur["refreshToken"].as_str().ok_or_else(|| ExternalCallError::deterministic("google_refresh_token_missing"))?;
    let form = format!("client_id={}&client_secret={}&refresh_token={}&grant_type=refresh_token",
        percent_encode_component(cfg.google_client_id.as_deref().unwrap_or("")), percent_encode_component(cfg.google_client_secret.as_deref().unwrap_or("")), percent_encode_component(refresh));
    let next = credential_from_token_json(&google_token_post(state, form, cfg.timeout_ms)?, Some(refresh))?;
    let re_enc = encrypt_google_cred(&next, key).map_err(|_| ExternalCallError::uncertain("credential_encrypt_failed", None))?;
    let scopes: Vec<String> = gs(&next, "scope").split_whitespace().map(str::to_string).collect();
    let _ = run_ledger(state, ledger, false, |g| {
        if let Some(c) = g.google_connections.get_mut(&conn_key) { c.encrypted_tokens = re_enc; c.scopes = scopes; c.updated_at = format_iso8601_utc(now_ms()); }
        Ok(Value::Null)
    });
    Ok(next)
}

pub(super) fn auth_hdr(cred: &Value) -> String { format!("{} {}", cred["tokenType"].as_str().unwrap_or("Bearer"), gs(cred, "accessToken")) }

pub(super) fn attachment_res(ct: &str, filename: &str, body: String) -> HttpResponse {
    let mut res = HttpResponse::text(200, ct, body);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res.set_header("Content-Disposition", &format!("attachment; filename=\"{filename}\""));
    res
}

// --- 14개 라우트 디스패처 ---

pub(crate) fn handle(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if req.method == HttpMethod::Get && segs == ["integrations", "google", "callback"] { return handle_google_callback(state, ledger, req, ctx).map(Some); }
    if segs.len() < 4 || segs[0] != "projects" || segs[2] != "integrations" { return Ok(None); }
    let project_id = require_identity(segs[1], "projectId")?;
    match (&req.method, &segs[3..]) {
        (HttpMethod::Get, ["capabilities"]) => handle_capabilities(state, ledger, ctx, &project_id).map(Some),
        (HttpMethod::Get, ["calendar"]) => Ok(Some(no_store_json(200, &json!({ "events": build_calendar_events(&auth_project(state, ledger, ctx, &project_id, "view")?.1, load_integration_config(state).public_origin.as_deref()) })))),
        (HttpMethod::Get, ["calendar.ics"]) => Ok(Some(attachment_res("text/calendar; charset=utf-8", &format!("production-{project_id}.ics"), build_calendar_ics(&auth_project(state, ledger, ctx, &project_id, "view")?.1, load_integration_config(state).public_origin.as_deref())))),
        (HttpMethod::Get, ["provenance"]) => Ok(Some(no_store_json(200, &build_provenance(&auth_project(state, ledger, ctx, &project_id, "view")?.1)))),
        (HttpMethod::Get, ["project-backup"]) => Ok(Some(no_store_json(200, &build_project_backup(&auth_project(state, ledger, ctx, &project_id, "manage")?.1)))),
        (HttpMethod::Get, ["signing-package"]) => Ok(Some(no_store_json(200, &build_signing_package(&auth_project(state, ledger, ctx, &project_id, "manage")?.1)))),
        (HttpMethod::Get, ["tax-invoices.csv"]) => Ok(Some(attachment_res("text/csv; charset=utf-8", &format!("tax-invoices-{project_id}.csv"), build_tax_invoice_csv(&auth_project(state, ledger, ctx, &project_id, "manage")?.1)))),
        (HttpMethod::Post, ["email", "mailto"]) => {
            let _ = auth_project(state, ledger, ctx, &project_id, "view")?;
            let d = parse_email_draft(&parse_json_object(req)?)?;
            let to = d.to.iter().map(|e| percent_encode_component(e)).collect::<Vec<_>>().join(",");
            let mut qs = format!("subject={}&body={}", percent_encode_component(&d.subject), percent_encode_component(&d.body));
            if !d.cc.is_empty() { qs.push_str(&format!("&cc={}", percent_encode_component(&d.cc.join(",")))); }
            Ok(Some(no_store_json(201, &json!({ "url": format!("mailto:{to}?{qs}"), "mode": "local-client" }))))
        }
        (HttpMethod::Get, ["google", "connect"]) => handle_google_connect(state, ledger, req, ctx, &project_id).map(Some),
        (HttpMethod::Delete, ["google"]) => {
            let (actor, _) = auth_project(state, ledger, ctx, &project_id, "view")?;
            run_ledger(state, ledger, false, |g| { g.google_connections.remove(&format!("{project_id}:{}", actor.id)); Ok(Value::Null) })?;
            Ok(Some(no_store_json(200, &json!({ "disconnected": true }))))
        }
        (HttpMethod::Post, ["google", "calendar", "sync"]) => handle_google_calendar_sync(state, ledger, req, ctx, &project_id).map(Some),
        (HttpMethod::Post, ["google", "gmail", "drafts"]) => handle_gmail_draft(state, ledger, req, ctx, &project_id).map(Some),
        (HttpMethod::Post, ["google", "drive", "files"]) => handle_google_drive_upload(state, ledger, req, ctx, &project_id).map(Some),
        _ => Ok(None),
    }
}

// Shared stable reason code for native production payment verification.
pub(super) const NATIVE_TOSS_DISABLED_CODE: &str = "production_native_toss_unavailable";

fn handle_capabilities(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, ctx: &RequestContext, project_id: &str) -> Result<HttpResponse, ApiError> {
    let (actor, _) = auth_project(state, ledger, ctx, project_id, "view")?;
    let (cfg, now) = (load_integration_config(state), now_ms());
    let day = utc_day_key(now);
    let snap = run_ledger(state, ledger, true, |g| {
        let u = |m: &str| *g.integration_daily_usage.get(&format!("{day}:{project_id}:{m}")).unwrap_or(&0);
        Ok(json!({ "connected": g.google_connections.contains_key(&format!("{project_id}:{}", actor.id)),
            "cal": u("sync-events"), "gmail": u("create-draft"), "drive": u("upload-artifact"), "notif": u("send-notification"), "doc": u("create-envelope") }))
    })?;
    let (conn, l) = (snap["connected"].as_bool().unwrap_or(false), cfg.daily_limits);
    let (uc, ug, ud, un, ue) = (snap["cal"].as_u64().unwrap_or(0), snap["gmail"].as_u64().unwrap_or(0), snap["drive"].as_u64().unwrap_or(0), snap["notif"].as_u64().unwrap_or(0), snap["doc"].as_u64().unwrap_or(0));
    let toss_mode = if state.config.is_production() || !cfg.toss_configured { "disabled" } else if cfg.toss_test_mode { "test" } else if cfg.toss_live_allowed { "live-explicitly-enabled" } else { "live-blocked" };
    Ok(no_store_json(200, &json!({
        "version": 1, "zeroCostFirst": true, "costPolicy": cfg.cost_policy,
        "budget": { "resetsAt": format_iso8601_utc(next_utc_midnight_ms(now)),
            "limits": { "googleCalendarSyncs": l.google_calendar_syncs, "gmailDrafts": l.gmail_drafts, "googleDriveUploads": l.drive_uploads, "notifications": l.notifications, "documensoEnvelopes": l.documenso_envelopes },
            "used": { "googleCalendarSyncs": uc, "gmailDrafts": ug, "googleDriveUploads": ud, "notifications": un, "documensoEnvelopes": ue },
            "remaining": { "googleCalendarSyncs": l.google_calendar_syncs.saturating_sub(uc), "gmailDrafts": l.gmail_drafts.saturating_sub(ug), "googleDriveUploads": l.drive_uploads.saturating_sub(ud), "notifications": l.notifications.saturating_sub(un), "documensoEnvelopes": l.documenso_envelopes.saturating_sub(ue) } },
        "calendar": { "icsExport": true, "googleTemplateLinks": true, "googleApiConfigured": cfg.google_configured, "googleConnected": conn },
        "email": { "mailtoDraft": true, "gmailApiConfigured": cfg.google_configured, "googleConnected": conn },
        "drive": { "googleApiConfigured": cfg.google_configured, "googleConnected": conn, "scope": "drive.file", "artifacts": DRIVE_ARTIFACTS },
        "notifications": { "webPush": cfg.vapid_subject.is_some() && cfg.vapid_public_key.is_some() && cfg.vapid_private_key.is_some(), "vapidPublicKey": cfg.vapid_public_key,
            "genericWebhook": cfg.generic_webhook_url.is_some() && cfg.generic_webhook_secret.is_some(), "discord": cfg.discord_webhook_url.is_some(), "ntfy": cfg.ntfy_base_url.is_some() && cfg.ntfy_topic.is_some() },
        "signatures": { "documensoConfigured": cfg.documenso_configured, "selfHosted": cfg.documenso_self_hosted, "hostedAllowed": cfg.documenso_hosted_allowed, "manualSigningPackage": true, "fallback": "download-pdf-and-sign-manually" },
        "payments": { "tossConfigured": cfg.toss_configured && !state.config.is_production(), "mode": toss_mode,
            "disabledReason": state.config.is_production().then_some(NATIVE_TOSS_DISABLED_CODE) },
        "taxInvoice": { "csvExport": true, "googleSheetExport": cfg.google_configured, "automaticIssuance": false },
        "provenance": { "hashManifest": true, "c2paDraft": true, "trustedCertificateSigning": false },
    })))
}

fn handle_google_connect(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, project_id: &str) -> Result<HttpResponse, ApiError> {
    let (actor, _) = auth_project(state, ledger, ctx, project_id, "view")?;
    let safe_redirect = normalize_production_redirect_path(req.query_first("redirectPath").unwrap_or("/production"))
        .ok_or_else(|| ApiError::bad_request("redirectPath는 /production 안의 경로여야 해요."))?;
    let cfg = load_integration_config(state);
    if !cfg.google_configured { return Err(ApiError::bad_request("google_workspace_not_configured")); }
    let oauth_state = base64url_encode(&random_bytes(32).map_err(|_| ApiError::static_json(503, br#"{"code":"entropy_error","statusCode":503}"#))?);
    let (state_hash, expires_at_ms) = (sha256_prefixed(oauth_state.as_bytes()), now_ms().saturating_add(10 * 60 * 1_000));
    run_ledger(state, ledger, false, |g| {
        let now = now_ms();
        g.google_oauth_states.retain(|_, v| !v.consumed && v.expires_at_ms > now);
        cap_receipt_map(&mut g.google_oauth_states);
        g.google_oauth_states.insert(state_hash.clone(), GoogleOAuthStateRecord {
            state_hash, project_id: project_id.into(), actor_user_id: actor.id.clone(), redirect_path: safe_redirect, expires_at_ms, consumed: false,
        });
        Ok(Value::Null)
    })?;
    let auth_url = format!("https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&access_type=offline&prompt=consent&include_granted_scopes=true&scope={}&state={}",
        percent_encode_component(cfg.google_client_id.as_deref().unwrap_or("")), percent_encode_component(cfg.google_redirect_uri.as_deref().unwrap_or("")),
        percent_encode_component(&GOOGLE_SCOPES.join(" ")), percent_encode_component(&oauth_state));
    Ok(no_store_json(200, &json!({ "authorizationUrl": auth_url, "expiresAt": format_iso8601_utc(expires_at_ms) })))
}

fn handle_google_callback(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let raw_state = req.query_first("state").filter(|s| (32..=1024).contains(&s.len())).ok_or_else(|| ApiError::bad_request("Google OAuth state 파라미터가 올바르지 않아요."))?;
    let raw_code = req.query_first("code");
    let raw_err = req.query_first("error");
    if raw_code.is_some() == raw_err.is_some() { return Err(ApiError::bad_request("Google OAuth callback requires exactly one of code or error")); }
    let code = raw_code.map(|s| if !s.is_empty() && s.len() <= 4096 { Ok(s) } else { Err(ApiError::bad_request("Google OAuth code가 올바르지 않아요.")) }).transpose()?;
    let err_param = raw_err.map(|s| if !s.is_empty() && s.len() <= 256 { Ok(s) } else { Err(ApiError::bad_request("Google OAuth error가 올바르지 않아요.")) }).transpose()?;
    let state_hash = sha256_prefixed(raw_state.as_bytes());
    let consumed = run_ledger(state, ledger, false, |g| {
        let Some(rec) = g.google_oauth_states.get_mut(&state_hash).filter(|r| !r.consumed && r.expires_at_ms > now_ms()) else {
            return Err(ApiError::bad_request("Google 연결 요청이 만료되었거나 이미 사용됐어요."));
        };
        rec.consumed = true;
        Ok(json!({ "projectId": rec.project_id, "actorUserId": rec.actor_user_id, "redirectPath": rec.redirect_path }))
    })?;
    let (pid, started_by, redir) = (gs(&consumed, "projectId"), gs(&consumed, "actorUserId"), gs(&consumed, "redirectPath"));
    if resolve_production_actor(state, ctx, "로그인이 필요해요.").ok().as_ref().map(|a| a.id.as_str()) != Some(started_by) {
        return Err(ApiError::forbidden("Google 연결은 시작한 계정으로 로그인한 브라우저에서만 완료할 수 있어요. 다시 로그인한 뒤 연결을 새로 시작해 주세요."));
    }
    let see_other = |loc: &str| { let mut r = HttpResponse::empty(303); r.set_header("Location", loc); r.set_header("Cache-Control", "no-store, max-age=0"); r };
    if let Some(err_val) = err_param { return Ok(see_other(&append_redirect_query(redir, &[("integration", "google"), ("status", "denied"), ("error", err_val)]))); }
    load_project_with_access(state, ledger, started_by, pid, "view")?;
    let cfg = load_integration_config(state);
    let enc_key = cfg.google_encryption_key.as_ref().filter(|_| cfg.google_configured).ok_or_else(|| ApiError::bad_request("google_workspace_not_configured"))?;
    let form = format!("code={}&client_id={}&client_secret={}&redirect_uri={}&grant_type=authorization_code",
        percent_encode_component(code.unwrap_or("")), percent_encode_component(cfg.google_client_id.as_deref().unwrap_or("")),
        percent_encode_component(cfg.google_client_secret.as_deref().unwrap_or("")), percent_encode_component(cfg.google_redirect_uri.as_deref().unwrap_or("")));
    let cred = credential_from_token_json(&google_token_post(state, form, cfg.timeout_ms).map_err(|e| e.to_api_error())?, None).map_err(|e| e.to_api_error())?;
    let user = external_fetch_json(state, "GET", "https://openidconnect.googleapis.com/v1/userinfo", vec![("Authorization".into(), auth_hdr(&cred))], None, cfg.timeout_ms).map_err(|e| e.to_api_error())?;
    let email = user.get("email").or_else(|| user.get("sub")).and_then(Value::as_str).map(str::to_string);
    let (encrypted, scopes, now_iso) = (encrypt_google_cred(&cred, enc_key)?, gs(&cred, "scope").split_whitespace().map(str::to_string).collect(), format_iso8601_utc(now_ms()));
    run_ledger(state, ledger, false, |g| {
        g.google_connections.insert(format!("{pid}:{started_by}"), GoogleConnectionRecord {
            project_id: pid.into(), user_id: started_by.into(), email, encrypted_tokens: encrypted, scopes, connected_at: now_iso.clone(), updated_at: now_iso,
        });
        Ok(Value::Null)
    })?;
    Ok(see_other(&append_redirect_query(redir, &[("integration", "google"), ("status", "connected")])))
}

fn handle_google_calendar_sync(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, project_id: &str) -> Result<HttpResponse, ApiError> {
    let (actor, agg) = auth_project(state, ledger, ctx, project_id, "view")?;
    let mutation_id = require_uuid(parse_json_object(req)?.get("mutationId"), "mutationId")?;
    let cfg = load_integration_config(state);
    let events = build_calendar_events(&agg, cfg.public_origin.as_deref());
    if events.len() > 250 { return Err(ApiError::bad_request("한 번에 Google Calendar로 동기화할 수 있는 일정은 250개 이하예요.")); }
    preflight_google_connection(state, ledger, &cfg, &actor.id, project_id)?;
    let req_val = json!({ "aggregateRevision": agg.get("revision").cloned().unwrap_or_else(|| json!(0)),
        "events": events.iter().map(|e| json!({ "key": e["key"], "startsAt": e["startsAt"], "endsAt": e["endsAt"] })).collect::<Vec<_>>() });
    let res = run_fenced(state, ledger, project_id, &actor.id, &mutation_id, &req_val, Some(("sync-events", cfg.daily_limits.google_calendar_syncs)), || {
        let auth = auth_hdr(&load_or_refresh_google_cred(state, ledger, &cfg, &actor.id, project_id)?);
        let mut synced = Vec::with_capacity(events.len());
        for ev in &events {
            let key = gs(ev, "key");
            let ev_id = &sha256_hex(format!("{project_id}:{key}").as_bytes())[..40];
            let body = Bytes::from(json!({ "id": ev_id, "summary": ev["title"], "description": format!("{}\n\n{}", gs(ev, "description"), gs(ev, "url")),
                "start": { "dateTime": ev["startsAt"], "timeZone": "UTC" }, "end": { "dateTime": ev["endsAt"], "timeZone": "UTC" },
                "extendedProperties": { "private": { "toonstudioProjectId": project_id, "toonstudioEventKey": key } } }).to_string());
            let hdrs = vec![("Authorization".into(), auth.clone()), ("Content-Type".into(), "application/json".into())];
            let item = match external_fetch_json(state, "POST", "https://www.googleapis.com/calendar/v3/calendars/primary/events", hdrs.clone(), Some(body.clone()), cfg.timeout_ms) {
                Ok(v) => v,
                Err(e) if e.http_status == Some(409) => external_fetch_json(state, "PUT", &format!("https://www.googleapis.com/calendar/v3/calendars/primary/events/{ev_id}"), hdrs, Some(body), cfg.timeout_ms)?,
                Err(e) => return Err(e),
            };
            synced.push(item);
        }
        Ok((json!({ "synced": synced.len(), "events": synced }), None))
    })?;
    Ok(no_store_json(201, &res))
}

fn handle_gmail_draft(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, project_id: &str) -> Result<HttpResponse, ApiError> {
    let (actor, _) = auth_project(state, ledger, ctx, project_id, "view")?;
    let map = parse_json_object(req)?;
    let d = parse_email_draft(&map)?;
    let (cfg, req_val) = (load_integration_config(state), Value::Object(map));
    preflight_google_connection(state, ledger, &cfg, &actor.id, project_id)?;
    let res = run_fenced(state, ledger, project_id, &actor.id, &d.mutation_id, &req_val, Some(("create-draft", cfg.daily_limits.gmail_drafts)), || {
        let cred = load_or_refresh_google_cred(state, ledger, &cfg, &actor.id, project_id)?;
        let mut lines = vec![format!("To: {}", d.to.join(", "))];
        if !d.cc.is_empty() { lines.push(format!("Cc: {}", d.cc.join(", "))); }
        lines.extend([format!("Subject: =?UTF-8?B?{}?=", base64_encode(d.subject.as_bytes())), "MIME-Version: 1.0".into(),
            "Content-Type: text/plain; charset=\"UTF-8\"".into(), "Content-Transfer-Encoding: base64".into(), String::new(), base64_encode(d.body.as_bytes())]);
        let out = external_fetch_json(state, "POST", "https://gmail.googleapis.com/gmail/v1/users/me/drafts",
            vec![("Authorization".into(), auth_hdr(&cred)), ("Content-Type".into(), "application/json".into())],
            Some(Bytes::from(json!({ "message": { "raw": base64url_encode(lines.join("\r\n").as_bytes()) } }).to_string())), cfg.timeout_ms)?;
        Ok((out.clone(), out.get("id").and_then(Value::as_str).map(str::to_string)))
    })?;
    Ok(no_store_json(201, &res))
}

fn handle_google_drive_upload(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, project_id: &str) -> Result<HttpResponse, ApiError> {
    let map = parse_json_object(req)?;
    let mutation_id = require_uuid(map.get("mutationId"), "mutationId")?;
    let artifact = map.get("artifact").and_then(Value::as_str).filter(|a| DRIVE_ARTIFACTS.contains(a)).ok_or_else(|| ApiError::bad_request("지원하지 않는 Google Drive 산출물 종류예요."))?;
    let folder_id = match map.get("folderId") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() || t.len() > 200 || !t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') { return Err(ApiError::bad_request("folderId 형식이 올바르지 않아요.")); }
            Some(t.to_string())
        }
        _ => return Err(ApiError::bad_request("folderId는 문자열이어야 해요.")),
    };
    let (actor, agg) = auth_project(state, ledger, ctx, project_id, if artifact == "project-backup" || artifact.starts_with("tax-invoice-") { "manage" } else { "view" })?;
    let cfg = load_integration_config(state);
    let sid: String = project_id.chars().map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') { c } else { '-' }).collect();
    let (file_name, src_mime, google_mime, content) = match artifact {
        "project-backup" => (format!("toonstudio-production-{sid}-backup.json"), "application/json", None, format!("{}\n", serde_json::to_string_pretty(&build_project_backup(&agg)).unwrap_or_default())),
        "calendar-ics" => (format!("toonstudio-production-{sid}-calendar.ics"), "text/calendar", None, build_calendar_ics(&agg, cfg.public_origin.as_deref())),
        "provenance-json" => (format!("toonstudio-production-{sid}-provenance.json"), "application/json", None, format!("{}\n", serde_json::to_string_pretty(&build_provenance(&agg)).unwrap_or_default())),
        "tax-invoice-csv" => (format!("toonstudio-production-{sid}-tax-invoices.csv"), "text/csv", None, build_tax_invoice_csv(&agg)),
        _ => (format!("toonstudio-production-{sid}-tax-invoices"), "text/csv", Some("application/vnd.google-apps.spreadsheet"), build_tax_invoice_csv(&agg)),
    };
    if content.is_empty() || content.len() > 5 * 1_024 * 1_024 { return Err(ApiError::bad_request("google_drive_artifact_size_exceeded")); }
    preflight_google_connection(state, ledger, &cfg, &actor.id, project_id)?;
    let digest = sha256_prefixed(content.as_bytes());
    let req_val = json!({ "aggregateRevision": agg.get("revision").cloned().unwrap_or_else(|| json!(0)), "artifact": artifact, "folderId": folder_id, "digest": digest });
    let res = run_fenced(state, ledger, project_id, &actor.id, &mutation_id, &req_val, Some(("upload-artifact", cfg.daily_limits.drive_uploads)), || {
        let auth = auth_hdr(&load_or_refresh_google_cred(state, ledger, &cfg, &actor.id, project_id)?);
        let esc = |s: &str| s.replace('\\', "\\\\").replace('\'', "\\'");
        let mut preds = vec!["trashed = false".into(), format!("appProperties has {{ key='toonstudioProjectId' and value='{}' }}", esc(project_id)), format!("appProperties has {{ key='toonstudioArtifact' and value='{}' }}", esc(artifact))];
        if google_mime.is_some() { preds.push(format!("appProperties has {{ key='toonstudioContentDigest' and value='{}' }}", esc(&digest))); }
        if let Some(ref fid) = folder_id { preds.push(format!("'{}' in parents", esc(fid))); }
        let list_url = format!("https://www.googleapis.com/drive/v3/files?q={}&spaces=drive&pageSize=2&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType,webViewLink,createdTime,modifiedTime,size)", percent_encode_component(&preds.join(" and ")));
        let existing = external_fetch_json(state, "GET", &list_url, vec![("Authorization".into(), auth.clone())], None, cfg.timeout_ms)?.get("files").and_then(Value::as_array).and_then(|a| a.first()).cloned();
        let make_out = |f: &Value, created: bool| {
            let id = gs(f, "id").to_string();
            (json!({ "id": id, "name": f["name"], "mimeType": f["mimeType"], "webViewLink": f.get("webViewLink").cloned().unwrap_or(Value::Null), "created": created, "digest": digest, "artifact": artifact }), Some(id))
        };
        if let Some(ref ex) = existing { if google_mime.is_some() { return Ok(make_out(ex, false)); } }
        let boundary = format!("toonspectrum_{}", &sha256_hex(format!("{project_id}:{artifact}:{}", content.len()).as_bytes())[..24]);
        let mut meta = json!({ "name": file_name, "mimeType": google_mime.unwrap_or(src_mime), "appProperties": { "toonstudioProjectId": project_id, "toonstudioArtifact": artifact, "toonstudioContentDigest": digest } });
        if existing.is_none() { if let (Some(ref fid), Value::Object(ref mut m)) = (&folder_id, &mut meta) { m.insert("parents".into(), json!([fid])); } }
        let body = format!("--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{boundary}\r\nContent-Type: {src_mime}; charset=UTF-8\r\nContent-Transfer-Encoding: binary\r\n\r\n{content}\r\n--{boundary}--\r\n");
        let fields = "id,name,mimeType,webViewLink,createdTime,modifiedTime,size";
        let (method, upload_url, created) = match &existing {
            Some(ex) => ("PATCH", format!("https://www.googleapis.com/upload/drive/v3/files/{}?uploadType=multipart&fields={}", percent_encode_component(gs(ex, "id")), percent_encode_component(fields)), false),
            None => ("POST", format!("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields={}", percent_encode_component(fields)), true),
        };
        let file = external_fetch_json(state, method, &upload_url, vec![("Authorization".into(), auth), ("Content-Type".into(), format!("multipart/related; boundary={boundary}"))], Some(Bytes::from(body)), cfg.timeout_ms)?;
        if gs(&file, "id").is_empty() { return Err(ExternalCallError::deterministic("invalid_google_drive_file_response")); }
        Ok(make_out(&file, created))
    })?;
    Ok(no_store_json(201, &res))
}
