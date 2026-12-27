#![forbid(unsafe_code)]
//! 실시간 작업실 단기 입장권 발급 (`POST /api/studio-realtime/tickets`).
//!
//! `apps/api/src/modules/studio-realtime-ticket/*` 및 `deploy/cloudflare-realtime/src/ticket.ts`와
//! 동일한 fail-closed 환경 검증, 3단계 주체 판정(쿠키 세션 · 즉시 잼 게스트 · 프로젝트 공간 게스트),
//! 15키 정규화 JSON + HMAC-SHA256 2파트 서명 규약을 따른다.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};

use super::CoreState;
use crate::config::ServerConfig;
use crate::crypto::{
    base64url_encode, format_iso8601_utc, hmac_sha256, parse_iso8601_ms, random_uuid_v4,
    unix_timestamp_ms,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::{studio_realtime_ticket as pg_rt, PgRwError, PgRwPool};
use crate::security_middleware::{ApiError, AuthSource, RequestContext};

const CACHE_CONTROL_PRIVATE: &str = "private, no-store, max-age=0";
const PROTOCOL_VERSION: u64 = 1;
const TICKET_CLAIM_VERSION: &str = "toonstudio.realtime-ticket.v1";
const TICKET_HMAC_CONTEXT: &str = "toonstudio/realtime-ticket/hmac-sha256/v1\n";
const MAX_TICKET_TTL_SECONDS: u64 = 120;
const MAX_SESSION_TTL_SECONDS: u64 = 300;
const GUEST_CREDENTIAL_TTL_MS: u64 = 4 * 60 * 60 * 1_000;
const FORBIDDEN_MSG: &str = "이 작업실의 실시간 기능을 사용할 권한이 없어요.";
const UNAVAILABLE_MSG: &str = "실시간 작업실 입장권을 발급할 수 없어요.";
const UNAUTHORIZED_MSG: &str = "로그인이 필요해요.";

const WORKLOADS: [&str; 3] = ["presence", "comments", "screen-signaling"];
const CAPABILITIES: [(&str, &str); 9] = [
    ("presence.snapshot-v1", "presence"),
    ("presence.members-v1", "presence"),
    ("presence.cursor-v1", "presence"),
    ("presence.resume-v1", "presence"),
    ("comments.invalidation-v1", "comments"),
    ("comments.resume-v1", "comments"),
    ("screen-signaling.session-v1", "screen-signaling"),
    ("screen-signaling.webrtc-v1", "screen-signaling"),
    ("screen-signaling.resume-v1", "screen-signaling"),
];

pub(super) fn matches_path(path: &str) -> bool {
    let mut segs = path.split('/').filter(|s| !s.is_empty());
    segs.next().is_some_and(|s| s.eq_ignore_ascii_case("api"))
        && segs.next().is_some_and(|s| s.eq_ignore_ascii_case("studio-realtime"))
        && segs.next().is_some_and(|s| s.eq_ignore_ascii_case("tickets"))
        && segs.next().is_none()
}

#[derive(Debug, Clone)]
struct DeploymentConfig {
    provider_id: String,
    issuer: String,
    audience: String,
    hmac_secret: String,
    ticket_ttl_seconds: u64,
    session_ttl_seconds: u64,
    allowed_origins: BTreeSet<String>,
}

enum DeploymentResolution {
    Disabled,
    Misconfigured,
    Enabled(DeploymentConfig),
}

#[derive(Debug, Clone)]
struct TicketScope {
    work_id: String,
    room_id: String,
}

#[derive(Debug, Clone)]
struct GuestAccess {
    pg_input: pg_rt::GuestAccessInput,
}

impl GuestAccess {
    fn credential(&self) -> &str {
        match &self.pg_input {
            pg_rt::GuestAccessInput::Invite { token, .. } => token,
            pg_rt::GuestAccessInput::EntryCode { code, .. } => code,
        }
    }

    fn guest_session_id(&self) -> &str {
        self.pg_input.guest_session_id()
    }
}

#[derive(Debug, Clone)]
struct IssueRequest {
    provider_id: String,
    session_id: String,
    scope: TicketScope,
    workloads: Vec<String>,
    capabilities: Vec<String>,
    guest_access: Option<GuestAccess>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PrincipalKind {
    CookieSession,
    JamGuest,
    ProjectGuest,
}

#[derive(Debug, Clone)]
struct TicketPrincipal {
    user_id: String,
    session_version: u64,
    expires_at_ms: u64,
    kind: PrincipalKind,
}

#[derive(Debug, Clone, Copy)]
struct AccessGrant {
    view: bool,
    comment: bool,
    authorization_epoch_ms: u64,
    authorization_expires_at_ms: Option<u64>,
}

pub(super) fn handle<F>(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    verify_space_guest: F,
) -> Result<Option<HttpResponse>, ApiError>
where
    F: Fn(&str, &str, &str) -> Result<bool, ApiError>,
{
    if !matches_path(&req.normalized_lower_path) || req.method != HttpMethod::Post {
        return Ok(None);
    }
    if state.config.is_pg17_domain_enabled("studio-realtime-ticket") {
        let pool = state.pg_rw.as_deref().ok_or_else(unavailable_error)?;
        let deployment = resolve_deployment_with_env(&state.config, |k| std::env::var(k).ok());
        return handle_with_pg17(req, ctx, deployment, pool, unix_timestamp_ms(), random_uuid_v4)
            .map(Some);
    }
    let deployment = resolve_deployment_with_env(&state.config, |k| std::env::var(k).ok());
    handle_with_deployment(
        state, req, ctx, deployment, unix_timestamp_ms(), random_uuid_v4, verify_space_guest,
    )
    .map(Some)
}

fn handle_with_deployment<F, N>(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    deployment: DeploymentResolution,
    now_ms: u64,
    create_nonce: N,
    verify_space_guest: F,
) -> Result<HttpResponse, ApiError>
where
    F: Fn(&str, &str, &str) -> Result<bool, ApiError>,
    N: FnOnce() -> String,
{
    handle_with_authorizer(req, ctx, deployment, now_ms, create_nonce, |principal, request| {
        authorize_request(state, principal, request, now_ms, &verify_space_guest)
    })
}

fn handle_with_pg17<N>(
    req: &HttpRequest,
    ctx: &RequestContext,
    deployment: DeploymentResolution,
    pool: &PgRwPool,
    now_ms: u64,
    create_nonce: N,
) -> Result<HttpResponse, ApiError>
where
    N: FnOnce() -> String,
{
    handle_with_authorizer(req, ctx, deployment, now_ms, create_nonce, |principal, request| {
        authorize_request_pg17(pool, principal, request, now_ms)
    })
}

fn handle_with_authorizer<A, N>(req: &HttpRequest, ctx: &RequestContext, deployment: DeploymentResolution, now_ms: u64, create_nonce: N, authorize: A) -> Result<HttpResponse, ApiError>
where A: FnOnce(&TicketPrincipal, &IssueRequest) -> Result<AccessGrant, ApiError>, N: FnOnce() -> String {
    handle_with_authorizer_inner(req, ctx, deployment, now_ms, create_nonce, authorize)
        .map_err(private_no_store_err)
}

fn handle_with_authorizer_inner<A, N>(req: &HttpRequest, ctx: &RequestContext, deployment: DeploymentResolution, now_ms: u64, create_nonce: N, authorize: A) -> Result<HttpResponse, ApiError>
where A: FnOnce(&TicketPrincipal, &IssueRequest) -> Result<AccessGrant, ApiError>, N: FnOnce() -> String {
    let cfg = match deployment {
        DeploymentResolution::Disabled => {
            return Err(ApiError::not_found("실시간 작업실 입장권 발급 경로를 찾을 수 없어요."));
        }
        DeploymentResolution::Misconfigured => return Err(unavailable_error()),
        DeploymentResolution::Enabled(cfg) => cfg,
    };
    let origin = req
        .single_header("origin")
        .and_then(normalize_origin)
        .filter(|o| cfg.allowed_origins.contains(o))
        .ok_or_else(|| ApiError::forbidden(FORBIDDEN_MSG))?;
    if ctx.auth_source == Some(AuthSource::Header) {
        return Err(ApiError::unauthorized(None, UNAUTHORIZED_MSG));
    }
    let request = parse_issue_request(&req.body)?;
    let principal = resolve_principal(ctx, &request, now_ms)?;
    if request.provider_id != cfg.provider_id || request.scope.work_id != request.scope.room_id {
        return Err(ApiError::forbidden(FORBIDDEN_MSG));
    }
    let grant = authorize(&principal, &request)?;
    if !workloads_permitted(&request.workloads, grant) {
        return Err(ApiError::forbidden(FORBIDDEN_MSG));
    }
    let nonce = create_nonce();
    let signed = sign_ticket_response(&cfg, &principal, &request, &origin, grant, now_ms, &nonce)?;
    let mut res = HttpResponse::json(200, &signed);
    res.set_header("Cache-Control", CACHE_CONTROL_PRIVATE);
    res.set_header("Pragma", "no-cache");
    res.set_header("Referrer-Policy", "no-referrer");
    res.set_header("Vary", "Origin");
    Ok(res)
}

fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_CONTROL_PRIVATE.into()));
    err
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => {
            ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details)
        }
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => unavailable_error(),
    };
    private_no_store_err(mapped)
}

