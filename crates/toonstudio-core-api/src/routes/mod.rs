//! Core HTTP/1.1 라우터, 보안 미들웨어 파이프라인, Strangler Fig 통합 디스패처.

pub mod auth;
pub mod business_inquiry;
pub mod catalog;
pub mod catalog_discovery;
pub mod community_participation;
pub mod creator_analytics;
pub mod feedback;
pub mod health;
pub mod legal;
pub mod me;
pub mod me_canon_world;
pub mod me_validation;
pub mod operation_policy;
pub mod strangler_proxy;
pub mod studio_ai;
pub mod studio_projects;
pub mod studio_uploads;
pub mod traffic_og;

use std::sync::Arc;
use studio_realtime_data_plane::RealtimeDataPlaneState;

use crate::catalog_store::CatalogStore;
use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::studio_ai::StudioAiRuntime;
use crate::rust_db_adapter::RustDbStorage;
use crate::security_middleware::{
    apply_cors_headers, apply_security_headers, authenticate_session, check_csrf_protection,
    check_edge_origin_auth, check_runtime_role_guard, format_exception_response,
    handle_cors_preflight, resolve_request_id, ApiError, RequestContext,
};
use crate::storage::{CoreStorage, InMemoryStorage};

pub struct CoreState {
    pub config: ServerConfig,
    pub storage: Arc<dyn CoreStorage>,
    pub catalog: CatalogStore,
    pub ai: StudioAiRuntime,
    pub realtime_plane: Option<RealtimeDataPlaneState>,
    pub rust_db_backend: String,
}
impl CoreState {
    pub fn new(config: ServerConfig) -> Self {
        match RustDbStorage::open_from_env() {
            Ok(db) => {
                let label = db.backend_label().to_string();
                Self::with_storage(config, Arc::new(db), label)
            }
            Err(_) => Self::with_storage(
                config,
                Arc::new(InMemoryStorage::new()),
                "in-memory-fallback",
            ),
        }
    }

    pub fn with_storage(
        config: ServerConfig,
        storage: Arc<dyn CoreStorage>,
        rust_db_backend: impl Into<String>,
    ) -> Self {
        let realtime_plane =
            RealtimeDataPlaneState::new(config.auth_session_secret.clone(), 128).ok();
        Self {
            config,
            storage,
            catalog: CatalogStore::new(),
            ai: StudioAiRuntime::from_env(),
            realtime_plane,
            rust_db_backend: rust_db_backend.into(),
        }
    }
}

pub fn dispatch_request(req: &HttpRequest, state: &CoreState) -> HttpResponse {
    let request_id = resolve_request_id(req);
    if let Some(res) = check_edge_origin_auth(req, &state.config, &request_id) {
        return res;
    }
    if let Some(res) = handle_cors_preflight(req, &state.config, &request_id) {
        return res;
    }
    if let Some(mut res) = check_runtime_role_guard(req, &state.config, &request_id) {
        apply_cors_headers(req, &mut res, &state.config);
        return res;
    }
    let now_ms = unix_timestamp_ms();
    let (auth_user, auth_source) =
        authenticate_session(req, &state.config, state.storage.as_ref(), now_ms);
    let ctx = RequestContext {
        request_id,
        auth_user,
        auth_source,
    };

    if let Some(res) = check_csrf_protection(req, ctx.auth_source, &state.config, &ctx.request_id) {
        return res;
    }

    match route_request(req, &ctx, state) {
        Ok(mut res) => {
            apply_security_headers(&mut res, &state.config, &ctx.request_id);
            apply_cors_headers(req, &mut res, &state.config);
            res
        }
        Err(err) => {
            let mut res = format_exception_response(err, &req.path, &ctx, &state.config);
            apply_cors_headers(req, &mut res, &state.config);
            res
        }
    }
}

fn route_request(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let db = state.storage.as_ref();
    if let Some(res) = health::handle(req, &state.config, db, &state.rust_db_backend)? {
        return Ok(res);
    }
    if let Some(res) = auth::handle(req, ctx, &state.config, db)? {
        return Ok(res);
    }
    if let Some(res) = catalog::handle(req, &state.config, db, &state.catalog)? {
        return Ok(res);
    }
    if let Some(res) = studio_projects::handle(req, ctx, db)? {
        return Ok(res);
    }
    if let Some(res) = studio_uploads::handle(req, ctx, db)? {
        return Ok(res);
    }
    if let Some(res) = studio_ai::handle(req, ctx, &state.config, db, &state.ai)? {
        return Ok(res);
    }
    if let Some(res) = traffic_og::handle(req, &state.config, db, &state.catalog)? {
        return Ok(res);
    }
    if let Some(res) = legal::handle(req)? {
        return Ok(res);
    }
    if let Some(res) = me::handle(req, ctx, &state.config, db)? {
        return Ok(res);
    }
    if let Some(res) = feedback::handle(req, ctx, db)? {
        return Ok(res);
    }
    if let Some(res) = community_participation::handle(req, ctx, db)? {
        return Ok(res);
    }
    if let Some(res) = creator_analytics::handle(req, ctx, db, &state.catalog)? {
        return Ok(res);
    }
    if let Some(res) = operation_policy::handle(req, ctx, db)? {
        return Ok(res);
    }
    if let Some(res) = business_inquiry::handle(req, ctx, db)? {
        return Ok(res);
    }
    strangler_proxy::handle(req, ctx, &state.config)
}
