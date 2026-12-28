//! `health` 모듈 핸들러 (`/api/health/live`, `/api/health/ready`, `/api/health/capabilities`, `/api/health/migration-ledger`).

use serde_json::{json, Value};

use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::pg_read::PgReadPool;
use crate::pg_rw::PgRwPool;
use crate::security_middleware::{ApiError, EDGE_ORIGIN_AUTH_HEADER};
use crate::storage::CoreStorage;

pub const MIGRATED_RUST_MODULES: [(&str, &str); 64] = [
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
    (
        "studio-project-persistence",
        "/api/studio/projects/*, /api/studio/shared-projects",
    ),
    ("studio-scenario-node", "/api/studio-ai/scenario-node/*"),
];

pub const REMAINING_NEST_MODULES: [(&str, &str); 0] = [];
#[allow(clippy::too_many_arguments)]
pub fn handle(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    pg_read: Option<&PgReadPool>,
    pg_rw: Option<&PgRwPool>,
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
            if let Some(pg) = pg_rw {
                if pg.ping().is_err() {
                    return Err(not_ready_error("inc_core_pg_rw_not_ready", 10));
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
                    storage.is_ready()
                        && pg_read.is_none_or(|pg| pg.ping().is_ok())
                        && pg_rw.is_none_or(|pg| pg.ping().is_ok()),
                ),
            )))
        }
        "/api/health/migration-ledger" => Ok(Some(migration_ledger_response(
            config,
            rust_db_backend,
            rust_db_authoritative,
            pg_rw.is_some(),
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
    let ready = state.storage.is_ready()
        && state.pg_read.as_ref().is_none_or(|pg| pg.ping().is_ok())
        && state.pg_rw.as_ref().is_none_or(|pg| pg.ping().is_ok());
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
fn capability_state(config: &ServerConfig, ready: bool, partial_pg17: bool, domain: &str) -> &'static str {
    if !ready {
        "unavailable"
    } else if !partial_pg17
        || (crate::pg_rw::is_pg17_direct_ready(domain) && config.is_pg17_domain_enabled(domain))
    {
        "available"
    } else {
        "degraded"
    }
}

fn capabilities(config: &ServerConfig, ready: bool) -> Value {
    let legacy_up = config.legacy_api_upstream_url.is_some();
    let db_state = if ready { "available" } else { "unavailable" };
    let partial_pg17 = config.runtime_mode == crate::config::CoreRuntimeMode::RustPg17Runtime
        && (config.effective_pg17_domains().len() + ZERO_DB_NATIVE_DOMAINS.len())
            < MIGRATED_RUST_MODULES.len();
    let partial_strangler = (!REMAINING_NEST_MODULES.is_empty() && !legacy_up) || partial_pg17;
    let wave_bc_state = if partial_pg17 {
        "degraded"
    } else if REMAINING_NEST_MODULES.is_empty() {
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
        } else if partial_pg17 {
            json!("inc_pg17_partial_migration")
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
            "authSession": capability_state(config, ready, partial_pg17, "auth"),
            "communityRead": capability_state(config, ready, partial_pg17, "community"),
            "communityWrite": capability_state(config, ready, partial_pg17, "community"),
            "marketplaceRead": capability_state(config, ready, partial_pg17, "creator-marketplace"),
            "studioLocalEditing": "available",
            "studioProjectRead": capability_state(config, ready, partial_pg17, "studio-project-library"),
            "studioCloudSave": capability_state(config, ready, partial_pg17, "studio-project-graph"),
            "realtimeCollaboration": wave_bc_state,
            "publishing": wave_bc_state,
            "serverAi": "available",
        }
    })
}

// `catalog`(파일+pg_read 조회)과 `studio-music`(외부 Redis 세션 제어)은 PG17 직접 R/W·무DB 어느 쪽도 아니므로
// `partial_pg17`은 계속 true로 유지한다(다중 인스턴스 pub/sub 등은 미완료; 순수 Rust Yjs v1 CRDT·PG17 영속 저장소는 연결됨).
const ZERO_DB_NATIVE_DOMAINS: &[&str] = &[
    "legal",
    "learning",
    "creator-resources",
    "health",
    "research",
];

