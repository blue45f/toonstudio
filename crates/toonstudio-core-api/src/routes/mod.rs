//! Core HTTP/1.1 라우터, 보안 미들웨어 파이프라인, Strangler Fig 통합 디스패처.

mod admin_boards;
pub mod auth;
pub mod auth_extended;
pub mod auth_extended_oauth;
pub mod auth_extended_sso;
pub mod business_inquiry;
pub mod catalog;
pub mod catalog_cover;
pub mod catalog_discovery;
pub mod catalog_kmas;
pub mod catalog_stateless;
mod client_limits;
pub mod commerce;
pub mod community_participation;
pub mod creator_analytics;
mod creator_ecosystem;
pub mod creator_resources;
pub mod creator_resources_books_ref;
pub mod creator_resources_contract;
pub mod creator_resources_heritage;
pub mod creator_resources_intl_kr;
pub mod creator_resources_locale;
pub mod creator_resources_media_ext;
pub mod creator_resources_providers;
pub mod creator_resources_visual_ext;
pub mod creator_studio;
pub mod creator_studio_publishing;
pub mod creator_studio_social;
pub mod creator_studio_store;
pub mod creator_studio_team;
mod creator_support;
pub mod domain_store;
mod domain_users;
pub mod feedback;
pub mod fortune_source;
pub mod health;
pub mod incidents;
pub mod integrations_developer_manifest;
mod ip_governance;
pub mod learning;
pub mod legal;
pub mod me;
pub mod me_canon_world;
pub mod me_validation;
pub mod music_composition;
pub mod operation_policy;
mod promotion;
pub mod research;
pub mod research_provider;
mod settlement;
pub mod shared_rate_limit;
mod space_access;
mod space_booking;
pub mod space_decoration;
pub mod strangler_proxy;
mod strangler_proxy_upstream;
pub mod studio_ai;
pub mod studio_music;
pub mod studio_projects;
pub mod studio_strokes_tsh1;
pub(crate) mod studio_stroke_access;
mod studio_team_trash;
pub mod studio_uploads;
pub mod supporter_payment;
mod team_billing;
pub mod traffic_og;

use std::sync::Arc;
use studio_realtime_data_plane::RealtimeDataPlaneState;

use crate::catalog_episodes::TitleEpisodesStore;
use crate::catalog_store::CatalogStore;
use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundHttpClient, SystemOutboundHttpClient};
use crate::pg_read::PgReadPool;
use crate::pg_read_queries::PgAuthUser;
use crate::routes::studio_ai::StudioAiRuntime;
use crate::rust_db_adapter::RustDbStorage;
use crate::security_middleware::{
    apply_cors_headers, apply_security_headers, authenticate_session_with_pg,
    check_csrf_protection, check_edge_origin_auth, check_runtime_role_guard,
    format_exception_response, handle_cors_preflight, resolve_request_id, verify_upstream_session,
    ApiError, RequestContext,
};
use crate::storage::{CoreStorage, InMemoryStorage};

pub struct CoreState {
    journal: domain_store::Journal,
    promotions: std::sync::Mutex<promotion::Feed>,
    promotion_quotas: promotion::Quotas,
    support: std::sync::Mutex<creator_support::Support>,
    governance: std::sync::Mutex<ip_governance::Governance>,
    ecosystem: std::sync::Mutex<creator_ecosystem::Ecosystem>,
    library_limits: client_limits::ClientLimits,
    order_limits: client_limits::ClientLimits,
    access: std::sync::Mutex<space_access::Access>,
    furniture_limits: space_decoration::Limits,
    decoration: std::sync::Mutex<space_decoration::Decoration>,
    subscriptions: std::sync::Mutex<team_billing::Subscriptions>,
    settlements: std::sync::Mutex<settlement::Settlements>,
    incidents: std::sync::Mutex<incidents::Monitor>,
    checking: std::sync::Mutex<()>,
    payments: std::sync::Mutex<supporter_payment::Payments>,
    boards: admin_boards::Boards,
    pub config: ServerConfig,
    pub storage: Arc<dyn CoreStorage>,
    pub catalog: CatalogStore,
    pub episodes: TitleEpisodesStore,
    pub ai: StudioAiRuntime,
    pub realtime_plane: Option<RealtimeDataPlaneState>,
    pub stroke_tsh1: Arc<studio_strokes_tsh1::StudioStrokeTsh1Service>,
    pub outbound: Arc<dyn OutboundHttpClient>,
    pub trusted_upstream_outbound: Arc<dyn OutboundHttpClient>,
    pub learning: Arc<learning::LearningState>,
    pub research: Arc<research::ResearchState>,
    pub creator_resources: Arc<creator_resources::ResourceEngineState>,
    pub kmas: Arc<catalog_kmas::KmasCacheState>,
    pub realtime_hub: Arc<crate::realtime::sio::server::RealtimeHub>,
    pub auth_extended: Arc<auth_extended::AuthExtendedState>,
    pub commerce: Arc<commerce::CommerceState>,
    pub creator_studio: Arc<creator_studio_store::CreatorStudioState>,
    pub pg_read: Option<Arc<PgReadPool>>,
    pub rust_db_backend: String,
    pub rate_limiter: shared_rate_limit::SharedRateLimiter,
}

