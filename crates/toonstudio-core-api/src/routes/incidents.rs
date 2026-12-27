//! 수동·주기 점검은 같은 잠금과 원장을 쓴다. 장애 기록 커밋 후에만 알림을 보낸다.
use super::{
    domain_store::{run_ledger, Ledger},
    health, CoreState,
};
use crate::{
    config::ApiRuntimeRole,
    crypto::{format_iso8601_utc as iso, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms},
    http_types::{HttpMethod, HttpRequest, HttpResponse},
    outbound_http::OutboundRequest,
    pg_rw::{incidents as pg_inc, PgRwError, PgRwPool},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, TryLockError,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

const INCIDENT_DOMAIN: &str = "incident-alerts";
const READINESS_KIND: &str = "readiness";
#[derive(Clone)]
pub struct Config {
    enabled: bool,
    email: Option<String>,
    key: Option<String>,
    from: Option<String>,
    base: String,
    threshold: u64,
    interval: u64,
    timeout: u64,
    cooldown: u64,
}

impl std::fmt::Debug for Config {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("IncidentConfig")
            .field("enabled", &self.enabled)
            .finish_non_exhaustive()
    }
}

impl Default for Config {
    fn default() -> Self {
        Self::from_env(|_| None)
    }
}

fn integer(s: &str) -> Option<i64> {
    let s = s.trim_start();
    let digits = s.trim_start_matches(['-', '+']);
    if s.len() - digits.len() > 1 {
        return None;
    }
    let n = digits.bytes().take_while(u8::is_ascii_digit).count();
    s.get(..s.len() - digits.len() + n)?.parse().ok()
}

impl Config {
    pub fn from_env(get: impl Fn(&str) -> Option<String>) -> Self {
        let read = |key: &str| {
            get(key)
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
        };
        let positive = |k: &str, default| {
            read(k)
                .and_then(|v| integer(&v))
                .filter(|n| *n > 0)
                .map_or(default, |n| n as u64)
        };
        Self {
            enabled: get("INCIDENT_ALERTS_ENABLED").as_deref() == Some("true"),
            email: read("INCIDENT_ALERT_EMAIL"),
            key: read("RESEND_API_KEY"),
            from: read("AUTH_EMAIL_FROM"),
            base: read("WEB_APP_BASE_URL")
                .unwrap_or_else(|| "http://localhost:5173".into())
                .trim_end_matches('/')
                .into(),
            threshold: positive("INCIDENT_ALERT_FAILURE_THRESHOLD", 2),
            interval: positive("INCIDENT_ALERT_PROBE_INTERVAL_MS", 60000),
            timeout: positive("INCIDENT_ALERT_PROBE_TIMEOUT_MS", 5000),
            cooldown: positive("INCIDENT_ALERT_COOLDOWN_MINUTES", 60).saturating_mul(60000),
        }
    }

    fn delivery(&self) -> Option<(&str, &str, &str)> {
        Some((
            self.email.as_deref()?,
            self.key.as_deref()?,
            self.from.as_deref()?,
        ))
    }

    fn send(&self, state: &CoreState, title: &str, body: &str, id: Option<&str>) -> Value {
        let Some((to, key, from)) = self.delivery() else {
            eprintln!("[incident-alert] {title} — {body}");
            return json!({"delivered":false,"reason":"alert-sender-not-configured"});
        };
        let mut text = format!("{body}\n상태 확인: {}/admin/platform/operations", self.base);
        if let Some(id) = id {
            text.push_str(&format!("\n장애 ID: {id}"))
        }
        let data = json!({"from":from,"to":[to],"subject":format!("[툰스튜디오 장애 알림] {title}"),"text":text});
        match state.outbound.execute(&OutboundRequest {
            method: "POST".into(),
            url: "https://api.resend.com/emails".into(),
            headers: vec![
                ("Authorization".into(), format!("Bearer {key}")),
                ("Content-Type".into(), "application/json".into()),
            ],
            body: Some(data.to_string().into()),
            timeout_ms: 10000,
            max_response_bytes: 65536,
        }) {
            Ok(r) if (200..300).contains(&r.status) => json!({"delivered":true}),
            Ok(_) => json!({"delivered":false,"reason":"resend-delivery-failed"}),
            Err(_) => json!({"delivered":false,"reason":"resend-delivery-error"}),
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Monitor {
    records: Vec<Incident>,
    checks: Vec<(u64, bool)>,
    failures: u64,
    last: Option<Evaluation>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Incident {
    id: String,
    kind: String,
    severity: Severity,
    status: String,
    title: String,
    detail: String,
    failed_capabilities: Vec<String>,
    started_at: String,
    resolved_at: Option<String>,
    acknowledged_at: Option<String>,
    acknowledged_by: Option<String>,
    last_alert_at: Option<String>,
    alert_count: u64,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, PartialOrd)]
#[serde(rename_all = "lowercase")]
enum Severity {
    Minor,
    Major,
    Critical,
}

impl Severity {
    fn as_str(self) -> &'static str {
        match self { Self::Minor => "minor", Self::Major => "major", Self::Critical => "critical" }
    }
}

enum IncidentRoute<'a> { Status, List, Acknowledge(&'a str), Check, TestAlert }

