//! Core HTTP/1.1 라우터, 보안 미들웨어 파이프라인, Strangler Fig 통합 디스패처.

mod admin_boards;
pub mod admin_console;
mod admin_production_changes;
mod admin_workspace;
pub mod auth;
pub mod auth_extended;
pub mod auth_extended_oauth;
pub mod auth_extended_sso;
pub(crate) mod auth_scope;
pub mod business_inquiry;
pub mod catalog;
pub mod catalog_cover;
pub mod catalog_discovery;
pub mod catalog_kmas;
pub mod catalog_kmas_book;
mod catalog_reviews;
pub mod catalog_stateless;
mod client_limits;
pub(crate) mod collab_hiring;
pub mod commerce;
mod commerce_credit_orders;
mod commerce_market_contract;
pub mod commerce_payment_provider;
pub mod community;
pub mod community_participation;
mod corporate_b2b;
pub mod creator_analytics;
mod creator_ecosystem;
mod creator_intelligence;
pub mod creator_marketplace;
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
pub mod creator_studio_ext;
pub mod creator_studio_publishing;
pub mod creator_studio_social;
pub mod creator_studio_store;
pub mod creator_studio_team;
mod creator_support;
mod customer_support;
pub mod domain_store;
mod domain_users;
mod education;
pub mod feedback;
mod fortune;
pub mod health;
pub mod incidents;
mod integration_platform;
pub mod integrations_developer_manifest;
mod ip_governance;
pub(crate) mod json_size_limit;
pub mod learning;
pub mod legal;
pub mod me;
pub mod me_canon_world;
pub mod me_validation;
mod membership_operations;
pub(crate) mod membership_wallet;
mod messaging;
pub mod music_composition;
pub(crate) mod native_dispatch;
mod native_dispatch_mixed;
mod native_dispatch_subdomains;
mod native_dispatch_table;
pub(crate) mod oauth_unlink_webhooks;
pub mod operation_policy;
mod personal_cloud;
pub mod production_collaboration;
mod promotion;
pub mod research;
pub mod research_provider;
mod response_compression;
mod settlement;
pub mod shared_rate_limit;
mod space_access;
mod space_booking;
pub mod space_decoration;
pub mod strangler_proxy;
mod strangler_proxy_upstream;
pub mod studio_ai;
pub mod studio_ai_extended;
pub mod studio_bg3d_bundle;
pub mod studio_work_asset;
pub mod studio_ecosystem;
pub mod studio_music;
pub mod studio_project_graph;
pub mod studio_project_graph_captures;
pub mod studio_project_persistence;
pub mod studio_projects;
pub mod studio_raster_asset;
mod studio_realtime_ticket;
pub mod studio_remote_reference_image;
pub mod studio_scenario_node;
pub(crate) mod studio_stroke_access;
pub mod studio_strokes_tsh1;
mod studio_team_trash;
pub mod studio_uploads;
pub mod studio_writer_room_capture;
pub mod supporter_payment;
mod team_billing;
pub mod traffic_og;

use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use studio_realtime_data_plane::RealtimeDataPlaneState;