fn unavailable_error() -> ApiError {
    private_no_store_err(ApiError::new(
        503,
        json!({ "statusCode": 503, "error": "Service Unavailable", "message": UNAVAILABLE_MSG }),
    ))
}

fn resolve_deployment_with_env<E: Fn(&str) -> Option<String>>(
    config: &ServerConfig,
    get_env: E,
) -> DeploymentResolution {
    if get_env("STUDIO_REALTIME_TICKET_ENABLED").as_deref() != Some("true") {
        return DeploymentResolution::Disabled;
    }
    let (Some(provider_id), Some(issuer), Some(audience), Some(hmac_secret)) = (
        get_env("STUDIO_REALTIME_CLOUDFLARE_PROVIDER_ID").filter(|v| is_identifier(v)),
        get_env("STUDIO_REALTIME_CLOUDFLARE_TICKET_ISSUER").filter(|v| is_realtime_id(v)),
        get_env("STUDIO_REALTIME_CLOUDFLARE_TICKET_AUDIENCE").filter(|v| is_realtime_id(v)),
        get_env("STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET").filter(|v| is_valid_secret(v)),
    ) else {
        return DeploymentResolution::Misconfigured;
    };
    let parse_ttl = |key: &str, max_v: u64| match get_env(key) {
        None => Some(max_v),
        Some(raw) => parse_canonical_positive_u64(&raw, max_v),
    };
    let (Some(ticket_ttl_seconds), Some(session_ttl_seconds)) = (
        parse_ttl("STUDIO_REALTIME_CLOUDFLARE_TICKET_TTL_SECONDS", MAX_TICKET_TTL_SECONDS),
        parse_ttl("STUDIO_REALTIME_CLOUDFLARE_SESSION_TTL_SECONDS", MAX_SESSION_TTL_SECONDS),
    ) else {
        return DeploymentResolution::Misconfigured;
    };
    let allowed_origins: BTreeSet<String> = config
        .cors_allowed_origins
        .iter()
        .filter(|o| is_canonical_https_origin(o))
        .cloned()
        .collect();
    if session_ttl_seconds < ticket_ttl_seconds || allowed_origins.is_empty() {
        return DeploymentResolution::Misconfigured;
    }
    DeploymentResolution::Enabled(DeploymentConfig {
        provider_id, issuer, audience, hmac_secret, ticket_ttl_seconds, session_ttl_seconds, allowed_origins,
    })
}