fn parse_route(orig_path: &str) -> Option<IncidentRoute<'_>> {
    let mut it = orig_path.trim_end_matches('/').strip_prefix('/')?.split('/');
    if !it.next()?.eq_ignore_ascii_case("api") || !it.next()?.eq_ignore_ascii_case("admin") { return None; }
    let (s2, s3, s4) = (it.next()?, it.next(), it.next());
    if it.next().is_some() { return None; }
    match (s3, s4) {
        (None, None) if s2.eq_ignore_ascii_case("incident-status") => Some(IncidentRoute::Status),
        (None, None) if s2.eq_ignore_ascii_case("incidents") => Some(IncidentRoute::List),
        (Some(id), Some(act)) if s2.eq_ignore_ascii_case("incidents") && !id.is_empty() && act.eq_ignore_ascii_case("acknowledge") => Some(IncidentRoute::Acknowledge(id)),
        (Some(act), None) if s2.eq_ignore_ascii_case("incident-monitor") && act.eq_ignore_ascii_case("check") => Some(IncidentRoute::Check),
        (Some(act), None) if s2.eq_ignore_ascii_case("incident-monitor") && act.eq_ignore_ascii_case("test-alert") => Some(IncidentRoute::TestAlert),
        _ => None,
    }
}

pub(super) fn matches_path(path: &str) -> bool { parse_route(path).is_some() }

fn private_no_store_err(mut err: ApiError) -> ApiError {
    if (400..500).contains(&err.status)
        && !err
            .headers
            .iter()
            .any(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
    {
        err.headers
            .push(("Cache-Control".into(), "private, no-store, max-age=0".into()));
    }
    err
}

fn require_actor(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| private_no_store_err(ApiError::forbidden("로그인이 필요해요.")))
}

fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!("{}", json!({"level": "error", "event": "pg17_incident_alerts_error", "kind": kind, "message": redacted}));
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details),
        PgRwError::RateLimited(m) => ApiError::new(429, json!({"statusCode": 429, "error": "Too Many Requests", "message": m})),
        PgRwError::Unavailable(msg) => { log_pg_rw_error("unavailable", &msg); database_unavailable_503(INCIDENT_DOMAIN) }
        PgRwError::InvalidConfig(msg) => { log_pg_rw_error("invalid_config", &msg); database_unavailable_503(INCIDENT_DOMAIN) }
    };
    private_no_store_err(mapped)
}

fn alert_is_due(last_alert_at: Option<&str>, now: u64, cooldown: u64) -> bool {
    last_alert_at.and_then(parse_iso8601_ms).is_none_or(|t| now.saturating_sub(t.max(0) as u64) >= cooldown)
}

fn skipped_check_json(now: u64, status: &str, pending: u64) -> Value {
    json!({"skipped": true, "checkedAt": iso(now), "status": status, "summary": "이미 점검 중이에요.", "incident": null, "pendingFailures": pending})
}

fn send_test_alert(cfg: &Config, state: &CoreState) -> Value {
    cfg.send(state, "장애 알림 테스트예요.", "툰스튜디오 장애 알림이 정상적으로 도착하는지 확인하는 테스트 메일이에요.", None)
}