impl CoreState {
    pub fn try_new(config: ServerConfig) -> Result<Self, String> {
        let explicit_wal = std::env::var("TOONSTUDIO_RUST_DB_PATH")
            .ok()
            .is_some_and(|v| !v.trim().is_empty());
        match RustDbStorage::open_from_env() {
            Ok(db) => {
                let label = db.backend_label().to_string();
                Self::try_with_storage(config, Arc::new(db), label)
            }
            Err(err) if explicit_wal => Err(format!(
                "TOONSTUDIO_RUST_DB_PATH failed to open (fail-closed): {err}"
            )),
            Err(_) => Self::try_with_storage(
                config,
                Arc::new(InMemoryStorage::new()),
                "in-memory-fallback",
            ),
        }
    }

    pub fn new(config: ServerConfig) -> Self {
        Self::try_new(config).expect("CoreState initialization failed")
    }

    pub fn try_with_storage(
        config: ServerConfig,
        storage: Arc<dyn CoreStorage>,
        rust_db_backend: impl Into<String>,
    ) -> Result<Self, String> {
        let pg_read = match config.pg_read_settings.as_ref() {
            Some(settings) => Some(Arc::new(
                PgReadPool::from_settings(settings).map_err(|e| e.to_string())?,
            )),
            None => None,
        };
        let realtime_plane =
            RealtimeDataPlaneState::new(config.auth_session_secret.clone(), 128).ok();
        let stroke_tsh1 = Arc::new(studio_strokes_tsh1::StudioStrokeTsh1Service::open_from_env()?);
        let outbound = Arc::new(SystemOutboundHttpClient::new());
        let trusted_upstream_outbound = Arc::new(SystemOutboundHttpClient::with_trusted_origins(
            config.legacy_api_upstream_url.as_deref(),
        ));
        let state = Self {
            journal: domain_store::Journal::new(&config)?,
            promotions: Default::default(),
            promotion_quotas: Default::default(),
            support: Default::default(),
            governance: Default::default(),
            ecosystem: Default::default(),
            library_limits: Default::default(),
            order_limits: Default::default(),
            access: Default::default(),
            furniture_limits: Default::default(),
            decoration: Default::default(),
            subscriptions: Default::default(),
            settlements: Default::default(),
            incidents: Default::default(),
            checking: Default::default(),
            payments: Default::default(),
            boards: Default::default(),
            config,
            storage,
            catalog: CatalogStore::new(),
            episodes: TitleEpisodesStore::default(),
            ai: StudioAiRuntime::from_env(),
            realtime_plane,
            stroke_tsh1,
            outbound,
            trusted_upstream_outbound,
            learning: Arc::new(learning::LearningState::new()),
            research: Arc::new(research::ResearchState::new()),
            creator_resources: Arc::new(creator_resources::ResourceEngineState::new()),
            kmas: Arc::new(catalog_kmas::KmasCacheState::new()),
            realtime_hub: Arc::new(crate::realtime::sio::server::RealtimeHub::new()),
            auth_extended: Arc::new(auth_extended::AuthExtendedState::new()),
            commerce: Arc::new(commerce::CommerceState::new()),
            creator_studio: Arc::new(creator_studio_store::CreatorStudioState::new()),
            pg_read,
            rust_db_backend: rust_db_backend.into(),
            rate_limiter: shared_rate_limit::SharedRateLimiter::default(),
        };
        state
            .journal
            .hydrate(&state)
            .map_err(|_| "domain hydration failed")?;
        Ok(state)
    }

