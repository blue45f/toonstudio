//! `health` 모듈 핸들러 (`/api/health/live`, `/api/health/ready`, `/api/health/capabilities`, `/api/health/migration-ledger`).

use serde_json::{json, Value};

use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::pg_read::PgReadPool;
use crate::security_middleware::{ApiError, EDGE_ORIGIN_AUTH_HEADER};
use crate::storage::CoreStorage;

pub const MIGRATED_RUST_MODULES: [(&str, &str); 62] = [
    ("health", "/api/health/*"),
    ("auth", "/api/auth/*, /api/webhooks/{kakao,naver}/unlink"),
    ("organization-sso", "/api/auth/sso/*, /api/production/organizations/:id/sso/*"),
    ("commerce", "/api/commerce/*, /api/admin/commerce/*"),
    ("creator", "/api/creator/*"),
    ("studio-live", "/socket.io/*, /studio-live/*, /studio-live-collab/*"),
    ("catalog", "/api/{config,titles,search,home,explore,tags,authors,random,calendar,insights,ranking,recommend,go,cover,kmas/references}"),
    ("studio-project-library", "/api/studio-project-library"),
    ("studio-project-graph", "/api/studio-project-graph/*"),
    ("studio-chunked-upload", "/api/creator/uploads/*, /api/admin/chunked-uploads/purge-expired"),
    ("studio-ai", "/api/studio-ai/*, /api/studio/ai/*"),
    ("traffic-analytics", "/api/analytics/traffic/*"),
    ("og", "/api/og"),
    ("legal", "/api/legal/policies/*"),
    ("me", "/api/me/*"),
    ("feedback", "/api/feedback/posts/*"),
    ("community-participation", "/api/community/participation/*, /api/admin/community-participation"),
    ("creator-analytics", "/api/creator/analytics"),
    ("operation-policy", "/api/production/operation-policy, /api/admin/production/operation-policy/*"),
    ("business-inquiry", "/api/business/inquiries, /api/admin/business-inquiries/*"),
    ("learning", "/api/learning/*"),
    ("research", "/api/research/*"),
    ("creator-resources", "/api/creator-resources/*"),
    ("studio-music", "/api/studio-music/*"),
    ("admin-nestjs-quality", "/api/admin/quality/nestjs/*"),
    ("creator-support", "/api/creator-support/*, /api/admin/creator-support/applications/*"),
    ("submission-review", "/api/admin/final-submission/*"),
    ("promotion", "/api/promotions/*"),
    ("studio-team-trash", "/api/creator/trash, /api/creator/works/:id/{trash,restore,permanent}, /api/admin/trash/purge-expired"),
    ("business-plan", "/api/admin/business-plan/*"),
    ("creator-ecosystem", "/api/creator-ecosystem/*, /api/admin/creator-ecosystem/*"),
    ("studio-virtual-space-booking", "/api/studio/space/{bookings,waitlist,gallery-likes}/*"),
    ("ip-governance", "/api/ip-governance/*"),
    ("studio-virtual-space-access", "/api/studio/space/access/*"),
    ("studio-virtual-space-decoration", "/api/studio/space/{decoration,furniture}/*"),
    ("supporter-payment", "/api/supporter-payments/*, /api/admin/supporter-payments/*"),
    ("team-subscription-billing", "/api/team-subscriptions/*"),
    ("marketplace-settlement", "/api/marketplace/settlements/*, /api/admin/marketplace/settlements/*"),
    (
        "incident-alerts",
        "/api/admin/{incident-status,incident-monitor,incidents}/*",
    ),
    (
        "admin-production-changes",
        "/api/admin/production-changes/*",
    ),
    ("admin-workspace", "/api/admin/workspaces/toonstudio/*"),
    ("fortune", "/api/fortune/*"),
    ("meeting", "/api/collaborations/rooms/*"),
    (
        "membership-operations",
        "/api/membership/operations/*, /api/admin/membership/operations/*",
    ),
    ("personal-cloud", "/api/personal-cloud/*"),
    (
        "recruitment",
        "/api/collaborations/{career,career-confirmations,teams}/*",
    ),
    ("studio-realtime-ticket", "/api/studio-realtime/tickets"),
    ("collaboration", "/api/collaborations/*"),
    (
        "corporate-billing",
        "/api/organizations/:id/{corporate-billing,tax-invoices,corporate-payments}/*, /api/admin/corporate-billing/*",
    ),
    (
        "corporate-quotation",
        "/api/organizations/:id/quotations/*, /api/admin/corporate-quotations/*",
    ),
    (
        "customer-support",
        "/api/customer-support/*, /api/support/*, /api/admin/support/*",
    ),
    ("messaging", "/api/messages/*"),
    (
        "education",
        "/api/education/*, /api/admin/education/licenses",
    ),
    (
        "membership-wallet",
        "/api/membership/*, /api/admin/membership/*",
    ),
    ("integration-platform", "/api/integrations/*"),
    ("creator-intelligence", "/api/creator-intelligence/*"),
    ("studio-ecosystem", "/api/studio-ecosystem/*"),
    ("community", "/api/community/*, /api/reviews/*"),
    ("admin", "/api/admin/*"),
    ("creator-marketplace", "/api/creator/marketplace/*"),
    (
        "education-lti",
        "/api/education/{lti,lti-platforms,institutions/:id/lti-platforms,submissions/:id/lti-score}",
    ),
    ("production-collaboration", "/api/production/*"),
];

