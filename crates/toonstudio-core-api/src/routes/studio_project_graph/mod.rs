#![forbid(unsafe_code)]
//! 스튜디오 프로젝트 그래프 6개 서브도메인(28개 라우트) 순수 Rust 원장 및 PG17 핸들러.

mod acoustic_rooms;
mod compatibility_and_policy;
mod pg17;
mod pg17_compat_policy;
mod pg17_core_graph;
mod pg17_space_poll_world;
#[cfg(test)]
mod pg17_acoustic_tests;
#[cfg(test)]
mod pg17_tests;
mod pg17_version_shares;
mod pg17_world_acoustic;
mod pg17_world_conversation;
mod version_shares;
mod world_and_poll;

use std::collections::BTreeMap;
use std::net::IpAddr;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::domain_store::Ledger;
use super::CoreState;
use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{database_unavailable_503, ApiError, AuthSource, RequestContext};
use crate::storage_graph::canonicalize_json;
use crate::storage_types::StorageError;

pub(super) const CACHE_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
pub(super) const CACHE_POLL_NO_STORE: &str = "private, no-store";

#[derive(Default, Serialize, Deserialize)]
pub struct StudioProjectGraphLedger {
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    project_owners: BTreeMap<String, String>,
    #[serde(default)]
    artifact_owners: BTreeMap<String, String>,
    #[serde(default)]
    work_owners: BTreeMap<String, String>,
    #[serde(default)]
    compatibility_reports: BTreeMap<String, compatibility_and_policy::CompatibilityReportRecord>,
    #[serde(default)]
    review_policies: BTreeMap<String, compatibility_and_policy::ReviewPolicyState>,
    #[serde(default)]
    review_policy_receipts: BTreeMap<String, compatibility_and_policy::ReviewPolicyReceipt>,
    #[serde(default)]
    manuscript_snapshots: BTreeMap<String, version_shares::ManuscriptSnapshotRecord>,
    #[serde(default)]
    version_shares: BTreeMap<String, version_shares::VersionShareRecord>,
    #[serde(default)]
    version_share_password_failures: BTreeMap<String, version_shares::PasswordFailureWindow>,
    #[serde(default)]
    space_polls: BTreeMap<String, world_and_poll::SpacePollRecord>,
    #[serde(default)]
    world_publications: BTreeMap<String, world_and_poll::WorldPublicationRecord>,
    #[serde(default)]
    world_publish_receipts: BTreeMap<String, world_and_poll::WorldPublishReceipt>,
    #[serde(default)]
    acoustic_clock: u64,
    #[serde(default)]
    acoustic_doors: BTreeMap<String, acoustic_rooms::AcousticDoorRecord>,
    #[serde(default)]
    acoustic_sessions: BTreeMap<String, acoustic_rooms::AcousticSessionRecord>,
    #[serde(default)]
    acoustic_conversations: BTreeMap<String, acoustic_rooms::AcousticConversationRecord>,
    #[serde(default)]
    acoustic_receipts: BTreeMap<String, acoustic_rooms::AcousticReceiptRecord>,
}

impl Ledger for StudioProjectGraphLedger {
    const NAME: &'static str = "studio_project_graph";
    fn valid(&self) -> bool {
        compatibility_and_policy::validate_ledger(self)
            && version_shares::validate_ledger(self)
            && world_and_poll::validate_ledger(self)
            && acoustic_rooms::validate_ledger(self)
    }
}

pub fn matches_path(path: &str) -> bool {
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    let Some((&a, rest)) = segs.split_first() else { return false };
    let Some((&b, sub)) = rest.split_first() else { return false };
    if !a.eq_ignore_ascii_case("api") || !b.eq_ignore_ascii_case("studio-project-graph") {
        return false;
    }
    match sub {
        [k0, _] => k0.eq_ignore_ascii_case("version-shares"),
        [k0, _, k2] => {
            (k0.eq_ignore_ascii_case("projects") && k2.eq_ignore_ascii_case("compatibility-reports"))
                || (k0.eq_ignore_ascii_case("compatibility-reports")
                    && k2.eq_ignore_ascii_case("approve"))
                || (k0.eq_ignore_ascii_case("reviews") && k2.eq_ignore_ascii_case("policy"))
                || (k0.eq_ignore_ascii_case("artifacts")
                    && (k2.eq_ignore_ascii_case("manuscript-snapshots")
                        || k2.eq_ignore_ascii_case("version-shares")))
                || (k0.eq_ignore_ascii_case("works")
                    && (k2.eq_ignore_ascii_case("space-poll") || k2.eq_ignore_ascii_case("world")))
        }
        [k0, _, k2, k3] => {
            (k0.eq_ignore_ascii_case("reviews")
                && k2.eq_ignore_ascii_case("policy")
                && (k3.eq_ignore_ascii_case("history") || k3.eq_ignore_ascii_case("commands")))
                || (k0.eq_ignore_ascii_case("artifacts")
                    && (k2.eq_ignore_ascii_case("manuscript-snapshots")
                        || k2.eq_ignore_ascii_case("version-shares")))
                || (k0.eq_ignore_ascii_case("works")
                    && k2.eq_ignore_ascii_case("world")
                    && k3.eq_ignore_ascii_case("publish"))
                || (k0.eq_ignore_ascii_case("works")
                    && k2.eq_ignore_ascii_case("acoustic")
                    && k3.eq_ignore_ascii_case("door"))
        }
        [k0, _, k2, k3, k4] => {
            (k0.eq_ignore_ascii_case("artifacts")
                && k2.eq_ignore_ascii_case("version-shares")
                && k4.eq_ignore_ascii_case("revoke"))
                || (k0.eq_ignore_ascii_case("works")
                    && k2.eq_ignore_ascii_case("acoustic")
                    && k3.eq_ignore_ascii_case("sessions")
                    && (k4.eq_ignore_ascii_case("open")
                        || k4.eq_ignore_ascii_case("read-open-intent")
                        || k4.eq_ignore_ascii_case("read")
                        || k4.eq_ignore_ascii_case("renew")
                        || k4.eq_ignore_ascii_case("close")))
                || (k0.eq_ignore_ascii_case("works")
                    && k2.eq_ignore_ascii_case("acoustic")
                    && k3.eq_ignore_ascii_case("conversations")
                    && (k4.eq_ignore_ascii_case("propose")
                        || k4.eq_ignore_ascii_case("read")
                        || k4.eq_ignore_ascii_case("change")
                        || k4.eq_ignore_ascii_case("renew")))
        }
        [k0, _, k2, k3, _, k5] => {
            k0.eq_ignore_ascii_case("works")
                && k2.eq_ignore_ascii_case("acoustic")
                && k3.eq_ignore_ascii_case("zones")
                && k5.eq_ignore_ascii_case("door")
        }
        _ => false,
    }
}