use crate::catalog_episodes::TitleEpisodesStore;
use crate::catalog_store::CatalogStore;
use crate::config::{CoreRuntimeMode, ServerConfig};
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundHttpClient, SystemOutboundHttpClient};
use crate::pg_read::PgReadPool;
use crate::pg_rw::PgRwPool;
use crate::routes::studio_ai::StudioAiRuntime;
use crate::rust_db_adapter::RustDbStorage;
use crate::security_middleware::{
    apply_cors_headers, apply_security_headers, authenticate_session_with_pg,
    check_csrf_protection, check_edge_origin_auth, check_runtime_role_guard,
    format_exception_response, handle_cors_preflight, resolve_request_id, RequestContext,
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
    business_inquiry_limits: business_inquiry::AnonRateLimiter,
    access: std::sync::Mutex<space_access::Access>,
    furniture_limits: space_decoration::Limits,
    decoration: std::sync::Mutex<space_decoration::Decoration>,
    subscriptions: std::sync::Mutex<team_billing::Subscriptions>,
    settlements: std::sync::Mutex<settlement::Settlements>,
    incidents: std::sync::Mutex<incidents::Monitor>,
    checking: std::sync::Mutex<()>,
    payments: std::sync::Mutex<supporter_payment::Payments>,
    boards: admin_boards::Boards,
    hiring_workspace: std::sync::Mutex<collab_hiring::HiringWorkspace>,
    production_changes: std::sync::Mutex<admin_production_changes::ProductionChanges>,
    admin_workspace: std::sync::Mutex<admin_workspace::AdminWorkspaceLedger>,
    personal_cloud: std::sync::Mutex<personal_cloud::PersonalCloudLedger>,
    fortune_snapshot: std::sync::Mutex<fortune::FortuneSnapshotLedger>,
    pub(crate) fortune_runtime: std::sync::Mutex<fortune::FortuneRuntimeState>,
    membership_operations: std::sync::Mutex<membership_operations::MembershipOperationsLedger>,
    corporate_b2b: std::sync::Mutex<corporate_b2b::CorporateB2bLedger>,
    customer_support: std::sync::Mutex<customer_support::CustomerSupportLedger>,
    messaging: std::sync::Mutex<messaging::MessagingLedger>,
    education: std::sync::Mutex<education::EducationLedger>,
    membership_wallet: std::sync::Mutex<membership_wallet::MembershipWalletLedger>,
    integration_platform: std::sync::Mutex<integration_platform::IntegrationPlatformLedger>,
    creator_intelligence: std::sync::Mutex<creator_intelligence::CreatorIntelligenceLedger>,
    pub(crate) creator_intelligence_runtime:
        std::sync::Mutex<creator_intelligence::CreatorIntelligenceRuntime>,
    pub(crate) studio_ecosystem: std::sync::Mutex<studio_ecosystem::StudioEcosystemLedger>,
    pub(crate) studio_ecosystem_runtime: studio_ecosystem::StudioEcosystemRuntime,
    pub(crate) community: std::sync::Mutex<community::CommunityLedger>,
    pub(crate) community_attachments: community::CommunityAttachmentRuntime,
    pub(crate) admin_console: std::sync::Mutex<admin_console::AdminConsoleLedger>,
    pub(crate) admin_session_epoch: AtomicU64,
    pub(crate) admin_revoked_user_count: AtomicUsize,
    pub(crate) creator_marketplace: std::sync::Mutex<creator_marketplace::CreatorMarketplaceLedger>,
    pub(crate) creator_marketplace_attachments:
        creator_marketplace::CreatorMarketplaceAttachmentRuntime,
    pub(crate) production_collaboration:
        std::sync::Mutex<production_collaboration::ProductionCollaborationLedger>,
    pub(crate) production_presence: production_collaboration::PresenceRuntime,
    pub(crate) studio_ai_ledger: std::sync::Mutex<studio_ai_extended::StudioAiLedger>,
    pub(crate) motion_artifacts: studio_ai_extended::MotionArtifactRuntime,
    pub(crate) three_d_artifacts: studio_ai_extended::ThreeDArtifactRuntime,
    pub(crate) studio_project_graph:
        std::sync::Mutex<studio_project_graph::StudioProjectGraphLedger>,
    pub(crate) studio_project_graph_captures:
        std::sync::Mutex<studio_project_graph_captures::StudioProjectGraphCapturesLedger>,
    pub(crate) studio_project_persistence:
        std::sync::Mutex<studio_project_persistence::StudioProjectPersistenceLedger>,
    pub(crate) creator_studio_ext: std::sync::Mutex<creator_studio_ext::CreatorStudioExtLedger>,
    pub(crate) studio_scenario_node: std::sync::Mutex<studio_scenario_node::ScenarioNodeLedger>,
    pub(crate) remote_reference_runtime: studio_remote_reference_image::RemoteReferenceRuntime,
    pub(crate) kmas_merge: catalog_kmas_book::KmasMergeRuntime,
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
    pub realtime_hub: Arc<crate::realtime::hub::RealtimeHub>,
    pub auth_extended: Arc<auth_extended::AuthExtendedState>,
    pub commerce: Arc<commerce::CommerceState>,
    pub creator_studio: Arc<creator_studio_store::CreatorStudioState>,
    pub pg_read: Option<Arc<PgReadPool>>,
    pub pg_rw: Option<Arc<PgRwPool>>,
    pub auth_rate_limiter: crate::pg_rw::auth::rate_limit::AuthRateLimiter,
    pub rust_db_backend: String,
    pub rate_limiter: shared_rate_limit::SharedRateLimiter,
}