fn parse_issue_request(body: &[u8]) -> Result<IssueRequest, ApiError> {
    let bad = || ApiError::bad_request("실시간 입장권 요청 형식이 올바르지 않아요.");
    let parsed: Value = serde_json::from_slice(body).map_err(|_| bad())?;
    let obj = parsed.as_object().ok_or_else(bad)?;
    const KEYS: [&str; 7] = [
        "version", "providerId", "sessionId", "scope", "workloads", "capabilities", "guestAccess",
    ];
    if !obj.keys().all(|k| KEYS.contains(&k.as_str()))
        || obj.get("version").and_then(Value::as_u64) != Some(PROTOCOL_VERSION)
    {
        return Err(bad());
    }
    let provider_id = require_identifier(obj.get("providerId")).ok_or_else(bad)?;
    let session_id = require_identifier(obj.get("sessionId")).ok_or_else(bad)?;
    let scope_obj = obj.get("scope").and_then(Value::as_object).ok_or_else(bad)?;
    if scope_obj.len() != 2 { return Err(bad()); }
    let work_id = require_identifier(scope_obj.get("workId")).ok_or_else(bad)?;
    let room_id = require_identifier(scope_obj.get("roomId")).ok_or_else(bad)?;
    let workloads = parse_unique_list(obj.get("workloads"), 1, 3, |w| WORKLOADS.contains(&w)).ok_or_else(bad)?;
    let capabilities = parse_unique_list(obj.get("capabilities"), 1, 32, |c| capability_workload(c).is_some()).ok_or_else(bad)?;
    let wl_set: BTreeSet<&str> = workloads.iter().map(String::as_str).collect();
    if capabilities.iter().any(|c| capability_workload(c).is_none_or(|wl| !wl_set.contains(wl))) {
        return Err(bad());
    }
    let guest_access = match obj.get("guestAccess") {
        None => None,
        Some(v) => Some(parse_guest_access(v).ok_or_else(bad)?),
    };
    Ok(IssueRequest {
        provider_id, session_id, scope: TicketScope { work_id, room_id }, workloads, capabilities, guest_access,
    })
}