    pub fn with_storage(
        config: ServerConfig,
        storage: Arc<dyn CoreStorage>,
        rust_db_backend: impl Into<String>,
    ) -> Self {
        Self::try_with_storage(config, storage, rust_db_backend)
            .expect("CoreState initialization failed")
    }

    pub fn with_outbound(mut self, outbound: Arc<dyn OutboundHttpClient>) -> Self {
        self.outbound = outbound;
        self
    }

    pub fn with_trusted_upstream_outbound(mut self, outbound: Arc<dyn OutboundHttpClient>) -> Self {
        self.trusted_upstream_outbound = outbound;
        self
    }

    /// `LEGACY_API_UPSTREAM_URL`이 설정된 하이브리드 Cutover 컨테이너에서는
    /// `DATABASE_URL`이 활성화된 경우 항상 Postgres(`toonstudio-db`)를 정본으로 취급해 split-brain을 차단한다.
    pub fn rust_db_authoritative(&self) -> bool {
        if self.config.legacy_api_upstream_url.is_none() {
            return true;
        }
        let has_postgres = self.pg_read.is_some()
            || self.config.pg_read_settings.is_some()
            || std::env::var("DATABASE_URL")
                .map(|v| !v.trim().is_empty())
                .unwrap_or(false);
        !has_postgres && self.rust_db_backend.contains("file-wal")
    }
}

pub fn dispatch_request(req: &HttpRequest, state: &CoreState) -> HttpResponse {
    dispatch_from_peer(req, state, None)
}

pub(crate) fn dispatch_from_peer(
    req: &HttpRequest,
    state: &CoreState,
    peer: Option<std::net::IpAddr>,
) -> HttpResponse {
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
    let rust_auth = state.rust_db_authoritative();
    let resolved = match authenticate_session_with_pg(
        req,
        &state.config,
        state.storage.as_ref(),
        state.pg_read.as_deref(),
        now_ms,
        rust_auth,
    ) {
        Ok(resolved) => resolved,
        Err(err) => {
            let anon_ctx = RequestContext {
                request_id,
                auth_user: None,
                auth_source: None,
            };
            let mut res = format_exception_response(err, &req.path, &anon_ctx, &state.config);
            apply_cors_headers(req, &mut res, &state.config);
            return res;
        }
    };
    let ctx = RequestContext {
        request_id,
        auth_user: resolved.session,
        auth_source: resolved.source,
    };

    if let Some(res) = check_csrf_protection(req, ctx.auth_source, &state.config, &ctx.request_id) {
        return res;
    }

    match route_request(req, &ctx, resolved.pg_user.as_ref(), peer, state) {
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

fn needs_live_upstream_session(req: &HttpRequest) -> bool {
    req.method == HttpMethod::Post
        && (req.path.starts_with("/api/studio-ai/chat")
            || req.path.starts_with("/api/research/")
            || req.path == "/api/studio-music/generate")
}

fn resolve_live_auth_ctx<'a>(
    req: &HttpRequest,
    ctx: &'a RequestContext,
    state: &CoreState,
    owned: &'a mut Option<RequestContext>,
) -> &'a RequestContext {
    if state.rust_db_authoritative() || state.pg_read.is_some() || !needs_live_upstream_session(req)
    {
        return ctx;
    }
    let Some(candidate) = ctx.auth_user.as_ref() else {
        return ctx;
    };
    if verify_upstream_session(
        req,
        candidate,
        &state.config,
        state.trusted_upstream_outbound.as_ref(),
        &ctx.request_id,
    ) {
        return ctx;
    }
    let mut cleared = ctx.clone();
    cleared.auth_user = None;
    *owned = Some(cleared);
    owned.as_ref().unwrap_or(ctx)
}

fn matches_domain(path: &str, root: &str) -> bool {
    path == root
        || path
            .strip_prefix(root)
            .is_some_and(|suffix| suffix.starts_with('/'))
}