pub fn handle(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.path) {
        return Ok(None);
    }
    if state.config.is_pg17_domain_enabled(pg17::DOMAIN) {
        return pg17::handle(state, req, ctx, peer);
    }
    let orig: Vec<&str> = req.path.split('/').filter(|s| !s.is_empty()).collect();
    let lower_owned: Vec<String> = orig.iter().map(|s| s.to_ascii_lowercase()).collect();
    let lower: Vec<&str> = lower_owned.iter().map(String::as_str).collect();
    let (sub_l, sub_o) = (lower.get(2..).unwrap_or(&[]), orig.get(2..).unwrap_or(&[]));
    if let Some(r) = compatibility_and_policy::dispatch(state, ledger, req, ctx, sub_l, sub_o)? {
        return Ok(Some(r));
    }
    if let Some(r) = version_shares::dispatch(state, ledger, req, ctx, peer, sub_l, sub_o)? {
        return Ok(Some(r));
    }
    if let Some(r) = world_and_poll::dispatch(state, ledger, req, ctx, sub_l, sub_o)? {
        return Ok(Some(r));
    }
    acoustic_rooms::dispatch(state, ledger, req, ctx, sub_l, sub_o)
}

/// PG17 모드에서 `matches_path`에 포함되지 않는 핵심 18개 프로젝트 그래프 라우트를 처리한다.
pub fn handle_pg17_core(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !state.config.is_pg17_domain_enabled(pg17::DOMAIN) {
        return Ok(None);
    }
    pg17::handle_core(state, req, ctx)
}