fn parse_guest_access(val: &Value) -> Option<GuestAccess> {
    let obj = val.as_object()?;
    if obj.len() != 3 { return None; }
    let gsid = obj.get("guestSessionId")?.as_str()?;
    if gsid.len() != 16 || !gsid.bytes().all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b)) {
        return None;
    }
    let pg_input = match obj.get("kind")?.as_str()? {
        "invite" => {
            let tok = obj.get("token")?.as_str()?;
            if tok.len() != 43 || !tok.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b)) {
                return None;
            }
            pg_rt::GuestAccessInput::Invite {
                token: tok.to_string(),
                guest_session_id: gsid.into(),
            }
        }
        "entry-code" => {
            let code = obj.get("code")?.as_str()?.trim().to_ascii_uppercase();
            if code.len() != 6 || !code.bytes().all(|b| b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789".contains(&b)) {
                return None;
            }
            pg_rt::GuestAccessInput::EntryCode {
                code,
                guest_session_id: gsid.into(),
            }
        }
        _ => return None,
    };
    Some(GuestAccess { pg_input })
}

fn resolve_principal(ctx: &RequestContext, req: &IssueRequest, now_ms: u64) -> Result<TicketPrincipal, ApiError> {
    if ctx.auth_source == Some(AuthSource::Cookie) {
        if let Some(s) = ctx.auth_user.as_ref() {
            return Ok(TicketPrincipal {
                user_id: s.user_id.clone(),
                session_version: s.session_version.max(1),
                expires_at_ms: s.expires_at_ms,
                kind: PrincipalKind::CookieSession,
            });
        }
    }
    if ctx.auth_source == Some(AuthSource::Header) {
        return Err(ApiError::unauthorized(None, UNAUTHORIZED_MSG));
    }
    if is_jam_scope(&req.scope) {
        return Ok(TicketPrincipal {
            user_id: format!("guest:{}", req.session_id),
            session_version: 1,
            expires_at_ms: now_ms.saturating_add(GUEST_CREDENTIAL_TTL_MS),
            kind: PrincipalKind::JamGuest,
        });
    }
    if let Some(guest) = req.guest_access.as_ref() {
        return Ok(TicketPrincipal {
            user_id: format!("guest:{}", guest.guest_session_id()),
            session_version: 1,
            expires_at_ms: now_ms.saturating_add(GUEST_CREDENTIAL_TTL_MS),
            kind: PrincipalKind::ProjectGuest,
        });
    }
    Err(ApiError::unauthorized(None, UNAUTHORIZED_MSG))
}

fn authorize_request<F: Fn(&str, &str, &str) -> Result<bool, ApiError>>(
    state: &CoreState,
    principal: &TicketPrincipal,
    req: &IssueRequest,
    now_ms: u64,
    verify_space_guest: &F,
) -> Result<AccessGrant, ApiError> {
    if is_jam_scope(&req.scope) {
        return Ok(AccessGrant { view: true, comment: true, authorization_epoch_ms: now_ms.max(1), authorization_expires_at_ms: None });
    }
    if principal.kind == PrincipalKind::ProjectGuest {
        let guest = req.guest_access.as_ref().ok_or_else(|| ApiError::forbidden(FORBIDDEN_MSG))?;
        if principal.user_id != format!("guest:{}", guest.guest_session_id())
            || !req.workloads.iter().all(|w| w == "presence")
            || !verify_space_guest(&req.scope.work_id, guest.credential(), "presence").unwrap_or(false)
        {
            return Err(ApiError::forbidden(FORBIDDEN_MSG));
        }
        return Ok(AccessGrant { view: true, comment: false, authorization_epoch_ms: now_ms.max(1), authorization_expires_at_ms: None });
    }
    authorize_creator_work(state, &principal.user_id, &req.scope.work_id, now_ms)
}

fn authorize_request_pg17(
    pool: &PgRwPool,
    principal: &TicketPrincipal,
    req: &IssueRequest,
    now_ms: u64,
) -> Result<AccessGrant, ApiError> {
    if is_jam_scope(&req.scope) {
        return Ok(AccessGrant {
            view: true,
            comment: true,
            authorization_epoch_ms: now_ms.max(1),
            authorization_expires_at_ms: None,
        });
    }
    let guest = if principal.kind == PrincipalKind::ProjectGuest {
        Some(
            req.guest_access
                .as_ref()
                .map(|g| &g.pg_input)
                .ok_or_else(|| ApiError::forbidden(FORBIDDEN_MSG))?,
        )
    } else {
        None
    };
    let grant = pg_rt::authorize_ticket_access(
        pool,
        &principal.user_id,
        &req.scope.work_id,
        &req.scope.room_id,
        &req.workloads,
        guest,
        |work_id, guest_input| pg_rt::verify_guest_via_space_access(pool, work_id, guest_input),
    )
    .map_err(map_pg_rw_error)?
    .ok_or_else(|| ApiError::forbidden(FORBIDDEN_MSG))?;
    Ok(AccessGrant {
        view: grant.capabilities.view,
        comment: grant.capabilities.comment,
        authorization_epoch_ms: grant.authorization_epoch_ms,
        authorization_expires_at_ms: grant.authorization_expires_at_ms,
    })
}