pub const REMAINING_NEST_MODULES: [(&str, &str); 0] = [];
pub fn handle(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    pg_read: Option<&PgReadPool>,
    rust_db_backend: &str,
    rust_db_authoritative: bool,
    outbound: &dyn OutboundHttpClient,
) -> Result<Option<HttpResponse>, ApiError> {
    if !req.method.is_read_only() {
        return Ok(None);
    }
    match req.path.as_str() {
        "/api/health" | "/api/health/live" => {
            Ok(Some(no_store_json(200, &json!({ "status": "ok" }))))
        }
        "/api/health/ready" => {
            if !storage.is_ready() {
                return Err(not_ready_error("inc_core_storage_not_ready", 30));
            }
            if let Some(pg) = pg_read {
                if pg.ping().is_err() {
                    return Err(not_ready_error("inc_core_pg_not_ready", 10));
                }
            }
            if let Some(upstream) = config.legacy_api_upstream_url.as_deref() {
                // 준비 상태는 Rust가 판정하고, NestJS 점검 시간만 별도로 잰다.
                let _upstream = crate::http_metrics::stage("upstream");
                probe_upstream_ready(upstream, config, outbound, 2000)?;
            }
            Ok(Some(no_store_json(200, &json!({ "status": "ready" }))))
        }
        "/api/health/capabilities" => {
            if let Some(upstream) = config.legacy_api_upstream_url.as_deref() {
                crate::http_metrics::lane("nest");
                let _upstream = crate::http_metrics::stage("upstream");
                return forward_upstream_capabilities(
                    req.single_header("x-request-id"),
                    upstream,
                    config,
                    outbound,
                    2000,
                )
                .map(Some);
            }
            Ok(Some(no_store_json(
                200,
                &capabilities(
                    config,
                    storage.is_ready() && pg_read.is_none_or(|pg| pg.ping().is_ok()),
                ),
            )))
        }
        "/api/health/migration-ledger" => Ok(Some(migration_ledger_response(
            config,
            rust_db_backend,
            rust_db_authoritative,
        ))),
        _ => Ok(None),
    }
}

fn not_ready_error(incident_id: &str, retry_after_seconds: u64) -> ApiError {
    ApiError::new(
        503,
        json!({
            "code": "SERVICE_NOT_READY",
            "status": "not_ready",
            "error": "service_not_ready",
            "capability": "service.readiness",
            "retryable": true,
            "retryAfterSeconds": retry_after_seconds,
            "incidentId": incident_id,
            "message": "This feature is temporarily unavailable",
        }),
    )
}