#[allow(clippy::too_many_arguments)]
fn send_incident_alert(cfg: &Config, state: &CoreState, id: &str, title: &str, detail: &str, severity: &str, started_at: &str, resolved_at: Option<&str>) -> bool {
    let mut subject = title.to_owned();
    let mut body = format!("{detail}\n심각도: {severity}\n시작: {started_at}");
    if let Some(at) = resolved_at { subject = format!("복구됐어요: {subject}"); body.push_str(&format!("\n복구: {at}")); }
    cfg.send(state, &subject, &body, Some(id))["delivered"] == true
}

#[derive(Serialize, Deserialize)]
struct Evaluation {
    status: String,
    summary: String,
    capabilities: Value,
    severity: Option<Severity>,
    failed: Vec<String>,
    degraded: Vec<String>,
}

impl Evaluation {
    fn probe(state: &CoreState) -> Self {
        let probe = health::probe(state, state.config.incidents.timeout);
        let err = probe.as_ref().err().copied();
        let (ready, capabilities) = probe.unwrap_or_else(|_| (false, json!({})));
        let list = |status: &str| {
            capabilities
                .as_object()
                .into_iter()
                .flatten()
                .filter(|(_, v)| *v == status)
                .map(|(k, _)| k.clone())
                .collect::<Vec<_>>()
        };
        let failed = list("unavailable");
        let degraded = list("degraded");
        let (status, severity, summary) = if !ready {
            (
                "down",
                Some(Severity::Critical),
                err.map_or_else(
                    || "서비스가 준비되지 않았어요.".into(),
                    |e| format!("서비스 점검에 실패했어요 ({e})."),
                ),
            )
        } else if !failed.is_empty() {
            (
                "degraded",
                Some(Severity::Major),
                format!("일부 기능이 멈췄어요: {}.", failed.join(", ")),
            )
        } else if !degraded.is_empty() {
            (
                "degraded",
                Some(Severity::Minor),
                format!("일부 기능이 느려졌어요: {}.", degraded.join(", ")),
            )
        } else {
            ("ok", None, "모든 기능이 정상이에요.".into())
        };
        Self {
            status: status.into(),
            summary,
            capabilities,
            severity,
            failed,
            degraded,
        }
    }

    fn detail(&self) -> String {
        let mut text = self.summary.clone();
        if !self.failed.is_empty() {
            text.push_str(&format!("\n멈춘 기능: {}", self.failed.join(", ")))
        }
        if !self.degraded.is_empty() {
            text.push_str(&format!("\n느려진 기능: {}", self.degraded.join(", ")))
        }
        text
    }
}

impl Ledger for Monitor {
    const NAME: &'static str = "incident_alerts";
    fn valid(&self) -> bool {
        self.checks.len() <= 500
            && self
                .records
                .iter()
                .filter(|r| r.resolved_at.is_none())
                .count()
                <= 1
            && self.records.iter().all(|r| {
                !r.id.is_empty()
                    && r.kind == "readiness"
                    && matches!(r.status.as_str(), "open" | "acknowledged" | "resolved")
                    && (r.status == "resolved") == r.resolved_at.is_some()
                    && (r.alert_count > 0) == r.last_alert_at.is_some()
            })
    }
}

impl Monitor {
    fn uptime(&self, now: u64, days: u64) -> Value {
        let window = days * 86400000;
        let checks = self
            .checks
            .iter()
            .filter(|(t, _)| *t > now.saturating_sub(window));
        let total = checks.clone().count();
        let failed = checks.filter(|(_, ok)| !*ok).count();
        let pct =
            (total > 0).then(|| (((total - failed) as f64 / total as f64) * 1000.).round() / 10.);
        json!({"totalChecks":total,"failedChecks":failed,"uptimePercent":pct,"windowMinutes":days*1440})
    }

    fn status(&self) -> &str {
        self.last.as_ref().map_or("ok", |v| &v.status)
    }

    fn recent(&self, limit: usize) -> Vec<&Incident> {
        self.records.iter().rev().take(limit).collect()
    }

    fn record_check(&mut self, now: u64, ok: bool) {
        self.checks.push((now, ok));
        if self.checks.len() > 500 {
            self.checks.remove(0);
        }
    }