fn authorize_creator_work(state: &CoreState, actor: &str, work_id: &str, now_ms: u64) -> Result<AccessGrant, ApiError> {
    let guard = state.creator_studio.inner.read().map_err(|_| unavailable_error())?;
    let mut lease_expiry: Option<u64> = None;
    let mut draft_owner = false;
    for room in guard.draft_rooms.values().filter(|r| r.work_id == work_id && r.promoted_revision.is_none()) {
        match parse_iso8601_ms(&room.expires_at).filter(|&ms| ms > 0).map(|ms| ms as u64) {
            Some(e) if e > now_ms => {
                lease_expiry = Some(lease_expiry.map_or(e, |p| p.min(e)));
                draft_owner |= room.owner_id == actor;
            }
            _ => return Err(ApiError::forbidden(FORBIDDEN_MSG)),
        }
    }
    let member_role = || {
        guard.team_members.get(work_id)?.iter().find_map(|m| {
            (m.user_id == actor && matches!(m.status.as_str(), "accepted" | "active")).then_some(m.role.as_str())
        })
    };
    let role = if let Some(w) = guard.works.get(work_id) {
        if w.author_id == actor { Some("owner") } else { member_role() }
    } else if draft_owner {
        Some("owner")
    } else if lease_expiry.is_some() {
        member_role()
    } else {
        None
    };
    let (view, comment) = match role {
        Some("owner" | "admin" | "editor" | "commenter") => (true, true),
        Some("viewer") => (true, false),
        _ => return Err(ApiError::forbidden(FORBIDDEN_MSG)),
    };
    Ok(AccessGrant { view, comment, authorization_epoch_ms: now_ms.max(1), authorization_expires_at_ms: lease_expiry })
}

fn workloads_permitted(workloads: &[String], grant: AccessGrant) -> bool {
    workloads.iter().all(|w| match w.as_str() {
        "comments" => grant.view && grant.comment,
        "presence" | "screen-signaling" => grant.view,
        _ => false,
    })
}

fn sign_ticket_response(
    cfg: &DeploymentConfig,
    principal: &TicketPrincipal,
    req: &IssueRequest,
    origin: &str,
    grant: AccessGrant,
    now_ms: u64,
    nonce: &str,
) -> Result<Value, ApiError> {
    if !is_realtime_id(&principal.user_id) || !is_realtime_id(&req.scope.work_id)
        || !is_realtime_id(&req.scope.room_id) || !is_realtime_id(&req.session_id)
        || !is_canonical_https_origin(origin) || !is_valid_nonce(nonce)
        || grant.authorization_epoch_ms == 0 || grant.authorization_epoch_ms > now_ms.saturating_add(5_000)
    {
        return Err(unavailable_error());
    }
    let cap = grant.authorization_expires_at_ms.unwrap_or(u64::MAX).min(principal.expires_at_ms);
    let expires_at_ms = now_ms.saturating_add(cfg.ticket_ttl_seconds * 1_000).min(cap);
    let session_expires_at_ms = now_ms.saturating_add(cfg.session_ttl_seconds * 1_000).min(cap);
    if expires_at_ms <= now_ms || expires_at_ms - now_ms > MAX_TICKET_TTL_SECONDS * 1_000
        || session_expires_at_ms < expires_at_ms || session_expires_at_ms - now_ms > MAX_SESSION_TTL_SECONDS * 1_000
    {
        return Err(unavailable_error());
    }
    let mut claims: BTreeMap<&'static str, Value> = BTreeMap::new();
    claims.insert("audience", json!(cfg.audience));
    claims.insert("authorizationEpochMs", json!(grant.authorization_epoch_ms.min(now_ms)));
    claims.insert("clientId", json!(req.session_id));
    claims.insert("expiresAtMs", json!(expires_at_ms));
    claims.insert("issuedAtMs", json!(now_ms));
    claims.insert("issuer", json!(cfg.issuer));
    claims.insert("nonce", json!(nonce));
    claims.insert("origin", json!(origin));
    claims.insert("roomId", json!(req.scope.room_id));
    claims.insert("scopes", json!(req.workloads));
    claims.insert("sessionExpiresAtMs", json!(session_expires_at_ms));
    claims.insert("sessionVersion", json!(principal.session_version));
    claims.insert("subject", json!(principal.user_id));
    claims.insert("version", json!(TICKET_CLAIM_VERSION));
    claims.insert("workId", json!(req.scope.work_id));
    let canonical = serde_json::to_string(&claims).map_err(|_| unavailable_error())?;
    let payload_seg = base64url_encode(canonical.as_bytes());
    let mac = hmac_sha256(cfg.hmac_secret.as_bytes(), format!("{TICKET_HMAC_CONTEXT}{payload_seg}").as_bytes());
    Ok(json!({
        "version": PROTOCOL_VERSION,
        "providerId": req.provider_id,
        "scope": { "workId": req.scope.work_id, "roomId": req.scope.room_id },
        "workloads": req.workloads,
        "capabilities": req.capabilities,
        "issuedAt": format_iso8601_utc(now_ms),
        "expiresAt": format_iso8601_utc(expires_at_ms),
        "ticket": format!("{payload_seg}.{}", base64url_encode(&mac)),
    }))
}