impl CoreState {
    pub fn try_new(config: ServerConfig) -> Result<Self, String> {
        if config.runtime_mode == CoreRuntimeMode::RustPg17Runtime {
            return Self::try_with_storage(config, Arc::new(InMemoryStorage::new()), "pg17-direct");
        }
        let explicit_wal = std::env::var("TOONSTUDIO_RUST_DB_PATH")
            .ok()
            .is_some_and(|v| !v.trim().is_empty());
        let any_r2_env = [
            "TOONSTUDIO_RUST_DB_R2_ENDPOINT",
            "TOONSTUDIO_RUST_DB_R2_BUCKET",
            "TOONSTUDIO_RUST_DB_R2_ACCESS_KEY_ID",
            "TOONSTUDIO_RUST_DB_R2_SECRET_ACCESS_KEY",
        ]
        .iter()
        .any(|k| std::env::var(k).ok().is_some_and(|v| !v.trim().is_empty()));
        match RustDbStorage::open_from_env() {
            Ok(db) => {
                let label = db.backend_label().to_string();
                Self::try_with_storage(config, Arc::new(db), label)
            }
            Err(err) if explicit_wal || any_r2_env => Err(format!(
                "TOONSTUDIO_RUST_DB_PATH/R2 durability failed to open (fail-closed): {err}"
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
        let has_pg = config.pg_read_settings.is_some()
            || config.pg_rw_settings.is_some()
            || config.pg_write_settings.is_some()
            || matches!(
                config.studio_live_cluster_adapter,
                crate::config::StudioLiveClusterAdapterConfig::Postgres(_)
            );
        let shared_pg_runtime = if has_pg {
            Some(crate::pg_read::build_shared_pg_runtime()?)
        } else {
            None
        };
        let pg_read = match (config.pg_read_settings.as_ref(), shared_pg_runtime.as_ref()) {
            (Some(settings), Some(rt)) => Some(Arc::new(
                PgReadPool::from_settings_with_runtime(settings, Arc::clone(rt))
                    .map_err(|e| e.to_string())?,
            )),
            _ => None,
        };
        let pg_rw = match (config.pg_rw_settings.as_ref(), shared_pg_runtime.as_ref()) {
            (Some(settings), Some(rt)) => Some(Arc::new(
                PgRwPool::from_settings_with_runtime(settings, Arc::clone(rt))
                    .map_err(|e| e.to_string())?,
            )),
            _ => None,
        };
        if config.runtime_mode == CoreRuntimeMode::RustPg17Runtime
            && (pg_rw.is_none() || pg_read.is_none())
        {
            return Err("pg_rw and pg_read pools are required in rust-pg17-runtime mode".into());
        }
        let realtime_plane =
            RealtimeDataPlaneState::new(config.auth_session_secret.clone(), 128).ok();
        let stroke_tsh1 = Arc::new(studio_strokes_tsh1::StudioStrokeTsh1Service::open_from_env()?);
        let outbound = Arc::new(SystemOutboundHttpClient::new());
        let trusted_upstream_outbound = Arc::new(SystemOutboundHttpClient::with_trusted_origins(
            config.legacy_api_upstream_url.as_deref(),
        ));
        let realtime_hub = {
            let hub = crate::realtime::hub::RealtimeHub::with_voice_enabled(
                config.studio_live_voice_enabled,
            );
            hub.set_auth_session_secret(&config.auth_session_secret);
            if config.is_pg17_domain_enabled("studio-live") {
                if let Some(pool) = pg_rw.as_ref() {
                    hub.set_lock_store(Arc::new(
                        crate::realtime::pg17_adapters::Pg17LiveLockStore::new(Arc::clone(
                            pool,
                        )),
                    ));
                    hub.set_room_authorizer(Arc::new(
                        crate::realtime::pg17_adapters::Pg17RoomAuthorizer::new(Arc::clone(
                            pool,
                        )),
                    ));
                    hub.set_crdt_store(Arc::new(
                        crate::realtime::pg17_crdt_store::Pg17CrdtPersistenceStore::new(
                            Arc::clone(pool),
                        ),
                    ));
                    hub.attach_pg_crdt_node_load(Arc::clone(pool));
                }
            }
            let hub = Arc::new(hub);
            if let (
                crate::config::StudioLiveClusterAdapterConfig::Postgres(ref pg_cfg),
                Some(rt),
            ) = (&config.studio_live_cluster_adapter, shared_pg_runtime.as_ref())
            {
                let pubsub =
                    crate::realtime::pg_pubsub::StudioLivePgPubSub::connect_and_start_with_runtime(
                        pg_cfg,
                        Arc::downgrade(&hub),
                        Arc::clone(rt),
                    )?;
                hub.attach_pg_pubsub(pubsub);
            }
            hub
        };
        let state = Self {
            journal: domain_store::Journal::new_with_pg_runtime(&config, shared_pg_runtime)?,
            promotions: Default::default(),
            promotion_quotas: Default::default(),
            support: Default::default(),
            governance: Default::default(),
            ecosystem: Default::default(),
            library_limits: Default::default(),
            order_limits: Default::default(),
            business_inquiry_limits: Default::default(),
            access: Default::default(),
            furniture_limits: Default::default(),
            decoration: Default::default(),
            subscriptions: Default::default(),
            settlements: Default::default(),
            incidents: Default::default(),
            checking: Default::default(),
            payments: Default::default(),
            boards: Default::default(),
            hiring_workspace: Default::default(),
            production_changes: Default::default(),
            admin_workspace: Default::default(),
            personal_cloud: Default::default(),
            fortune_snapshot: Default::default(),
            fortune_runtime: Default::default(),
            membership_operations: Default::default(),
            corporate_b2b: Default::default(),
            customer_support: Default::default(),
            messaging: Default::default(),
            education: Default::default(),
            membership_wallet: Default::default(),
            integration_platform: Default::default(),
            creator_intelligence: Default::default(),
            creator_intelligence_runtime: Default::default(),
            studio_ecosystem: Default::default(),
            studio_ecosystem_runtime: Default::default(),
            community: Default::default(),
            community_attachments: Default::default(),
            admin_console: Default::default(),
            admin_session_epoch: AtomicU64::new(0),
            admin_revoked_user_count: AtomicUsize::new(0),
            creator_marketplace: Default::default(),
            creator_marketplace_attachments: Default::default(),
            production_collaboration: Default::default(),
            production_presence: Default::default(),
            studio_ai_ledger: Default::default(),
            motion_artifacts: Default::default(),
            three_d_artifacts: Default::default(),
            studio_project_graph: Default::default(),
            studio_project_graph_captures: Default::default(),
            studio_project_persistence: Default::default(),
            creator_studio_ext: Default::default(),
            studio_scenario_node: Default::default(),
            remote_reference_runtime: Default::default(),
            kmas_merge: Default::default(),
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
            realtime_hub,
            auth_extended: Arc::new(auth_extended::AuthExtendedState::new()),
            auth_rate_limiter: crate::pg_rw::auth::rate_limit::AuthRateLimiter::new(),
            commerce: Arc::new(commerce::CommerceState::new()),
            creator_studio: Arc::new(creator_studio_store::CreatorStudioState::new()),
            pg_read,
            pg_rw,
            rust_db_backend: rust_db_backend.into(),
            rate_limiter: shared_rate_limit::SharedRateLimiter::default(),
        };
        if state.config.runtime_mode != CoreRuntimeMode::RustPg17Runtime {
            state
                .journal
                .hydrate(&state)
                .map_err(|_| "domain hydration failed")?;
        }
        Ok(state)
    }

    pub fn uses_pg17_direct(&self, module: &str) -> bool {
        self.pg_rw.is_some() && self.config.is_pg17_domain_enabled(module)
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

    pub fn shutdown_background_streams(&self) {
        self.realtime_hub.shutdown_crdt_node_load();
        self.realtime_hub.shutdown_pg_pubsub();
        self.studio_ecosystem_runtime.shutdown();
    }

    pub(crate) fn sync_admin_session_atomics_locked(&self) {
        if let Ok(guard) = self.admin_console.lock() {
            let revoked = guard
                .user_overlays
                .values()
                .filter(|o| o.status.as_deref().is_some_and(|s| s != "active"))
                .count();
            self.admin_session_epoch
                .store(guard.system_session_epoch, Ordering::Release);
            self.admin_revoked_user_count
                .store(revoked, Ordering::Release);
        }
    }

    /// `LEGACY_API_UPSTREAM_URL`이 설정된 하이브리드 Cutover 컨테이너에서는
    /// `DATABASE_URL`이 활성화된 경우 항상 Postgres(`toonstudio-db`)를 정본으로 취급해 split-brain을 차단한다.
    pub fn rust_db_authoritative(&self) -> bool {
        if self.config.legacy_api_upstream_url.is_none() {
            return true;
        }
        let has_postgres = self.pg_read.is_some()
            || self.config.pg_read_settings.is_some()
            || self.config.has_database_url;
        !has_postgres && self.rust_db_backend.contains("file-wal")
    }
}

fn is_session_allowed_by_admin_console(
    state: &CoreState,
    session: &crate::aes_gcm::VerifiedSession,
) -> bool {
    if state.config.runtime_mode == CoreRuntimeMode::RustPg17Runtime {
        // PG17 런타임의 정본 세션 무효화·sessionVersion 검사는 authenticate_session_with_pg
        // (public."user" 조회)가 담당한다. pg_read가 비어 있으면 fail-closed 거부한다.
        return state.pg_read.is_some();
    }
    if !state.journal.has_pg() && state.admin_revoked_user_count.load(Ordering::Acquire) == 0 {
        let epoch = state.admin_session_epoch.load(Ordering::Acquire);
        return epoch == 0 || session.session_version > epoch;
    }
    domain_store::run_ledger(state, &state.admin_console, true, |guard| {
        Ok(serde_json::Value::Bool(
            admin_console::is_session_valid_for_epoch(
                guard,
                &session.user_id,
                session.session_version,
            ),
        ))
    })
    .ok()
    .and_then(|v| v.as_bool())
    .unwrap_or(false)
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
    let mut resolved = match authenticate_session_with_pg(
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
    if let Some(ref session) = resolved.session {
        if !is_session_allowed_by_admin_console(state, session) {
            resolved.session = None;
            resolved.source = None;
            resolved.pg_user = None;
        }
    }
    let ctx = RequestContext {
        request_id,
        auth_user: resolved.session,
        auth_source: resolved.source,
    };

    if let Some(res) = check_csrf_protection(req, ctx.auth_source, &state.config, &ctx.request_id) {
        return res;
    }

    match native_dispatch::route_request(req, &ctx, resolved.pg_user.as_ref(), peer, state) {
        Ok(mut res) => {
            response_compression::maybe_gzip_response(req, &mut res);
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
        dispatch_native_ws_inner(req, writer, buffered_tail, state, request_id, stop, active_ws, None);
    } else {
        let ctx = RequestContext { request_id, auth_user: None, auth_source: None };
        strangler_proxy::handle_websocket_upgrade(req, writer, buffered_tail, &state.config, &ctx, stop, active_ws);
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn dispatch_native_websocket_upgrade(
    req: &HttpRequest,
    writer: std::net::TcpStream,
    buffered_tail: &[u8],
    state: &CoreState,
    request_id: String,
    stop: &Arc<std::sync::atomic::AtomicBool>,
    slot: crate::http_server::WsSlotGuard,
) {
    let active_ws = slot.counter();
    dispatch_native_ws_inner(req, writer, buffered_tail, state, request_id, stop, &active_ws, Some(slot));
}

#[allow(clippy::too_many_arguments)]
fn dispatch_native_ws_inner(
    req: &HttpRequest,
    writer: std::net::TcpStream,
    buffered_tail: &[u8],
    state: &CoreState,
    request_id: String,
    stop: &Arc<std::sync::atomic::AtomicBool>,
    active_ws: &Arc<std::sync::atomic::AtomicUsize>,
    pre_reserved_slot: Option<crate::http_server::WsSlotGuard>,
) {
    let verified_session = authenticate_session_with_pg(
        req, &state.config, state.storage.as_ref(), state.pg_read.as_deref(),
        unix_timestamp_ms(), state.rust_db_authoritative(),
    )
    .ok()
    .and_then(|auth| auth.session)
    .filter(|session| is_session_allowed_by_admin_console(state, session));
    let stroke_user = if crate::realtime::is_raw_stroke_websocket(req) {
        verified_session.as_ref().map(|session| session.user_id.clone())
    } else {
        None
    };
    let ws_ctx = crate::realtime::WsUpgradeContext {
        config: &state.config, request_id: &request_id, stop, active_ws,
        stroke_tsh1: Some(&state.stroke_tsh1), stroke_user: stroke_user.as_deref(),
        verified_session, creator_state: &state.creator_studio,
        pg17_stroke_active: studio_stroke_access::is_pg17_stroke_access_active(&state.config),
        pg_rw: state.pg_rw.as_deref(), realtime_plane: state.realtime_plane.as_ref(),
    };
    match pre_reserved_slot {
        Some(slot) => crate::realtime::handle_websocket_upgrade_with_slot(
            &state.realtime_hub, req, writer, buffered_tail, ws_ctx, slot,
        ),
        None => crate::realtime::handle_websocket_upgrade(
            &state.realtime_hub, req, writer, buffered_tail, ws_ctx,
        ),
    }
}

pub(crate) fn dispatch_proxy_websocket_upgrade(
    req: &HttpRequest,
    writer: std::net::TcpStream,
    buffered_tail: &[u8],
    state: &CoreState,
    request_id: String,
    stop: &Arc<std::sync::atomic::AtomicBool>,
    slot: crate::http_server::WsSlotGuard,
) {
    let ctx = RequestContext {
        request_id,
        auth_user: None,
        auth_source: None,
    };
    strangler_proxy::handle_websocket_upgrade_with_slot(
        req,
        writer,
        buffered_tail,
        &state.config,
        &ctx,
        stop,
        slot,
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;

    #[test]
    fn admin_session_atomics_allow_lock_free_fast_path_and_enforce_global_and_user_revokes() {
        let state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            Arc::new(InMemoryStorage::new()),
            "in-memory-test",
        );
        let sess_v1 = VerifiedSession {
            user_id: "u-1".into(),
            session_version: 1,
            expires_at_ms: u64::MAX,
        };
        let sess_v2 = VerifiedSession {
            user_id: "u-1".into(),
            session_version: 2,
            expires_at_ms: u64::MAX,
        };
        assert!(is_session_allowed_by_admin_console(&state, &sess_v1));

        // 전역 에포크 증가 시 락프리 경로가 즉시 v1 차단 + v2 허용
        domain_store::run_ledger(&state, &state.admin_console, false, |guard| {
            guard.system_session_epoch = 1;
            Ok(serde_json::Value::Null)
        })
        .unwrap();
        assert_eq!(state.admin_session_epoch.load(Ordering::Acquire), 1);
        assert_eq!(state.admin_revoked_user_count.load(Ordering::Acquire), 0);
        assert!(!is_session_allowed_by_admin_console(&state, &sess_v1));
        assert!(is_session_allowed_by_admin_console(&state, &sess_v2));

        // 특정 사용자 정지 시 슬로우 경로로 전환해 즉시 차단
        domain_store::run_ledger(&state, &state.admin_console, false, |guard| {
            guard.user_overlays.insert(
                "u-1".into(),
                admin_console::UserAdminOverlay {
                    user_id: "u-1".into(),
                    status: Some("suspended".into()),
                    ..Default::default()
                },
            );
            Ok(serde_json::Value::Null)
        })
        .unwrap();
        assert_eq!(state.admin_revoked_user_count.load(Ordering::Acquire), 1);
        assert!(!is_session_allowed_by_admin_console(&state, &sess_v2));
    }

    #[test]
    fn pg17_runtime_requires_pg_read_for_session_revocation_checks() {
        let mut state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            Arc::new(InMemoryStorage::new()),
            "pg17-direct",
        );
        state.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
        let sess = VerifiedSession {
            user_id: "u-1".into(),
            session_version: 1,
            expires_at_ms: u64::MAX,
        };
        assert!(!is_session_allowed_by_admin_console(&state, &sess));

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let mut missing_read_cfg = ServerConfig::from_env_map(|_| None).unwrap();
        missing_read_cfg.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
        missing_read_cfg.pg_rw_settings = Some(crate::pg_read::PgReadSettings {
            dsn: format!("postgres://app:pw@127.0.0.1:{closed_port}/app?sslmode=disable"),
            max_size: 1,
            connection_mode: crate::pg_tls::PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        });
        assert!(
            CoreState::try_with_storage(
                missing_read_cfg,
                Arc::new(InMemoryStorage::new()),
                "pg17-direct",
            )
            .is_err(),
            "rust-pg17-runtime must reject startup when pg_read is missing"
        );
    }
}