    fn status_json(&self, cfg: &Config, open: Value, recent: Value) -> Value {
        let now = unix_timestamp_ms();
        let last = self.last.as_ref();
        json!({
            "enabled": cfg.enabled,
            "senderKind": if cfg.delivery().is_some() { "resend" } else { "log" },
            "alertEmailConfigured": cfg.email.is_some(),
            "status": self.status(),
            "summary": last.map_or("아직 점검하지 않았어요.", |e| &e.summary),
            "checkedAt": self.checks.last().map(|(t, _)| iso(*t)),
            "capabilities": last.map_or_else(|| json!({}), |e| e.capabilities.clone()),
            "uptime24h": self.uptime(now, 1),
            "uptime7d": self.uptime(now, 7),
            "openIncidents": open,
            "recentIncidents": recent,
        })
    }

    fn snapshot(&self, cfg: &Config) -> Value {
        let open = self
            .records
            .iter()
            .rev()
            .filter(|i| i.resolved_at.is_none())
            .collect::<Vec<_>>();
        self.status_json(cfg, json!(open), json!(self.recent(10)))
    }

    fn acknowledge(&mut self, id: &str, actor: &str) -> Result<Value, ApiError> {
        let r = self
            .records
            .iter_mut()
            .find(|r| r.id == id)
            .ok_or_else(|| private_no_store_err(ApiError::not_found("장애 기록을 찾을 수 없어요.")))?;
        if r.resolved_at.is_none() {
            r.status = "acknowledged".into();
            r.updated_at = iso(unix_timestamp_ms());
            r.acknowledged_at = Some(r.updated_at.clone());
            r.acknowledged_by = Some(actor.into())
        }
        Ok(json!({"incident":r}))
    }

    fn apply(
        &mut self,
        now: u64,
        cfg: &Config,
        eval: Evaluation,
        alert: &mut Option<Incident>,
    ) -> Value {
        let at = iso(now);
        self.record_check(now, eval.severity.is_none());
        let mut summary = eval.summary.clone();
        let mut pending = 0;
        let mut incident = None;
        if !cfg.enabled {
            summary.push_str(" (감시가 꺼져 있어 알림을 보내지 않았어요.)");
        } else if let Some(severity) = eval.severity {
            self.failures = self.failures.saturating_add(1);
            pending = cfg.threshold.saturating_sub(self.failures);
            if pending == 0 {
                let detail = eval.detail();
                let r = if let Some(r) = self.records.iter_mut().find(|r| r.resolved_at.is_none()) {
                    if severity > r.severity {
                        r.severity = severity
                    }
                    r.title = summary.clone();
                    r.detail = detail;
                    r.failed_capabilities = eval.failed.clone();
                    r.updated_at = at.clone();
                    r
                } else {
                    self.records.push_mut(Incident {
                        id: random_uuid_v4(),
                        kind: "readiness".into(),
                        severity,
                        status: "open".into(),
                        title: summary.clone(),
                        detail,
                        failed_capabilities: eval.failed.clone(),
                        started_at: at.clone(),
                        resolved_at: None,
                        acknowledged_at: None,
                        acknowledged_by: None,
                        last_alert_at: None,
                        alert_count: 0,
                        created_at: at.clone(),
                        updated_at: at.clone(),
                    })
                };
                if alert_is_due(r.last_alert_at.as_deref(), now, cfg.cooldown) {
                    *alert = Some(r.clone())
                }
                incident = Some(r.clone());
            }
        } else {
            self.failures = 0;
            if let Some(r) = self.records.iter_mut().find(|r| r.resolved_at.is_none()) {
                r.resolved_at = Some(at.clone());
                r.updated_at = at.clone();
                r.status = "resolved".into();
                if r.alert_count > 0 {
                    *alert = Some(r.clone())
                }
                incident = Some(r.clone())
            }
        }
        self.last = Some(eval);
        json!({"skipped":false,"checkedAt":at,"status":self.status(),"summary":summary,"incident":incident,"pendingFailures":pending})
    }
}

