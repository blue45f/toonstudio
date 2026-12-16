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

    fn snapshot(&self, cfg: &Config) -> Value {
        let now = unix_timestamp_ms();
        let last = self.last.as_ref();
        let open = self
            .records
            .iter()
            .rev()
            .filter(|i| i.resolved_at.is_none())
            .collect::<Vec<_>>();
        json!({
            "enabled": cfg.enabled,
            "senderKind": if cfg.delivery().is_some(){"resend"}else{"log"},
            "alertEmailConfigured": cfg.email.is_some(),
            "status": self.status(),
            "summary": last.map_or("아직 점검하지 않았어요.",|e|&e.summary),
            "checkedAt": self.checks.last().map(|(t,_)|iso(*t)),
            "capabilities": last.map_or_else(||json!({}),|e|e.capabilities.clone()),"uptime24h":self.uptime(now,1),"uptime7d":self.uptime(now,7),
            "openIncidents": open,
            "recentIncidents": self.recent(10),
        })
    }

    fn acknowledge(&mut self, id: &str, actor: &str) -> Result<Value, ApiError> {
        let r = self
            .records
            .iter_mut()
            .find(|r| r.id == id)
            .ok_or_else(|| ApiError::not_found("장애 기록을 찾을 수 없어요."))?;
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
        self.checks.push((now, eval.severity.is_none()));
        if self.checks.len() > 500 {
            self.checks.remove(0);
        }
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
                if r.last_alert_at
                    .as_deref()
                    .and_then(parse_iso8601_ms)
                    .is_none_or(|t| now.saturating_sub(t as u64) >= cfg.cooldown)
                {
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

fn check(state: &CoreState) -> Result<Value, ApiError> {
    let now = unix_timestamp_ms();
    let cfg = &state.config.incidents;
    let _guard = match state.checking.try_lock() {
        Ok(g) => g,
        Err(TryLockError::WouldBlock) => {
            return run_ledger(state, &state.incidents, true, |m| {
                Ok(json!({
                    "skipped": true,
                    "checkedAt": iso(now),
                    "status": m.status(),
                    "summary": "이미 점검 중이에요.",
                    "incident": null,
                    "pendingFailures": m.failures,
                }))
            })
        }
        Err(_) => return Err(database_unavailable_503(Monitor::NAME)),
    };
    let evaluation = Evaluation::probe(state);
    let mut alert = None;
    let result = run_ledger(state, &state.incidents, false, |m| {
        Ok(m.apply(now, cfg, evaluation, &mut alert))
    })?;
    if let Some(r) = alert {
        let mut title = r.title;
        let mut body = format!(
            "{}\n심각도: {}\n시작: {}",
            r.detail,
            json!(r.severity).as_str().unwrap_or("major"),
            r.started_at
        );
        if let Some(at) = r.resolved_at {
            title = format!("복구됐어요: {title}");
            body.push_str(&format!("\n복구: {at}"))
        }
        if cfg.send(state, &title, &body, Some(&r.id))["delivered"] == true {
            run_ledger(state, &state.incidents, false, |m| {
                let row = m
                    .records
                    .iter_mut()
                    .find(|x| x.id == r.id)
                    .ok_or_else(|| database_unavailable_503(Monitor::NAME))?;
                row.last_alert_at = Some(iso(now));
                row.alert_count = row.alert_count.saturating_add(1);
                row.updated_at = iso(unix_timestamp_ms());
                Ok(Value::Null)
            })?;
        }
    }
    Ok(result)
}

pub(crate) fn start(state: &Arc<CoreState>, stop: &Arc<AtomicBool>) -> Option<JoinHandle<()>> {
    if !state.config.incidents.enabled
        || state.config.runtime_role != ApiRuntimeRole::Full
        || !state.rust_db_authoritative()
    {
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

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    use HttpMethod::*;
    let actor = state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))?;
    if actor.role != "admin" {
        return Err(ApiError::new(
            403,
            json!({"error":"이 고위험 변경은 관리자만 실행할 수 있어요."}),
        ));
    }
    let parts = req.path.split('/').skip(3).collect::<Vec<_>>();
    let cfg = &state.config.incidents;
    let result = match (&req.method, parts.as_slice()) {
        (Get | Head, ["incident-status"]) => {
            run_ledger(state, &state.incidents, true, |m| Ok(m.snapshot(cfg)))?
        }
        (Get | Head, ["incidents"]) => {
            let limit = req
                .query_first("limit")
                .and_then(integer)
                .unwrap_or(20)
                .clamp(1, 100) as usize;
            run_ledger(state, &state.incidents, true, |m| {
                Ok(json!({"incidents":m.recent(limit)}))
            })?
        }
        (Post, ["incidents", id, "acknowledge"]) => {
            run_ledger(state, &state.incidents, false, |m| {
                m.acknowledge(id, &actor.id)
            })?
        }
        (Post, ["incident-monitor", "check"]) => check(state)?,
        (Post, ["incident-monitor", "test-alert"]) => cfg.send(
            state,
            "장애 알림 테스트예요.",
            "툰스튜디오 장애 알림이 정상적으로 도착하는지 확인하는 테스트 메일이에요.",
            None,
        ),
        _ => return Err(ApiError::not_found("장애 기록을 찾을 수 없어요.")),
    };
    Ok(super::creator_studio_store::no_store_json(
        if req.method == Post { 201 } else { 200 },
        &result,
    ))
}
