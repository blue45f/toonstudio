//! AI 코믹 디렉터 세션·작품 기준·작업·이벤트·산출물·승인 원장 CRUD (14개+ 경로).
//! `studio-ai-comic-director.controller.ts` & 소유자 격리(`401`/`403`/`404`) 계약 일치.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::{
    is_safe_identifier, is_staff_actor, json_no_store, parse_json_object,
    parse_optional_json_object, require_session_user_id, StudioAiLedger,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

const MAX_SESSIONS_PER_USER: usize = 256;
const MAX_TOTAL_SESSIONS: usize = 16_384;
const MAX_ITEMS_PER_SESSION: usize = 128;
const MAX_JOB_EVENTS_PER_SESSION: usize = 512;
const MAX_PAYLOAD_BYTES: usize = 2 * 1024 * 1024;
pub(super) const STAGES: &[&str] = &["brief", "direction", "production", "finish"];
pub(super) const STATUSES: &[&str] = &["draft", "planning", "ready", "generating", "review", "applying", "applied", "cancelled", "failed"];
pub(super) const JOB_KINDS: &[&str] = &["generation", "repair", "quality", "decomposition", "apply"];
pub(super) const JOB_STATUSES: &[&str] = &["queued", "running", "succeeded", "failed", "cancelled", "unknown"];
pub(super) const ARTIFACT_KINDS: &[&str] = &["candidate", "repair", "mask", "quality-report", "layer-manifest", "apply-receipt"];
pub(super) const BIBLE_STATUSES: &[&str] = &["draft", "recommended", "approved", "deprecated"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicDirectorSession {
    pub id: String,
    pub user_id: String,
    pub work_id: Option<String>,
    pub remix_source_work_id: Option<String>,
    pub title: String,
    pub stage: String,
    pub status: String,
    pub revision: u64,
    pub base_document_revision: Option<String>,
    pub payload: Value,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualBibleRevision {
    pub id: String,
    pub session_id: String,
    pub revision: u64,
    pub status: String,
    pub source_digest: String,
    pub payload: Value,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicJob {
    pub id: String,
    pub session_id: String,
    pub operation_id: String,
    pub kind: String,
    pub status: String,
    pub progress_done: u64,
    pub progress_total: u64,
    pub payload: Value,
    pub result: Option<Value>,
    pub error: Option<String>,
    pub lease_expires_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicJobEvent {
    pub id: String,
    pub job_id: String,
    pub session_id: String,
    pub sequence: u64,
    pub r#type: String,
    pub payload: Value,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicArtifact {
    pub id: String,
    pub session_id: String,
    pub panel_id: Option<String>,
    pub parent_artifact_id: Option<String>,
    pub kind: String,
    pub asset_id: Option<String>,
    pub payload: Value,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicApproval {
    pub id: String,
    pub session_id: String,
    pub session_revision: u64,
    pub candidate_digest: String,
    pub status: String,
    pub payload: Value,
    pub created_at: String,
    pub superseded_at: Option<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicDirectorLedger {
    #[serde(default)]
    pub sessions: BTreeMap<String, ComicDirectorSession>,
    #[serde(default)]
    pub visual_bibles: BTreeMap<String, Vec<VisualBibleRevision>>,
    #[serde(default)]
    pub jobs: BTreeMap<String, Vec<ComicJob>>,
    #[serde(default)]
    pub job_events: BTreeMap<String, Vec<ComicJobEvent>>,
    #[serde(default)]
    pub artifacts: BTreeMap<String, Vec<ComicArtifact>>,
    #[serde(default)]
    pub approvals: BTreeMap<String, Vec<ComicApproval>>,
}

impl ComicDirectorLedger {
    pub fn valid(&self) -> bool {
        if self.sessions.len() > MAX_TOTAL_SESSIONS { return false; }
        let mut by_user = BTreeMap::<&str, usize>::new();
        for (id, s) in &self.sessions {
            if id.is_empty() || s.id != *id || s.user_id.is_empty() || s.revision == 0 { return false; }
            let c = by_user.entry(s.user_id.as_str()).or_insert(0);
            *c += 1;
            if *c > MAX_SESSIONS_PER_USER { return false; }
        }
        self.visual_bibles.values().all(|v| v.len() <= MAX_ITEMS_PER_SESSION)
            && self.jobs.values().all(|v| v.len() <= MAX_ITEMS_PER_SESSION)
            && self.artifacts.values().all(|v| v.len() <= MAX_ITEMS_PER_SESSION)
            && self.approvals.values().all(|v| v.len() <= MAX_ITEMS_PER_SESSION)
            && self.job_events.values().all(|v| v.len() <= MAX_JOB_EVENTS_PER_SESSION)
    }
}

pub(super) fn path_segments(path: &str) -> Vec<&str> {
    path.trim_end_matches('/').split('/').filter(|s| !s.is_empty()).collect()
}

pub(super) fn matches_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    let segs = path_segments(&lower);
    matches!(
        segs.as_slice(),
        ["api", "studio-ai", "comic-director", "sessions"]
            | ["api", "studio-ai", "comic-director", "sessions", _]
            | ["api", "studio-ai", "comic-director", "sessions", _, "visual-bible"]
            | ["api", "studio-ai", "comic-director", "sessions", _, "jobs"]
            | ["api", "studio-ai", "comic-director", "sessions", _, "jobs", _]
            | ["api", "studio-ai", "comic-director", "sessions", _, "jobs", _, "events"]
            | ["api", "studio-ai", "comic-director", "sessions", _, "job-events"]
            | ["api", "studio-ai", "comic-director", "sessions", _, "artifacts"]
            | ["api", "studio-ai", "comic-director", "sessions", _, "approval"]
            | ["api", "studio-ai", "comic-director", "sessions", _, "approve"]
    )
}

pub(super) fn require_user_and_sid(ctx: &RequestContext, sid: Option<&str>) -> Result<String, ApiError> {
    let uid = require_session_user_id(ctx, Some("COMIC_DIRECTOR_LOGIN_REQUIRED"), "AI 코믹 디렉터 기능을 사용하려면 로그인이 필요해요.")?.to_string();
    if let Some(id) = sid {
        if !is_safe_identifier(id, 160) {
            return Err(ApiError::bad_request("sessionId 형식이 올바르지 않아요."));
        }
    }
    Ok(uid)
}

pub(super) fn parse_payload_obj(val: Option<&Value>, name: &str) -> Result<Value, ApiError> {
    let v = match val {
        None => crate::http_types::json_empty_object(),
        Some(Value::Object(_)) => val.cloned().unwrap_or_else(crate::http_types::json_empty_object),
        Some(_) => return Err(ApiError::bad_request(&format!("{name}는 JSON 객체여야 해요."))),
    };
    if serde_json::to_vec(&v).map_err(|_| ApiError::bad_request("JSON 직렬화에 실패했어요."))?.len() > MAX_PAYLOAD_BYTES {
        return Err(ApiError::bad_request("세션 데이터 크기가 2 MiB 상한을 초과했어요."));
    }
    Ok(v)
}

pub(super) fn parse_opt_id(val: Option<&Value>, name: &str) -> Result<Option<String>, ApiError> {
    match val {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() { Ok(None) } else if is_safe_identifier(t, 160) { Ok(Some(t.to_string())) } else { Err(ApiError::bad_request(&format!("{name} 형식이 올바르지 않아요."))) }
        }
        Some(_) => Err(ApiError::bad_request(&format!("{name}는 문자열이어야 해요."))),
    }
}

pub(super) fn parse_opt_enum(val: Option<&Value>, allowed: &[&str], name: &str) -> Result<Option<String>, ApiError> {
    match val {
        None => Ok(None),
        Some(v) => v.as_str().filter(|s| allowed.contains(s)).map(|s| Some(s.to_string())).ok_or_else(|| ApiError::bad_request(&format!("올바르지 않은 {name}예요."))),
    }
}

pub(super) fn parse_opt_u64(val: Option<&Value>, name: &str, min: u64, max: u64) -> Result<Option<u64>, ApiError> {
    match val {
        None => Ok(None),
        Some(v) => v.as_u64().filter(|&n| (min..=max).contains(&n)).map(Some).ok_or_else(|| ApiError::bad_request(&format!("{name}은 {min}~{max} 정수여야 해요."))),
    }
}

pub(super) fn parse_opt_text(val: Option<&Value>, name: &str, max_chars: usize) -> Result<Option<String>, ApiError> {
    match val {
        None => Ok(None),
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() || t.chars().count() > max_chars { Err(ApiError::bad_request(&format!("{name}은 1~{max_chars}자여야 해요."))) } else { Ok(Some(t.to_string())) }
        }
        Some(_) => Err(ApiError::bad_request(&format!("{name}은 문자열이어야 해요."))),
    }
}

fn check_owner<'a>(cd: &'a ComicDirectorLedger, sid: &str, uid: &str, staff_read: bool) -> Result<&'a ComicDirectorSession, ApiError> {
    let sess = cd.sessions.get(sid).ok_or_else(|| ApiError::not_found("AI 코믹 디렉터 세션을 찾을 수 없어요."))?;
    if sess.user_id != uid && !staff_read {
        return Err(ApiError::forbidden("이 AI 코믹 디렉터 세션에 접근할 권한이 없어요."));
    }
    Ok(sess)
}

fn job_view(job: &ComicJob, now_ms: u64) -> ComicJob {
    let mut copy = job.clone();
    if copy.status == "running" && copy.lease_expires_at.as_deref().and_then(parse_iso8601_ms).is_some_and(|ms| ms <= now_ms as i64) {
        copy.status = "unknown".to_string();
    }
    copy
}

fn active_approval(cd: &ComicDirectorLedger, sid: &str, rev: u64) -> Option<ComicApproval> {
    cd.approvals.get(sid)?.iter().rev().find(|a| a.status == "active" && a.session_revision == rev).cloned()
}

fn supersede_approvals(cd: &mut ComicDirectorLedger, sid: &str, now_iso: &str) {
    if let Some(list) = cd.approvals.get_mut(sid) {
        for a in list.iter_mut().filter(|a| a.status == "active") {
            a.status = "superseded".to_string();
            a.superseded_at = Some(now_iso.to_string());
        }
    }
}

fn push_event(cd: &mut ComicDirectorLedger, sid: &str, jid: &str, ev_type: String, payload: Value, now_iso: String) {
    let evs = cd.job_events.entry(sid.to_string()).or_default();
    if evs.len() >= MAX_JOB_EVENTS_PER_SESSION { return; }
    let seq = evs.iter().filter(|e| e.job_id == jid).map(|e| e.sequence).max().unwrap_or(0) + 1;
    evs.push(ComicJobEvent {
        id: format!("cje_{}", random_uuid_v4()), job_id: jid.to_string(),
        session_id: sid.to_string(), sequence: seq, r#type: ev_type, payload, created_at: now_iso,
    });
}

fn to_val<T: Serialize>(v: &T) -> Value { serde_json::to_value(v).unwrap_or_else(|_| crate::http_types::json_empty_object()) }

fn handle_sessions(state: &CoreState, ledger: &Mutex<StudioAiLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, None)?;
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        let limit = match req.query_first("limit") {
            None => 20,
            Some(r) => r.trim().parse::<usize>().ok().filter(|&n| (1..=100).contains(&n)).ok_or_else(|| ApiError::bad_request("limit은 1~100 정수여야 해요."))?,
        };
        let payload = run_ledger(state, ledger, true, |guard| {
            let mut list: Vec<&ComicDirectorSession> = guard.comic_director.sessions.values().filter(|s| s.user_id == uid).collect();
            list.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then_with(|| a.id.cmp(&b.id)));
            list.truncate(limit);
            Ok(json!(list))
        })?;
        return Ok(json_no_store(200, &payload));
    }
    let body = parse_optional_json_object(&req.body, "세션 생성 요청 본문이 올바르지 않아요.")?;
    let (cid, wid, rid) = (parse_opt_id(body.get("id"), "id")?, parse_opt_id(body.get("workId"), "workId")?, parse_opt_id(body.get("remixSourceWorkId"), "remixSourceWorkId")?);
    if wid.is_some() && rid.is_some() { return Err(ApiError::bad_request("세션은 workId와 remixSourceWorkId를 동시에 가질 수 없어요.")); }
    let title = parse_opt_text(body.get("title"), "title", 240)?.unwrap_or_else(|| "AI 코믹 디렉터 세션".to_string());
    let stage = parse_opt_enum(body.get("stage"), STAGES, "stage")?.unwrap_or_else(|| "brief".to_string());
    let status = parse_opt_enum(body.get("status"), STATUSES, "status")?.unwrap_or_else(|| "draft".to_string());
    let base_rev = match body.get("baseDocumentRevision") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if s.trim().is_empty() => None,
        v => parse_opt_text(v, "baseDocumentRevision", 200)?,
    };
    let payload_val = parse_payload_obj(body.get("payload"), "payload")?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let sid = cid.unwrap_or_else(|| format!("cds_{}", random_uuid_v4()));
    let created = run_ledger(state, ledger, false, |guard| {
        let cd = &mut guard.comic_director;
        if cd.sessions.contains_key(&sid) { return Err(ApiError::conflict("SESSION_ALREADY_EXISTS", "이미 존재하는 세션 식별자예요.", None)); }
        if cd.sessions.values().filter(|s| s.user_id == uid).count() >= MAX_SESSIONS_PER_USER || cd.sessions.len() >= MAX_TOTAL_SESSIONS {
            return Err(ApiError::bad_request("생성 가능한 코믹 디렉터 세션 상한(256개)에 도달했어요."));
        }
        let rec = ComicDirectorSession {
            id: sid.clone(), user_id: uid.clone(), work_id: wid, remix_source_work_id: rid, title, stage, status,
            revision: 1, base_document_revision: base_rev, payload: payload_val, created_at: now_iso.clone(), updated_at: now_iso,
        };
        let out = to_val(&rec);
        cd.sessions.insert(sid, rec);
        guard.revision = guard.revision.saturating_add(1);
        Ok(out)
    })?;
    Ok(json_no_store(201, &created))
}