fn migration_ledger_response(
    config: &ServerConfig,
    rust_db_backend: &str,
    rust_db_authoritative: bool,
    pg_rw_enabled: bool,
) -> HttpResponse {
    let pg17_domains = config.effective_pg17_domains();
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
            let pg17_direct = pg_rw_enabled
                && crate::pg_rw::is_pg17_direct_ready(name)
                && config.is_pg17_domain_enabled(name);
            let storage_backend = if pg17_direct {
                "pg17-direct"
            } else if !rust_db_authoritative && config.legacy_api_upstream_url.is_some() {
                "nestjs-upstream"
            } else if rust_db_backend == "pg17-direct" {
                match *name {
                    "legal" => "static",
                    "learning" | "creator-resources" | "research" => "external-api-stateless",
                    "health" => "pg-ping-probe",
                    "catalog" => "catalog-file-pg-read",
                    "studio-music" => "external-redis-pg-session",
                    _ => "in-memory-non-authoritative",
                }
            } else {
                rust_db_backend
            };
            json!({
                "module": name,
                "wave": wave,
                "runtime": "rust-native",
                "routePrefix": prefix,
                "status": "implemented",
                "pg17Direct": pg17_direct,
                "storageBackend": storage_backend,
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
            "runtimeMode": config.runtime_mode.as_str(),
            "pg17DirectEnabled": pg_rw_enabled,
            "pg17DirectDomains": pg17_domains,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migration_ledger_reports_runtime_mode_and_per_module_pg17_flags() {
        let dsn = "postgres://app:pw@127.0.0.1:5432/toonstudio?sslmode=disable";
        let cfg = ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("mixed".into()),
            "RUST_PG17_DOMAINS" => Some("business-inquiry".into()),
            "DATABASE_URL" => Some(dsn.into()),
            "LEGACY_API_UPSTREAM_URL" => Some("http://127.0.0.1:3001".into()),
            _ => None,
        })
        .unwrap();
        let res = migration_ledger_response(&cfg, "in-memory-fallback", false, true);
        let ResponseBody::Bytes(bytes) = res.body else {
            panic!("expected json bytes");
        };
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(body["runtimeMode"], "mixed");
        assert_eq!(body["pg17DirectEnabled"], true);
        assert_eq!(body["pg17DirectDomains"], json!(["business-inquiry"]));
        assert_eq!(body["migratedCount"], 64);
        let modules = body["migratedModules"].as_array().unwrap();
        let biz = modules
            .iter()
            .find(|m| m["module"] == "business-inquiry")
            .unwrap();
        assert_eq!(biz["pg17Direct"], true);
        assert_eq!(biz["storageBackend"], "pg17-direct");
        let commerce = modules.iter().find(|m| m["module"] == "commerce").unwrap();
        assert_eq!(commerce["pg17Direct"], false);
        assert_eq!(commerce["storageBackend"], "nestjs-upstream");
    }

    #[test]
    fn migration_ledger_reports_only_ready_pg17_domains_when_pg17_runtime_has_no_domain_filter() {
        let cfg = ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
            "DATABASE_URL" => Some("postgres://app:pw@127.0.0.1:5432/toonstudio?sslmode=disable".into()),
            _ => None,
        })
        .unwrap();
        let res = migration_ledger_response(&cfg, "pg17-direct", true, true);
        let ResponseBody::Bytes(bytes) = res.body else {
            panic!("expected json bytes");
        };
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(body["runtimeMode"], "rust-pg17-runtime");
        assert_eq!(body["pg17DirectEnabled"], true);
        assert_eq!(body["pg17DirectDomains"], json!(crate::pg_rw::PG17_DIRECT_READY_DOMAINS));
        let modules = body["migratedModules"].as_array().unwrap();
        assert_eq!(modules[0]["pg17Direct"], false);
        assert_eq!(modules[0]["storageBackend"], "pg-ping-probe");
        let legal = modules.iter().find(|m| m["module"] == "legal").unwrap();
        assert_eq!(legal["storageBackend"], "static");
        let learning = modules.iter().find(|m| m["module"] == "learning").unwrap();
        assert_eq!(learning["storageBackend"], "external-api-stateless");
        let music = modules.iter().find(|m| m["module"] == "studio-music").unwrap();
        assert_eq!(music["storageBackend"], "external-redis-pg-session");
        let research = modules.iter().find(|m| m["module"] == "research").unwrap();
        assert_eq!(research["storageBackend"], "external-api-stateless");
        let catalog = modules.iter().find(|m| m["module"] == "catalog").unwrap();
        assert_eq!(catalog["storageBackend"], "catalog-file-pg-read");
        let spp = modules
            .iter()
            .find(|m| m["module"] == "studio-project-persistence")
            .unwrap();
        assert_eq!(spp["pg17Direct"], true);
        assert_eq!(spp["storageBackend"], "pg17-direct");
        let scenario = modules
            .iter()
            .find(|m| m["module"] == "studio-scenario-node")
            .unwrap();
        assert_eq!(scenario["pg17Direct"], true);
        assert_eq!(scenario["storageBackend"], "pg17-direct");
        let biz = modules
            .iter()
            .find(|m| m["module"] == "business-inquiry")
            .unwrap();
        assert_eq!(biz["pg17Direct"], true);
        assert_eq!(biz["storageBackend"], "pg17-direct");
        let commerce = modules.iter().find(|m| m["module"] == "commerce").unwrap();
        assert_eq!(commerce["pg17Direct"], true);
        assert_eq!(commerce["storageBackend"], "pg17-direct");
        let admin = modules.iter().find(|m| m["module"] == "admin").unwrap();
        assert_eq!(admin["pg17Direct"], true);
        assert_eq!(admin["storageBackend"], "pg17-direct");
    }

    #[test]
    fn capabilities_reports_degraded_for_unmigrated_domains_in_partial_pg17_runtime() {
        let cfg = ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
            "DATABASE_URL" => Some("postgres://app:pw@127.0.0.1:5432/toonstudio?sslmode=disable".into()),
            _ => None,
        })
        .unwrap();
        let body = capabilities(&cfg, true);
        assert_eq!(body["status"], "degraded");
        assert_eq!(body["incidentId"], "inc_pg17_partial_migration");
        assert_eq!(body["capabilities"]["studioProjectRead"], "available");
        assert_eq!(body["capabilities"]["authSession"], "available");
        assert_eq!(body["capabilities"]["communityRead"], "available");
        assert_eq!(body["capabilities"]["marketplaceRead"], "available");
        assert_eq!(body["capabilities"]["studioCloudSave"], "available");
    }
}
