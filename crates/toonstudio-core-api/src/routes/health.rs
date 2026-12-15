//! `health` 모듈 핸들러 (`/api/health/live`, `/api/health/ready`, `/api/health/capabilities`, `/api/health/migration-ledger`).

use serde_json::{json, Value};

use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::ApiError;
use crate::storage::CoreStorage;

pub const MIGRATED_RUST_MODULES: [(&str, &str); 16] = [
    ("health", "/api/health/*"),
    ("auth", "/api/auth/*"),
    ("catalog", "/api/{config,titles,search,home,explore,tags,authors,random,calendar,insights,ranking,recommend,go,cover}"),
    ("studio-project-library", "/api/studio-project-library"),
    ("studio-project-graph", "/api/studio-project-graph/*"),
    ("studio-chunked-upload", "/api/creator/uploads/*"),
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
];

pub const REMAINING_NEST_MODULES: [(&str, &str); 45] = [
    ("admin", "/api/admin/*"),
    ("admin-nestjs-quality", "/api/admin/nestjs-quality/*"),
    (
        "admin-production-changes",
        "/api/admin/production-changes/*",
    ),
    ("admin-workspace", "/api/admin/workspace/*"),
    ("business-plan", "/api/business-plan/*"),
    ("collaboration", "/api/collaboration/*"),
    ("commerce", "/api/commerce/*"),
    ("community", "/api/community/*"),
    ("corporate-billing", "/api/corporate-billing/*"),
    ("corporate-quotation", "/api/corporate-quotation/*"),
    ("creator", "/api/creator/*"),
    ("creator-ecosystem", "/api/creator-ecosystem/*"),
    ("creator-intelligence", "/api/creator-intelligence/*"),
    ("creator-marketplace", "/api/creator-marketplace/*"),
    ("creator-resources", "/api/creator-resources/*"),
    ("creator-support", "/api/creator-support/*"),
    ("customer-support", "/api/customer-support/*"),
    ("education", "/api/education/*"),
    ("education-lti", "/api/education-lti/*"),
    ("final-submission", "/api/final-submission/*"),
    ("fortune", "/api/fortune/*"),
    ("incident-alerts", "/api/incident-alerts/*"),
    ("integration-platform", "/api/integration-platform/*"),
    ("ip-governance", "/api/ip-governance/*"),
    ("learning", "/api/learning/*"),
    ("marketplace-settlement", "/api/marketplace-settlement/*"),
    ("meeting", "/api/meeting/*"),
    ("membership-operations", "/api/membership-operations/*"),
    ("membership-wallet", "/api/membership-wallet/*"),
    ("messaging", "/api/messaging/*"),
    ("organization-sso", "/api/auth/sso/*"),
    ("personal-cloud", "/api/personal-cloud/*"),
    (
        "production-collaboration",
        "/api/production-collaboration/*",
    ),
    ("promotion", "/api/promotion/*"),
    ("recruitment", "/api/recruitment/*"),
    ("research", "/api/research/*"),
    ("studio-ecosystem", "/api/studio-ecosystem/*"),
    ("studio-music", "/api/studio-music/*"),
    ("studio-realtime-ticket", "/api/studio-realtime/tickets"),
    ("studio-team-trash", "/api/studio-team-trash/*"),
    (
        "studio-virtual-space-access",
        "/api/studio-virtual-space-access/*",
    ),
    (
        "studio-virtual-space-booking",
        "/api/studio-virtual-space-booking/*",
    ),
    (
        "studio-virtual-space-decoration",
        "/api/studio-virtual-space-decoration/*",
    ),
    ("supporter-payment", "/api/supporter-payment/*"),
    (
        "team-subscription-billing",
        "/api/team-subscription-billing/*",
    ),
];
pub fn handle(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    rust_db_backend: &str,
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
                return Err(ApiError::new(
                    503,
                    json!({
                        "code": "SERVICE_NOT_READY",
                        "status": "not_ready",
                        "error": "service_not_ready",
                        "capability": "service.readiness",
                        "retryable": true,
                        "retryAfterSeconds": 30,
                        "incidentId": "inc_core_storage_not_ready",
                        "message": "This feature is temporarily unavailable",
                    }),
                ));
            }
            Ok(Some(no_store_json(200, &json!({ "status": "ready" }))))
        }
        "/api/health/capabilities" => Ok(Some(capabilities_response(config, storage))),
        "/api/health/migration-ledger" => {
            Ok(Some(migration_ledger_response(config, rust_db_backend)))
        }
        _ => Ok(None),
    }
}

fn no_store_json(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res.set_header("Pragma", "no-cache");
    res
}

fn capabilities_response(config: &ServerConfig, storage: &dyn CoreStorage) -> HttpResponse {
    let ready = storage.is_ready();
    let legacy_up = config.legacy_api_upstream_url.is_some();
    let wave_bc_state = if legacy_up { "available" } else { "degraded" };
    let db_state = if ready { "available" } else { "unavailable" };
    let overall_degraded = !ready || !legacy_up;

    let body = json!({
        "status": if overall_degraded { "degraded" } else { "available" },
        "incidentId": if overall_degraded { json!("inc_strangler_partial_migration") } else { Value::Null },
        "retryAfterSeconds": if overall_degraded { json!(30) } else { Value::Null },
        "checkedAt": format_iso8601_utc(unix_timestamp_ms()),
        "edgeOriginAuth": config.edge_origin_auth_status(),
        "capabilities": {
            "publicCatalog": "available",
            "authSession": db_state,
            "communityRead": wave_bc_state,
            "communityWrite": wave_bc_state,
            "marketplaceRead": wave_bc_state,
            "studioLocalEditing": "available",
            "studioProjectRead": db_state,
            "studioCloudSave": db_state,
            "realtimeCollaboration": wave_bc_state,
            "publishing": wave_bc_state,
            "serverAi": "available",
        }
    });
    no_store_json(200, &body)
}

fn migration_ledger_response(config: &ServerConfig, rust_db_backend: &str) -> HttpResponse {
    let migrated: Vec<Value> = MIGRATED_RUST_MODULES
        .iter()
        .map(|(name, prefix)| {
            json!({
                "module": name,
                "wave": "A",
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
            "stranglerUpstreamConfigured": config.legacy_api_upstream_url.is_some(),
            "totalModules": MIGRATED_RUST_MODULES.len() + REMAINING_NEST_MODULES.len(),
            "migratedCount": MIGRATED_RUST_MODULES.len(),
            "remainingCount": REMAINING_NEST_MODULES.len(),
            "migratedModules": migrated,
            "remainingModules": remaining,
        }),
    )
}