fn handle_session_item(state: &CoreState, ledger: &Mutex<StudioAiLedger>, req: &HttpRequest, ctx: &RequestContext, sid: &str) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, Some(sid))?;
    let staff = is_staff_actor(state, ctx);
    match req.method {
        HttpMethod::Get | HttpMethod::Head => {
            let now_ms = unix_timestamp_ms();
            let payload = run_ledger(state, ledger, true, |guard| {
                let cd = &guard.comic_director;
                let sess = check_owner(cd, sid, &uid, staff)?;
                let mut bibles = cd.visual_bibles.get(sid).cloned().unwrap_or_default();
                bibles.sort_by_key(|a| std::cmp::Reverse(a.revision));
                let jobs: Vec<ComicJob> = cd.jobs.get(sid).map(|l| l.iter().rev().map(|j| job_view(j, now_ms)).collect()).unwrap_or_default();
                Ok(json!({ "session": sess, "visualBibleRevisions": bibles, "jobs": jobs, "artifacts": cd.artifacts.get(sid).cloned().unwrap_or_default(), "approval": active_approval(cd, sid, sess.revision) }))
            })?;
            Ok(json_no_store(200, &payload))
        }
        HttpMethod::Patch => {
            let body = parse_json_object(&req.body, "세션 수정 요청 본문이 올바르지 않아요.")?;
            let exp_rev = parse_opt_u64(body.get("expectedRevision"), "expectedRevision", 1, i32::MAX as u64)?;
            let next_title = parse_opt_text(body.get("title"), "title", 240)?;
            let next_stage = parse_opt_enum(body.get("stage"), STAGES, "stage")?;
            let next_status = parse_opt_enum(body.get("status"), STATUSES, "status")?;
            let next_payload = body.get("payload").map(|v| parse_payload_obj(Some(v), "payload")).transpose()?;
            let has_base = body.contains_key("baseDocumentRevision");
            let next_base = if has_base {
                match body.get("baseDocumentRevision") {
                    None | Some(Value::Null) => None,
                    Some(Value::String(s)) if s.trim().is_empty() => None,
                    v => parse_opt_text(v, "baseDocumentRevision", 200)?,
                }
            } else { None };
            let now_iso = format_iso8601_utc(unix_timestamp_ms());
            let updated = run_ledger(state, ledger, false, |guard| {
                let cd = &mut guard.comic_director;
                let mut next = check_owner(cd, sid, &uid, false)?.clone();
                if exp_rev.is_some_and(|exp| next.revision != exp) {
                    return Err(ApiError::conflict("SESSION_REVISION_CONFLICT", "세션이 다른 화면에서 변경됐어요.", Some(json!({ "currentRevision": next.revision, "currentSession": next }))));
                }
                if let Some(t) = next_title { next.title = t; }
                if let Some(s) = next_stage { next.stage = s; }
                if let Some(st) = next_status { next.status = st; }
                if has_base { next.base_document_revision = next_base; }
                if let Some(p) = next_payload { next.payload = p; }
                next.revision = next.revision.saturating_add(1);
                next.updated_at = now_iso.clone();
                let out = to_val(&next);
                cd.sessions.insert(sid.to_string(), next);
                supersede_approvals(cd, sid, &now_iso);
                guard.revision = guard.revision.saturating_add(1);
                Ok(out)
            })?;
            Ok(json_no_store(200, &updated))
        }
        HttpMethod::Delete => {
            let deleted = run_ledger(state, ledger, false, |guard| {
                let cd = &mut guard.comic_director;
                let _ = check_owner(cd, sid, &uid, false)?;
                cd.sessions.remove(sid);
                cd.visual_bibles.remove(sid);
                cd.jobs.remove(sid);
                cd.job_events.remove(sid);
                cd.artifacts.remove(sid);
                cd.approvals.remove(sid);
                guard.revision = guard.revision.saturating_add(1);
                Ok(json!({ "deleted": true, "sessionId": sid }))
            })?;
            Ok(json_no_store(200, &deleted))
        }
        _ => Err(ApiError::not_found("Cannot handle route")),
    }
}

