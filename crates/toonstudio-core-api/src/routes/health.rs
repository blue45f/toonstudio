#![forbid(unsafe_code)]
//! `health` 모듈 핸들러 (`/api/health/live`, `/api/health/ready`, `/api/health/capabilities`, `/api/health/migration-ledger`).

use serde_json::{json, Value};

use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::pg_read::PgReadPool;
use crate::pg_rw::PgRwPool;
use crate::realtime::sio::crdt_node_load::CrdtNodeLoadSnapshot;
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
    ("incident-alerts", "/api/admin/{incident-status,incident-monitor,incidents}/*"),
    ("admin-production-changes", "/api/admin/production-changes/*"),
    ("admin-workspace", "/api/admin/workspaces/toonstudio/*"),
    ("fortune", "/api/fortune/*"),
    ("meeting", "/api/collaborations/rooms/*"),
    ("membership-operations", "/api/membership/operations/*, /api/admin/membership/operations/*"),
    ("personal-cloud", "/api/personal-cloud/*"),
    ("recruitment", "/api/collaborations/{career,career-confirmations,teams}/*"),
    ("studio-realtime-ticket", "/api/studio-realtime/tickets"),
    ("collaboration", "/api/collaborations/*"),
    ("corporate-billing", "/api/organizations/:id/{corporate-billing,tax-invoices,corporate-payments}/*, /api/admin/corporate-billing/*"),
    ("corporate-quotation", "/api/organizations/:id/quotations/*, /api/admin/corporate-quotations/*"),
    ("customer-support", "/api/customer-support/*, /api/support/*, /api/admin/support/*"),
    ("messaging", "/api/messages/*"),
    ("education", "/api/education/*, /api/admin/education/licenses"),
    ("membership-wallet", "/api/membership/*, /api/admin/membership/*"),
    ("integration-platform", "/api/integrations/*"),
    ("creator-intelligence", "/api/creator-intelligence/*"),
    ("studio-ecosystem", "/api/studio-ecosystem/*"),
    ("community", "/api/community/*, /api/reviews/*"),
    ("admin", "/api/admin/*"),
    ("creator-marketplace", "/api/creator/marketplace/*"),
    ("education-lti", "/api/education/{lti,lti-platforms,institutions/:id/lti-platforms,submissions/:id/lti-score}"),
    ("production-collaboration", "/api/production/*"),
    ("studio-project-persistence", "/api/studio/projects/*, /api/studio/shared-projects"),
    ("studio-scenario-node", "/api/studio-ai/scenario-node/*"),
];

pub const REMAINING_NEST_MODULES: [(&str, &str); 0] = [];
#[allow(clippy::too_many_arguments)]
pub fn handle(
    req: &HttpRequest, config: &ServerConfig, storage: &dyn CoreStorage,
    pg_read: Option<&PgReadPool>, pg_rw: Option<&PgRwPool>, rust_db_backend: &str,
    rust_db_authoritative: bool, outbound: &dyn OutboundHttpClient,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_with_crdt_load(req, config, storage, pg_read, pg_rw, rust_db_backend, rust_db_authoritative, outbound, None)
}