fn will_definitely_handle_natively_in_mixed_mode(
    req: &HttpRequest,
    state: &CoreState,
    rust_db_auth: bool,
) -> bool {
    let path = req.normalized_lower_path.as_str();
    if state.pg_read.is_some()
        && req.method == HttpMethod::Get
        && matches!(path, "/api/auth/session" | "/api/auth/accounts")
    {
        return true;
    }
    if req.method == HttpMethod::Get && req.path == "/api/kmas/references" {
        return true;
    }
    if catalog_cover::will_handle_natively(req, &state.config) {
        return true;
    }
    if (state.pg_read.is_some() || rust_db_auth)
        && req.method == HttpMethod::Get
        && req
            .path
            .strip_prefix("/api/titles/")
            .and_then(|s| s.strip_suffix("/reviews"))
            .is_some_and(|id| !id.is_empty() && !id.contains('/'))
    {
        return true;
    }
    if studio_ai::matches_route(req, rust_db_auth) {
        return true;
    }
    if crate::realtime::is_native_realtime_path(path, &state.config)
        && (req.query.contains_key("EIO") || req.query_first("transport") == Some("polling"))
    {
        return true;
    }
    if rust_db_auth {
        return matches_domain(path, "/api/studio/space/access")
            || matches_domain(path, "/api/studio/space/decoration")
            || matches_domain(path, "/api/studio/space/furniture")
            || matches_domain(path, "/api/team-subscriptions")
            || matches_domain(path, "/api/marketplace/settlements")
            || matches_domain(path, "/api/admin/marketplace/settlements")
            || matches_domain(path, "/api/admin/incident-status")
            || matches_domain(path, "/api/admin/incidents")
            || matches_domain(path, "/api/admin/incident-monitor")
            || matches_domain(path, "/api/supporter-payments")
            || matches_domain(path, "/api/admin/supporter-payments")
            || path == studio_team_trash::PURGE
            || space_booking::matches(path);
    }
    false
}

fn route_request(
    req: &HttpRequest,
    ctx: &RequestContext,
    pg_auth_user: Option<&PgAuthUser>,
    peer: Option<std::net::IpAddr>,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let rust_db_auth = state.rust_db_authoritative();
    let standalone = state.config.legacy_api_upstream_url.is_none();
    let auth_user_id = ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
    let client_ip = shared_rate_limit::resolve_rate_limit_client_ip(req, peer, &state.config);

    let may_proxy_to_legacy = !standalone
        && strangler_proxy::identify_remaining_module_with_mode(
            &req.normalized_lower_path,
            rust_db_auth,
        )
        .is_some();
    if !may_proxy_to_legacy || will_definitely_handle_natively_in_mixed_mode(req, state, rust_db_auth)
    {
        if let Some(limited) = state.rate_limiter.check_authenticated_request_now(
            req,
            auth_user_id,
            client_ip.as_deref(),
        ) {
            return Ok(limited);
        }
        if let Some(res) =
            route_native_request(req, ctx, pg_auth_user, peer, state, rust_db_auth)?
        {
            return Ok(res);
        }
        return strangler_proxy::handle_with_mode(req, ctx, &state.config, rust_db_auth);
    }

    if rust_db_auth {
        if let Some(limited) = state.rate_limiter.peek_authenticated_request_now(
            req,
            auth_user_id,
            client_ip.as_deref(),
        ) {
            return Ok(limited);
        }
    }

    match route_native_request(req, ctx, pg_auth_user, peer, state, rust_db_auth) {
        Ok(Some(res)) => {
            if let Some(limited) = state.rate_limiter.check_authenticated_request_now(
                req,
                auth_user_id,
                client_ip.as_deref(),
            ) {
                return Ok(limited);
            }
            Ok(res)
        }
        Err(err) => {
            if let Some(limited) = state.rate_limiter.check_authenticated_request_now(
                req,
                auth_user_id,
                client_ip.as_deref(),
            ) {
                return Ok(limited);
            }
            Err(err)
        }
        Ok(None) => strangler_proxy::handle_with_mode(req, ctx, &state.config, rust_db_auth),
    }
}