fn handle_visual_bible(state: &CoreState, ledger: &Mutex<StudioAiLedger>, req: &HttpRequest, ctx: &RequestContext, sid: &str) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, Some(sid))?;
    let staff = is_staff_actor(state, ctx);
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        let list = run_ledger(state, ledger, true, |guard| {
            let cd = &guard.comic_director;
            let _ = check_owner(cd, sid, &uid, staff)?;
            let mut revs = cd.visual_bibles.get(sid).cloned().unwrap_or_default();
            revs.sort_by_key(|a| std::cmp::Reverse(a.revision));
            Ok(json!(revs))
        })?;
        return Ok(json_no_store(200, &list));
    }
    let body = parse_json_object(&req.body, "작품 기준 저장 요청 본문이 올바르지 않아요.")?;
    let exp_rev = parse_opt_u64(body.get("expectedSessionRevision"), "expectedSessionRevision", 1, i32::MAX as u64)?;
    let status = parse_opt_enum(body.get("status"), BIBLE_STATUSES, "status")?.unwrap_or_else(|| "draft".to_string());
    let payload_val = if body.contains_key("payload") { parse_payload_obj(body.get("payload"), "payload")? } else { parse_payload_obj(Some(&Value::Object(body)), "payload")? };
    let digest = sha256_hex(payload_val.to_string().as_bytes());
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let http_status = if req.method == HttpMethod::Post { 201 } else { 200 };
    let published = run_ledger(state, ledger, false, |guard| {
        let cd = &mut guard.comic_director;
        let mut next_sess = check_owner(cd, sid, &uid, false)?.clone();
        if exp_rev.is_some_and(|exp| next_sess.revision != exp) {
            return Err(ApiError::conflict("SESSION_REVISION_CONFLICT", "세션이 변경되어 작품 기준을 게시하지 못했어요.", Some(json!({ "currentRevision": next_sess.revision, "currentSession": next_sess }))));
        }
        let revs = cd.visual_bibles.entry(sid.to_string()).or_default();
        if revs.len() >= MAX_ITEMS_PER_SESSION { return Err(ApiError::bad_request("세션당 작품 기준 버전 상한(128개)에 도달했어요.")); }
        let next_rev = revs.iter().map(|r| r.revision).max().unwrap_or(0) + 1;
        let mut bible_payload = payload_val;
        if let Some(obj) = bible_payload.as_object_mut() {
            obj.insert("revision".into(), json!(next_rev));
            obj.insert("status".into(), json!(status));
            obj.insert("updatedAt".into(), json!(now_iso));
        }
        let rev_rec = VisualBibleRevision {
            id: format!("vbr_{}", random_uuid_v4()), session_id: sid.to_string(),
            revision: next_rev, status, source_digest: digest, payload: bible_payload.clone(), created_at: now_iso.clone(),
        };
        revs.push(rev_rec.clone());
        if let Some(obj) = next_sess.payload.as_object_mut() {
            obj.insert("visualBible".into(), bible_payload);
            obj.insert("approval".into(), Value::Null);
        }
        next_sess.revision = next_sess.revision.saturating_add(1);
        next_sess.updated_at = now_iso.clone();
        cd.sessions.insert(sid.to_string(), next_sess.clone());
        supersede_approvals(cd, sid, &now_iso);
        guard.revision = guard.revision.saturating_add(1);
        Ok(json!({ "id": rev_rec.id, "sessionId": rev_rec.session_id, "revision": rev_rec.revision, "status": rev_rec.status, "sourceDigest": rev_rec.source_digest, "payload": rev_rec.payload, "createdAt": rev_rec.created_at, "session": next_sess }))
    })?;
    Ok(json_no_store(http_status, &published))
}