#[derive(Debug, Clone)]
pub(super) struct ActorInfo {
    pub id: String,
    pub display_name: String,
    pub is_admin: bool,
    pub session_version: u64,
    pub expires_at_ms: u64,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct WorkAccess {
    pub view: bool,
    pub comment: bool,
    pub edit: bool,
    pub manage: bool,
}

impl WorkAccess {
    pub const ALL: Self = Self { view: true, comment: true, edit: true, manage: true };
    pub const NONE: Self = Self { view: false, comment: false, edit: false, manage: false };
}

pub(super) fn resolve_actor(state: &CoreState, ctx: &RequestContext) -> Result<ActorInfo, ApiError> {
    let Some(session) = ctx.auth_user.as_ref() else {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    };
    let uid = session.user_id.trim();
    if uid.is_empty() || uid.chars().count() > 160 {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    let (base_role, base_active, name) = if let Some(u) = state.storage.find_user_by_id(uid) {
        let active =
            u.status == "active" && u.session_version.max(1) == session.session_version.max(1);
        let disp = u
            .name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(80).collect::<String>())
            .unwrap_or_else(|| "팀원".into());
        (u.role, active, disp)
    } else {
        ("user".into(), true, "팀원".into())
    };
    let (ov_role, ov_status) = super::admin_console::overlay_role_and_status(state, uid)?;
    if !base_active || ov_status.as_deref().is_some_and(|s| s != "active") {
        return Err(ApiError::unauthorized(None, "유효한 로그인 세션이 필요해요."));
    }
    let role = ov_role.unwrap_or(base_role);
    Ok(ActorInfo {
        id: uid.into(),
        display_name: name,
        is_admin: matches!(role.as_str(), "admin" | "operator"),
        session_version: session.session_version.max(1),
        expires_at_ms: session.expires_at_ms,
    })
}

pub(super) fn require_cookie_actor(
    state: &CoreState,
    ctx: &RequestContext,
) -> Result<ActorInfo, ApiError> {
    if ctx.auth_source != Some(AuthSource::Cookie) {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    let actor = resolve_actor(state, ctx)?;
    if actor.expires_at_ms <= unix_timestamp_ms() {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    Ok(actor)
}

pub(super) fn resolve_work_access(
    state: &CoreState,
    actor: &ActorInfo,
    work_id: &str,
) -> Result<Option<WorkAccess>, ApiError> {
    let guard = state
        .creator_studio
        .inner
        .read()
        .map_err(|_| database_unavailable_503("creator_studio"))?;
    if let Some(work) = guard.works.get(work_id) {
        if work.author_id == actor.id || actor.is_admin {
            return Ok(Some(WorkAccess::ALL));
        }
        let role = guard.team_members.get(work_id).and_then(|list| {
            list.iter()
                .find(|m| m.user_id == actor.id && matches!(m.status.as_str(), "accepted" | "active"))
                .map(|m| m.role.as_str())
        });
        let access = match role {
            Some("owner" | "admin") => WorkAccess::ALL,
            Some("editor") => WorkAccess { view: true, comment: true, edit: true, manage: false },
            Some("commenter" | "reviewer") => {
                WorkAccess { view: true, comment: true, edit: false, manage: false }
            }
            Some("viewer") => WorkAccess { view: true, comment: false, edit: false, manage: false },
            _ => WorkAccess::NONE,
        };
        return Ok(Some(access));
    }
    drop(guard);
    match state.storage.get_project_by_work(&actor.id, work_id) {
        Ok(_) => Ok(Some(WorkAccess::ALL)),
        Err(StorageError::Forbidden(_)) => {
            Ok(Some(if actor.is_admin { WorkAccess::ALL } else { WorkAccess::NONE }))
        }
        Err(StorageError::NotFound(_)) => Ok(None),
        Err(_) => Err(database_unavailable_503(StudioProjectGraphLedger::NAME)),
    }
}

pub(super) fn with_ledger<R>(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    read: bool,
    op: impl FnOnce(&mut StudioProjectGraphLedger) -> Result<R, ApiError>,
) -> Result<R, ApiError> {
    state.journal.run(state, ledger, read, || {
        let mut data = ledger
            .lock()
            .map_err(|_| database_unavailable_503(StudioProjectGraphLedger::NAME))?;
        op(&mut data)
    })
}

pub(super) fn parse_json_object(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    match serde_json::from_slice::<Value>(&req.body) {
        Ok(Value::Object(map)) => Ok(map),
        Ok(_) => Err(ApiError::bad_request("요청 본문은 JSON 객체여야 해요.")),
        Err(_) => Err(ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요.")),
    }
}

pub(super) fn require_idempotency_key(req: &HttpRequest) -> Result<String, ApiError> {
    let key = req.single_header("idempotency-key").map(str::trim).unwrap_or("");
    if !(8..=240).contains(&key.len()) || !key.bytes().all(|b| (0x21..=0x7E).contains(&b)) {
        return Err(ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "studio_idempotency_key_required",
                "message": "Idempotency-Key must contain 8 to 240 visible ASCII characters.",
            }),
        ));
    }
    Ok(key.into())
}

pub(super) fn err_code(status: u16, code: &str, msg: &str) -> ApiError {
    let error = match status {
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        409 => "Conflict",
        410 => "Gone",
        422 => "Unprocessable Entity",
        429 => "Too Many Requests",
        503 => "Service Unavailable",
        _ => "Error",
    };
    ApiError::new(
        status,
        json!({ "statusCode": status, "error": error, "code": code, "message": msg }),
    )
}

pub(super) fn idem_conflict() -> ApiError {
    ApiError::conflict(
        "studio_idempotency_conflict",
        "같은 Idempotency-Key가 다른 요청에 이미 사용됐어요.",
        None,
    )
}

pub(super) fn cap_map<V>(map: &mut BTreeMap<String, V>, max_len: usize) {
    while map.len() >= max_len {
        let Some(first) = map.keys().next().cloned() else { break };
        map.remove(&first);
    }
}

pub(super) fn is_studio_entity_id(raw: &str) -> bool {
    let b = raw.as_bytes();
    !b.is_empty()
        && b.len() <= 160
        && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'@' | b'/' | b'-'))
}

pub(super) fn require_entity_id<'a>(raw: &'a str, label: &str) -> Result<&'a str, ApiError> {
    let t = raw.trim();
    if !is_studio_entity_id(t) {
        return Err(ApiError::bad_request(&format!("{label} 형식이 올바르지 않아요.")));
    }
    Ok(t)
}

pub(super) fn is_sha256_hex(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub(super) fn is_uuid(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, &c)| {
            if matches!(i, 8 | 13 | 18 | 23) { c == b'-' } else { c.is_ascii_hexdigit() }
        })
}

pub(super) fn req_uuid(obj: &Map<String, Value>, key: &str) -> Result<String, ApiError> {
    let s = obj.get(key).and_then(Value::as_str).unwrap_or("");
    if !is_uuid(s) {
        return Err(ApiError::bad_request(&format!("{key}는 UUID 형식이어야 해요.")));
    }
    Ok(s.into())
}

pub(super) fn canonical_json_string(val: &Value) -> String {
    serde_json::to_string(&canonicalize_json(val)).unwrap_or_default()
}

pub(super) fn canonical_sha256(val: &Value) -> String {
    sha256_hex(canonical_json_string(val).as_bytes())
}