fn capability_workload(cap: &str) -> Option<&'static str> {
    CAPABILITIES.iter().find(|(n, _)| *n == cap).map(|(_, wl)| *wl)
}

fn parse_unique_list(val: Option<&Value>, min_len: usize, max_len: usize, pred: impl Fn(&str) -> bool) -> Option<Vec<String>> {
    let arr = val?.as_array()?;
    if !(min_len..=max_len).contains(&arr.len()) { return None; }
    let (mut seen, mut out) = (BTreeSet::new(), Vec::with_capacity(arr.len()));
    for item in arr {
        let s = item.as_str()?;
        if !pred(s) || !seen.insert(s) { return None; }
        out.push(s.to_string());
    }
    Some(out)
}

fn require_identifier(val: Option<&Value>) -> Option<String> {
    val?.as_str().filter(|s| is_identifier(s)).map(str::to_string)
}

fn is_identifier(v: &str) -> bool {
    (1..=160).contains(&v.chars().count()) && v == v.trim()
        && v.chars().all(|c| u32::from(c) > 0x1f && !(0x7f..=0x9f).contains(&u32::from(c)))
}

fn is_realtime_id(v: &str) -> bool {
    let b = v.as_bytes();
    (1..=160).contains(&b.len()) && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|c| c.is_ascii_alphanumeric() || b"._:-".contains(c))
}

fn is_valid_secret(v: &str) -> bool {
    (32..=4_096).contains(&v.len()) && v == v.trim()
        && v.chars().all(|c| u32::from(c) > 0x20 && !(0x7f..=0x9f).contains(&u32::from(c)))
}

fn is_valid_nonce(v: &str) -> bool {
    (16..=96).contains(&v.len()) && v.bytes().all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
}

fn parse_canonical_positive_u64(raw: &str, max_val: u64) -> Option<u64> {
    let b = raw.as_bytes();
    if b.is_empty() || b[0] == b'0' || !b.iter().all(u8::is_ascii_digit) { return None; }
    raw.parse::<u64>().ok().filter(|n| (1..=max_val).contains(n))
}

fn is_jam_scope(scope: &TicketScope) -> bool {
    if scope.work_id != scope.room_id { return false; }
    let Some((p, s)) = scope.work_id.strip_prefix("work-instant-").and_then(|r| r.split_once('-')) else { return false; };
    let ok = |t: &str| t.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    (1..=16).contains(&p.len()) && s.len() == 4 && ok(p) && ok(s)
}

fn normalize_origin(raw: &str) -> Option<String> {
    if raw.is_empty() || raw.len() > 256 || raw != raw.trim() { return None; }
    let p = url::Url::parse(raw).ok()?;
    if !matches!(p.scheme(), "https" | "http") || !p.username().is_empty() || p.password().is_some()
        || p.path() != "/" || p.query().is_some() || p.fragment().is_some()
    {
        return None;
    }
    let origin = p.origin().ascii_serialization();
    (origin == raw).then_some(origin)
}