fn handle_jobs(state: &CoreState, ledger: &Mutex<StudioAiLedger>, req: &HttpRequest, ctx: &RequestContext, sid: &str, jid_opt: Option<&str>, events_only: bool) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, Some(sid))?;
    if jid_opt.is_some_and(|j| !is_safe_identifier(j, 160)) { return Err(ApiError::bad_request("jobId 형식이 올바르지 않아요.")); }
    let (staff, now_ms) = (is_staff_actor(state, ctx), unix_timestamp_ms());
    if events_only {
        let after = req.query_first("after").map(|r| r.trim().parse::<u64>().map_err(|_| ApiError::bad_request("after는 0 이상의 정수여야 해요."))).transpose()?.unwrap_or(0);
        let list = run_ledger(state, ledger, true, |guard| {
            let cd = &guard.comic_director;
            let _ = check_owner(cd, sid, &uid, staff)?;
            if let Some(jid) = jid_opt {
                if !cd.jobs.get(sid).is_some_and(|js| js.iter().any(|j| j.id == jid)) { return Err(ApiError::not_found("AI 코믹 디렉터 작업을 찾을 수 없어요.")); }
            }
            let evs: Vec<&ComicJobEvent> = cd.job_events.get(sid).map(|l| l.iter().filter(|e| e.sequence > after && jid_opt.is_none_or(|jid| e.job_id == jid)).take(500).collect()).unwrap_or_default();
            Ok(json!(evs))
        })?;
        return Ok(json_no_store(200, &list));
    }
    match (&req.method, jid_opt) {
        (HttpMethod::Get | HttpMethod::Head, None) => {
            let list = run_ledger(state, ledger, true, |guard| {
                let cd = &guard.comic_director;
                let _ = check_owner(cd, sid, &uid, staff)?;
                Ok(json!(cd.jobs.get(sid).map(|js| js.iter().rev().map(|j| job_view(j, now_ms)).collect::<Vec<_>>()).unwrap_or_default()))
            })?;
            Ok(json_no_store(200, &list))
        }
        (HttpMethod::Get | HttpMethod::Head, Some(jid)) => {
            let job = run_ledger(state, ledger, true, |guard| {
                let cd = &guard.comic_director;
                let _ = check_owner(cd, sid, &uid, staff)?;
                let found = cd.jobs.get(sid).and_then(|js| js.iter().find(|j| j.id == jid)).map(|j| job_view(j, now_ms))
                    .ok_or_else(|| ApiError::not_found("AI 코믹 디렉터 작업을 찾을 수 없어요."))?;
                Ok(to_val(&found))
            })?;
            Ok(json_no_store(200, &job))
        }
        (HttpMethod::Post, None) => {
            let body = parse_json_object(&req.body, "작업 생성 요청 본문이 올바르지 않아요.")?;
            let op_id = parse_opt_id(body.get("operationId"), "operationId")?.unwrap_or_else(|| format!("op_{}", random_uuid_v4()));
            let kind = parse_opt_enum(body.get("kind"), JOB_KINDS, "kind")?.ok_or_else(|| ApiError::bad_request("지원하지 않는 작업 kind예요."))?;
            let progress_total = parse_opt_u64(body.get("progressTotal"), "progressTotal", 0, 100_000)?.unwrap_or(0);
            let lease_ms = parse_opt_u64(body.get("leaseMs"), "leaseMs", 5_000, 300_000)?.unwrap_or(120_000);
            let payload_val = parse_payload_obj(body.get("payload"), "payload")?;
            let (now_iso, lease_iso) = (format_iso8601_utc(now_ms), format_iso8601_utc(now_ms.saturating_add(lease_ms)));
            let created = run_ledger(state, ledger, false, |guard| {
                let cd = &mut guard.comic_director;
                let _ = check_owner(cd, sid, &uid, false)?;
                let jobs = cd.jobs.entry(sid.to_string()).or_default();
                if let Some(ex) = jobs.iter().find(|j| j.operation_id == op_id) { return Ok(to_val(ex)); }
                if jobs.len() >= MAX_ITEMS_PER_SESSION { return Err(ApiError::bad_request("세션당 작업 상한(128개)에 도달했어요.")); }
                let job = ComicJob {
                    id: format!("cdj_{}", random_uuid_v4()), session_id: sid.to_string(), operation_id: op_id,
                    kind: kind.clone(), status: "queued".to_string(), progress_done: 0, progress_total, payload: payload_val,
                    result: None, error: None, lease_expires_at: Some(lease_iso), created_at: now_iso.clone(), updated_at: now_iso.clone(),
                };
                let (jid, out) = (job.id.clone(), to_val(&job));
                jobs.push(job);
                push_event(cd, sid, &jid, "job.queued".to_string(), json!({ "kind": kind }), now_iso);
                guard.revision = guard.revision.saturating_add(1);
                Ok(out)
            })?;
            Ok(json_no_store(201, &created))
        }
        (HttpMethod::Patch, Some(jid)) => {
            let body = parse_json_object(&req.body, "작업 수정 요청 본문이 올바르지 않아요.")?;
            let next_status = parse_opt_enum(body.get("status"), JOB_STATUSES, "status")?;
            let next_done = parse_opt_u64(body.get("progressDone"), "progressDone", 0, 100_000)?;
            let next_total = parse_opt_u64(body.get("progressTotal"), "progressTotal", 0, 100_000)?;
            let next_lease: Option<Option<String>> = match body.get("leaseMs") {
                None => None,
                Some(Value::Null) => Some(None),
                Some(v) => {
                    let ms = parse_opt_u64(Some(v), "leaseMs", 5_000, 300_000)?.unwrap();
                    Some(Some(format_iso8601_utc(now_ms.saturating_add(ms))))
                }
            };
            let next_result: Option<Option<Value>> = match body.get("result") {
                None => None,
                Some(Value::Null) => Some(None),
                Some(rv) => Some(Some(parse_payload_obj(Some(rv), "result")?)),
            };
            let event_type = parse_opt_text(body.get("eventType"), "eventType", 80)?;
            let event_payload = parse_payload_obj(body.get("eventPayload"), "eventPayload")?;
            let now_iso = format_iso8601_utc(now_ms);
            let updated = run_ledger(state, ledger, false, |guard| {
                let cd = &mut guard.comic_director;
                let _ = check_owner(cd, sid, &uid, false)?;
                let job = cd.jobs.get_mut(sid).and_then(|js| js.iter_mut().find(|j| j.id == jid))
                    .ok_or_else(|| ApiError::not_found("AI 코믹 디렉터 작업을 찾을 수 없어요."))?;
                let eff_done = next_done.unwrap_or(job.progress_done);
                let eff_total = next_total.unwrap_or(job.progress_total);
                if eff_done > eff_total {
                    return Err(ApiError::conflict(
                        "JOB_PROGRESS_INVALID",
                        "완료 작업 수는 전체 작업 수보다 클 수 없어요.",
                        None,
                    ));
                }
                if let Some(st) = next_status { job.status = st; }
                job.progress_done = eff_done;
                job.progress_total = eff_total;
                if let Some(res) = next_result { job.result = res; }
                if let Some(ev) = body.get("error") { job.error = ev.as_str().map(|s| s.chars().take(4_000).collect()); }
                if let Some(lease) = next_lease { job.lease_expires_at = lease; }
                job.updated_at = now_iso.clone();
                let out = to_val(&*job);
                if let Some(et) = event_type { push_event(cd, sid, jid, et, event_payload, now_iso); }
                guard.revision = guard.revision.saturating_add(1);
                Ok(out)
            })?;
            Ok(json_no_store(200, &updated))
        }
        _ => Err(ApiError::not_found("Cannot handle route")),
    }
}

