#![forbid(unsafe_code)]
//! `studio-project-graph` 잔여 38개 캡처·녹음·음성메모·고정공유·납품·작업세션 순수 Rust 원장 핸들러.

mod approved_cut_diff;
mod capture_commit;
mod capture_contracts;
mod capture_png;
mod capture_previews;
mod capture_producer;
mod ledger_guard;
mod multipart;
mod pg17;
mod pg17_capture_writes;
mod pg17_deliveries;
mod pg17_handoff_envelopes;
mod pg17_media;
mod pg17_pinned_shares;
#[cfg(test)]
mod pg17_tests;
mod pg17_work_sessions;
mod pinned_share_guest;
mod pinned_share_watermark;
mod pinned_shares;
mod recording_booth;
mod review_deliveries;
mod review_delivery_download;
mod review_delivery_zip;
mod review_voice_notes;
mod source_map;
mod work_session_evidence;
mod work_session_reducer;
mod work_session_workflows;
mod work_sessions;

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::domain_store::Ledger;
use super::CoreState;
use crate::crypto::{format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage_graph::canonicalize_json;
use crate::storage_types::StorageError;

pub(super) const CACHE_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
pub(super) const CACHE_PRIVATE_NO_STORE_SHORT: &str = "private, no-store";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct CaptureSubject {
    pub schema_version: u64,
    pub project_id: String,
    pub work_id: String,
    pub artifact_id: String,
    pub review_id: String,
    pub revision_id: String,
    pub root_graph_hash: String,
}

impl CaptureSubject {
    pub(super) fn to_json(&self) -> Value {
        json!({
            "schemaVersion": self.schema_version,
            "projectId": self.project_id,
            "workId": self.work_id,
            "artifactId": self.artifact_id,
            "reviewId": self.review_id,
            "revisionId": self.revision_id,
            "rootGraphHash": self.root_graph_hash,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct PageRasterRecord {
    pub ordinal: usize,
    pub sha256: String,
    pub byte_length: usize,
    pub media_type: String,
    pub width: u32,
    pub height: u32,
    pub object_ref: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct AttestedCaptureRecord {
    pub subject: CaptureSubject,
    pub owner_user_id: String,
    pub source_server_revision: u64,
    pub source_snapshot_ref: Value,
    pub source_snapshot_sha256: String,
    pub source_snapshot_byte_length: usize,
    pub page_rasters: Vec<PageRasterRecord>,
    pub created_by: String,
    pub created_at: String,
    pub source_revision: Option<Value>,
    pub source_revision_scope: Option<Value>,
    #[serde(default)]
    pub seq: u64,
}

/// 암호화 WAL 원장: 원본 멀티메가바이트 오디오/이미지/스냅샷/ZIP 바이트는 절대 저장하지 않으며
/// 바운디드 메타데이터·영수증·SHA-256 다이제스트·`LocatedPrivateObjectReference` JSON만 기록한다.
#[derive(Default, Clone, Serialize, Deserialize)]
pub struct StudioProjectGraphCapturesLedger {
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub next_seq: u64,
    #[serde(default)]
    recording_booth_assets: BTreeMap<String, recording_booth::BoothAssetRecord>,
    #[serde(default)]
    recording_booth_op_index: BTreeMap<String, String>,
    #[serde(default)]
    review_voice_notes: BTreeMap<String, review_voice_notes::VoiceNoteRecord>,
    #[serde(default)]
    review_voice_note_op_index: BTreeMap<String, String>,
    #[serde(default)]
    prepared_captures: BTreeMap<String, capture_contracts::PreparedCaptureRecord>,
    #[serde(default)]
    attested_captures: BTreeMap<String, AttestedCaptureRecord>,
    #[serde(default)]
    pinned_shares: BTreeMap<String, pinned_shares::PinnedShareRecord>,
    #[serde(default)]
    pinned_share_op_index: BTreeMap<String, String>,
    #[serde(default)]
    pinned_share_token_index: BTreeMap<String, String>,
    #[serde(default)]
    review_deliveries: BTreeMap<String, review_deliveries::ReviewDeliveryRecord>,
    #[serde(default)]
    review_delivery_events: BTreeMap<String, review_deliveries::DeliveryEventRecord>,
    #[serde(default)]
    work_sessions: BTreeMap<String, work_sessions::WorkSessionRecord>,
    #[serde(default)]
    work_session_op_index: BTreeMap<String, work_sessions::WorkSessionOpRef>,
}

impl StudioProjectGraphCapturesLedger {
    pub(super) fn alloc_seq(&mut self) -> u64 {
        self.next_seq = self.next_seq.saturating_add(1);
        self.next_seq
    }
}

impl Ledger for StudioProjectGraphCapturesLedger {
    const NAME: &'static str = "studio_project_graph_captures";

    fn valid(&self) -> bool {
        recording_booth::validate_ledger(self)
            && review_voice_notes::validate_ledger(self)
            && capture_contracts::validate_ledger(self)
            && pinned_shares::validate_ledger(self)
            && review_deliveries::validate_ledger(self)
            && work_sessions::validate_ledger(self)
            && ledger_guard::within_ledger_byte_ceiling(self)
    }
}

/// 38개 잔여 라우트 경로 정확 매칭(`//` 병합, 고정 키워드 ASCII 대소문자 무시).
pub fn matches_path(path: &str) -> bool {
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    let Some((&a, rest)) = segs.split_first() else { return false };
    let Some((&b, sub)) = rest.split_first() else { return false };
    if !a.eq_ignore_ascii_case("api") {
        return false;
    }
    if b.eq_ignore_ascii_case("studio-project-graph") {
        return match sub {
            [k0] => k0.eq_ignore_ascii_case("approved-cut-changes"),
            [k0, k1] => {
                k0.eq_ignore_ascii_case("review-captures")
                    && (k1.eq_ignore_ascii_case("prepare")
                        || k1.eq_ignore_ascii_case("status")
                        || k1.eq_ignore_ascii_case("complete")
                        || k1.eq_ignore_ascii_case("cancel"))
            }
            [k0, k1, k2] => {
                (k0.eq_ignore_ascii_case("works")
                    && (k2.eq_ignore_ascii_case("recording-booth-assets")
                        || k2.eq_ignore_ascii_case("review-voice-notes")))
                    || (k0.eq_ignore_ascii_case("review-captures")
                        && k1.eq_ignore_ascii_case("pages"))
                    || (k0.eq_ignore_ascii_case("reviews") && k2.eq_ignore_ascii_case("previews"))
            }
            [k0, _, k2, k3] => {
                k0.eq_ignore_ascii_case("works")
                    && (k2.eq_ignore_ascii_case("recording-booth-assets")
                        || k2.eq_ignore_ascii_case("review-voice-notes"))
                    && k3.eq_ignore_ascii_case("query")
            }
            [k0, _, k2, _, k4] => {
                k0.eq_ignore_ascii_case("works")
                    && (k2.eq_ignore_ascii_case("recording-booth-assets")
                        || k2.eq_ignore_ascii_case("review-voice-notes"))
                    && (k4.eq_ignore_ascii_case("read") || k4.eq_ignore_ascii_case("delete"))
            }
            _ => false,
        };
    }
    if b.eq_ignore_ascii_case("creator") {
        return match sub {
            [k0, k1] => {
                k0.eq_ignore_ascii_case("pinned-review-shares")
                    && (k1.eq_ignore_ascii_case("view")
                        || k1.eq_ignore_ascii_case("page")
                        || k1.eq_ignore_ascii_case("feedback")
                        || k1.eq_ignore_ascii_case("decision")
                        || k1.eq_ignore_ascii_case("showcase"))
            }
            [k0, _, k2] => {
                k0.eq_ignore_ascii_case("works")
                    && (k2.eq_ignore_ascii_case("pinned-review-shares")
                        || k2.eq_ignore_ascii_case("review-deliveries")
                        || k2.eq_ignore_ascii_case("work-sessions")
                        || k2.eq_ignore_ascii_case("handoff-envelopes"))
            }
            [k0, _, k2, _] => {
                k0.eq_ignore_ascii_case("works")
                    && (k2.eq_ignore_ascii_case("pinned-review-shares")
                        || k2.eq_ignore_ascii_case("work-sessions")
                        || k2.eq_ignore_ascii_case("handoff-envelopes"))
            }
            [k0, _, k2, _, k4] => {
                k0.eq_ignore_ascii_case("works")
                    && ((k2.eq_ignore_ascii_case("pinned-review-shares")
                        && k4.eq_ignore_ascii_case("revoke"))
                        || (k2.eq_ignore_ascii_case("review-deliveries")
                            && (k4.eq_ignore_ascii_case("issue")
                                || k4.eq_ignore_ascii_case("cancel")
                                || k4.eq_ignore_ascii_case("accept")
                                || k4.eq_ignore_ascii_case("download")))
                        || (k2.eq_ignore_ascii_case("work-sessions")
                            && (k4.eq_ignore_ascii_case("commands")
                                || k4.eq_ignore_ascii_case("resources")
                                || k4.eq_ignore_ascii_case("evidence")))
                        || (k2.eq_ignore_ascii_case("production-tasks")
                            && k4.eq_ignore_ascii_case("handoff-envelope"))
                        || (k2.eq_ignore_ascii_case("handoff-envelopes")
                            && (k4.eq_ignore_ascii_case("open")
                                || k4.eq_ignore_ascii_case("accept")
                                || k4.eq_ignore_ascii_case("cancel"))))
            }
            [k0, _, k2, _, k4, _] => {
                k0.eq_ignore_ascii_case("works")
                    && k2.eq_ignore_ascii_case("work-sessions")
                    && k4.eq_ignore_ascii_case("operations")
            }
            _ => false,
        };
    }
    false
}

pub fn handle(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<std::net::IpAddr>,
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

    if lower.get(1) == Some(&"studio-project-graph") {
        if let Some(r) = approved_cut_diff::dispatch(state, ledger, req, ctx, sub_l)? {
            return Ok(Some(r));
        }
        if let Some(r) = recording_booth::dispatch(state, ledger, req, ctx, sub_l, sub_o)? {
            return Ok(Some(r));
        }
        if let Some(r) = review_voice_notes::dispatch(state, ledger, req, ctx, sub_l, sub_o)? {
            return Ok(Some(r));
        }
        if let Some(r) = capture_producer::dispatch(state, ledger, req, ctx, sub_l, sub_o)? {
            return Ok(Some(r));
        }
        return capture_previews::dispatch(state, ledger, req, ctx, sub_l, sub_o);
    }

    if lower.get(1) == Some(&"creator") {
        if pg17_handoff_envelopes::matches_sub(sub_l) {
            return Err(pg17_handoff_envelopes::fail_closed_unavailable());
        }
        if let Some(r) = pinned_shares::dispatch(state, ledger, req, ctx, peer, sub_l, sub_o)? {
            return Ok(Some(r));
        }
        if let Some(r) = review_deliveries::dispatch(state, ledger, req, ctx, sub_l, sub_o)? {
            return Ok(Some(r));
        }
        return work_sessions::dispatch(state, ledger, req, ctx, sub_l, sub_o);
    }
    Ok(None)
}

#[derive(Debug, Clone)]
pub(super) struct ActorInfo {
    pub id: String,
    pub is_admin: bool,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct WorkAccess {
    pub view: bool,
    pub comment: bool,
    pub edit: bool,
    pub manage: bool,
}

impl WorkAccess {
    pub const ALL: Self = Self {
        view: true,
        comment: true,
        edit: true,
        manage: true,
    };
    pub const NONE: Self = Self {
        view: false,
        comment: false,
        edit: false,
        manage: false,
    };
}

pub(super) fn resolve_actor(state: &CoreState, ctx: &RequestContext) -> Result<ActorInfo, ApiError> {
    let Some(session) = ctx.auth_user.as_ref() else {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    };
    let uid = session.user_id.trim();
    if uid.is_empty() || uid.chars().count() > 160 {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    let (base_role, base_active) = if let Some(u) = state.storage.find_user_by_id(uid) {
        let active =
            u.status == "active" && u.session_version.max(1) == session.session_version.max(1);
        (u.role, active)
    } else {
        ("user".into(), true)
    };
    let (ov_role, ov_status) = super::admin_console::overlay_role_and_status(state, uid)?;
    if !base_active || ov_status.as_deref().is_some_and(|s| s != "active") {
        return Err(ApiError::unauthorized(None, "유효한 로그인 세션이 필요해요."));
    }
    let role = ov_role.unwrap_or(base_role);
    Ok(ActorInfo {
        id: uid.into(),
        is_admin: matches!(role.as_str(), "admin" | "operator"),
    })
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
                .find(|m| {
                    m.user_id == actor.id && matches!(m.status.as_str(), "accepted" | "active")
                })
                .map(|m| m.role.as_str())
        });
        let access = match role {
            Some("owner" | "admin") => WorkAccess::ALL,
            Some("editor") => WorkAccess {
                view: true,
                comment: true,
                edit: true,
                manage: false,
            },
            Some("commenter" | "reviewer") => WorkAccess {
                view: true,
                comment: true,
                edit: false,
                manage: false,
            },
            Some("viewer") => WorkAccess {
                view: true,
                comment: false,
                edit: false,
                manage: false,
            },
            _ => WorkAccess::NONE,
        };
        return Ok(Some(access));
    }
    drop(guard);
    match state.storage.get_project_by_work(&actor.id, work_id) {
        Ok(_) => Ok(Some(WorkAccess::ALL)),
        Err(StorageError::Forbidden(_)) => Ok(Some(if actor.is_admin {
            WorkAccess::ALL
        } else {
            WorkAccess::NONE
        })),
        Err(StorageError::NotFound(_)) => Ok(None),
        Err(_) => Err(database_unavailable_503(
            StudioProjectGraphCapturesLedger::NAME,
        )),
    }
}

/// 공유/납품 관리자의 현재 권한과 세션 버전을 묶어 해시한다(권한 회수·세션 무효화 시 즉시 링크 무효화).
pub(super) fn compute_work_manager_digest(
    state: &CoreState,
    actor_id: &str,
    work_id: &str,
) -> Option<String> {
    let (active, session_version) = if let Some(u) = state.storage.find_user_by_id(actor_id) {
        (u.status == "active", u.session_version.max(1))
    } else {
        (true, 1)
    };
    if !active {
        return None;
    }
    let (_, ov_status) = super::admin_console::overlay_role_and_status(state, actor_id).ok()?;
    if ov_status.as_deref().is_some_and(|s| s != "active") {
        return None;
    }
    let guard = state.creator_studio.inner.read().ok()?;
    let work = guard.works.get(work_id)?;
    if work.author_id == actor_id {
        return Some(canonical_sha256(&json!({
            "workId": work_id,
            "actorId": actor_id,
            "owner": work.author_id,
            "sessionVersion": session_version,
            "membership": null,
        })));
    }
    let member = guard.team_members.get(work_id)?.iter().find(|m| {
        m.user_id == actor_id
            && matches!(m.status.as_str(), "accepted" | "active")
            && matches!(m.role.as_str(), "owner" | "admin")
    })?;
    Some(canonical_sha256(&json!({
        "workId": work_id,
        "actorId": actor_id,
        "owner": work.author_id,
        "sessionVersion": session_version,
        "membership": {
            "userId": member.user_id,
            "role": member.role,
            "status": member.status,
            "invitedAt": member.invited_at,
        },
    })))
}

#[derive(Debug, Clone)]
pub(super) struct LiveReviewStatus {
    pub status: String,
    pub decided_by: Option<String>,
    pub decided_at: Option<String>,
}

pub(super) fn resolve_live_review_approval(
    state: &CoreState,
    subject: &CaptureSubject,
    fallback_actor: &str,
) -> Result<Option<LiveReviewStatus>, ApiError> {
    let owner_id = state
        .creator_studio
        .inner
        .read()
        .ok()
        .and_then(|g| g.works.get(&subject.work_id).map(|w| w.author_id.clone()));
    let lookup_actor = owner_id.as_deref().unwrap_or(fallback_actor);
    match state.storage.get_review(lookup_actor, &subject.review_id) {
        Ok(rv) => {
            if rv["artifactId"].as_str() != Some(subject.artifact_id.as_str())
                || rv["revisionId"].as_str() != Some(subject.revision_id.as_str())
            {
                return Ok(None);
            }
            Ok(Some(LiveReviewStatus {
                status: rv["status"].as_str().unwrap_or("open").to_string(),
                decided_by: rv["decidedBy"].as_str().map(str::to_string),
                decided_at: rv["decidedAt"].as_str().map(str::to_string),
            }))
        }
        Err(StorageError::NotFound(_) | StorageError::Forbidden(_)) => Ok(None),
        Err(_) => Err(database_unavailable_503(
            StudioProjectGraphCapturesLedger::NAME,
        )),
    }
}

pub(super) fn with_ledger<R>(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    read: bool,
    op: impl FnOnce(&mut StudioProjectGraphCapturesLedger) -> Result<R, ApiError>,
) -> Result<R, ApiError> {
    let has_store = state.journal.has_store(state);
    state.journal.run(state, ledger, read, || {
        let mut data = ledger
            .lock()
            .map_err(|_| database_unavailable_503(StudioProjectGraphCapturesLedger::NAME))?;
        let backup = (!read && !has_store).then(|| data.clone());
        match op(&mut data) {
            Ok(out) => {
                if !read && !data.valid() {
                    if let Some(prev) = backup {
                        *data = prev;
                    }
                    return Err(err_code(
                        503,
                        "studio_captures_ledger_capacity_exceeded",
                        "캡처 원장 저장 용량 또는 정합성 한도를 초과했어요.",
                    ));
                }
                Ok(out)
            }
            Err(err) => {
                if let Some(prev) = backup {
                    *data = prev;
                }
                Err(err)
            }
        }
    })
}

pub(super) fn parse_json_object(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    match serde_json::from_slice::<Value>(&req.body) {
        Ok(Value::Object(map)) => Ok(map),
        Ok(_) => Err(ApiError::bad_request("요청 본문은 JSON 객체여야 해요.")),
        Err(_) => Err(ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요.")),
    }
}

pub(super) fn check_exact_keys(
    obj: &Map<String, Value>,
    expected: &[&str],
) -> Result<(), ApiError> {
    if obj.len() != expected.len() || !expected.iter().all(|k| obj.contains_key(*k)) {
        return Err(ApiError::bad_request("요청 필드 구성이 계약과 일치하지 않아요."));
    }
    Ok(())
}

pub(super) fn require_bounded_str(
    obj: &Map<String, Value>,
    key: &str,
    min: usize,
    max: usize,
) -> Result<String, ApiError> {
    let s = obj
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| {
            let n = s.chars().count();
            n >= min && n <= max
        })
        .ok_or_else(|| ApiError::bad_request(&format!("{key} 값의 길이가 올바르지 않아요.")))?;
    Ok(s.to_string())
}

pub(super) fn parse_capture_subject(val: Option<&Value>) -> Result<CaptureSubject, ApiError> {
    let obj = val
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("subject는 JSON 객체여야 해요."))?;
    check_exact_keys(
        obj,
        &[
            "schemaVersion",
            "projectId",
            "workId",
            "artifactId",
            "reviewId",
            "revisionId",
            "rootGraphHash",
        ],
    )?;
    if obj.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
        return Err(ApiError::bad_request("subject.schemaVersion은 1이어야 해요."));
    }
    let req_id = |k: &str| -> Result<String, ApiError> {
        let s = obj.get(k).and_then(Value::as_str).unwrap_or("");
        if !is_studio_entity_id(s) {
            return Err(ApiError::bad_request(&format!("subject.{k} 형식이 올바르지 않아요.")));
        }
        Ok(s.to_string())
    };
    let hash = obj
        .get("rootGraphHash")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| ApiError::bad_request("subject.rootGraphHash가 올바르지 않아요."))?;
    Ok(CaptureSubject {
        schema_version: 1,
        project_id: req_id("projectId")?,
        work_id: req_id("workId")?,
        artifact_id: req_id("artifactId")?,
        review_id: req_id("reviewId")?,
        revision_id: req_id("revisionId")?,
        root_graph_hash: hash.to_string(),
    })
}

pub(super) fn err_code(status: u16, code: &str, msg: &str) -> ApiError {
    let error = match status {
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        409 => "Conflict",
        410 => "Gone",
        413 => "Payload Too Large",
        415 => "Unsupported Media Type",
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

pub(super) fn is_studio_entity_id(raw: &str) -> bool {
    let b = raw.as_bytes();
    !b.is_empty()
        && b.len() <= 160
        && b[0].is_ascii_alphanumeric()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'@' | b'/' | b'-'))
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
            if matches!(i, 8 | 13 | 18 | 23) {
                c == b'-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
}

pub(super) fn canonical_json_string(val: &Value) -> String {
    serde_json::to_string(&canonicalize_json(val)).unwrap_or_default()
}

pub(super) fn canonical_sha256(val: &Value) -> String {
    sha256_hex(canonical_json_string(val).as_bytes())
}

pub(super) fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

pub(super) fn apply_private_share_headers(res: &mut HttpResponse) {
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res.set_header("Referrer-Policy", "no-referrer");
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("X-Robots-Tag", "noindex, nofollow");
}

pub(super) fn now_iso() -> String {
    format_iso8601_utc(unix_timestamp_ms())
}
