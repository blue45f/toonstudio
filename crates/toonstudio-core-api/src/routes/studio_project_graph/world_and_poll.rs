//! 공간 투표(2) 및 가상 월드 발행(2) 순수 Rust 원장 핸들러.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{
    canonical_sha256, cap_map, idem_conflict, is_read_method, is_sha256_hex, is_studio_entity_id,
    is_uuid, new_id, no_store_json, now_iso, parse_json_object, require_entity_id,
    require_idempotency_key, resolve_actor, resolve_work_access, with_ledger, ActorInfo,
    StudioProjectGraphLedger, WorkAccess, CACHE_POLL_NO_STORE,
};
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const MAX_WORLD_MANIFEST_BYTES: usize = 2 * 1024 * 1024;
const MAX_WORLD_RECEIPTS: usize = 4_096;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct SpacePollVote {
    pub option_index: usize,
    pub voter_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct SpacePollRecord {
    pub id: String,
    pub work_id: String,
    pub world: String,
    pub question: String,
    pub options: Vec<String>,
    pub anonymous: bool,
    pub closed: bool,
    pub created_by: String,
    pub creator_name: String,
    pub created_at_ms: u64,
    pub deadline_ms: Option<u64>,
    pub request_hash: String,
    pub votes: BTreeMap<String, SpacePollVote>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct WorldPublicationRecord {
    pub work_id: String,
    pub project_id: String,
    pub artifact_id: String,
    pub revision_id: String,
    pub previous_published_revision_id: Option<String>,
    pub content_hash: String,
    pub sequence: u64,
    pub published_by: String,
    pub published_at: String,
    pub manifest: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct WorldPublishReceipt {
    pub request_hash: String,
    pub publication: WorldPublicationRecord,
}

pub(super) fn validate_ledger(ledger: &StudioProjectGraphLedger) -> bool {
    ledger.space_polls.values().all(|p| {
        !p.id.is_empty()
            && !p.question.is_empty()
            && (2..=6).contains(&p.options.len())
            && p.votes.values().all(|v| v.option_index < p.options.len())
    }) && ledger.world_publications.iter().all(|(wid, w)| {
        wid == &w.work_id
            && is_studio_entity_id(&w.work_id)
            && is_sha256_hex(&w.content_hash)
            && w.sequence >= 1
            && w.manifest.is_object()
    }) && ledger.world_publish_receipts.len() <= MAX_WORLD_RECEIPTS
}

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (m, ["works", _, "space-poll"]) if is_read_method(m) => {
            get_space_poll(state, ledger, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "space-poll"]) => {
            mutate_space_poll(state, ledger, req, ctx, sub_o[1]).map(Some)
        }
        (m, ["works", _, "world"]) if is_read_method(m) => {
            get_world_publication(state, ledger, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["works", _, "world", "publish"]) => {
            publish_world(state, ledger, req, ctx, sub_o[1]).map(Some)
        }
        _ => Ok(None),
    }
}

pub(super) fn publication_dto(p: &WorldPublicationRecord) -> Value {
    json!({
        "contract": "studio-world-publication-v1", "workId": p.work_id,
        "projectId": p.project_id, "artifactId": p.artifact_id,
        "revisionId": p.revision_id, "previousPublishedRevisionId": p.previous_published_revision_id,
        "contentHash": p.content_hash, "sequence": p.sequence,
        "publishedBy": p.published_by, "publishedAt": p.published_at, "manifest": p.manifest,
    })
}

pub(super) fn effective_work_access(
    state: &CoreState,
    ledger: &StudioProjectGraphLedger,
    actor: &ActorInfo,
    work_id: &str,
) -> Result<WorkAccess, ApiError> {
    if let Some(access) = resolve_work_access(state, actor, work_id)? {
        return Ok(access);
    }
    match ledger.work_owners.get(work_id) {
        Some(owner) if owner != &actor.id && !actor.is_admin => Ok(WorkAccess::NONE),
        _ => Ok(WorkAccess::ALL),
    }
}

fn poll_key(work_id: &str, world: &str) -> String { format!("{work_id}\0{world}") }

fn poll_snapshot_dto(
    poll: Option<&SpacePollRecord>,
    actor_id: &str,
    access: WorkAccess,
    now_ms: u64,
) -> Value {
    let can_create = access.edit;
    let Some(p) = poll else {
        return json!({ "canCreate": can_create, "canClose": false, "canVote": false, "didVote": false, "poll": Value::Null });
    };
    let open = !p.closed && p.deadline_ms.is_none_or(|dl| dl > now_ms);
    let did_vote = p.votes.contains_key(actor_id);
    let options: Vec<Value> = p.options.iter().enumerate().map(|(idx, text)| {
        let mut voters: Vec<&str> = p.votes.values().filter(|v| v.option_index == idx).map(|v| v.voter_name.as_str()).collect();
        let count = voters.len();
        if p.anonymous { voters.clear(); } else { voters.sort_unstable(); }
        json!({ "text": text, "count": count, "voters": voters })
    }).collect();
    json!({
        "canCreate": can_create,
        "canClose": open && (access.manage || (can_create && p.created_by == actor_id)),
        "canVote": access.comment && open && !did_vote,
        "didVote": did_vote,
        "poll": {
            "id": p.id, "question": p.question, "anonymous": p.anonymous, "closed": p.closed,
            "createdByName": p.creator_name, "createdAt": p.created_at_ms,
            "deadlineMs": p.deadline_ms, "options": options,
        },
    })
}

pub(super) fn validate_world_scope(raw: &str) -> Result<String, ApiError> {
    let t = raw.trim();
    if t.is_empty() || t.chars().count() > 256 {
        return Err(ApiError::bad_request("world 값은 1~256자여야 해요."));
    }
    Ok(t.into())
}

fn get_space_poll(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let wid = require_entity_id(raw_wid, "workId")?;
    let world = match req.query_first("world") {
        None => "default".into(),
        Some(r) => validate_world_scope(r)?,
    };
    let now_ms = unix_timestamp_ms();
    let dto = with_ledger(state, ledger, true, |data| {
        let access = effective_work_access(state, data, &actor, wid)?;
        if !access.view { return Err(ApiError::forbidden("이 작품의 투표를 열 권한이 없어요.")); }
        Ok(poll_snapshot_dto(data.space_polls.get(&poll_key(wid, &world)), &actor.id, access, now_ms))
    })?;
    let mut res = HttpResponse::json(200, &dto);
    res.set_header("Cache-Control", CACHE_POLL_NO_STORE);
    Ok(res)
}

fn mutate_space_poll(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let wid = require_entity_id(raw_wid, "workId")?;
    let body = parse_json_object(req)?;
    let world = validate_world_scope(body.get("world").and_then(Value::as_str).unwrap_or("default"))?;
    let action = body.get("action").and_then(Value::as_str)
        .filter(|a| matches!(*a, "create" | "vote" | "close"))
        .ok_or_else(|| ApiError::bad_request("action은 create, vote, close 중 하나여야 해요."))?
        .to_string();
    let now_ms = unix_timestamp_ms();
    let req_hash = canonical_sha256(&Value::Object(body.clone()));

    let dto = with_ledger(state, ledger, false, |data| {
        let access = effective_work_access(state, data, &actor, wid)?;
        if !access.view { return Err(ApiError::forbidden("이 작품의 투표에 접근할 권한이 없어요.")); }
        let key = poll_key(wid, &world);
        match action.as_str() {
            "create" => {
                if !access.edit { return Err(ApiError::forbidden("투표를 만들 권한이 없어요.")); }
                let poll_id = match body.get("id") {
                    None => random_uuid_v4(),
                    Some(v) => v.as_str().filter(|s| is_uuid(s)).ok_or_else(|| ApiError::bad_request("poll id는 UUID 형식이어야 해요."))?.into(),
                };
                let prev_id = match body.get("previousId") {
                    None | Some(Value::Null) => None,
                    Some(v) => Some(v.as_str().filter(|s| is_uuid(s)).ok_or_else(|| ApiError::bad_request("previousId는 UUID 형식이어야 해요."))?.to_string()),
                };
                let question = body.get("question").and_then(Value::as_str).map(str::trim)
                    .filter(|s| !s.is_empty() && s.chars().count() <= 200)
                    .ok_or_else(|| ApiError::bad_request("question은 1~200자여야 해요."))?.to_string();
                let raw_opts = body.get("options").and_then(Value::as_array).filter(|a| (2..=6).contains(&a.len()))
                    .ok_or_else(|| ApiError::bad_request("options는 2~6개의 항목이어야 해요."))?;
                let (mut seen, mut options) = (BTreeSet::new(), Vec::with_capacity(raw_opts.len()));
                for item in raw_opts {
                    let t = item.as_str().map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 60)
                        .ok_or_else(|| ApiError::bad_request("각 선택지는 1~60자여야 해요."))?;
                    if !seen.insert(t.to_string()) { return Err(ApiError::bad_request("선택지는 중복될 수 없어요.")); }
                    options.push(t.into());
                }
                let anonymous = match body.get("anonymous") {
                    None => false,
                    Some(Value::Bool(b)) => *b,
                    _ => return Err(ApiError::bad_request("anonymous는 불리언이어야 해요.")),
                };
                let closes_in_ms = match body.get("closesInMs") {
                    None | Some(Value::Null) => None,
                    Some(v) => Some(v.as_u64().filter(|&ms| (1_000..=86_400_000).contains(&ms))
                        .ok_or_else(|| ApiError::bad_request("closesInMs는 1000~86400000 범위여야 해요."))?),
                };
                if let Some(ex) = data.space_polls.values().find(|p| p.id == poll_id) {
                    if ex.work_id == wid && ex.world == world && ex.created_by == actor.id && ex.request_hash == req_hash {
                        return Ok(poll_snapshot_dto(Some(ex), &actor.id, access, now_ms));
                    }
                    return Err(ApiError::conflict("space_poll_conflict", "같은 id의 투표가 이미 존재해요.", None));
                }
                if let Some(cur) = data.space_polls.get(&key) {
                    let cur_open = !cur.closed && cur.deadline_ms.is_none_or(|dl| dl > now_ms);
                    if (body.contains_key("previousId") && prev_id.as_deref() != Some(cur.id.as_str())) || cur_open {
                        return Err(ApiError::conflict("space_poll_conflict", "진행 중인 투표가 있거나 변경됐어요.", None));
                    }
                } else if prev_id.is_some() {
                    return Err(ApiError::conflict("space_poll_conflict", "이전 투표가 일치하지 않아요.", None));
                }
                data.work_owners.entry(wid.into()).or_insert_with(|| actor.id.clone());
                data.space_polls.insert(key.clone(), SpacePollRecord {
                    id: poll_id, work_id: wid.into(), world: world.clone(), question, options, anonymous,
                    closed: false, created_by: actor.id.clone(), creator_name: actor.display_name.clone(),
                    created_at_ms: now_ms, deadline_ms: closes_in_ms.map(|d| now_ms.saturating_add(d)),
                    request_hash: req_hash, votes: BTreeMap::new(),
                });
            }
            "vote" => {
                if !access.comment { return Err(ApiError::forbidden("투표할 권한이 없어요.")); }
                let idx = body.get("optionIndex").and_then(Value::as_u64).filter(|&i| i <= 5)
                    .ok_or_else(|| ApiError::bad_request("optionIndex가 올바르지 않아요."))? as usize;
                let cur = data.space_polls.get_mut(&key)
                    .ok_or_else(|| ApiError::conflict("space_poll_conflict", "진행 중인 투표가 없어요.", None))?;
                if body.get("id").and_then(Value::as_str).is_some_and(|e| cur.id != e) {
                    return Err(ApiError::conflict("space_poll_conflict", "투표가 변경됐어요.", None));
                }
                if idx >= cur.options.len() { return Err(ApiError::bad_request("optionIndex가 선택지 범위를 벗어났어요.")); }
                if cur.closed || cur.deadline_ms.is_some_and(|dl| dl <= now_ms) {
                    return Err(ApiError::conflict("space_poll_closed", "이미 마감된 투표예요.", None));
                }
                cur.votes.insert(actor.id.clone(), SpacePollVote { option_index: idx, voter_name: actor.display_name.clone() });
            }
            _ => {
                let cur = data.space_polls.get_mut(&key)
                    .ok_or_else(|| ApiError::conflict("space_poll_conflict", "진행 중인 투표가 없어요.", None))?;
                if body.get("id").and_then(Value::as_str).is_some_and(|e| cur.id != e) {
                    return Err(ApiError::conflict("space_poll_conflict", "투표가 변경됐어요.", None));
                }
                if !access.manage && !(access.edit && cur.created_by == actor.id) {
                    return Err(ApiError::forbidden("투표를 마감할 권한이 없어요."));
                }
                if cur.deadline_ms.is_none_or(|dl| dl > now_ms) { cur.closed = true; }
            }
        }
        Ok(poll_snapshot_dto(data.space_polls.get(&key), &actor.id, access, now_ms))
    })?;
    let mut res = HttpResponse::json(200, &dto);
    res.set_header("Cache-Control", CACHE_POLL_NO_STORE);
    Ok(res)
}

fn is_world_id(raw: &str) -> bool {
    let b = raw.as_bytes();
    (1..=64).contains(&b.len()) && b[0].is_ascii_alphanumeric()
        && b.iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

fn is_safe_asset_url(raw: &str) -> bool {
    if raw.is_empty() || raw.len() > 2_048 || raw.chars().any(|c| c == '\\' || (c as u32) < 32 || (c as u32) == 127) {
        return false;
    }
    if raw.starts_with('/') && !raw.starts_with("//") { return true; }
    raw.strip_prefix("https://").is_some_and(|r| {
        let auth = r.split('/').next().unwrap_or("");
        !auth.is_empty() && !auth.contains('@')
    })
}

fn rect_fields(o: &serde_json::Map<String, Value>) -> Option<(f64, f64, f64, f64)> {
    let (x, y, w, h) = (o.get("x")?.as_f64()?, o.get("y")?.as_f64()?, o.get("width")?.as_f64()?, o.get("height")?.as_f64()?);
    (x.is_finite() && y.is_finite() && w.is_finite() && h.is_finite() && x >= 0.0 && y >= 0.0 && w > 0.0 && h > 0.0)
        .then_some((x, y, w, h))
}

pub(super) fn validate_world_manifest(manifest: &Value) -> Result<(), ApiError> {
    if serde_json::to_vec(manifest).map(|v| v.len()).unwrap_or(usize::MAX) > MAX_WORLD_MANIFEST_BYTES {
        return Err(ApiError::bad_request("월드 매니페스트 크기가 2MiB를 초과해요."));
    }
    let o = manifest.as_object().ok_or_else(|| ApiError::bad_request("manifest는 JSON 객체여야 해요."))?;
    if !is_world_id(o.get("id").and_then(Value::as_str).unwrap_or(""))
        || o.get("version").and_then(Value::as_u64).is_none_or(|v| v < 1)
    {
        return Err(ApiError::bad_request("manifest.id 또는 version이 올바르지 않아요."));
    }
    let w = o.get("width").and_then(Value::as_u64).filter(|&n| (32..=10_000).contains(&n))
        .ok_or_else(|| ApiError::bad_request("manifest.width는 32~10000 정수여야 해요."))? as f64;
    let h = o.get("height").and_then(Value::as_u64).filter(|&n| (32..=10_000).contains(&n))
        .ok_or_else(|| ApiError::bad_request("manifest.height는 32~10000 정수여야 해요."))? as f64;
    if !is_world_id(o.get("backgroundAssetKey").and_then(Value::as_str).unwrap_or(""))
        || !is_safe_asset_url(o.get("backgroundUrl").and_then(Value::as_str).unwrap_or(""))
    {
        return Err(ApiError::bad_request("배경 에셋 키 또는 URL이 올바르지 않아요."));
    }
    let rooms = o.get("rooms").and_then(Value::as_array).filter(|a| !a.is_empty() && a.len() <= 4_096)
        .ok_or_else(|| ApiError::bad_request("manifest.rooms는 1개 이상이어야 해요."))?;
    let mut room_rects = BTreeMap::new();
    for r in rooms {
        let ro = r.as_object().ok_or_else(|| ApiError::bad_request("room 항목은 객체여야 해요."))?;
        let rid = ro.get("id").and_then(Value::as_str).unwrap_or("");
        let (rx, ry, rw, rh) = rect_fields(ro).ok_or_else(|| ApiError::bad_request("room 좌표가 올바르지 않아요."))?;
        if !is_world_id(rid) || rx + rw > w || ry + rh > h || room_rects.insert(rid.to_string(), (rx, ry, rw, rh)).is_some() {
            return Err(ApiError::bad_request("room 영역이 잘못되었거나 중복됐어요."));
        }
    }
    let spawns = o.get("spawns").and_then(Value::as_array).filter(|a| !a.is_empty() && a.len() <= 4_096)
        .ok_or_else(|| ApiError::bad_request("manifest.spawns는 1개 이상이어야 해요."))?;
    for sp in spawns {
        let pt = sp.get("point").and_then(Value::as_object);
        let ok = matches!(
            (pt.and_then(|p| p.get("x")).and_then(Value::as_f64), pt.and_then(|p| p.get("y")).and_then(Value::as_f64)),
            (Some(x), Some(y)) if x.is_finite() && y.is_finite() && x >= 0.0 && y >= 0.0 && x <= w && y <= h
        );
        if !ok { return Err(ApiError::bad_request("spawn 좌표가 월드 범위를 벗어났어요.")); }
    }
    if let Some(zones) = o.get("acousticZones").and_then(Value::as_array) {
        if zones.len() > 64 { return Err(ApiError::bad_request("acousticZones는 최대 64개까지 허용돼요.")); }
        let (mut prev, mut seen) = (Vec::with_capacity(zones.len()), BTreeSet::new());
        for z in zones {
            let zo = z.as_object().ok_or_else(|| ApiError::bad_request("acousticZone은 객체여야 해요."))?;
            let zid = zo.get("id").and_then(Value::as_str).unwrap_or("");
            let room_id = zo.get("roomId").and_then(Value::as_str).unwrap_or("");
            let policy = zo.get("policy").and_then(Value::as_str).unwrap_or("");
            let (zx, zy, zw, zh) = rect_fields(zo).ok_or_else(|| ApiError::bad_request("acousticZone 좌표 오류"))?;
            if zid.is_empty() || !seen.insert(zid.to_string()) || !matches!(policy, "public" | "private") {
                return Err(ApiError::bad_request("acousticZone id 또는 policy가 올바르지 않아요."));
            }
            let &(rx, ry, rw, rh) = room_rects.get(room_id).ok_or_else(|| ApiError::bad_request("acousticZone roomId 오류"))?;
            if zx < rx || zy < ry || zx + zw > rx + rw || zy + zh > ry + rh
                || prev.iter().any(|&(ox, oy, ow, oh)| zx.max(ox) < (zx + zw).min(ox + ow) && zy.max(oy) < (zy + zh).min(oy + oh))
            {
                return Err(ApiError::bad_request("acousticZone 영역이 방을 벗어나거나 겹쳤어요."));
            }
            prev.push((zx, zy, zw, zh));
        }
    }
    Ok(())
}

fn get_world_publication(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let wid = require_entity_id(raw_wid, "workId")?;
    let dto = with_ledger(state, ledger, true, |data| {
        if !effective_work_access(state, data, &actor, wid)?.view {
            return Err(ApiError::new(403, json!({ "statusCode": 403, "error": "Forbidden", "code": "studio_view_forbidden", "operation": "view", "message": "권한이 없어요." })));
        }
        Ok(json!({ "publication": data.world_publications.get(wid).map(publication_dto).unwrap_or(Value::Null) }))
    })?;
    Ok(no_store_json(200, &dto))
}

fn publish_world(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let wid = require_entity_id(raw_wid, "workId")?;
    let idem_key = require_idempotency_key(req)?;
    let body = parse_json_object(req)?;
    let expected_rev = match body.get("expectedPublishedRevisionId") {
        Some(Value::Null) => None,
        Some(Value::String(s)) => Some(require_entity_id(s, "expectedPublishedRevisionId")?.to_string()),
        _ => return Err(ApiError::bad_request("expectedPublishedRevisionId는 문자열 또는 null이어야 해요.")),
    };
    let manifest = body.get("manifest").cloned().ok_or_else(|| ApiError::bad_request("manifest가 필요해요."))?;
    validate_world_manifest(&manifest)?;
    let req_hash = canonical_sha256(&json!({ "workId": wid, "input": Value::Object(body) }));
    let key_hash = canonical_sha256(&json!({ "contract": "studio-world-publish-key-v1", "key": idem_key }));
    let rkey = format!("{}\0{wid}\0{key_hash}", actor.id);
    let content_hash = canonical_sha256(&manifest);
    let artifact_id = format!("studio-world-{}", canonical_sha256(&json!(wid)));

    let dto = with_ledger(state, ledger, false, |data| {
        if !effective_work_access(state, data, &actor, wid)?.manage {
            return Err(ApiError::new(403, json!({ "statusCode": 403, "error": "Forbidden", "code": "studio_manage_forbidden", "operation": "manage", "message": "이 월드를 발행할 권한이 없어요." })));
        }
        if let Some(rcpt) = data.world_publish_receipts.get(&rkey) {
            if rcpt.request_hash != req_hash { return Err(idem_conflict()); }
            return Ok(json!({ "publication": publication_dto(&rcpt.publication), "replayed": true }));
        }
        let prev = data.world_publications.get(wid);
        let cur_rev = prev.map(|p| p.revision_id.as_str());
        if cur_rev != expected_rev.as_deref() {
            return Err(ApiError::conflict(
                "studio_world_publication_conflict",
                "발행된 월드 버전이 최신 상태와 달라요.",
                Some(json!({ "currentPublishedRevisionId": cur_rev })),
            ));
        }
        data.work_owners.entry(wid.into()).or_insert_with(|| actor.id.clone());
        let pub_rec = WorldPublicationRecord {
            work_id: wid.into(),
            project_id: prev.map(|p| p.project_id.clone()).unwrap_or_else(|| new_id("world-project")),
            artifact_id,
            revision_id: new_id("world-publication"),
            previous_published_revision_id: cur_rev.map(str::to_string),
            content_hash,
            sequence: prev.map(|p| p.sequence + 1).unwrap_or(1),
            published_by: actor.id.clone(),
            published_at: now_iso(),
            manifest,
        };
        let out = json!({ "publication": publication_dto(&pub_rec), "replayed": false });
        data.world_publications.insert(wid.into(), pub_rec.clone());
        cap_map(&mut data.world_publish_receipts, MAX_WORLD_RECEIPTS);
        data.world_publish_receipts.insert(rkey, WorldPublishReceipt { request_hash: req_hash, publication: pub_rec });
        Ok(out)
    })?;
    Ok(no_store_json(200, &dto))
}