fn handle_artifacts(state: &CoreState, ledger: &Mutex<StudioAiLedger>, req: &HttpRequest, ctx: &RequestContext, sid: &str) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, Some(sid))?;
    let staff = is_staff_actor(state, ctx);
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        let list = run_ledger(state, ledger, true, |guard| {
            let cd = &guard.comic_director;
            let _ = check_owner(cd, sid, &uid, staff)?;
            Ok(json!(cd.artifacts.get(sid).cloned().unwrap_or_default()))
        })?;
        return Ok(json_no_store(200, &list));
    }
    let body = parse_json_object(&req.body, "산출물 생성 요청 본문이 올바르지 않아요.")?;
    let kind = parse_opt_enum(body.get("kind"), ARTIFACT_KINDS, "kind")?.ok_or_else(|| ApiError::bad_request("지원하지 않는 산출물 kind예요."))?;
    let (pid, parent, asset) = (parse_opt_id(body.get("panelId"), "panelId")?, parse_opt_id(body.get("parentArtifactId"), "parentArtifactId")?, parse_opt_id(body.get("assetId"), "assetId")?);
    let payload_val = parse_payload_obj(body.get("payload"), "payload")?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let created = run_ledger(state, ledger, false, |guard| {
        let cd = &mut guard.comic_director;
        let _ = check_owner(cd, sid, &uid, false)?;
        let list = cd.artifacts.entry(sid.to_string()).or_default();
        if list.len() >= MAX_ITEMS_PER_SESSION { return Err(ApiError::bad_request("세션당 산출물 상한(128개)에 도달했어요.")); }
        let rec = ComicArtifact { id: format!("cda_{}", random_uuid_v4()), session_id: sid.to_string(), panel_id: pid, parent_artifact_id: parent, kind, asset_id: asset, payload: payload_val, created_at: now_iso };
        let out = to_val(&rec);
        list.push(rec);
        guard.revision = guard.revision.saturating_add(1);
        Ok(out)
    })?;
    Ok(json_no_store(201, &created))
}