fn route_native_request(
    req: &HttpRequest,
    ctx: &RequestContext,
    pg_auth_user: Option<&PgAuthUser>,
    peer: Option<std::net::IpAddr>,
    state: &CoreState,
    rust_db_auth: bool,
) -> Result<Option<HttpResponse>, ApiError> {
    let db = state.storage.as_ref();
    let outbound = state.outbound.as_ref();
    let pg_read = state.pg_read.as_deref();
    let standalone = state.config.legacy_api_upstream_url.is_none();

    if let Some(res) = health::handle(
        req,
        &state.config,
        db,
        pg_read,
        &state.rust_db_backend,
        rust_db_auth,
        state.trusted_upstream_outbound.as_ref(),
    )? {
        return Ok(Some(res));
    }
    if let Some(pg) = pg_read {
        if let Some(res) = auth::handle_pg_read(req, ctx, &state.config, pg, pg_auth_user)? {
            return Ok(Some(res));
        }
    }
    if standalone {
        if let Some(res) = integrations_developer_manifest::handle(req) {
            return Ok(Some(res));
        }
        if let Some(res) = fortune_source::handle(req) {
            return Ok(Some(res));
        }
    }
    let path = req.normalized_lower_path.as_str();
    let in_domain = |root: &str| {
        path == root
            || path
                .strip_prefix(root)
                .is_some_and(|suffix| suffix.starts_with('/'))
    };
    if rust_db_auth && (in_domain("/api/auth") || strangler_proxy::is_org_sso(path)) {
        let response = state
            .journal
            .run(state, state.auth_extended.as_ref(), false, || {
                if let Some(res) =
                    auth::handle_with_ext(req, ctx, &state.config, db, Some(&state.auth_extended))?
                {
                    return Ok(Some(res));
                }
                auth_extended::handle(req, ctx, &state.config, db, &state.auth_extended)
            })?;
        if let Some(res) = response {
            return Ok(Some(res));
        }
    }
    if let Some(res) = catalog::handle(
        req,
        &catalog::CatalogDeps {
            ctx,
            config: &state.config,
            storage: db,
            catalog: &state.catalog,
            episodes: &state.episodes,
            kmas: &state.kmas,
            pg_read,
            outbound,
            rust_db_authoritative: rust_db_auth,
        },
    )? {
        return Ok(Some(res));
    }
    if let Some(res) = learning::handle(req, &state.learning, outbound)? {
        return Ok(Some(res));
    }
    if let Some(res) = creator_resources::handle(req, outbound, &state.creator_resources)? {
        return Ok(Some(res));
    }
    if let Some(res) = traffic_og::handle(req, &state.config, db, &state.catalog, rust_db_auth)? {
        return Ok(Some(res));
    }
    if let Some(res) = legal::handle(req)? {
        return Ok(Some(res));
    }

    let mut owned_ctx = None;
    let verified_ctx = resolve_live_auth_ctx(req, ctx, state, &mut owned_ctx);

    if let Some(res) = research::handle(req, verified_ctx, &state.research, outbound)? {
        return Ok(Some(res));
    }
    if let Some(res) = studio_music::handle(req, verified_ctx, outbound)? {
        return Ok(Some(res));
    }
    if let Some(res) = studio_ai::handle(
        req,
        verified_ctx,
        &state.config,
        db,
        &state.ai,
        rust_db_auth,
    )? {
        return Ok(Some(res));
    }

    if rust_db_auth {
        if in_domain("/api/studio/space/access") {
            return space_access::handle(req, ctx, state).map(Some);
        }
        if in_domain("/api/studio/space/decoration") || in_domain("/api/studio/space/furniture") {
            return space_decoration::handle(req, ctx, state).map(Some);
        }
        if in_domain("/api/team-subscriptions") {
            return team_billing::handle(req, ctx, state).map(Some);
        }
        if in_domain("/api/marketplace/settlements")
            || in_domain("/api/admin/marketplace/settlements")
        {
            return settlement::handle(req, ctx, state).map(Some);
        }
        if in_domain("/api/admin/incident-status")
            || in_domain("/api/admin/incidents")
            || in_domain("/api/admin/incident-monitor")
        {
            return incidents::handle(req, ctx, state).map(Some);
        }
        if in_domain("/api/supporter-payments") || in_domain("/api/admin/supporter-payments") {
            return supporter_payment::handle(req, ctx, state, peer).map(Some);
        }
        if let Some(res) = promotion::handle(req, ctx, state)? {
            return Ok(Some(res));
        }
        if let Some(res) = creator_support::handle(req, ctx, state)? {
            return Ok(Some(res));
        }
        if let Some(res) = creator_ecosystem::handle(req, ctx, state, peer)? {
            return Ok(Some(res));
        }
        if let Some(res) = ip_governance::handle(req, ctx, state)? {
            return Ok(Some(res));
        }
        if let Some(res) = admin_boards::handle(req, ctx, state)? {
            return Ok(Some(res));
        }
        if let Some(res) = studio_projects::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
        if let Some(res) = studio_strokes_tsh1::handle(
            req,
            ctx,
            &state.stroke_tsh1,
            state.realtime_plane.as_ref(),
            Some(&state.realtime_hub),
            &state.creator_studio,
        )? {
            return Ok(Some(res));
        }
        if let Some(res) = studio_uploads::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
        if let Some(res) = me::handle(req, ctx, &state.config, db)? {
            return Ok(Some(res));
        }
        if let Some(res) = feedback::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
        if let Some(res) = community_participation::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
        if let Some(res) = creator_analytics::handle(req, ctx, db, &state.catalog)? {
            return Ok(Some(res));
        }
        if in_domain("/api/commerce") || in_domain("/api/admin/commerce") {
            if let Some(res) = state.journal.run(
                state,
                state.commerce.as_ref(),
                req.method.is_read_only(),
                || commerce::handle(req, ctx, &state.config, db, &state.commerce),
            )? {
                return Ok(Some(res));
            }
        }
        if in_domain("/api/creator")
            || path == studio_team_trash::PURGE
            || space_booking::matches(path)
        {
            if let Some(res) = state.journal.run(
                state,
                state.creator_studio.as_ref(),
                req.method.is_read_only(),
                || {
                    if space_booking::matches(path) {
                        return space_booking::handle(req, ctx, state).map(Some);
                    }
                    if let Some(res) = studio_team_trash::handle(req, ctx, state)? {
                        return Ok(Some(res));
                    }
                    creator_studio::handle(req, ctx, db, &state.creator_studio)
                },
            )? {
                return Ok(Some(res));
            }
        }
        if let Some(res) = operation_policy::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
        if let Some(res) = business_inquiry::handle(req, ctx, db)? {
            return Ok(Some(res));
        }
    }

    if crate::realtime::is_native_realtime_path(&req.normalized_lower_path, &state.config)
        && (req.query.contains_key("EIO") || req.query_first("transport") == Some("polling"))
    {
        return Ok(Some(crate::realtime::handle_polling_request(
            &state.realtime_hub,
            req,
        )));
    }

    Ok(None)
}