fn is_canonical_https_origin(raw: &str) -> bool {
    raw.starts_with("https://") && normalize_origin(raw).as_deref() == Some(raw)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::crypto::base64url_decode;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::routes::creator_studio_store::{TeamMemberRecord, WorkRecord};
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::sync::Arc;

    const ROUTE_PATH: &str = "/api/studio-realtime/tickets";
    const SECRET: &str = "test-only-cloudflare-ticket-secret-with-more-than-32-bytes";
    const NONCE: &str = "7cf7f16e-944a-4b19-9a7c-745737294c21";

    fn test_state() -> CoreState {
        CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), Arc::new(InMemoryStorage::new()), "in-memory")
    }

    fn enabled_cfg(cfg: &ServerConfig) -> DeploymentResolution {
        resolve_deployment_with_env(cfg, |k| match k {
            "STUDIO_REALTIME_TICKET_ENABLED" => Some("true".into()),
            "STUDIO_REALTIME_CLOUDFLARE_PROVIDER_ID" => Some("cloudflare-realtime-v1".into()),
            "STUDIO_REALTIME_CLOUDFLARE_TICKET_ISSUER" => Some("toonspectrum-api".into()),
            "STUDIO_REALTIME_CLOUDFLARE_TICKET_AUDIENCE" => Some("toonspectrum-realtime".into()),
            "STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET" => Some(SECRET.into()),
            _ => None,
        })
    }

    fn post_req(origin: Option<&str>, body: Value) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(ROUTE_PATH);
        let mut headers = vec![("content-type".into(), "application/json".into())];
        if let Some(o) = origin { headers.push(("origin".into(), o.into())); }
        HttpRequest {
            method: HttpMethod::Post, raw_target: ROUTE_PATH.into(), path, normalized_lower_path,
            raw_query, query, headers, body: Bytes::from(serde_json::to_vec(&body).unwrap()),
        }
    }

    #[test]
    fn canonical_15_key_signing_and_cookie_acl_parity() {
        let state = test_state();
        {
            let mut g = state.creator_studio.inner.write().unwrap();
            g.works.insert("work-1".into(), WorkRecord {
                id: "work-1".into(), author_id: "owner-1".into(), series_id: None,
                title: "Test".into(), synopsis: String::new(), format: "webtoon".into(),
                status: "draft".into(), visibility: "private".into(), tags: vec![],
                content: json!({}), likes: Default::default(), bookmarks: Default::default(),
                current_revision: 1, scheduled_publish_at: None,
                created_at: "2026-07-31T00:00:00.000Z".into(), updated_at: "2026-07-31T00:00:00.000Z".into(),
            });
            g.team_members.insert("work-1".into(), vec![TeamMemberRecord {
                work_id: "work-1".into(), user_id: "collab-1".into(), role: "editor".into(),
                status: "accepted".into(), invited_by: "owner-1".into(),
                invited_at: "2026-07-31T00:00:00.000Z".into(), responded_at: None,
            }]);
        }
        let now_ms = 1_785_459_600_000_u64;
        let req = post_req(Some("https://www.toonstudio.cloud"), json!({
            "version": 1, "providerId": "cloudflare-realtime-v1", "sessionId": "session-1",
            "scope": { "workId": "work-1", "roomId": "work-1" },
            "workloads": ["presence", "comments"],
            "capabilities": ["presence.snapshot-v1", "comments.invalidation-v1"]
        }));
        let ctx = RequestContext {
            request_id: "req-1".into(),
            auth_user: Some(VerifiedSession { user_id: "collab-1".into(), session_version: 4, expires_at_ms: now_ms + 3_600_000 }),
            auth_source: Some(AuthSource::Cookie),
        };
        let res = handle_with_deployment(&state, &req, &ctx, enabled_cfg(&state.config), now_ms, || NONCE.into(), |_, _, _| Ok(false)).unwrap();
        assert_eq!(res.status, 200);
        let ResponseBody::Bytes(ref b) = res.body else { panic!("bytes"); };
        let body: Value = serde_json::from_slice(b).unwrap();
        let (payload_b64, sig_b64) = body["ticket"].as_str().unwrap().split_once('.').unwrap();
        let expected_sig = base64url_encode(&hmac_sha256(SECRET.as_bytes(), format!("{TICKET_HMAC_CONTEXT}{payload_b64}").as_bytes()));
        assert_eq!(sig_b64, expected_sig);
        let claims: Value = serde_json::from_slice(&base64url_decode(payload_b64).unwrap()).unwrap();
        let keys: Vec<&str> = claims.as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(keys, vec![
            "audience", "authorizationEpochMs", "clientId", "expiresAtMs", "issuedAtMs", "issuer",
            "nonce", "origin", "roomId", "scopes", "sessionExpiresAtMs", "sessionVersion",
            "subject", "version", "workId",
        ]);
    }

    #[test]
    fn rejects_header_auth_disabled_flag_and_supports_jam_and_space_guests() {
        let state = test_state();
        let now_ms = 1_785_459_600_000_u64;
        let anon = RequestContext { request_id: "r".into(), auth_user: None, auth_source: None };
        let jam_req = post_req(Some("https://www.toonstudio.cloud"), json!({
            "version": 1, "providerId": "cloudflare-realtime-v1", "sessionId": "session-jam-1",
            "scope": { "workId": "work-instant-m5kabcde-i54w", "roomId": "work-instant-m5kabcde-i54w" },
            "workloads": ["presence"], "capabilities": ["presence.snapshot-v1"]
        }));
        assert_eq!(handle_with_deployment(&state, &jam_req, &anon, DeploymentResolution::Disabled, now_ms, || NONCE.into(), |_, _, _| Ok(false)).err().expect("err").status, 404);
        let hdr = RequestContext {
            request_id: "r".into(),
            auth_user: Some(VerifiedSession { user_id: "u1".into(), session_version: 1, expires_at_ms: now_ms + 60_000 }),
            auth_source: Some(AuthSource::Header),
        };
        assert_eq!(handle_with_deployment(&state, &jam_req, &hdr, enabled_cfg(&state.config), now_ms, || NONCE.into(), |_, _, _| Ok(false)).err().expect("err").status, 401);
        let guest_req = post_req(Some("https://www.toonstudio.cloud"), json!({
            "version": 1, "providerId": "cloudflare-realtime-v1", "sessionId": "client-1",
            "scope": { "workId": "proj-1", "roomId": "proj-1" },
            "workloads": ["presence"], "capabilities": ["presence.snapshot-v1"],
            "guestAccess": { "kind": "entry-code", "code": "ab34ef", "guestSessionId": "Ab3dEf6hJkLmNpQr" }
        }));
        let res = handle_with_deployment(&state, &guest_req, &anon, enabled_cfg(&state.config), now_ms, || NONCE.into(), |s, c, p| Ok(s == "proj-1" && c == "AB34EF" && p == "presence")).unwrap();
        assert_eq!(res.status, 200);
    }

    #[test]
    fn matches_collapsed_case_insensitive_paths_checks_origin_and_auth_before_parse_and_sets_private_no_store() {
        assert!(matches_path("//API//Studio-Realtime//TICKETS//"));
        assert!(matches_path("/api/studio-realtime/tickets/"));
        assert!(!matches_path("/api/studio-realtime/tickets/extra"));
        let has_priv = |e: &ApiError| e.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == CACHE_CONTROL_PRIVATE);
        let state = test_state();
        let now_ms = 1_785_459_600_000_u64;
        let anon = RequestContext { request_id: "r".into(), auth_user: None, auth_source: None };
        let hdr = RequestContext { request_id: "r".into(), auth_user: None, auth_source: Some(AuthSource::Header) };
        let bad_req = |origin: Option<&str>| {
            let mut r = post_req(origin, json!({}));
            r.body = Bytes::from_static(b"{not-json");
            r
        };
        let no_origin = handle_with_deployment(&state, &bad_req(None), &anon, enabled_cfg(&state.config), now_ms, || NONCE.into(), |_, _, _| Ok(false)).err().unwrap();
        assert!(no_origin.status == 403 && has_priv(&no_origin));
        let bad_origin = handle_with_deployment(&state, &bad_req(Some("https://evil.example")), &anon, enabled_cfg(&state.config), now_ms, || NONCE.into(), |_, _, _| Ok(false)).err().unwrap();
        assert!(bad_origin.status == 403 && has_priv(&bad_origin));
        let hdr_err = handle_with_deployment(&state, &bad_req(Some("https://www.toonstudio.cloud")), &hdr, enabled_cfg(&state.config), now_ms, || NONCE.into(), |_, _, _| Ok(false)).err().unwrap();
        assert!(hdr_err.status == 401 && has_priv(&hdr_err));
        let mismatch = post_req(Some("https://www.toonstudio.cloud"), json!({
            "version": 1, "providerId": "other", "sessionId": "s-1",
            "scope": { "workId": "work-instant-m5kabcde-i54w", "roomId": "work-instant-m5kabcde-i54w" },
            "workloads": ["presence"], "capabilities": ["presence.snapshot-v1"]
        }));
        let mm_err = handle_with_deployment(&state, &mismatch, &anon, enabled_cfg(&state.config), now_ms, || NONCE.into(), |_, _, _| Ok(false)).err().unwrap();
        assert!(mm_err.status == 403 && has_priv(&mm_err));
        let room_mismatch = post_req(Some("https://www.toonstudio.cloud"), json!({
            "version": 1, "providerId": "cloudflare-realtime-v1", "sessionId": "s-1",
            "scope": { "workId": "work-instant-m5kabcde-i54w", "roomId": "work-instant-m5kabcde-zzzz" },
            "workloads": ["presence"], "capabilities": ["presence.snapshot-v1"]
        }));
        let rm_err = handle_with_deployment(&state, &room_mismatch, &RequestContext { request_id: "r".into(), auth_user: Some(VerifiedSession { user_id: "u1".into(), session_version: 1, expires_at_ms: now_ms + 60_000 }), auth_source: Some(AuthSource::Cookie) }, enabled_cfg(&state.config), now_ms, || NONCE.into(), |_, _, _| Ok(false)).err().unwrap();
        assert!(rm_err.status == 403 && has_priv(&rm_err));
        let dis_err = handle_with_deployment(&state, &bad_req(None), &anon, DeploymentResolution::Disabled, now_ms, || NONCE.into(), |_, _, _| Ok(false)).err().unwrap();
        assert!(dis_err.status == 404 && has_priv(&dis_err));
        let mis_err = handle_with_deployment(&state, &bad_req(None), &anon, DeploymentResolution::Misconfigured, now_ms, || NONCE.into(), |_, _, _| Ok(false)).err().unwrap();
        assert!(mis_err.status == 503 && has_priv(&mis_err));
        assert!(has_priv(&map_pg_rw_error(PgRwError::BadRequest("bad".into()))));
        assert!(has_priv(&unavailable_error()));
    }
}