fn handle_approval(state: &CoreState, ledger: &Mutex<StudioAiLedger>, req: &HttpRequest, ctx: &RequestContext, sid: &str, post_status: u16) -> Result<HttpResponse, ApiError> {
    let uid = require_user_and_sid(ctx, Some(sid))?;
    let staff = is_staff_actor(state, ctx);
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        let current = run_ledger(state, ledger, true, |guard| {
            let cd = &guard.comic_director;
            let sess = check_owner(cd, sid, &uid, staff)?;
            Ok(json!(active_approval(cd, sid, sess.revision)))
        })?;
        return Ok(json_no_store(200, &current));
    }
    let body = parse_optional_json_object(&req.body, "승인 요청 본문이 올바르지 않아요.")?;
    let exp_rev = parse_opt_u64(body.get("expectedRevision"), "expectedRevision", 1, i32::MAX as u64)?;
    let explicit_digest = parse_opt_text(body.get("candidateDigest"), "candidateDigest", 128)?;
    let payload_val = parse_payload_obj(body.get("payload"), "payload")?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let approved = run_ledger(state, ledger, false, |guard| {
        let cd = &mut guard.comic_director;
        let sess = check_owner(cd, sid, &uid, false)?.clone();
        if exp_rev.is_some_and(|exp| sess.revision != exp) {
            return Err(ApiError::conflict("APPROVAL_REVISION_CONFLICT", "검수 기준이 바뀌었어요.", Some(json!({ "currentRevision": sess.revision }))));
        }
        let digest = explicit_digest.unwrap_or_else(|| sha256_hex(sess.payload.to_string().as_bytes()));
        supersede_approvals(cd, sid, &now_iso);
        let list = cd.approvals.entry(sid.to_string()).or_default();
        if let Some(ex) = list.iter_mut().find(|a| a.session_revision == sess.revision && a.candidate_digest == digest) {
            ex.status = "active".to_string();
            ex.superseded_at = None;
            ex.payload = payload_val;
            let out = to_val(&*ex);
            guard.revision = guard.revision.saturating_add(1);
            return Ok(out);
        }
        if list.len() >= MAX_ITEMS_PER_SESSION { list.remove(0); }
        let rec = ComicApproval {
            id: format!("cdp_{}", random_uuid_v4()), session_id: sid.to_string(), session_revision: sess.revision,
            candidate_digest: digest, status: "active".to_string(), payload: payload_val, created_at: now_iso, superseded_at: None,
        };
        let out = to_val(&rec);
        list.push(rec);
        guard.revision = guard.revision.saturating_add(1);
        Ok(out)
    })?;
    Ok(json_no_store(post_status, &approved))
}