#[allow(clippy::too_many_arguments)]
pub fn dispatch_websocket_upgrade(
    req: &HttpRequest,
    writer: std::net::TcpStream,
    buffered_tail: &[u8],
    state: &CoreState,
    request_id: String,
    stop: &Arc<std::sync::atomic::AtomicBool>,
    active_ws: &Arc<std::sync::atomic::AtomicUsize>,
) {
    if crate::realtime::is_native_ws_upgrade_request(req, &state.config) {
        let stroke_user = if crate::realtime::is_raw_stroke_websocket(req) {
            authenticate_session_with_pg(req, &state.config, state.storage.as_ref(), state.pg_read.as_deref(), unix_timestamp_ms(), state.rust_db_authoritative())
                .ok().and_then(|auth| auth.session).map(|session| session.user_id)
        } else {
            None
        };
        crate::realtime::handle_websocket_upgrade(
            &state.realtime_hub,
            req,
            writer,
            buffered_tail,
            crate::realtime::WsUpgradeContext {
                config: &state.config,
                request_id: &request_id,
                stop,
                active_ws,
                stroke_tsh1: Some(&state.stroke_tsh1),
                stroke_user: stroke_user.as_deref(),
                creator_state: &state.creator_studio,
                realtime_plane: state.realtime_plane.as_ref(),
            },
        );
    } else {
        let ctx = RequestContext {
            request_id,
            auth_user: None,
            auth_source: None,
        };
        strangler_proxy::handle_websocket_upgrade(
            req,
            writer,
            buffered_tail,
            &state.config,
            &ctx,
            stop,
            active_ws,
        );
    }
}