fn forward_upstream_capabilities(
    request_id: Option<&str>,
    upstream: &str,
    config: &ServerConfig,
    outbound: &dyn OutboundHttpClient,
    timeout_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let mut headers = vec![("Accept".to_string(), "application/json".to_string())];
    if let Some(rid) = request_id {
        headers.push(("x-request-id".to_string(), rid.to_string()));
    }
    if let Some(secret) = config.edge_origin_secret.as_deref() {
        headers.push((
            EDGE_ORIGIN_AUTH_HEADER.to_string(),
            String::from_utf8_lossy(secret).into_owned(),
        ));
    }
    let res = outbound.execute(&OutboundRequest {
        method: "GET".into(),
        url: format!("{}/api/health/capabilities", upstream.trim_end_matches('/')),
        headers,
        body: None,
        timeout_ms,
        max_response_bytes: 128 * 1024,
    });
    match res {
        Ok(r)
            if ((200..300).contains(&r.status) || r.status == 503)
                && serde_json::from_slice::<Value>(&r.body).is_ok() =>
        {
            let mut out = HttpResponse {
                status: r.status,
                headers: vec![(
                    std::borrow::Cow::Borrowed("Content-Type"),
                    std::borrow::Cow::Borrowed("application/json; charset=utf-8"),
                )],
                body: ResponseBody::Bytes(r.body),
            };
            out.set_header("Cache-Control", "no-store, max-age=0");
            out.set_header("Pragma", "no-cache");
            Ok(out)
        }
        _ => Err(ApiError::new(
            503,
            json!({
                "code": "SERVICE_UNAVAILABLE",
                "status": "unavailable",
                "error": "service_unavailable",
                "capability": "health.capabilities",
                "retryable": true,
                "retryAfterSeconds": 10,
                "message": "This feature is temporarily unavailable",
            }),
        )),
    }
}

fn probe_upstream_ready(
    upstream: &str,
    config: &ServerConfig,
    outbound: &dyn OutboundHttpClient,
    timeout_ms: u64,
) -> Result<(), ApiError> {
    let mut headers = vec![("Accept".to_string(), "application/json".to_string())];
    if let Some(secret) = config.edge_origin_secret.as_deref() {
        headers.push((
            EDGE_ORIGIN_AUTH_HEADER.to_string(),
            String::from_utf8_lossy(secret).into_owned(),
        ));
    }
    let res = outbound.execute(&OutboundRequest {
        method: "GET".into(),
        url: format!("{}/api/health/ready", upstream.trim_end_matches('/')),
        headers,
        body: None,
        timeout_ms,
        max_response_bytes: 32 * 1024,
    });
    match res {
        Ok(r) if r.status == 200 => Ok(()),
        _ => Err(ApiError::new(
            503,
            json!({
                "code": "SERVICE_NOT_READY",
                "status": "not_ready",
                "error": "service_not_ready",
                "capability": "service.readiness",
                "retryable": true,
                "retryAfterSeconds": 10,
                "incidentId": "inc_legacy_upstream_not_ready",
                "message": "This feature is temporarily unavailable",
            }),
        )),
    }
}

fn no_store_json(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res.set_header("Pragma", "no-cache");
    res
}