pub(super) fn handle(state: &CoreState, ledger: &Mutex<StudioAiLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<Option<HttpResponse>, ApiError> {
    if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        return super::pg17_comic_director::handle(state, req, ctx);
    }
    let (lower, orig) = (path_segments(&req.normalized_lower_path), path_segments(&req.path));
    if lower.len() != orig.len() { return Ok(None); }
    match (&req.method, lower.as_slice()) {
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions"]) => handle_sessions(state, ledger, req, ctx).map(Some),
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Patch | HttpMethod::Delete, ["api", "studio-ai", "comic-director", "sessions", _]) => handle_session_item(state, ledger, req, ctx, orig[4]).map(Some),
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Put | HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions", _, "visual-bible"]) => handle_visual_bible(state, ledger, req, ctx, orig[4]).map(Some),
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions", _, "jobs"]) => handle_jobs(state, ledger, req, ctx, orig[4], None, false).map(Some),
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Patch, ["api", "studio-ai", "comic-director", "sessions", _, "jobs", _]) => handle_jobs(state, ledger, req, ctx, orig[4], Some(orig[6]), false).map(Some),
        (HttpMethod::Get | HttpMethod::Head, ["api", "studio-ai", "comic-director", "sessions", _, "jobs", _, "events"]) => handle_jobs(state, ledger, req, ctx, orig[4], Some(orig[6]), true).map(Some),
        (HttpMethod::Get | HttpMethod::Head, ["api", "studio-ai", "comic-director", "sessions", _, "job-events"]) => handle_jobs(state, ledger, req, ctx, orig[4], None, true).map(Some),
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions", _, "artifacts"]) => handle_artifacts(state, ledger, req, ctx, orig[4]).map(Some),
        (HttpMethod::Get | HttpMethod::Head | HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions", _, "approval"]) => handle_approval(state, ledger, req, ctx, orig[4], 201).map(Some),
        (HttpMethod::Post, ["api", "studio-ai", "comic-director", "sessions", _, "approve"]) => handle_approval(state, ledger, req, ctx, orig[4], 200).map(Some),
        _ => Ok(None),
    }
}