pub(super) fn no_store_json(status: u16, value: &impl serde::Serialize) -> HttpResponse {
    let mut res = HttpResponse::serializable_json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

pub(super) fn now_iso() -> String { format_iso8601_utc(unix_timestamp_ms()) }
pub(super) fn new_id(prefix: &str) -> String { format!("{prefix}-{}", random_uuid_v4()) }
pub(super) fn is_read_method(m: &HttpMethod) -> bool { matches!(m, HttpMethod::Get | HttpMethod::Head) }

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use bytes::Bytes;

    fn test_state() -> CoreState {
        CoreState::new(ServerConfig::from_env_map(|_| None).unwrap())
    }
    fn ctx_with(uid: Option<&str>, src: Option<AuthSource>) -> RequestContext {
        RequestContext {
            request_id: "req-test".into(),
            auth_user: uid.map(|u| VerifiedSession {
                user_id: u.into(),
                session_version: 1,
                expires_at_ms: unix_timestamp_ms() + 3_600_000,
            }),
            auth_source: src,
        }
    }
    fn make_req(method: HttpMethod, target: &str, headers: &[(&str, &str)], body: Value) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        let bytes = if body.is_null() { Bytes::new() } else { Bytes::from(serde_json::to_vec(&body).unwrap()) };
        HttpRequest {
            method, raw_target: target.into(), path, normalized_lower_path, raw_query, query,
            headers: headers.iter().map(|(k, v)| (k.to_ascii_lowercase(), (*v).into())).collect(),
            body: bytes,
        }
    }
    fn json_body(res: &HttpResponse) -> Value {
        match &res.body {
            ResponseBody::Bytes(b) => serde_json::from_slice(b).unwrap_or(Value::Null),
            _ => Value::Null,
        }
    }
    fn hdr<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
        res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
    }
    fn ok_of(r: Result<Option<HttpResponse>, ApiError>) -> HttpResponse {
        match r {
            Ok(Some(res)) => res,
            Ok(None) => panic!("expected Some(HttpResponse), got None"),
            Err(e) => panic!("expected Ok, got Err({}: {})", e.status, e.body),
        }
    }
    fn err_of(r: Result<Option<HttpResponse>, ApiError>) -> ApiError {
        match r {
            Err(e) => e,
            Ok(Some(res)) => panic!("expected Err, got Ok({})", res.status),
            Ok(None) => panic!("expected Err, got Ok(None)"),
        }
    }
    fn sample_manifest() -> Value {
        json!({
            "id": "studio-main", "version": 1, "width": 1000, "height": 800,
            "backgroundAssetKey": "bg-main", "backgroundUrl": "/assets/bg.png",
            "rooms": [{ "id": "room-1", "x": 0, "y": 0, "width": 1000, "height": 800, "labelKo": "작업실", "labelEn": "Studio" }],
            "props": [], "colliders": [], "interactions": [], "portals": [],
            "spawns": [{ "id": "sp-1", "point": { "x": 100, "y": 100 } }], "npcs": [],
            "acousticZones": [{ "id": "zone-1", "roomId": "room-1", "policy": "private", "doorId": "door-1", "x": 100, "y": 100, "width": 200, "height": 200 }]
        })
    }

    #[test]
    fn matches_path_is_strictly_scoped_to_implemented_subdomains() {
        for p in [
            "/api/studio-project-graph/projects/p1/compatibility-reports",
            "/api/studio-project-graph/compatibility-reports/r1/approve",
            "/api/studio-project-graph/reviews/rv1/policy",
            "/api/studio-project-graph/reviews/rv1/policy/history",
            "/api/studio-project-graph/reviews/rv1/policy/commands",
            "/api/studio-project-graph/artifacts/a1/manuscript-snapshots",
            "/api/studio-project-graph/artifacts/a1/manuscript-snapshots/s1",
            "/api/studio-project-graph/artifacts/a1/version-shares",
            "/api/studio-project-graph/artifacts/a1/version-shares/sh1",
            "/api/studio-project-graph/artifacts/a1/version-shares/sh1/revoke",
            "/api/studio-project-graph/version-shares/tok_1234567890abcdef",
            "/api/studio-project-graph/works/w1/space-poll",
            "/api/studio-project-graph/works/w1/world",
            "/api/studio-project-graph/works/w1/world/publish",
            "/api/studio-project-graph/works/w1/acoustic/zones/z1/door",
            "/api/studio-project-graph/works/w1/acoustic/door",
            "/api/studio-project-graph/works/w1/acoustic/sessions/open",
            "/api/studio-project-graph/works/w1/acoustic/sessions/read-open-intent",
            "/api/studio-project-graph/works/w1/acoustic/sessions/read",
            "/api/studio-project-graph/works/w1/acoustic/sessions/renew",
            "/api/studio-project-graph/works/w1/acoustic/sessions/close",
            "/api/studio-project-graph/works/w1/acoustic/conversations/propose",
            "/api/studio-project-graph/works/w1/acoustic/conversations/read",
            "/api/studio-project-graph/works/w1/acoustic/conversations/change",
            "/api/studio-project-graph/works/w1/acoustic/conversations/renew",
        ] { assert!(matches_path(p), "expected match for {p}"); }
        for unmigrated in [
            "/api/studio-project-graph/acoustic",
            "/api/studio-project-graph/projects/p1",
            "/api/studio-project-graph/artifacts/a1/revisions",
            "/api/studio-project-graph/reviews/rv1",
            "/api/studio-project-graph/pinned-shares/tok",
        ] { assert!(!matches_path(unmigrated), "must not match {unmigrated}"); }
    }

    #[test]
    fn compatibility_reports_and_review_policy_flows() {
        let state = test_state();
        let ledger = Mutex::new(StudioProjectGraphLedger::default());
        let (anon, u1, u2) = (ctx_with(None, None), ctx_with(Some("u1"), Some(AuthSource::Header)), ctx_with(Some("u2"), Some(AuthSource::Header)));
        let h64 = "a".repeat(64);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/projects/p1/compatibility-reports", &[], Value::Null), &anon, None)).status, 401);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/projects/p1/compatibility-reports", &[], Value::Null), &u1, None)).status, 404);
        let cr = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/projects/p1/compatibility-reports", &[], json!({
            "id": "rep-1", "source": { "fileName": "ep1.psd", "format": "psd", "hash": h64, "size": 1024 },
            "items": [{ "id": "i1", "path": "/layer", "feature": "smart-object", "outcome": "unsupported", "impact": "blocking", "message": "unsupported" }],
            "createdAt": "2026-12-01T00:00:00.000Z"
        })), &u1, None));
        assert_eq!(cr.status, 201);
        assert_eq!(json_body(&cr)["grade"], "D");
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/projects/p1/compatibility-reports", &[], Value::Null), &u2, None)).status, 403);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/compatibility-reports/rep-1/approve", &[], Value::Null), &u2, None)).status, 403);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/compatibility-reports/missing/approve", &[], Value::Null), &u1, None)).status, 404);
        let ap = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/compatibility-reports/rep-1/approve", &[], Value::Null), &u1, None));
        assert_eq!(ap.status, 200);
        assert_eq!(json_body(&ap)["approvedBy"], "u1");
        let pin = json!({ "reviewId": "rv-1", "artifactId": "a-1", "revisionId": "rev-1", "rootGraphHash": h64 });
        let cfg_cmd = json!({
            "id": "cmd-1", "type": "configure", "pin": pin, "expectedPolicyVersion": 0, "expectedStateVersion": 0, "reason": "init",
            "definition": { "mode": "sequential", "groups": [{ "id": "g1", "label": "리드", "reviewerIds": ["u2"], "requiredApprovals": 1 }] }
        });
        let r1 = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/reviews/rv-1/policy/commands", &[], cfg_cmd.clone()), &u1, None));
        assert_eq!(json_body(&r1)["policy"]["policyVersion"], 1);
        let rep = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/reviews/rv-1/policy/commands", &[], cfg_cmd), &u1, None));
        assert_eq!(json_body(&rep)["replayed"], true);
        let vote = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/reviews/rv-1/policy/commands", &[], json!({
            "id": "cmd-2", "type": "vote", "pin": pin, "expectedPolicyVersion": 1, "expectedStateVersion": 1, "groupId": "g1", "decision": "approve", "note": "ok"
        })), &u2, None));
        assert_eq!(json_body(&vote)["policy"]["satisfied"], true);
        let hist = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/reviews/rv-1/policy/history?beforeStateVersion=2", &[], Value::Null), &u1, None));
        assert_eq!(json_body(&hist)["entries"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn version_shares_password_hmac_rate_limit_headers_and_revoke() {
        let state = test_state();
        let ledger = Mutex::new(StudioProjectGraphLedger::default());
        let (u1, u2, anon) = (ctx_with(Some("u1"), Some(AuthSource::Header)), ctx_with(Some("u2"), Some(AuthSource::Header)), ctx_with(None, None));
        let (ip1, ip2): (Option<IpAddr>, Option<IpAddr>) = (Some("203.0.113.10".parse().unwrap()), Some("203.0.113.11".parse().unwrap()));
        let snap = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/artifacts/art-1/manuscript-snapshots", &[], json!({ "id": "snap-1", "revisionId": "rev-1", "memo": "초안" })), &u1, None));
        assert_eq!(snap.status, 201);
        let one = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/artifacts/art-1/manuscript-snapshots/snap-1", &[], Value::Null), &u1, None));
        assert_eq!(json_body(&one)["name"], "v1");
        let tok = "shareToken_0123456789ABCDEF";
        let sh = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/artifacts/art-1/version-shares", &[], json!({
            "id": "sh-1", "snapshotId": "snap-1", "token": tok, "permission": "view", "expiresInDays": 7, "watermark": true, "password": "secret-pass-value"
        })), &u1, None));
        assert_eq!(sh.status, 201);
        let sh_body = json_body(&sh);
        assert_eq!(sh_body["hasPassword"], true);
        assert!(sh_body.get("passwordHash").is_none() && sh_body.get("password").is_none());
        let target = format!("/api/studio-project-graph/version-shares/{tok}");
        let req_pw = err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, &target, &[], Value::Null), &anon, ip1));
        assert_eq!(req_pw.status, 401);
        assert!(req_pw.headers.iter().any(|(k, v)| k == "X-Robots-Tag" && v == "noindex, nofollow"));
        for _ in 0..5 {
            assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, &target, &[("x-version-share-password", "wrong")], Value::Null), &anon, ip1)).status, 401);
        }
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, &target, &[("x-version-share-password", "secret-pass-value")], Value::Null), &anon, ip1)).status, 429);
        let ok_res = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Get, &target, &[("x-version-share-password", "secret-pass-value")], Value::Null), &anon, ip2));
        assert_eq!(ok_res.status, 200);
        assert_eq!(hdr(&ok_res, "Cache-Control"), Some(CACHE_PRIVATE_NO_STORE));
        assert_eq!(hdr(&ok_res, "Referrer-Policy"), Some("no-referrer"));
        assert_eq!(hdr(&ok_res, "X-Robots-Tag"), Some("noindex, nofollow"));
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Delete, "/api/studio-project-graph/artifacts/art-1/version-shares/sh-1", &[], Value::Null), &u2, None)).status, 403);
        assert_eq!(ok_of(handle(&state, &ledger, &make_req(HttpMethod::Delete, "/api/studio-project-graph/artifacts/art-1/version-shares/sh-1", &[], Value::Null), &u1, None)).status, 200);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, &target, &[("x-version-share-password", "secret-pass-value")], Value::Null), &anon, ip2)).status, 410);
    }

    #[test]
    fn world_poll_and_acoustic_rooms_security_invariants() {
        let state = test_state();
        let ledger = Mutex::new(StudioProjectGraphLedger::default());
        let (anon, hdr_u1) = (ctx_with(None, None), ctx_with(Some("u1"), Some(AuthSource::Header)));
        let (ck_u1, ck_u2, ck_u3) = (ctx_with(Some("u1"), Some(AuthSource::Cookie)), ctx_with(Some("u2"), Some(AuthSource::Cookie)), ctx_with(Some("u3"), Some(AuthSource::Cookie)));
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/space-poll", &[], json!({"action":"create"})), &anon, None)).status, 401);
        let p_id = random_uuid_v4();
        let cp = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/space-poll", &[], json!({
            "action": "create", "world": "main", "id": p_id, "previousId": null, "question": "주제?", "options": ["A", "B"], "anonymous": false, "closesInMs": null
        })), &ck_u1, None));
        assert_eq!(cp.status, 200);
        // Owner u1 votes and overwrites; non-owner u3 gets strict 403 fail-closed (H1)
        let _ = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/space-poll", &[], json!({ "action": "vote", "world": "main", "id": p_id, "optionIndex": 0 })), &ck_u1, None));
        let v2 = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/space-poll", &[], json!({ "action": "vote", "world": "main", "id": p_id, "optionIndex": 1 })), &ck_u1, None));
        assert_eq!(json_body(&v2)["poll"]["options"][0]["count"], 0);
        assert_eq!(json_body(&v2)["poll"]["options"][1]["count"], 1);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/works/w1/space-poll?world=main", &[], Value::Null), &ck_u3, None)).status, 403);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/space-poll", &[], json!({ "action": "vote", "world": "main", "id": p_id, "optionIndex": 0 })), &ck_u3, None)).status, 403);
        let pub_body = json!({ "expectedPublishedRevisionId": null, "manifest": sample_manifest() });
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/world/publish", &[], pub_body.clone()), &ck_u1, None)).status, 400);
        let pub1_j = json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/world/publish", &[("idempotency-key", "world-key-0001")], pub_body.clone()), &ck_u1, None)));
        assert_eq!(pub1_j["replayed"], false);
        assert_eq!(json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/world/publish", &[("idempotency-key", "world-key-0001")], pub_body), &ck_u1, None)))["replayed"], true);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/works/w1/world", &[], Value::Null), &ck_u3, None)).status, 403);
        let pin = json!({ "worldId": "studio-main", "revisionId": pub1_j["publication"]["revisionId"], "contentHash": pub1_j["publication"]["contentHash"] });
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/works/w1/acoustic/zones/zone-1/door", &[], Value::Null), &hdr_u1, None)).status, 401);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/door", &[], json!({})), &ck_u1, None)).status, 400);
        let door = ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/door", &[("idempotency-key", "door-key-0001")], json!({
            "world": pin, "zoneId": "zone-1", "expectedDoorEpoch": null, "open": true, "allowedUserIds": ["u1", "u2"]
        })), &ck_u1, None));
        let door_ep = json_body(&door)["door"]["epoch"].as_str().unwrap().to_string();
        // Door-invited u2 can view door (without allowedUserIds) & join, but still gets 403 on world/space-poll; uninvited u3 gets 403 everywhere
        let d_u2 = json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/works/w1/acoustic/zones/zone-1/door", &[], Value::Null), &ck_u2, None)));
        assert_eq!(d_u2["permitted"], true);
        assert!(d_u2.get("allowedUserIds").is_none());
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/works/w1/world", &[], Value::Null), &ck_u2, None)).status, 403);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/works/w1/space-poll?world=main", &[], Value::Null), &ck_u2, None)).status, 403);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/works/w1/acoustic/zones/zone-1/door", &[], Value::Null), &ck_u3, None)).status, 403);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/sessions/open", &[("idempotency-key", "sess-key-u3")], json!({
            "world": pin, "zoneId": "zone-1", "doorEpoch": door_ep, "connectionId": "c3", "clientInstanceId": "ci3", "expectedSessionEpoch": null
        })), &ck_u3, None)).status, 403);
        let s1 = json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/sessions/open", &[("idempotency-key", "sess-key-0001")], json!({
            "world": pin, "zoneId": "zone-1", "doorEpoch": door_ep, "connectionId": "c1", "clientInstanceId": "ci1", "expectedSessionEpoch": null
        })), &ck_u1, None)));
        let s2 = json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/sessions/open", &[("idempotency-key", "sess-key-0002")], json!({
            "world": pin, "zoneId": "zone-1", "doorEpoch": door_ep, "connectionId": "c2", "clientInstanceId": "ci2", "expectedSessionEpoch": null
        })), &ck_u2, None)));
        let (ep1, ep2) = (s1["sessionEpoch"].as_str().unwrap(), s2["sessionEpoch"].as_str().unwrap());
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/sessions/read", &[], json!({ "sessionEpoch": ep1 })), &ck_u2, None)).status, 403);
        let cid = random_uuid_v4();
        let prop = json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/conversations/propose", &[("idempotency-key", "conv-key-0001")], json!({
            "conversationId": cid, "selfSessionEpoch": ep1, "memberSessionEpochs": [ep1, ep2]
        })), &ck_u1, None)));
        assert_eq!(prop["conversation"]["status"], "pending");
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/conversations/read", &[], json!({ "conversationId": cid, "selfSessionEpoch": ep1 })), &ck_u3, None)).status, 403);
        let acc = json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/conversations/change", &[("idempotency-key", "conv-key-0002")], json!({
            "conversationId": cid, "selfSessionEpoch": ep2, "expectedRevisionId": prop["conversation"]["revisionId"], "action": "accept"
        })), &ck_u2, None)));
        assert_eq!(acc["conversation"]["status"], "active");
        let ren = json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/conversations/renew", &[], json!({
            "conversationId": cid, "selfSessionEpoch": ep1, "expectedRevisionId": acc["conversation"]["revisionId"], "expectedLeaseRevision": acc["conversation"]["leaseRevision"]
        })), &ck_u1, None)));
        assert_eq!(ren["conversation"]["status"], "active");
        let snap_val = serde_json::to_value(&*ledger.lock().unwrap()).unwrap();
        let restored: StudioProjectGraphLedger = serde_json::from_value(snap_val).unwrap();
        assert!(restored.valid());
    }

    #[test]
    fn h1_shared_work_poll_h2_storage_review_fail_closed_and_m7_receipt_and_revoke_isolation() {
        use crate::routes::creator_studio_store::{TeamMemberRecord, WorkRecord};
        use crate::storage_types::UserRecord;
        use std::collections::BTreeSet;
        let state = test_state();
        for (uid, role) in [("u1", "user"), ("u2", "user"), ("u3", "user"), ("adm", "admin")] {
            let _ = state.storage.create_user(UserRecord {
                id: uid.into(), email: format!("{uid}@ex.com"), name: Some(uid.into()),
                image: None, avatar: String::new(), role: role.into(), password_hash: None,
                email_verified_at: Some("2026-01-01T00:00:00Z".into()), status: "active".into(),
                session_version: 1, linked_providers: BTreeSet::new(),
                created_at: "2026-01-01T00:00:00Z".into(), bio: None,
                creator_role_profile: None, region_settings: None, deleted_at: None,
            });
        }
        // H1: shared work in creator_studio lets accepted team member vote while non-member gets 403
        {
            let mut g = state.creator_studio.inner.write().unwrap();
            g.works.insert("w-shared".into(), WorkRecord {
                id: "w-shared".into(), author_id: "u1".into(), series_id: None, title: "공유".into(),
                synopsis: String::new(), format: "webtoon".into(), status: "draft".into(),
                visibility: "private".into(), tags: vec![], content: json!({}), likes: BTreeSet::new(),
                bookmarks: BTreeSet::new(), current_revision: 1, scheduled_publish_at: None,
                created_at: "2026-01-01T00:00:00Z".into(), updated_at: "2026-01-01T00:00:00Z".into(),
            });
            g.team_members.insert("w-shared".into(), vec![TeamMemberRecord {
                work_id: "w-shared".into(), user_id: "u2".into(), role: "commenter".into(),
                status: "accepted".into(), invited_by: "u1".into(),
                invited_at: "2026-01-01T00:00:00Z".into(), responded_at: None,
            }]);
        }
        let ledger = Mutex::new(StudioProjectGraphLedger::default());
        let (u1, u2, u3, adm) = (
            ctx_with(Some("u1"), Some(AuthSource::Header)), ctx_with(Some("u2"), Some(AuthSource::Header)),
            ctx_with(Some("u3"), Some(AuthSource::Header)), ctx_with(Some("adm"), Some(AuthSource::Header)),
        );
        let pid = random_uuid_v4();
        assert_eq!(ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w-shared/space-poll", &[], json!({
            "action": "create", "world": "main", "id": pid, "previousId": null, "question": "공유 투표?", "options": ["X", "Y"], "anonymous": false, "closesInMs": null
        })), &u1, None)).status, 200);
        assert_eq!(ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w-shared/space-poll", &[], json!({ "action": "vote", "world": "main", "id": pid, "optionIndex": 0 })), &u2, None)).status, 200);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/works/w-shared/space-poll", &[], json!({ "action": "vote", "world": "main", "id": pid, "optionIndex": 0 })), &u3, None)).status, 403);

        // H2: storage-backed review denied by storage must fail closed (403) even for admin — never fall through to from_storage: false
        let h64 = "c".repeat(64);
        let h_forged = "d".repeat(64);
        state.storage.create_project_graph("u1", "pg-k1", &json!({
            "projectId": "proj-st", "workId": "work-st", "workspaceId": "ws-1",
            "artifact": { "id": "art-st", "kind": "manuscript", "title": "원고" },
            "initialRevision": { "id": "rev-st", "rootGraphHash": h64, "deviceId": "dev-1", "createdAt": "2026-12-01T00:00:00Z" }
        })).unwrap();
        state.storage.create_review("u1", "art-st", &json!({
            "id": "rv-st", "revisionId": "rev-st", "title": "검수", "reviewerIds": ["u2"]
        })).unwrap();
        let forged_cmd = json!({
            "id": "cmd-forged", "type": "configure",
            "pin": { "reviewId": "rv-st", "artifactId": "art-fake", "revisionId": "rev-fake", "rootGraphHash": h_forged },
            "expectedPolicyVersion": 0, "expectedStateVersion": 0, "reason": "bypass",
            "definition": { "mode": "parallel", "groups": [{ "id": "g1", "label": "lead", "reviewerIds": ["u3"], "requiredApprovals": 1 }] }
        });
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Get, "/api/studio-project-graph/reviews/rv-st/policy", &[], Value::Null), &adm, None)).status, 403);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/reviews/rv-st/policy/commands", &[], forged_cmd.clone()), &adm, None)).status, 403);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/reviews/rv-st/policy/commands", &[], forged_cmd), &u3, None)).status, 403);
        assert!(!ledger.lock().unwrap().review_policies.contains_key("rv-st"));
        // Owner cannot assign ineligible u3 on storage-backed review (from_storage=true enforced)
        let bad_elig = json!({
            "id": "cmd-bad-elig", "type": "configure",
            "pin": { "reviewId": "rv-st", "artifactId": "art-st", "revisionId": "rev-st", "rootGraphHash": h64 },
            "expectedPolicyVersion": 0, "expectedStateVersion": 0, "reason": "init",
            "definition": { "mode": "parallel", "groups": [{ "id": "g1", "label": "lead", "reviewerIds": ["u3"], "requiredApprovals": 1 }] }
        });
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/reviews/rv-st/policy/commands", &[], bad_elig), &u1, None)).status, 400);

        // M7 (1): review_policy_receipts scoped by (rid, actor.id, cmd_id) — no global cmd_id squatting across reviews/users
        let pin_a = json!({ "reviewId": "rv-a", "artifactId": "art-a", "revisionId": "rev-a", "rootGraphHash": h64 });
        let pin_b = json!({ "reviewId": "rv-b", "artifactId": "art-b", "revisionId": "rev-b", "rootGraphHash": h64 });
        let cfg_a = json!({
            "id": "cmd-shared", "type": "configure", "pin": pin_a, "expectedPolicyVersion": 0, "expectedStateVersion": 0, "reason": "a",
            "definition": { "mode": "parallel", "groups": [{ "id": "g1", "label": "lead", "reviewerIds": ["u2"], "requiredApprovals": 1 }] }
        });
        let cfg_b = json!({
            "id": "cmd-shared", "type": "configure", "pin": pin_b, "expectedPolicyVersion": 0, "expectedStateVersion": 0, "reason": "b",
            "definition": { "mode": "parallel", "groups": [{ "id": "g1", "label": "lead", "reviewerIds": ["u1"], "requiredApprovals": 1 }] }
        });
        assert_eq!(json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/reviews/rv-a/policy/commands", &[], cfg_a), &u1, None)))["replayed"], false);
        assert_eq!(json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/reviews/rv-b/policy/commands", &[], cfg_b), &u2, None)))["replayed"], false);
        // u2 can even reuse "cmd-shared" when voting on rv-a without colliding with u1's receipt
        let vote_same_id = json!({ "id": "cmd-shared", "type": "vote", "pin": pin_a, "expectedPolicyVersion": 1, "expectedStateVersion": 1, "groupId": "g1", "decision": "approve", "note": "lgtm" });
        assert_eq!(json_body(&ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/reviews/rv-a/policy/commands", &[], vote_same_id), &u2, None)))["replayed"], false);

        // M7 (2): revoke_share authorizes artifact access BEFORE looking up shareId (no 404 vs 403 existence oracle)
        assert_eq!(ok_of(handle(&state, &ledger, &make_req(HttpMethod::Post, "/api/studio-project-graph/artifacts/art-oracle/manuscript-snapshots", &[], json!({ "id": "sn-1", "revisionId": "rev-1" })), &u1, None)).status, 201);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Delete, "/api/studio-project-graph/artifacts/art-oracle/version-shares/nonexistent-id", &[], Value::Null), &u2, None)).status, 403);
        assert_eq!(err_of(handle(&state, &ledger, &make_req(HttpMethod::Delete, "/api/studio-project-graph/artifacts/art-oracle/version-shares/nonexistent-id", &[], Value::Null), &u1, None)).status, 404);
        assert!(ledger.lock().unwrap().valid());
    }
}