fn check_pg17(state: &CoreState, pool: &PgRwPool) -> Result<Value, ApiError> {
    let (now, cfg) = (unix_timestamp_ms(), &state.config.incidents);
    let _guard = match state.checking.try_lock() {
        Ok(g) => g,
        Err(TryLockError::WouldBlock) => {
            let m = state.incidents.lock().map_err(|_| database_unavailable_503(INCIDENT_DOMAIN))?;
            return Ok(skipped_check_json(now, m.status(), m.failures));
        }
        Err(_) => return Err(database_unavailable_503(INCIDENT_DOMAIN)),
    };
    let (evaluation, at) = (Evaluation::probe(state), iso(now));
    let (status, mut summary, severity, detail, failed, pending) = {
        let mut m = state.incidents.lock().map_err(|_| database_unavailable_503(INCIDENT_DOMAIN))?;
        m.record_check(now, evaluation.severity.is_none());
        let (summary, severity, detail, failed) = (evaluation.summary.clone(), evaluation.severity, evaluation.detail(), evaluation.failed.clone());
        let pending = if !cfg.enabled { 0 } else if severity.is_some() {
            m.failures = m.failures.saturating_add(1);
            cfg.threshold.saturating_sub(m.failures)
        } else { m.failures = 0; 0 };
        m.last = Some(evaluation);
        (m.status().to_string(), summary, severity, detail, failed, pending)
    };
    let mut alert: Option<pg_inc::IncidentRow> = None;
    let incident = if !cfg.enabled {
        summary.push_str(" (감시가 꺼져 있어 알림을 보내지 않았어요.)");
        None
    } else if let Some(sev) = severity {
        if pending > 0 { None } else if let Some(existing) = pg_inc::find_unresolved_by_kind(pool, READINESS_KIND).map_err(map_pg_rw_error)? {
            let updated = pg_inc::escalate_or_refresh_open(pool, &existing.id, sev.as_str(), &summary, &detail, &failed).map_err(map_pg_rw_error)?;
            if let Some(ref row) = updated {
                if alert_is_due(row.last_alert_at.as_deref(), now, cfg.cooldown) { alert = Some(row.clone()); }
            }
            updated
        } else {
            let created = pg_inc::create(pool, &pg_inc::NewIncidentRecord {
                kind: READINESS_KIND.into(), severity: sev.as_str().into(), title: summary.clone(),
                detail, failed_capabilities: failed, started_at: at.clone(),
            }).map_err(map_pg_rw_error)?;
            alert = Some(created.clone());
            Some(created)
        }
    } else if let Some(existing) = pg_inc::find_unresolved_by_kind(pool, READINESS_KIND).map_err(map_pg_rw_error)? {
        let resolved = pg_inc::resolve(pool, &existing.id, &at, None).map_err(map_pg_rw_error)?;
        if let Some(ref row) = resolved {
            if row.alert_count > 0 { alert = Some(row.clone()); }
        }
        resolved
    } else { None };
    let result = json!({"skipped": false, "checkedAt": at, "status": status, "summary": summary, "incident": incident, "pendingFailures": pending});
    if let Some(row) = alert {
        if send_incident_alert(cfg, state, &row.id, &row.title, &row.detail, &row.severity, &row.started_at, row.resolved_at.as_deref()) {
            pg_inc::record_alert_sent(pool, &row.id, &at, row.alert_count.saturating_add(1)).map_err(map_pg_rw_error)?;
        }
    }
    Ok(result)
}

fn check(state: &CoreState) -> Result<Value, ApiError> {
    if state.uses_pg17_direct(INCIDENT_DOMAIN) || state.config.is_pg17_domain_enabled(INCIDENT_DOMAIN) {
        let pool = state.pg_rw.as_deref().ok_or_else(|| database_unavailable_503(INCIDENT_DOMAIN))?;
        return check_pg17(state, pool);
    }
    let (now, cfg) = (unix_timestamp_ms(), &state.config.incidents);
    let _guard = match state.checking.try_lock() {
        Ok(g) => g,
        Err(TryLockError::WouldBlock) => return run_ledger(state, &state.incidents, true, |m| Ok(skipped_check_json(now, m.status(), m.failures))),
        Err(_) => return Err(database_unavailable_503(Monitor::NAME)),
    };
    let evaluation = Evaluation::probe(state);
    let mut alert = None;
    let result = run_ledger(state, &state.incidents, false, |m| Ok(m.apply(now, cfg, evaluation, &mut alert)))?;
    if let Some(r) = alert {
        if send_incident_alert(cfg, state, &r.id, &r.title, &r.detail, r.severity.as_str(), &r.started_at, r.resolved_at.as_deref()) {
            run_ledger(state, &state.incidents, false, |m| {
                let row = m.records.iter_mut().find(|x| x.id == r.id).ok_or_else(|| database_unavailable_503(Monitor::NAME))?;
                row.last_alert_at = Some(iso(now));
                row.alert_count = row.alert_count.saturating_add(1);
                row.updated_at = iso(unix_timestamp_ms());
                Ok(Value::Null)
            })?;
        }
    }
    Ok(result)
}

