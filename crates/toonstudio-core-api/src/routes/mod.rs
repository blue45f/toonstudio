//! Core HTTP/1.1 라우터, 보안 미들웨어 파이프라인, Strangler Fig 통합 디스패처.

mod admin_boards;
pub mod admin_console;
mod admin_production_changes;
mod admin_workspace;
pub mod auth;
pub mod auth_extended;
pub mod auth_extended_oauth;
pub mod auth_extended_sso;
pub mod business_inquiry;
pub mod catalog;
pub mod catalog_cover;
pub mod catalog_discovery;
pub mod catalog_kmas;
pub mod catalog_kmas_book;
mod catalog_reviews;
pub mod catalog_stateless;
mod client_limits;
mod collab_hiring;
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
mod membership_wallet;
mod messaging;
pub mod music_composition;
pub(crate) mod native_dispatch;
mod oauth_unlink_webhooks;
pub mod operation_policy;
mod personal_cloud;
pub mod production_collaboration;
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
pub mod studio_ai_extended;
pub mod studio_ecosystem;
pub mod studio_music;
pub mod studio_project_graph;
pub mod studio_project_graph_captures;
pub mod studio_project_persistence;
pub mod studio_projects;
mod studio_realtime_ticket;
pub mod studio_scenario_node;
pub(crate) mod studio_stroke_access;
pub mod studio_strokes_tsh1;
mod studio_team_trash;
pub mod studio_uploads;
pub mod supporter_payment;
mod team_billing;
pub mod traffic_og;

use bytes::Bytes;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use studio_realtime_data_plane::RealtimeDataPlaneState;

use crate::catalog_episodes::TitleEpisodesStore;
use crate::catalog_store::CatalogStore;
use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundHttpClient, SystemOutboundHttpClient};
use crate::pg_read::PgReadPool;
use crate::routes::production_collaboration::gzip_response::{
    accepts_gzip, gzip_compress, MIN_GZIP_BYTES,
};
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
            hiring_workspace: Default::default(),
            production_changes: Default::default(),
            admin_workspace: Default::default(),
            personal_cloud: Default::default(),
            fortune_snapshot: Default::default(),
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

    pub fn shutdown_background_streams(&self) {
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

fn is_compressible_content_type(res: &HttpResponse) -> bool {
    let Some((_, raw_ct)) = res
        .headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
    else {
        return false;
    };
    let media = raw_ct.split(';').next().unwrap_or("").trim();
    if media.eq_ignore_ascii_case("application/json") || media.eq_ignore_ascii_case("image/svg+xml")
    {
        return true;
    }
    media.len() > 5
        && media.as_bytes()[..5].eq_ignore_ascii_case(b"text/")
        && !media.eq_ignore_ascii_case("text/event-stream")
}

fn append_vary_accept_encoding(res: &mut HttpResponse) {
    if let Some((_, existing)) = res
        .headers
        .iter_mut()
        .find(|(k, _)| k.eq_ignore_ascii_case("vary"))
    {
        if existing
            .split(',')
            .any(|p| p.trim().eq_ignore_ascii_case("accept-encoding"))
        {
            return;
        }
        if existing.trim().is_empty() {
            *existing = std::borrow::Cow::Borrowed("Accept-Encoding");
        } else {
            existing.to_mut().push_str(", Accept-Encoding");
        }
    } else {
        res.set_header("Vary", "Accept-Encoding");
    }
}

fn weaken_strong_etag(res: &mut HttpResponse) {
    if let Some((_, val)) = res
        .headers
        .iter_mut()
        .find(|(k, _)| k.eq_ignore_ascii_case("etag"))
    {
        let trimmed = val.trim();
        if trimmed.starts_with('"') {
            *val = std::borrow::Cow::Owned(format!("W/{trimmed}"));
        }
    }
}

fn maybe_gzip_response(req: &HttpRequest, res: &mut HttpResponse) {
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        || res.status == 204
        || res.status == 304
        || (100..200).contains(&res.status)
    {
        return;
    }
    if res
        .headers
        .iter()
        .any(|(k, _)| k.eq_ignore_ascii_case("content-encoding"))
        || !is_compressible_content_type(res)
    {
        return;
    }
    let raw_len = match res.body {
        ResponseBody::Bytes(ref body) => body.len(),
        _ => return,
    };
    if raw_len < MIN_GZIP_BYTES {
        return;
    }
    append_vary_accept_encoding(res);
    if !accepts_gzip(req) {
        return;
    }
    let gz = match res.body {
        ResponseBody::Bytes(ref body) => gzip_compress(body),
        _ => return,
    };
    if gz.len() < raw_len {
        res.body = ResponseBody::Bytes(Bytes::from(gz));
        res.set_header("Content-Encoding", "gzip");
        weaken_strong_etag(res);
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
            maybe_gzip_response(req, &mut res);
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
        let stroke_user = if crate::realtime::is_raw_stroke_websocket(req) {
            authenticate_session_with_pg(
                req,
                &state.config,
                state.storage.as_ref(),
                state.pg_read.as_deref(),
                unix_timestamp_ms(),
                state.rust_db_authoritative(),
            )
            .ok()
            .and_then(|auth| auth.session)
            .filter(|session| is_session_allowed_by_admin_console(state, session))
            .map(|session| session.user_id)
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::gzip_inflate::inflate_gzip;
    use std::collections::HashMap;

    #[test]
    fn maybe_gzip_response_compresses_large_get_json_and_preserves_head_and_encoded() {
        let big = serde_json::to_vec(&serde_json::json!({
            "items": (0..60).map(|i| format!("웹툰 데이터 압축 테스트 항목 번호 {i}")).collect::<Vec<_>>()
        }))
        .unwrap();
        let make_req = |method: HttpMethod, headers: Vec<(String, String)>| HttpRequest {
            method,
            raw_target: "/api/test".into(),
            path: "/api/test".into(),
            normalized_lower_path: "/api/test".into(),
            raw_query: String::new(),
            query: HashMap::new(),
            headers,
            body: Bytes::new(),
        };

        let mut res = HttpResponse::text(200, "application/json; charset=utf-8", big.clone());
        res.set_header("ETag", "\"strong-123\"");
        maybe_gzip_response(
            &make_req(
                HttpMethod::Get,
                vec![("accept-encoding".into(), "gzip".into())],
            ),
            &mut res,
        );
        assert!(res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"));
        assert!(res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("etag") && v == "W/\"strong-123\""));
        assert!(res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("vary") && v.contains("Accept-Encoding")));
        let ResponseBody::Bytes(ref gz) = res.body else {
            panic!("expected bytes body");
        };
        assert!(gz.len() < big.len());
        assert_eq!(inflate_gzip(gz).unwrap(), big);

        // HEAD도 GET과 동일한 압축/Vary/약한 ETag 메타데이터를 유지(본문은 HTTP 직렬화 시 제거)
        let mut head_res = HttpResponse::text(200, "application/json; charset=utf-8", big.clone());
        head_res.set_header("ETag", "\"strong-123\"");
        maybe_gzip_response(
            &make_req(
                HttpMethod::Head,
                vec![("accept-encoding".into(), "gzip".into())],
            ),
            &mut head_res,
        );
        assert!(head_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"));
        assert!(head_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("vary") && v.contains("Accept-Encoding")));
        assert!(head_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("etag") && v == "W/\"strong-123\""));
    }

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
}