#[allow(clippy::too_many_arguments)]
pub fn handle_with_crdt_load(
    req: &HttpRequest, config: &ServerConfig, storage: &dyn CoreStorage,
    pg_read: Option<&PgReadPool>, pg_rw: Option<&PgRwPool>, rust_db_backend: &str,
    rust_db_authoritative: bool, outbound: &dyn OutboundHttpClient,
    crdt_node_load: Option<&CrdtNodeLoadSnapshot>,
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
                &capabilities_with_env(
                    config,
                    storage.is_ready()
                        && pg_read.is_none_or(|pg| pg.ping().is_ok())
                        && pg_rw.is_none_or(|pg| pg.ping().is_ok()),
                    crdt_node_load,
                    &|k| std::env::var(k).ok(),
                ),
            )))
        }
        "/api/health/migration-ledger" => Ok(Some(migration_ledger_response(
            config,
            rust_db_backend,
            rust_db_authoritative,
            pg_rw.is_some(),
            crdt_node_load,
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

fn is_partial_pg17(config: &ServerConfig) -> bool {
    config.runtime_mode == crate::config::CoreRuntimeMode::RustPg17Runtime
        && (config.effective_pg17_domains().len()
            + ZERO_DB_NATIVE_DOMAINS.len()
            + HYBRID_READ_OR_EXTERNAL_STATE_DOMAINS.len())
            < MIGRATED_RUST_MODULES.len()
}

fn capabilities(config: &ServerConfig, ready: bool) -> Value {
    capabilities_with_env(config, ready, None, &|k| std::env::var(k).ok())
}

fn music_readiness(ready: bool, env: &dyn Fn(&str) -> Option<String>) -> (&'static str, &'static str) {
    let status = super::studio_music::music_status(env);
    let reason = status.get("reason").and_then(Value::as_str).unwrap_or("disabled");
    let readiness = if !ready {
        "unavailable"
    } else if status.get("enabled").and_then(Value::as_bool) == Some(true) {
        "available"
    } else if reason == "configuration-required" {
        "degraded"
    } else {
        "disabled"
    };
    let reason = match reason {
        "ready" => "ready",
        "configuration-required" => "configuration-required",
        _ => "disabled",
    };
    (readiness, reason)
}

fn domain_ledger_summary(
    config: &ServerConfig,
    ready: bool,
    partial_pg17: bool,
    crdt_node_load: Option<&CrdtNodeLoadSnapshot>,
    env: &dyn Fn(&str) -> Option<String>,
) -> Value {
    let pg17_count = config.effective_pg17_domains().len();
    let zero_db_count = ZERO_DB_NATIVE_DOMAINS.len();
    let hybrid_count = HYBRID_READ_OR_EXTERNAL_STATE_DOMAINS.len();
    let unported_count = MIGRATED_RUST_MODULES
        .len()
        .saturating_sub(pg17_count + zero_db_count + hybrid_count);
    let (music_state, music_reason) = music_readiness(ready, env);
    let mut ledger = json!({
        "pg17DirectCount": pg17_count,
        "zeroDbNativeCount": zero_db_count,
        "hybridReadOrExternalStateCount": hybrid_count,
        "hybridReadOrExternalStateDomains": HYBRID_READ_OR_EXTERNAL_STATE_DOMAINS,
        "unportedPg17Count": unported_count,
        "totalMigratedCount": MIGRATED_RUST_MODULES.len(),
        "partialPg17": partial_pg17,
        "hybridDomains": {
            "catalog": {
                "classification": "hybrid-read-or-external-state",
                "pg17Direct": false,
                "zeroDb": false,
                "storageBackend": "catalog-file-pg-read",
                "readiness": if ready { "available" } else { "unavailable" },
                "configFallbackHeader": "X-ToonStudio-Config-Fallback",
            },
            "studio-music": {
                "classification": "hybrid-read-or-external-state",
                "pg17Direct": false,
                "zeroDb": false,
                "storageBackend": "external-redis-pg-session",
                "readiness": music_state,
                "reason": music_reason,
            },
        },
    });
    if let (Some(snap), Some(obj)) = (crdt_node_load, ledger.as_object_mut()) {
        obj.insert("crdtNodeLoad".into(), snap.to_json());
    }
    ledger
}

fn capabilities_with_env(
    config: &ServerConfig,
    ready: bool,
    crdt_node_load: Option<&CrdtNodeLoadSnapshot>,
    env: &dyn Fn(&str) -> Option<String>,
) -> Value {
    let legacy_up = config.legacy_api_upstream_url.is_some();
    let db_state = if ready { "available" } else { "unavailable" };
    // 이관된 64개 모듈은 PG17 직접 R/W(57)·무DB(5)·하이브리드 조회/외부 상태(2: `catalog`, `studio-music`)로
    // 빠짐없이 나뉘며, `Pg17CrdtPersistenceStore::supports_scoped_write()`도 활성화돼 있다.
    // `RUST_PG17_DOMAINS` 필터로 도메인이 빠지면 `partial_pg17`이 true(fail-closed degraded)로 남는다.
    let partial_pg17 = is_partial_pg17(config);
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
        "domainLedger": domain_ledger_summary(config, ready, partial_pg17, crdt_node_load, env),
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

const ZERO_DB_NATIVE_DOMAINS: &[&str] = &[
    "legal",
    "learning",
    "creator-resources",
    "health",
    "research",
];

/// PG17 직접 R/W·무DB 어느 쪽도 아닌 하이브리드 조회/외부 상태 도메인(둘 다 `pg17Direct=false`, `zeroDb=false`).
const HYBRID_READ_OR_EXTERNAL_STATE_DOMAINS: &[&str] = &["catalog", "studio-music"];

fn migration_ledger_response(
    config: &ServerConfig,
    rust_db_backend: &str,
    rust_db_authoritative: bool,
    pg_rw_enabled: bool,
    crdt_node_load: Option<&CrdtNodeLoadSnapshot>,
) -> HttpResponse {
    let pg17_domains = config.effective_pg17_domains();
    let migrated: Vec<Value> = MIGRATED_RUST_MODULES
        .iter()
        .map(|(name, prefix)| {
            let wave = match *name {
                "admin-nestjs-quality" | "submission-review" | "studio-team-trash" | "promotion"
                | "creator-support" | "studio-virtual-space-access"
                | "studio-virtual-space-decoration" | "supporter-payment"
                | "team-subscription-billing" | "marketplace-settlement" | "incident-alerts" => "4C",
                _ => "A",
            };
            let pg17_direct = pg_rw_enabled
                && crate::pg_rw::is_pg17_direct_ready(name)
                && config.is_pg17_domain_enabled(name);
            let zero_db = !pg17_direct && ZERO_DB_NATIVE_DOMAINS.contains(name);
            let hybrid = !pg17_direct
                && !zero_db
                && HYBRID_READ_OR_EXTERNAL_STATE_DOMAINS.contains(name);
            let classification = if pg17_direct {
                "pg17-direct"
            } else if zero_db {
                "zero-db-native"
            } else if hybrid {
                "hybrid-read-or-external-state"
            } else {
                "unported-pg17"
            };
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
                "classification": classification,
                "pg17Direct": pg17_direct,
                "zeroDb": zero_db,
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
    let partial_pg17 = is_partial_pg17(config);
    let mut payload = json!({
        "runtime": "toonstudio-core-api",
        "runtimeMode": config.runtime_mode.as_str(),
        "pg17DirectEnabled": pg_rw_enabled,
        "pg17DirectDomains": pg17_domains,
        "zeroDbNativeDomains": ZERO_DB_NATIVE_DOMAINS,
        "hybridReadOrExternalStateDomains": HYBRID_READ_OR_EXTERNAL_STATE_DOMAINS,
        "rustDbAdapter": rust_db_backend,
        "rustDbAuthoritative": rust_db_authoritative,
        "stranglerUpstreamConfigured": config.legacy_api_upstream_url.is_some(),
        "partialPg17": partial_pg17,
        // studio-live is a capability of the creator Nest module, not a separate directory.
        "totalModules": MIGRATED_RUST_MODULES.iter().filter(|(name,_)|*name!="studio-live").count()+REMAINING_NEST_MODULES.len(),
        "migratedCount": MIGRATED_RUST_MODULES.len(),
        "remainingCount": REMAINING_NEST_MODULES.len(),
        "migratedModules": migrated,
        "remainingModules": remaining,
    });
    if let (Some(snap), Some(obj)) = (crdt_node_load, payload.as_object_mut()) {
        obj.insert("crdtNodeLoad".into(), snap.to_json());
    }
    no_store_json(200, &payload)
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
        let res = migration_ledger_response(&cfg, "in-memory-fallback", false, true, None);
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
        assert_eq!(biz["zeroDb"], false);
        assert_eq!(biz["classification"], "pg17-direct");
        assert_eq!(biz["storageBackend"], "pg17-direct");
        let commerce = modules.iter().find(|m| m["module"] == "commerce").unwrap();
        assert_eq!(commerce["pg17Direct"], false);
        assert_eq!(commerce["classification"], "unported-pg17");
        assert_eq!(commerce["storageBackend"], "nestjs-upstream");
        let caps = capabilities_with_env(&cfg, true, None, &|_| None);
        assert_eq!(caps["domainLedger"]["pg17DirectCount"], 1);
        assert_eq!(caps["domainLedger"]["zeroDbNativeCount"], 5);
        assert_eq!(caps["domainLedger"]["hybridReadOrExternalStateCount"], 2);
        assert_eq!(caps["domainLedger"]["unportedPg17Count"], 56);
    }

    #[test]
    fn migration_ledger_reports_only_ready_pg17_domains_when_pg17_runtime_has_no_domain_filter() {
        let cfg = ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "DATABASE_URL" => Some("postgres://app:pw@127.0.0.1:5432/toonstudio?sslmode=disable".into()),
            _ => None,
        })
        .unwrap();
        let res = migration_ledger_response(&cfg, "pg17-direct", true, true, None);
        let ResponseBody::Bytes(bytes) = res.body else {
            panic!("expected json bytes");
        };
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(body["runtimeMode"], "rust-pg17-runtime");
        assert_eq!(body["pg17DirectEnabled"], true);
        assert_eq!(body["partialPg17"], false);
        assert_eq!(body["pg17DirectDomains"], json!(crate::pg_rw::PG17_DIRECT_READY_DOMAINS));
        assert_eq!(body["zeroDbNativeDomains"], json!(ZERO_DB_NATIVE_DOMAINS));
        assert_eq!(
            body["hybridReadOrExternalStateDomains"],
            json!(HYBRID_READ_OR_EXTERNAL_STATE_DOMAINS)
        );
        let modules = body["migratedModules"].as_array().unwrap();
        assert_eq!(modules[0]["pg17Direct"], false);
        assert_eq!(modules[0]["zeroDb"], true);
        assert_eq!(modules[0]["classification"], "zero-db-native");
        assert_eq!(modules[0]["storageBackend"], "pg-ping-probe");
        let legal = modules.iter().find(|m| m["module"] == "legal").unwrap();
        assert_eq!(legal["zeroDb"], true);
        assert_eq!(legal["storageBackend"], "static");
        let learning = modules.iter().find(|m| m["module"] == "learning").unwrap();
        assert_eq!(learning["zeroDb"], true);
        assert_eq!(learning["storageBackend"], "external-api-stateless");
        let music = modules.iter().find(|m| m["module"] == "studio-music").unwrap();
        assert_eq!(music["pg17Direct"], false);
        assert_eq!(music["zeroDb"], false);
        assert_eq!(music["classification"], "hybrid-read-or-external-state");
        assert_eq!(music["storageBackend"], "external-redis-pg-session");
        let research = modules.iter().find(|m| m["module"] == "research").unwrap();
        assert_eq!(research["zeroDb"], true);
        assert_eq!(research["storageBackend"], "external-api-stateless");
        let catalog = modules.iter().find(|m| m["module"] == "catalog").unwrap();
        assert_eq!(catalog["pg17Direct"], false);
        assert_eq!(catalog["zeroDb"], false);
        assert_eq!(catalog["classification"], "hybrid-read-or-external-state");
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
    fn capabilities_reports_available_for_full_pg17_runtime_and_degraded_when_partial_or_down() {
        let dsn = "postgres://app:pw@127.0.0.1:5432/toonstudio?sslmode=disable";
        let cfg = ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "DATABASE_URL" => Some(dsn.into()),
            _ => None,
        })
        .unwrap();
        let body = capabilities(&cfg, true);
        assert_eq!(body["status"], "available");
        assert_eq!(body["incidentId"], Value::Null);
        assert_eq!(body["retryAfterSeconds"], Value::Null);
        assert_eq!(body["capabilities"]["studioProjectRead"], "available");
        assert_eq!(body["capabilities"]["authSession"], "available");
        assert_eq!(body["capabilities"]["communityRead"], "available");
        assert_eq!(body["capabilities"]["marketplaceRead"], "available");
        assert_eq!(body["capabilities"]["studioCloudSave"], "available");
        assert_eq!(body["capabilities"]["realtimeCollaboration"], "available");
        assert_eq!(body["capabilities"]["publishing"], "available");
        assert_eq!(body["domainLedger"]["pg17DirectCount"], 57);
        assert_eq!(body["domainLedger"]["zeroDbNativeCount"], 5);
        assert_eq!(body["domainLedger"]["hybridReadOrExternalStateCount"], 2);
        assert_eq!(body["domainLedger"]["unportedPg17Count"], 0);
        assert_eq!(body["domainLedger"]["partialPg17"], false);
        let partial_cfg = ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "RUST_PG17_DOMAINS" => Some("business-inquiry".into()),
            "DATABASE_URL" => Some(dsn.into()),
            _ => None,
        })
        .unwrap();
        let partial_body = capabilities(&partial_cfg, true);
        assert_eq!(partial_body["status"], "degraded");
        assert_eq!(partial_body["incidentId"], "inc_pg17_partial_migration");
        assert_eq!(partial_body["domainLedger"]["partialPg17"], true);
        assert_eq!(partial_body["domainLedger"]["unportedPg17Count"], 56);
        assert_eq!(partial_body["capabilities"]["authSession"], "degraded");
        assert_eq!(partial_body["capabilities"]["realtimeCollaboration"], "degraded");
        assert_eq!(partial_body["capabilities"]["publishing"], "degraded");
        let catalog = &body["domainLedger"]["hybridDomains"]["catalog"];
        assert_eq!(catalog["pg17Direct"], false);
        assert_eq!(catalog["zeroDb"], false);
        assert_eq!(catalog["configFallbackHeader"], "X-ToonStudio-Config-Fallback");
        let music_disabled = capabilities_with_env(&cfg, true, None, &|_| None);
        assert_eq!(music_disabled["domainLedger"]["hybridDomains"]["studio-music"]["readiness"], "disabled");
        let music_partial = capabilities_with_env(&cfg, true, None, &|k| {
            (k == "STUDIO_MUSIC_ENABLED").then(|| "true".into())
        });
        assert_eq!(music_partial["domainLedger"]["hybridDomains"]["studio-music"]["readiness"], "degraded");
        assert_eq!(music_partial["domainLedger"]["hybridDomains"]["studio-music"]["reason"], "configuration-required");
        let snap = CrdtNodeLoadSnapshot {
            node_id: "node-1".into(), heartbeat_active: true, active_rooms: 2, active_binary_rooms: 1,
            active_connections: 4, pending_operations: 1, cached_cluster_pending_operations: 3,
            cluster_load_fresh: true, last_reported_pending_operations: Some(1),
            last_success_at_ms: Some(100), consecutive_failures: 0, backoff_until_ms: None, degraded: false,
        };
        let music_ready = capabilities_with_env(&cfg, true, Some(&snap), &|k| match k {
            "STUDIO_MUSIC_ENABLED" | "STUDIO_MUSIC_LICENSE_ACKNOWLEDGED" => Some("true".into()),
            "ELEVENLABS_API_KEY" | "UPSTASH_REDIS_REST_TOKEN" => Some("set".into()),
            "UPSTASH_REDIS_REST_URL" => Some("https://demo.upstash.io".into()),
            _ => None,
        });
        assert_eq!(music_ready["domainLedger"]["hybridDomains"]["studio-music"]["readiness"], "available");
        assert_eq!(music_ready["domainLedger"]["crdtNodeLoad"]["activeRooms"], 2);
        assert_eq!(music_ready["domainLedger"]["crdtNodeLoad"]["cachedClusterPendingOperations"], 3);
        let down = capabilities_with_env(&cfg, false, None, &|_| None);
        assert_eq!(down["status"], "degraded");
        assert_eq!(down["incidentId"], "inc_core_storage_not_ready");
        assert_eq!(down["capabilities"]["realtimeCollaboration"], "unavailable");
        assert_eq!(down["capabilities"]["publishing"], "unavailable");
        assert_eq!(down["domainLedger"]["hybridDomains"]["catalog"]["readiness"], "unavailable");
        assert_eq!(down["domainLedger"]["hybridDomains"]["studio-music"]["readiness"], "unavailable");
    }

    #[test]
    fn migrated_modules_partition_is_disjoint_and_exhaustive() {
        assert_eq!(HYBRID_READ_OR_EXTERNAL_STATE_DOMAINS, &["catalog", "studio-music"]);
        for (name, _) in MIGRATED_RUST_MODULES {
            let hits = usize::from(crate::pg_rw::is_pg17_direct_ready(name))
                + usize::from(ZERO_DB_NATIVE_DOMAINS.contains(&name))
                + usize::from(HYBRID_READ_OR_EXTERNAL_STATE_DOMAINS.contains(&name));
            assert_eq!(hits, 1, "domain {name} must belong to exactly one ledger category");
        }
        assert_eq!(
            crate::pg_rw::PG17_DIRECT_READY_DOMAINS.len()
                + ZERO_DB_NATIVE_DOMAINS.len()
                + HYBRID_READ_OR_EXTERNAL_STATE_DOMAINS.len(),
            MIGRATED_RUST_MODULES.len()
        );
    }
}