fn should_start_monitor(state: &CoreState) -> bool {
    state.config.incidents.enabled
        && state.config.runtime_role == ApiRuntimeRole::Full
        && (state.rust_db_authoritative()
            || (state.uses_pg17_direct(INCIDENT_DOMAIN)
                && state.config.legacy_api_upstream_url.is_none()))
}

pub(crate) fn start(state: &Arc<CoreState>, stop: &Arc<AtomicBool>) -> Option<JoinHandle<()>> {
    if !should_start_monitor(state) {
        return None;
    }
    let state = Arc::clone(state);
    let stop = Arc::clone(stop);
    let interval = Duration::from_millis(state.config.incidents.interval);
    Some(thread::spawn(move || {
        let mut last = Instant::now();
        while !stop.load(Ordering::Acquire) {
            let remaining = interval.saturating_sub(last.elapsed());
            if !remaining.is_zero() {
                thread::sleep(remaining.min(Duration::from_millis(100)));
                continue;
            }
            last = Instant::now();
            if check(&state).is_err() {
                eprintln!("[incident-alert] 주기 점검 실패")
            }
        }
    }))
}

pub(super) fn handle_with_state(req: &HttpRequest, ctx: &RequestContext, state: &CoreState) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = parse_route(&req.path) else { return Ok(None); };
    if !state.uses_pg17_direct(INCIDENT_DOMAIN) {
        if state.config.is_pg17_domain_enabled(INCIDENT_DOMAIN) && state.pg_rw.is_none() {
            return Err(database_unavailable_503(INCIDENT_DOMAIN));
        }
        return handle(req, ctx, state).map(Some);
    }
    let Some(pool) = state.pg_rw.as_deref() else { return Err(database_unavailable_503(INCIDENT_DOMAIN)); };
    dispatch_pg17(route, req, ctx, state, pool).map(Some)
}

fn dispatch_pg17(route: IncidentRoute<'_>, req: &HttpRequest, ctx: &RequestContext, state: &CoreState, pool: &PgRwPool) -> Result<HttpResponse, ApiError> {
    use HttpMethod::*;
    let (actor, cfg) = (require_actor(ctx)?, &state.config.incidents);
    let result = match (&req.method, route) {
        (Get | Head, IncidentRoute::Status) => {
            pg_inc::require_admin(pool, actor).map_err(map_pg_rw_error)?;
            let open = pg_inc::list_unresolved(pool).map_err(map_pg_rw_error)?;
            let recent = pg_inc::list_recent(pool, 10).map_err(map_pg_rw_error)?;
            let m = state.incidents.lock().map_err(|_| database_unavailable_503(INCIDENT_DOMAIN))?;
            m.status_json(cfg, json!(open), json!(recent))
        }
        (Get | Head, IncidentRoute::List) => {
            let limit = pg_inc::clamp_limit(req.query_first("limit").and_then(integer).unwrap_or(20));
            json!({ "incidents": pg_inc::list_recent_for_admin(pool, actor, limit).map_err(map_pg_rw_error)? })
        }
        (Post, IncidentRoute::Acknowledge(id)) => {
            let record = pg_inc::acknowledge_for_admin(pool, actor, id).map_err(map_pg_rw_error)?
                .ok_or_else(|| private_no_store_err(ApiError::not_found(pg_inc::INCIDENT_NOT_FOUND_MSG)))?;
            json!({ "incident": record })
        }
        (Post, IncidentRoute::Check) => { pg_inc::require_admin(pool, actor).map_err(map_pg_rw_error)?; check_pg17(state, pool)? }
        (Post, IncidentRoute::TestAlert) => { pg_inc::require_admin(pool, actor).map_err(map_pg_rw_error)?; send_test_alert(cfg, state) }
        _ => { pg_inc::require_admin(pool, actor).map_err(map_pg_rw_error)?; return Err(private_no_store_err(ApiError::not_found(pg_inc::INCIDENT_NOT_FOUND_MSG))); }
    };
    Ok(super::creator_studio_store::no_store_json(if req.method == Post { 201 } else { 200 }, &result))
}