pub(super) fn probe(state: &super::CoreState, timeout: u64) -> Result<(bool, Value), &'static str> {
    let start = std::time::Instant::now();
    let config = &state.config;
    let ready =
        state.storage.is_ready() && state.pg_read.as_ref().is_none_or(|pg| pg.ping().is_ok());
    let Some(upstream) = config.legacy_api_upstream_url.as_deref() else {
        if start.elapsed().as_millis() >= u128::from(timeout) {
            return Err("probe-timeout");
        }
        return Ok((ready, capabilities(config, ready)["capabilities"].take()));
    };
    let client = state.trusted_upstream_outbound.as_ref();
    let left = || {
        timeout
            .saturating_sub(start.elapsed().as_millis() as u64)
            .max(1)
    };
    let response = forward_upstream_capabilities(None, upstream, config, client, left());
    let ready = ready && probe_upstream_ready(upstream, config, client, left()).is_ok();
    if start.elapsed().as_millis() >= u128::from(timeout) {
        return Err("probe-timeout");
    }
    let ResponseBody::Bytes(bytes) = response.map_err(|_| "probe-failed")?.body else {
        return Err("probe-failed");
    };
    let mut body: Value = serde_json::from_slice(&bytes).map_err(|_| "probe-failed")?;
    let caps = body
        .get_mut("capabilities")
        .filter(|v| v.is_object())
        .ok_or("probe-failed")?
        .take();
    Ok((ready, caps))
}
fn capabilities(config: &ServerConfig, ready: bool) -> Value {
    let legacy_up = config.legacy_api_upstream_url.is_some();
    let db_state = if ready { "available" } else { "unavailable" };
    let partial_strangler = !REMAINING_NEST_MODULES.is_empty() && !legacy_up;
    let wave_bc_state = if REMAINING_NEST_MODULES.is_empty() {
        db_state
    } else if legacy_up {
        "available"
    } else {
        "degraded"
    };
    let overall_degraded = !ready || partial_strangler;

    json!({
        "status": if overall_degraded { "degraded" } else { "available" },
        "incidentId": if !ready {
            json!("inc_core_storage_not_ready")
        } else if partial_strangler {
            json!("inc_strangler_partial_migration")
        } else {
            Value::Null
        },
        "retryAfterSeconds": if overall_degraded { json!(30) } else { Value::Null },
        "checkedAt": format_iso8601_utc(unix_timestamp_ms()),
        "edgeOriginAuth": config.edge_origin_auth_status(),
        "capabilities": {
            "publicCatalog": "available",
            "authSession": db_state,
            "communityRead": db_state,
            "communityWrite": db_state,
            "marketplaceRead": db_state,
            "studioLocalEditing": "available",
            "studioProjectRead": db_state,
            "studioCloudSave": db_state,
            "realtimeCollaboration": wave_bc_state,
            "publishing": wave_bc_state,
            "serverAi": "available",
        }
    })
}

fn migration_ledger_response(
    config: &ServerConfig,
    rust_db_backend: &str,
    rust_db_authoritative: bool,
) -> HttpResponse {
    let migrated: Vec<Value> = MIGRATED_RUST_MODULES
        .iter()
        .map(|(name, prefix)| {
            let wave = match *name {
                "admin-nestjs-quality"
                | "submission-review"
                | "studio-team-trash"
                | "promotion"
                | "creator-support"
                | "studio-virtual-space-access"
                | "studio-virtual-space-decoration"
                | "supporter-payment"
                | "team-subscription-billing"
                | "marketplace-settlement"
                | "incident-alerts" => "4C",
                _ => "A",
            };
            json!({
                "module": name,
                "wave": wave,
                "runtime": "rust-native",
                "routePrefix": prefix,
                "status": "implemented",
            })
        })
        .collect();
    let remaining_status = if config.legacy_api_upstream_url.is_some() {
        "strangler_proxied"
    } else {
        "nest_legacy_unproxied"
    };
    let remaining: Vec<Value> = REMAINING_NEST_MODULES
        .iter()
        .map(|(name, prefix)| {
            json!({
                "module": name,
                "wave": "B/C",
                "runtime": "nestjs-legacy",
                "routePrefix": prefix,
                "status": remaining_status,
            })
        })
        .collect();

    no_store_json(
        200,
        &json!({
            "runtime": "toonstudio-core-api",
            "rustDbAdapter": rust_db_backend,
            "rustDbAuthoritative": rust_db_authoritative,
            "stranglerUpstreamConfigured": config.legacy_api_upstream_url.is_some(),
            // studio-live is a capability of the creator Nest module, not a separate directory.
            "totalModules": MIGRATED_RUST_MODULES.iter().filter(|(name,_)|*name!="studio-live").count()+REMAINING_NEST_MODULES.len(),
            "migratedCount": MIGRATED_RUST_MODULES.len(),
            "remainingCount": REMAINING_NEST_MODULES.len(),
            "migratedModules": migrated,
            "remainingModules": remaining,
        }),
    )
}
