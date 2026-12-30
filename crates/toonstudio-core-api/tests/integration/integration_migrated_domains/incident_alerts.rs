use super::{
    ledger_http::{call, restart},
    *,
};
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use toonstudio_core_api::{
    outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse},
    routes::incidents::Config,
};
const STATUS: &str = "/api/admin/incident-status";
const CHECK: &str = "/api/admin/incident-monitor/check";
const ALERT: &str = "/api/admin/incident-monitor/test-alert";
const LIST: &str = "/api/admin/incidents";
#[derive(Default)]
struct Services {
    phase: AtomicUsize,
    mails: AtomicUsize,
}

impl OutboundHttpClient for Services {
    fn execute(&self, r: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        let phase = self.phase.load(SeqCst);
        let mut status = 200;
        let body = match r.url.as_str() {
            "https://api.resend.com/emails" => {
                let body: Value =
                    serde_json::from_slice(r.body.as_ref().expect("mail")).expect("json");
                assert_eq!(body["to"], json!(["alerts@example.org"]));
                assert!(body["text"]
                    .as_str()
                    .is_some_and(|s| s.contains("/admin/platform/operations")));
                self.mails.fetch_add(1, SeqCst);
                json!({"id":"mail"})
            }
            "https://legacy.example.org/api/health/capabilities" => {
                json!({"capabilities":{"db":if phase==0{"unavailable"}else{"available"}}})
            }
            "https://legacy.example.org/api/health/ready" => {
                if phase == 1 {
                    status = 503
                }
                json!({"ready":phase!=1})
            }
            _ => return Err(OutboundError::Network),
        };
        Ok(OutboundResponse {
            status,
            headers: vec![],
            body: body.to_string().into_bytes().into(),
        })
    }
}

#[test]
fn incident_threshold_cooldown_acknowledge_and_recovery() {
    let services = Arc::new(Services::default());
    let mut config = base_config();
    config.legacy_api_upstream_url = Some("https://legacy.example.org".into());
    config.incidents = Config::from_env(|k| {
        Some(
            match k {
                "INCIDENT_ALERTS_ENABLED" => "true",
                "INCIDENT_ALERT_EMAIL" => "alerts@example.org",
                "RESEND_API_KEY" => "test",
                "AUTH_EMAIL_FROM" => "ops@example.org",
                "INCIDENT_ALERT_PROBE_INTERVAL_MS" => "3600000",
                _ => return None,
            }
            .into(),
        )
    });
    restart(config, services.clone(), |c, db, admin, op, again| {
        let get =
            |c: &mut KeepAliveClient, path: &str| call(c, admin, "GET", path, Value::Null, 200);
        let post = |c: &mut KeepAliveClient, path: &str, status| {
            call(c, admin, "POST", path, Value::Null, status)
        };
        call(c, op, "GET", STATUS, Value::Null, 403);
        call(c, "", "POST", CHECK, Value::Null, 403);
        call(c, op, "POST", ALERT, Value::Null, 403);
        if !again {
            assert!(get(c, STATUS)["checkedAt"].is_null());
            assert_eq!(post(c, CHECK, 201)["pendingFailures"], 1);
            db.set_fail_next_writes(1);
            post(c, CHECK, 503);
            assert_eq!(services.mails.load(SeqCst), 0);
            let opened = post(c, CHECK, 201);
            assert_eq!(opened["incident"]["severity"], "major");
            let id = opened["incident"]["id"].as_str().expect("incident");
            let ack = format!("{LIST}/{id}/acknowledge");
            post(c, &format!("{LIST}/missing/acknowledge"), 404);
            assert_eq!(post(c, &ack, 201)["incident"]["acknowledgedBy"], "admin");
            services.phase.store(1, SeqCst);
            let escalated = post(c, CHECK, 201);
            assert_eq!(escalated["incident"]["severity"], "critical");
            assert_eq!(escalated["incident"]["status"], "acknowledged");
            assert_eq!(services.mails.load(SeqCst), 1);
            return;
        }
        let status = get(c, STATUS);
        assert_eq!(status["openIncidents"][0]["alertCount"], 1);
        assert_eq!(status["uptime24h"]["failedChecks"], 3);
        services.phase.store(2, SeqCst);
        let resolved = post(c, CHECK, 201);
        assert_eq!(resolved["incident"]["status"], "resolved");
        assert_eq!(services.mails.load(SeqCst), 2);
        let records = get(c, &format!("{LIST}?limit=1"));
        let row = &records["incidents"][0];
        let id = row["id"].as_str().expect("id");
        assert_eq!(
            &post(c, &format!("{LIST}/{id}/acknowledge"), 201)["incident"],
            row
        );
        assert_eq!(get(c, STATUS)["uptime7d"]["uptimePercent"], 25.0);
        assert_eq!(post(c, ALERT, 201)["delivered"], true);
        assert_eq!(services.mails.load(SeqCst), 3);
    });
}