pub(super) fn handle(req: &HttpRequest, ctx: &RequestContext, state: &CoreState) -> Result<HttpResponse, ApiError> {
    use HttpMethod::*;
    let actor = state.domain_actor(ctx).map_err(private_no_store_err)?
        .ok_or_else(|| private_no_store_err(ApiError::forbidden("로그인이 필요해요.")))?;
    if actor.role != "admin" { return Err(private_no_store_err(ApiError::new(403, json!({"error": pg_inc::ADMIN_REQUIRED_MSG})))); }
    let parts = req.path.split('/').skip(3).collect::<Vec<_>>();
    let cfg = &state.config.incidents;
    let result = match (&req.method, parts.as_slice()) {
        (Get | Head, ["incident-status"]) => run_ledger(state, &state.incidents, true, |m| Ok(m.snapshot(cfg))).map_err(private_no_store_err)?,
        (Get | Head, ["incidents"]) => {
            let limit = req.query_first("limit").and_then(integer).unwrap_or(20).clamp(1, 100) as usize;
            run_ledger(state, &state.incidents, true, |m| Ok(json!({"incidents": m.recent(limit)}))).map_err(private_no_store_err)?
        }
        (Post, ["incidents", id, "acknowledge"]) => run_ledger(state, &state.incidents, false, |m| m.acknowledge(id, &actor.id)).map_err(private_no_store_err)?,
        (Post, ["incident-monitor", "check"]) => check(state).map_err(private_no_store_err)?,
        (Post, ["incident-monitor", "test-alert"]) => send_test_alert(cfg, state),
        _ => return Err(private_no_store_err(ApiError::not_found(pg_inc::INCIDENT_NOT_FOUND_MSG))),
    };
    Ok(super::creator_studio_store::no_store_json(if req.method == Post { 201 } else { 200 }, &result))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{aes_gcm::VerifiedSession, config::ServerConfig, http_types::parse_request_target, pg_read::PgReadSettings, pg_tls::PgConnectionMode, storage::InMemoryStorage};

    fn make_req(method: HttpMethod, target: &str) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest { method, raw_target: target.into(), path, normalized_lower_path, raw_query, query, headers: vec![], body: bytes::Bytes::new() }
    }

    #[test]
    fn matches_all_incident_routes_and_rejects_unrelated_paths() {
        for p in ["/api/admin/incident-status", "/api/admin/incident-status/", "/api/admin/incidents", "/api/admin/incidents/", "/api/admin/incidents/inc-1/acknowledge", "/api/admin/incidents/Inc-Mixed/acknowledge/", "/api/admin/incident-monitor/check", "/api/admin/incident-monitor/test-alert/"] {
            assert!(matches_path(p), "expected match for {p}");
        }
        for p in ["/", "/api/incidents", "/api/admin/incidents/inc-1", "/api/admin/incidents//acknowledge", "/api/admin/incidents/inc-1/acknowledge/extra", "/api/admin/incident-monitor/other"] {
            assert!(!matches_path(p), "expected no match for {p}");
        }
    }

    #[test]
    fn maps_pg_rw_errors_safely_and_handles_fallback_and_closed_port_sync() {
        assert!(alert_is_due(None, 10_000, 60_000));
        let t0 = parse_iso8601_ms("2026-12-27T09:00:00.000Z").unwrap() as u64;
        assert!(!alert_is_due(Some("2026-12-27T09:00:00.000Z"), t0 + 30_000, 60_000));
        assert!(alert_is_due(Some("2026-12-27T09:00:00.000Z"), t0 + 60_000, 60_000));
        let unavail = map_pg_rw_error(PgRwError::Unavailable(concat!("postgres", "://", "u:superSecret@db:5432/app SELECT * FROM service_incident").into()));
        assert_eq!(unavail.status, 503);
        assert_eq!(unavail.body["code"], "DATABASE_UNAVAILABLE");
        assert_eq!(unavail.body["capability"], INCIDENT_DOMAIN);
        let text = unavail.body.to_string();
        assert!(!text.contains("superSecret") && !text.contains("SELECT"));
        assert_eq!(map_pg_rw_error(PgRwError::Forbidden(pg_inc::ADMIN_REQUIRED_MSG.into())).status, 403);
        assert_eq!(map_pg_rw_error(PgRwError::NotFound(pg_inc::INCIDENT_NOT_FOUND_MSG.into())).status, 404);

        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), Arc::new(InMemoryStorage::new()), "in-memory-test");
        let anon_ctx = RequestContext { request_id: "req-anon".into(), auth_user: None, auth_source: None };
        assert!(handle_with_state(&make_req(HttpMethod::Get, "/api/admin/other"), &anon_ctx, &state).unwrap().is_none());
        let status_req = make_req(HttpMethod::Get, "/api/admin/incident-status");
        let anon_err = handle_with_state(&status_req, &anon_ctx, &state).err().expect("expected 403");
        assert_eq!(anon_err.status, 403);
        assert!(anon_err.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"));

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("{}://op:s3cr3tPw@127.0.0.1:{port}/app?sslmode=disable", "postgres"),
            max_size: 1, connection_mode: PgConnectionMode::Direct, extra_ca_paths: vec![], cert_sha256_pin: None,
        }).unwrap();
        let admin_ctx = RequestContext {
            request_id: "req-admin".into(),
            auth_user: Some(VerifiedSession { user_id: "admin-1".into(), session_version: 1, expires_at_ms: u64::MAX }),
            auth_source: None,
        };
        let pg_anon_err = dispatch_pg17(IncidentRoute::Status, &status_req, &anon_ctx, &state, &pool).err().expect("expected 403");
        assert_eq!(pg_anon_err.status, 403);
        assert!(pg_anon_err.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"));
        let ack_err = Monitor::default().acknowledge("missing", "admin-1").expect_err("expected 404");
        assert_eq!(ack_err.status, 404);
        assert!(ack_err.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"));
        let pg_err = dispatch_pg17(IncidentRoute::Status, &status_req, &admin_ctx, &state, &pool).err().expect("expected 503");
        assert_eq!(pg_err.status, 503);
        assert_eq!(pg_err.body["capability"], INCIDENT_DOMAIN);
        assert!(!pg_err.body.to_string().contains("s3cr3tPw"));
    }

    #[test]
    fn start_skips_duplicate_monitor_in_mixed_canary_mode() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let dsn = format!("postgres://op:pw@127.0.0.1:{port}/app?sslmode=disable");
        let mixed_cfg = ServerConfig::from_env_map(|k| match k {
            "INCIDENT_ALERTS_ENABLED" => Some("true".into()),
            "CORE_API_RUNTIME_MODE" => Some("mixed".into()),
            "RUST_PG17_DOMAINS" => Some(INCIDENT_DOMAIN.into()),
            "DATABASE_URL" => Some(dsn.clone()),
            "LEGACY_API_UPSTREAM_URL" => Some("http://127.0.0.1:3001".into()),
            _ => None,
        }).unwrap();
        let mixed_state = Arc::new(CoreState::with_storage(mixed_cfg, Arc::new(InMemoryStorage::new()), "in-memory-test"));
        assert!(!mixed_state.rust_db_authoritative());
        assert!(mixed_state.uses_pg17_direct(INCIDENT_DOMAIN));
        assert!(!should_start_monitor(&mixed_state));
        assert!(start(&mixed_state, &Arc::new(AtomicBool::new(true))).is_none());

        let pure_cfg = ServerConfig::from_env_map(|k| match k {
            "INCIDENT_ALERTS_ENABLED" => Some("true".into()),
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
            "DATABASE_URL" => Some(dsn.clone()),
            _ => None,
        }).unwrap();
        let pure_state = CoreState::with_storage(pure_cfg, Arc::new(InMemoryStorage::new()), "pg17-direct");
        assert!(pure_state.config.legacy_api_upstream_url.is_none());
        assert!(should_start_monitor(&pure_state));
    }
}
