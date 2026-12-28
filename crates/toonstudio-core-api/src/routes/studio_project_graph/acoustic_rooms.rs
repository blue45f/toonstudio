//! 프라이빗 어쿠스틱 룸(7) 및 동의 기반 대화(4) 순수 Rust 원장 핸들러.
//! 쿠키 전용 인증(AuthSource::Cookie), 멱등 키(Idempotency-Key), 참가자 격리를 강제한다.

use std::collections::BTreeSet;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::world_and_poll::{effective_work_access, WorldPublicationRecord};
use super::{
    canonical_sha256, cap_map, err_code, idem_conflict, is_read_method, is_sha256_hex, is_uuid,
    new_id, no_store_json, now_iso, parse_json_object, req_uuid, require_cookie_actor,
    require_entity_id, require_idempotency_key, resolve_work_access, with_ledger, ActorInfo,
    StudioProjectGraphLedger, WorkAccess,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const SESSION_TTL_MS: u64 = 15_000;
const INVITATION_TTL_MS: u64 = 30_000;
const MAX_SESSIONS_PER_WORK: usize = 24;
const MAX_CONVERSATIONS_PER_WORK: usize = 24;
const MAX_ACOUSTIC_RECEIPTS: usize = 4_096;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct AcousticWorldPin { pub world_id: String, pub revision_id: String, pub content_hash: String }

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct AcousticCoreBinding { pub connection_id: String, pub client_instance_id: String, pub joined_at: String }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct AcousticDoorRecord {
    pub work_id: String, pub zone_id: String, pub door_id: String, pub world: AcousticWorldPin,
    pub expected_door_epoch: Option<String>, pub epoch: String, pub open: bool,
    pub allowed_user_ids: Vec<String>, pub actor: String, pub revision_id: String,
    pub sequence: u64, pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct AcousticSessionRecord {
    pub work_id: String, pub zone_id: String, pub door_id: String, pub door_epoch: String,
    pub world: AcousticWorldPin, pub session_epoch: String, pub actor: String,
    pub session_version: u64, pub lease_revision: u64, pub expires_at_ms: u64,
    pub binding: AcousticCoreBinding,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct AcousticMemberRecord {
    pub actor: String, pub session_version: u64, pub session_epoch: String,
    pub binding: AcousticCoreBinding, pub accepted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct AcousticConversationRecord {
    pub work_id: String, pub conversation_id: String, pub revision_id: String,
    pub world: AcousticWorldPin, pub zone_id: String, pub door_id: String, pub door_epoch: String,
    pub status: String, pub reason: Option<String>, pub lease_revision: Option<u64>,
    pub expires_at_ms: u64, pub blocked_pair: Option<(String, String)>,
    pub members: Vec<AcousticMemberRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct AcousticReceiptRecord { pub request_hash: String, pub target_id: String, pub response: Value }

pub(super) fn validate_ledger(l: &StudioProjectGraphLedger) -> bool {
    l.acoustic_doors.values().all(|d| is_uuid(&d.epoch) && is_sha256_hex(&d.world.content_hash) && d.allowed_user_ids.len() <= 24)
        && l.acoustic_sessions.iter().all(|(k, s)| k == &s.session_epoch && is_uuid(&s.session_epoch) && s.lease_revision >= 1)
        && l.acoustic_conversations.iter().all(|(k, c)| {
            k == &c.conversation_id && is_uuid(&c.conversation_id)
                && (2..=4).contains(&c.members.len()) && matches!(c.status.as_str(), "pending" | "active" | "revoked")
        })
        && l.acoustic_receipts.len() <= MAX_ACOUSTIC_RECEIPTS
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
        (m, ["works", _, "acoustic", "zones", _, "door"]) if is_read_method(m) => get_door(state, ledger, ctx, sub_o[1], sub_o[4]).map(Some),
        (HttpMethod::Post, ["works", _, "acoustic", "door"]) => change_door(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["works", _, "acoustic", "sessions", "open"]) => open_session(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["works", _, "acoustic", "sessions", "read-open-intent"]) => read_open_intent(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["works", _, "acoustic", "sessions", "read"]) => read_session(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["works", _, "acoustic", "sessions", "renew"]) => renew_session(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["works", _, "acoustic", "sessions", "close"]) => close_session(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["works", _, "acoustic", "conversations", "propose"]) => propose_conv(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["works", _, "acoustic", "conversations", "read"]) => read_conv(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["works", _, "acoustic", "conversations", "change"]) => change_conv(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["works", _, "acoustic", "conversations", "renew"]) => renew_conv(state, ledger, req, ctx, sub_o[1]).map(Some),
        _ => Ok(None),
    }
}

fn a_err(reason: &str) -> ApiError {
    let status = match reason { "binding" => 503, "closed" | "session" => 403, "proof" => 422, _ => 409 };
    err_code(status, &format!("studio_acoustic_{reason}"), &format!("studio_acoustic_{reason}"))
}
fn forbid_view() -> ApiError { err_code(403, "studio_view_forbidden", "접근 권한이 없어요.") }
fn missing_conv() -> ApiError { err_code(404, "studio_binding_not_found", "대화를 찾을 수 없어요.") }
fn door_key(wid: &str, zid: &str) -> String { format!("{wid}\0{zid}") }
fn rkey(uid: &str, wid: &str, phase: &str, key: &str) -> String {
    format!("{uid}\0{wid}\0{phase}\0{}", canonical_sha256(&json!({ "phase": phase, "key": key })))
}
fn next_clk(l: &mut StudioProjectGraphLedger) -> u64 { l.acoustic_clock = l.acoustic_clock.saturating_add(1); l.acoustic_clock }
fn save_rcpt(l: &mut StudioProjectGraphLedger, k: String, r: AcousticReceiptRecord) {
    cap_map(&mut l.acoustic_receipts, MAX_ACOUSTIC_RECEIPTS);
    l.acoustic_receipts.insert(k, r);
}
fn world_pin(p: &WorldPublicationRecord) -> AcousticWorldPin {
    AcousticWorldPin {
        world_id: p.manifest.get("id").and_then(Value::as_str).unwrap_or("").into(),
        revision_id: p.revision_id.clone(),
        content_hash: p.content_hash.clone(),
    }
}
fn current_world<'a>(l: &'a StudioProjectGraphLedger, wid: &str, exp: Option<&AcousticWorldPin>) -> Result<&'a WorldPublicationRecord, ApiError> {
    let p = l.world_publications.get(wid).ok_or_else(|| a_err("stale"))?;
    if exp.is_some_and(|e| &world_pin(p) != e) { return Err(a_err("stale")); }
    Ok(p)
}
fn zone_door_id(world: &WorldPublicationRecord, zid: &str) -> Result<String, ApiError> {
    let zones = world.manifest.get("acousticZones").and_then(Value::as_array).ok_or_else(|| a_err("closed"))?;
    let did = zones.iter().find(|z| z.get("id").and_then(Value::as_str) == Some(zid))
        .and_then(|z| z.get("doorId")).and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or_else(|| a_err("closed"))?;
    if zones.iter().filter(|z| z.get("doorId").and_then(Value::as_str) == Some(did)).count() != 1 { return Err(a_err("closed")); }
    Ok(did.into())
}
pub(super) fn req_id_str(v: Option<&Value>, max: usize, label: &str) -> Result<String, ApiError> {
    let s = v.and_then(Value::as_str).unwrap_or("");
    if s.is_empty() || s.len() > max || s != s.trim() || s.chars().any(|c| (c as u32) < 32 || (c as u32) == 127) {
        return Err(ApiError::bad_request(&format!("{label} 형식이 올바르지 않아요.")));
    }
    Ok(s.into())
}
fn parse_pin(v: Option<&Value>) -> Result<AcousticWorldPin, ApiError> {
    let o = v.and_then(Value::as_object).ok_or_else(|| ApiError::bad_request("world 핀 객체가 필요해요."))?;
    let hash = o.get("contentHash").and_then(Value::as_str).filter(|s| is_sha256_hex(s)).ok_or_else(|| ApiError::bad_request("world.contentHash 오류"))?;
    Ok(AcousticWorldPin { world_id: req_id_str(o.get("worldId"), 160, "world.worldId")?, revision_id: req_id_str(o.get("revisionId"), 160, "world.revisionId")?, content_hash: hash.into() })
}
fn lease_dto(s: &AcousticSessionRecord) -> Value {
    json!({
        "kind": "acoustic-session-lease-only", "world": s.world, "zoneId": s.zone_id, "doorId": s.door_id,
        "doorEpoch": s.door_epoch, "sessionEpoch": s.session_epoch, "leaseRevision": s.lease_revision.to_string(),
        "expiresAt": format_iso8601_utc(s.expires_at_ms), "binding": s.binding,
    })
}
fn door_dto(d: &AcousticDoorRecord) -> Value {
    json!({
        "contract": "studio-acoustic-door-v1",
        "input": { "world": d.world, "zoneId": d.zone_id, "expectedDoorEpoch": d.expected_door_epoch, "open": d.open, "allowedUserIds": d.allowed_user_ids },
        "epoch": d.epoch, "doorId": d.door_id, "actor": d.actor, "revisionId": d.revision_id, "sequence": d.sequence, "createdAt": d.created_at,
    })
}
fn conv_dto(c: &AcousticConversationRecord) -> Value {
    let members: Vec<Value> = c.members.iter().map(|m| json!({ "sessionEpoch": m.session_epoch, "binding": m.binding, "accepted": m.accepted })).collect();
    json!({
        "kind": "acoustic-conversation-consent", "conversationId": c.conversation_id, "revisionId": c.revision_id,
        "world": c.world, "zoneId": c.zone_id, "doorId": c.door_id, "doorEpoch": c.door_epoch, "status": c.status,
        "members": members, "expiresAt": format_iso8601_utc(c.expires_at_ms), "reason": c.reason,
        "leaseRevision": c.lease_revision.map(|r| r.to_string()),
    })
}
fn verify_door<'a>(l: &'a StudioProjectGraphLedger, wid: &str, pin: &AcousticWorldPin, zid: &str, ep: &str, uid: &str) -> Result<&'a AcousticDoorRecord, ApiError> {
    let _ = current_world(l, wid, Some(pin))?;
    let d = l.acoustic_doors.get(&door_key(wid, zid)).filter(|d| d.world == *pin).ok_or_else(|| a_err("closed"))?;
    if !d.open || d.epoch != ep || !d.allowed_user_ids.iter().any(|u| u == uid) { return Err(a_err("closed")); }
    Ok(d)
}

fn is_door_participant(l: &StudioProjectGraphLedger, wid: &str, zid: Option<&str>, uid: &str) -> bool {
    let Some(world) = l.world_publications.get(wid) else { return false };
    let pin = world_pin(world);
    match zid {
        Some(z) => l.acoustic_doors.get(&door_key(wid, z)).is_some_and(|d| {
            d.world == pin && d.open && d.allowed_user_ids.iter().any(|u| u == uid)
        }),
        None => l.acoustic_doors.values().any(|d| {
            d.work_id == wid && d.world == pin && d.open && d.allowed_user_ids.iter().any(|u| u == uid)
        }),
    }
}

fn acoustic_work_access(
    state: &CoreState,
    l: &StudioProjectGraphLedger,
    actor: &ActorInfo,
    wid: &str,
    zid: Option<&str>,
) -> Result<WorkAccess, ApiError> {
    if let Some(access) = resolve_work_access(state, actor, wid)? {
        return Ok(access);
    }
    match l.work_owners.get(wid) {
        Some(owner) if owner != &actor.id && !actor.is_admin => {
            if is_door_participant(l, wid, zid, &actor.id) {
                Ok(WorkAccess { view: true, comment: false, edit: false, manage: false })
            } else {
                Ok(WorkAccess::NONE)
            }
        }
        _ => Ok(WorkAccess::ALL),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DoorStateDto<'a> {
    world: AcousticWorldPin,
    zone_id: &'a str,
    door_id: String,
    epoch: Option<String>,
    open: bool,
    permitted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    allowed_user_ids: Option<Vec<String>>,
}

fn get_door(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, ctx: &RequestContext, raw_wid: &str, raw_zid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, zid) = (require_entity_id(raw_wid, "workId")?, require_entity_id(raw_zid, "zoneId")?);
    let out = with_ledger(state, ledger, true, |data| {
        let acc = acoustic_work_access(state, data, &actor, wid, Some(zid))?;
        if !acc.view { return Err(forbid_view()); }
        let world = current_world(data, wid, None)?;
        let (did, pin) = (zone_door_id(world, zid)?, world_pin(world));
        let door = data.acoustic_doors.get(&door_key(wid, zid)).filter(|d| d.world == pin);
        let open = door.is_some_and(|d| d.open);
        let permitted = open && door.is_some_and(|d| d.allowed_user_ids.contains(&actor.id));
        let allowed_user_ids = acc.manage.then(|| door.map(|d| d.allowed_user_ids.clone()).unwrap_or_default());
        Ok(DoorStateDto {
            world: pin,
            zone_id: zid,
            door_id: did,
            epoch: door.map(|d| d.epoch.clone()),
            open,
            permitted,
            allowed_user_ids,
        })
    })?;
    Ok(no_store_json(200, &out))
}

fn change_door(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, key, body) = (require_entity_id(raw_wid, "workId")?, require_idempotency_key(req)?, parse_json_object(req)?);
    let (pin, zid) = (parse_pin(body.get("world"))?, req_id_str(body.get("zoneId"), 160, "zoneId")?);
    let exp_ep = match body.get("expectedDoorEpoch") {
        Some(Value::Null) => None,
        Some(Value::String(s)) if is_uuid(s) => Some(s.clone()),
        _ => return Err(ApiError::bad_request("expectedDoorEpoch 오류")),
    };
    let open = body.get("open").and_then(Value::as_bool).ok_or_else(|| ApiError::bad_request("open 오류"))?;
    let raw_al = body.get("allowedUserIds").and_then(Value::as_array).filter(|a| a.len() <= 24).ok_or_else(|| ApiError::bad_request("allowedUserIds 오류"))?;
    let (mut seen, mut allowed) = (BTreeSet::new(), Vec::with_capacity(raw_al.len()));
    for it in raw_al {
        let uid = req_id_str(Some(it), 160, "allowedUserId")?;
        if !seen.insert(uid.clone()) { return Err(ApiError::bad_request("allowedUserIds 중복")); }
        allowed.push(uid);
    }
    allowed.sort();
    let req_hash = canonical_sha256(&json!({ "workId": wid, "world": pin, "zoneId": zid, "expectedDoorEpoch": exp_ep, "open": open, "allowedUserIds": allowed }));
    let rk = rkey(&actor.id, wid, "acoustic-door", &key);
    let out = with_ledger(state, ledger, false, |data| {
        if !effective_work_access(state, data, &actor, wid)?.manage { return Err(err_code(403, "studio_manage_forbidden", "호스트 또는 관리자만 문을 변경할 수 있어요.")); }
        let world = current_world(data, wid, Some(&pin))?;
        let did = zone_door_id(world, &zid)?;
        if let Some(rcpt) = data.acoustic_receipts.get(&rk) {
            return if rcpt.request_hash == req_hash { Ok(json!({ "door": rcpt.response, "replayed": true })) } else { Err(idem_conflict()) };
        }
        let dk = door_key(wid, &zid);
        if data.acoustic_doors.get(&dk).filter(|d| d.world == pin).map(|d| d.epoch.as_str()) != exp_ep.as_deref() { return Err(a_err("stale")); }
        if let Ok(g) = state.creator_studio.inner.read() {
            if let Some(w) = g.works.get(wid) {
                for uid in &allowed {
                    let ok = w.author_id == *uid || g.team_members.get(wid).is_some_and(|l| l.iter().any(|m| m.user_id == *uid && matches!(m.status.as_str(), "accepted" | "active")));
                    if !ok { return Err(err_code(403, "studio_manage_forbidden", "작품 멤버만 초대할 수 있어요.")); }
                }
            }
        }
        let door = AcousticDoorRecord {
            work_id: wid.into(), zone_id: zid.clone(), door_id: did, world: pin, expected_door_epoch: exp_ep,
            epoch: random_uuid_v4(), open, allowed_user_ids: allowed, actor: actor.id.clone(),
            revision_id: new_id("acoustic-door"), sequence: next_clk(data), created_at: now_iso(),
        };
        let dv = door_dto(&door);
        data.acoustic_doors.insert(dk, door);
        data.acoustic_sessions.retain(|_, s| !(s.work_id == wid && s.zone_id == zid));
        for c in data.acoustic_conversations.values_mut().filter(|c| c.work_id == wid && c.zone_id == zid && c.status != "revoked") {
            c.status = "revoked".into();
            c.reason = Some("authority_lost".into());
            c.lease_revision = None;
            c.revision_id = new_id("acoustic-conversation");
        }
        save_rcpt(data, rk, AcousticReceiptRecord { request_hash: req_hash, target_id: zid, response: dv.clone() });
        Ok(json!({ "door": dv, "replayed": false }))
    })?;
    Ok(no_store_json(200, &out))
}

pub(super) struct OpenInput { pub(super) world: AcousticWorldPin, pub(super) zone_id: String, pub(super) door_epoch: String, pub(super) conn_id: String, pub(super) client_id: String, pub(super) exp_epoch: Option<String>, pub(super) req_hash: String }
pub(super) fn parse_open(wid: &str, body: &Map<String, Value>) -> Result<OpenInput, ApiError> {
    let exp_epoch = match body.get("expectedSessionEpoch") {
        Some(Value::Null) => None,
        Some(Value::String(s)) if is_uuid(s) => Some(s.clone()),
        _ => return Err(ApiError::bad_request("expectedSessionEpoch 오류")),
    };
    Ok(OpenInput {
        world: parse_pin(body.get("world"))?, zone_id: req_id_str(body.get("zoneId"), 160, "zoneId")?,
        door_epoch: req_uuid(body, "doorEpoch")?, conn_id: req_id_str(body.get("connectionId"), 128, "connectionId")?,
        client_id: req_id_str(body.get("clientInstanceId"), 80, "clientInstanceId")?, exp_epoch,
        req_hash: canonical_sha256(&json!({ "workId": wid, "input": Value::Object(body.clone()) })),
    })
}

fn open_session(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, key) = (require_entity_id(raw_wid, "workId")?, require_idempotency_key(req)?);
    let inp = parse_open(wid, &parse_json_object(req)?)?;
    let (rk, now_ms) = (rkey(&actor.id, wid, "acoustic-session", &key), unix_timestamp_ms());
    let out = with_ledger(state, ledger, false, |data| {
        if !acoustic_work_access(state, data, &actor, wid, Some(&inp.zone_id))?.view { return Err(forbid_view()); }
        let did = verify_door(data, wid, &inp.world, &inp.zone_id, &inp.door_epoch, &actor.id)?.door_id.clone();
        if let Some(rcpt) = data.acoustic_receipts.get(&rk).cloned() {
            if rcpt.request_hash != inp.req_hash { return Err(idem_conflict()); }
            let s = data.acoustic_sessions.get(&rcpt.target_id).filter(|s| s.expires_at_ms > now_ms && s.session_version == actor.session_version).ok_or_else(|| a_err("stale"))?;
            return Ok(lease_dto(s));
        }
        let ex_ep = data.acoustic_sessions.values().find(|s| s.work_id == wid && s.actor == actor.id && s.binding.client_instance_id == inp.client_id && s.expires_at_ms > now_ms).map(|s| s.session_epoch.clone());
        if ex_ep.as_deref() != inp.exp_epoch.as_deref() { return Err(a_err("stale")); }
        let live_other = data.acoustic_sessions.values().filter(|s| s.work_id == wid && s.expires_at_ms > now_ms && !(s.actor == actor.id && s.binding.client_instance_id == inp.client_id)).count();
        if live_other >= MAX_SESSIONS_PER_WORK { return Err(a_err("limit")); }
        data.acoustic_sessions.retain(|_, s| !(s.work_id == wid && s.actor == actor.id && s.binding.client_instance_id == inp.client_id));
        let ep = random_uuid_v4();
        let sess = AcousticSessionRecord {
            work_id: wid.into(), zone_id: inp.zone_id, door_id: did, door_epoch: inp.door_epoch,
            world: inp.world, session_epoch: ep.clone(), actor: actor.id.clone(), session_version: actor.session_version,
            lease_revision: next_clk(data), expires_at_ms: now_ms.saturating_add(SESSION_TTL_MS).min(actor.expires_at_ms),
            binding: AcousticCoreBinding { connection_id: inp.conn_id, client_instance_id: inp.client_id, joined_at: now_iso() },
        };
        let dto = lease_dto(&sess);
        data.acoustic_sessions.insert(ep.clone(), sess);
        save_rcpt(data, rk, AcousticReceiptRecord { request_hash: inp.req_hash, target_id: ep, response: dto.clone() });
        Ok(dto)
    })?;
    Ok(no_store_json(200, &out))
}

fn read_open_intent(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, key) = (require_entity_id(raw_wid, "workId")?, require_idempotency_key(req)?);
    let inp = parse_open(wid, &parse_json_object(req)?)?;
    let (rk, now_ms) = (rkey(&actor.id, wid, "acoustic-session", &key), unix_timestamp_ms());
    let out = with_ledger(state, ledger, true, |data| {
        if !acoustic_work_access(state, data, &actor, wid, Some(&inp.zone_id))?.view { return Err(forbid_view()); }
        let _ = verify_door(data, wid, &inp.world, &inp.zone_id, &inp.door_epoch, &actor.id)?;
        let Some(rcpt) = data.acoustic_receipts.get(&rk) else { return Ok(json!({ "lease": Value::Null })); };
        if rcpt.request_hash != inp.req_hash { return Err(idem_conflict()); }
        let s = data.acoustic_sessions.get(&rcpt.target_id).filter(|s| s.work_id == wid && s.expires_at_ms > now_ms && s.session_version == actor.session_version).ok_or_else(|| a_err("stale"))?;
        if s.actor != actor.id { return Err(forbid_view()); }
        Ok(json!({ "lease": lease_dto(s) }))
    })?;
    Ok(no_store_json(200, &out))
}

fn check_owned_sess<'a>(l: &'a StudioProjectGraphLedger, actor: &ActorInfo, wid: &str, ep: &str, now: u64) -> Result<&'a AcousticSessionRecord, ApiError> {
    let s = l.acoustic_sessions.get(ep).filter(|s| s.work_id == wid && s.expires_at_ms > now).ok_or_else(|| a_err("stale"))?;
    if s.actor != actor.id { return Err(forbid_view()); }
    if s.session_version != actor.session_version { return Err(a_err("session")); }
    let _ = verify_door(l, wid, &s.world, &s.zone_id, &s.door_epoch, &actor.id)?;
    Ok(s)
}

fn read_session(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, ep, now) = (require_entity_id(raw_wid, "workId")?, req_uuid(&parse_json_object(req)?, "sessionEpoch")?, unix_timestamp_ms());
    let out = with_ledger(state, ledger, true, |data| {
        let zid = data.acoustic_sessions.get(&ep).filter(|s| s.work_id == wid).map(|s| s.zone_id.as_str());
        if !acoustic_work_access(state, data, &actor, wid, zid)?.view { return Err(forbid_view()); }
        Ok(lease_dto(check_owned_sess(data, &actor, wid, &ep, now)?))
    })?;
    Ok(no_store_json(200, &out))
}

fn renew_session(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, body) = (require_entity_id(raw_wid, "workId")?, parse_json_object(req)?);
    let ep = req_uuid(&body, "sessionEpoch")?;
    let exp_rev = body.get("expectedLeaseRevision").and_then(Value::as_str).and_then(|s| s.parse::<u64>().ok()).filter(|&n| n >= 1)
        .ok_or_else(|| ApiError::bad_request("expectedLeaseRevision 오류"))?;
    let now = unix_timestamp_ms();
    let out = with_ledger(state, ledger, false, |data| {
        let zid = data.acoustic_sessions.get(&ep).filter(|s| s.work_id == wid).map(|s| s.zone_id.as_str());
        if !acoustic_work_access(state, data, &actor, wid, zid)?.view { return Err(forbid_view()); }
        if check_owned_sess(data, &actor, wid, &ep, now)?.lease_revision != exp_rev { return Err(a_err("stale")); }
        let rev = next_clk(data);
        let s = data.acoustic_sessions.get_mut(&ep).ok_or_else(|| a_err("stale"))?;
        s.lease_revision = rev;
        s.expires_at_ms = now.saturating_add(SESSION_TTL_MS).min(actor.expires_at_ms);
        Ok(lease_dto(s))
    })?;
    Ok(no_store_json(200, &out))
}

fn close_session(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, ep) = (require_entity_id(raw_wid, "workId")?, req_uuid(&parse_json_object(req)?, "sessionEpoch")?);
    with_ledger(state, ledger, false, |data| {
        if let Some(s) = data.acoustic_sessions.get(&ep).filter(|s| s.work_id == wid) {
            if s.actor != actor.id { return Err(forbid_view()); }
            data.acoustic_sessions.remove(&ep);
            let _ = next_clk(data);
        }
        Ok(())
    })?;
    Ok(no_store_json(200, &json!({ "closed": true })))
}

fn is_blocked(l: &StudioProjectGraphLedger, wid: &str, eps: &[String], actors: &[String]) -> bool {
    l.acoustic_conversations.values().any(|c| {
        c.work_id == wid && c.reason.as_deref() == Some("blocked") && c.blocked_pair.as_ref().is_some_and(|(b, t)| {
            eps.contains(b) && c.members.iter().find(|m| &m.session_epoch == t).is_some_and(|m| actors.contains(&m.actor))
        })
    })
}
fn require_member(c: &AcousticConversationRecord, actor: &ActorInfo, ep: &str) -> Result<(), ApiError> {
    if !c.members.iter().any(|m| m.session_epoch == ep && m.actor == actor.id && m.session_version == actor.session_version) {
        return Err(forbid_view());
    }
    Ok(())
}
fn revoke_conv(l: &mut StudioProjectGraphLedger, cid: &str, reason: &str) -> AcousticConversationRecord {
    let _ = next_clk(l);
    let c = l.acoustic_conversations.get_mut(cid).unwrap();
    c.status = "revoked".into();
    c.reason = Some(reason.into());
    c.lease_revision = None;
    c.revision_id = new_id("acoustic-conversation");
    c.clone()
}
fn reconcile(l: &mut StudioProjectGraphLedger, wid: &str, cid: &str, now: u64) -> Option<AcousticConversationRecord> {
    let c = l.acoustic_conversations.get(cid)?.clone();
    if c.status == "revoked" { return Some(c); }
    if c.expires_at_ms <= now { return Some(revoke_conv(l, cid, "expired")); }
    let mut min_exp = c.expires_at_ms;
    for m in &c.members {
        let Some(s) = l.acoustic_sessions.get(&m.session_epoch).filter(|s| {
            s.work_id == wid && s.expires_at_ms > now && s.actor == m.actor && s.session_version == m.session_version
                && s.binding == m.binding && s.world == c.world && s.zone_id == c.zone_id && s.door_epoch == c.door_epoch
        }) else { return Some(revoke_conv(l, cid, "authority_lost")); };
        if verify_door(l, wid, &s.world, &s.zone_id, &s.door_epoch, &s.actor).is_err() { return Some(revoke_conv(l, cid, "authority_lost")); }
        if c.status == "active" { min_exp = min_exp.min(s.expires_at_ms); }
    }
    let eps: Vec<_> = c.members.iter().map(|m| m.session_epoch.clone()).collect();
    let acts: Vec<_> = c.members.iter().map(|m| m.actor.clone()).collect();
    if is_blocked(l, wid, &eps, &acts) { return Some(revoke_conv(l, cid, "blocked")); }
    let t = l.acoustic_conversations.get_mut(cid)?;
    t.expires_at_ms = min_exp;
    Some(t.clone())
}

fn propose_conv(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, key, body) = (require_entity_id(raw_wid, "workId")?, require_idempotency_key(req)?, parse_json_object(req)?);
    let (cid, self_ep) = (req_uuid(&body, "conversationId")?, req_uuid(&body, "selfSessionEpoch")?);
    let raw_eps = body.get("memberSessionEpochs").and_then(Value::as_array).filter(|a| (2..=4).contains(&a.len()))
        .ok_or_else(|| ApiError::bad_request("memberSessionEpochs는 2~4개 UUID여야 해요."))?;
    let (mut seen_ep, mut eps) = (BTreeSet::new(), Vec::with_capacity(raw_eps.len()));
    for it in raw_eps {
        let ep = it.as_str().filter(|s| is_uuid(s)).ok_or_else(|| ApiError::bad_request("UUID 오류"))?;
        if !seen_ep.insert(ep.to_string()) { return Err(ApiError::bad_request("중복 세션 에포크")); }
        eps.push(ep.into());
    }
    if !seen_ep.contains(&self_ep) { return Err(ApiError::bad_request("selfSessionEpoch 누락")); }
    let exp_m: Option<Vec<(String, String)>> = match body.get("expectedMembers") {
        None => None,
        Some(Value::Array(arr)) if arr.len() == eps.len() => {
            let (mut se, mut sc, mut out) = (BTreeSet::new(), BTreeSet::new(), Vec::with_capacity(arr.len()));
            for m in arr {
                let mo = m.as_object().ok_or_else(|| ApiError::bad_request("expectedMembers 오류"))?;
                let (ep, ci) = (req_uuid(mo, "sessionEpoch")?, req_id_str(mo.get("clientInstanceId"), 80, "clientInstanceId")?);
                if !seen_ep.contains(&ep) || !se.insert(ep.clone()) || !sc.insert(ci.clone()) { return Err(ApiError::bad_request("expectedMembers 오류")); }
                out.push((ep, ci));
            }
            Some(out)
        }
        _ => return Err(ApiError::bad_request("expectedMembers 오류")),
    };
    let mut sorted = eps.clone();
    sorted.sort();
    let req_hash = canonical_sha256(&json!({ "workId": wid, "action": "propose", "conversationId": cid, "selfSessionEpoch": self_ep, "memberSessionEpochs": sorted, "expectedMembers": exp_m }));
    let (rk, now_ms) = (rkey(&actor.id, wid, "acoustic-conversation", &key), unix_timestamp_ms());
    let out = with_ledger(state, ledger, false, |data| {
        let zid = data.acoustic_sessions.get(&self_ep).filter(|s| s.work_id == wid && s.actor == actor.id).map(|s| s.zone_id.as_str());
        if !acoustic_work_access(state, data, &actor, wid, zid)?.view { return Err(forbid_view()); }
        if let Some(rcpt) = data.acoustic_receipts.get(&rk).cloned() {
            if rcpt.request_hash != req_hash { return Err(idem_conflict()); }
            let c = data.acoustic_conversations.get(&cid).ok_or_else(|| a_err("proof"))?;
            require_member(c, &actor, &self_ep)?;
            let r = reconcile(data, wid, &cid, now_ms).ok_or_else(|| a_err("proof"))?;
            return Ok(json!({ "conversation": conv_dto(&r), "replayed": true }));
        }
        if data.acoustic_conversations.contains_key(&cid) { return Err(a_err("stale")); }
        let mut sessions = Vec::with_capacity(eps.len());
        for ep in &eps {
            let s = data.acoustic_sessions.get(ep).filter(|s| s.work_id == wid && s.expires_at_ms > now_ms).cloned().ok_or_else(|| a_err("stale"))?;
            let _ = verify_door(data, wid, &s.world, &s.zone_id, &s.door_epoch, &s.actor)?;
            sessions.push(s);
        }
        if sessions.iter().find(|s| s.session_epoch == self_ep).is_none_or(|s| s.actor != actor.id || s.session_version != actor.session_version) { return Err(forbid_view()); }
        if sessions.iter().map(|s| s.actor.as_str()).collect::<BTreeSet<_>>().len() != sessions.len() { return Err(a_err("binding")); }
        if let Some(ref em) = exp_m {
            if sessions.iter().any(|s| !em.iter().any(|(e, c)| e == &s.session_epoch && c == &s.binding.client_instance_id)) { return Err(a_err("binding")); }
        }
        let first = &sessions[0];
        if sessions.iter().any(|s| s.world != first.world || s.zone_id != first.zone_id || s.door_epoch != first.door_epoch) { return Err(a_err("closed")); }
        let acts: Vec<_> = sessions.iter().map(|s| s.actor.clone()).collect();
        if is_blocked(data, wid, &eps, &acts) { return Err(a_err("closed")); }
        if data.acoustic_conversations.values().filter(|c| c.work_id == wid && c.status != "revoked" && c.expires_at_ms > now_ms).count() >= MAX_CONVERSATIONS_PER_WORK { return Err(a_err("limit")); }
        let lrev = next_clk(data);
        let conv = AcousticConversationRecord {
            work_id: wid.into(), conversation_id: cid.clone(), revision_id: new_id("acoustic-conversation"),
            world: first.world.clone(), zone_id: first.zone_id.clone(), door_id: first.door_id.clone(),
            door_epoch: first.door_epoch.clone(), status: "pending".into(), reason: None,
            lease_revision: Some(lrev), expires_at_ms: now_ms.saturating_add(INVITATION_TTL_MS), blocked_pair: None,
            members: sessions.iter().map(|s| AcousticMemberRecord {
                actor: s.actor.clone(), session_version: s.session_version, session_epoch: s.session_epoch.clone(),
                binding: s.binding.clone(), accepted: s.session_epoch == self_ep,
            }).collect(),
        };
        let dto = conv_dto(&conv);
        data.acoustic_conversations.insert(cid.clone(), conv);
        save_rcpt(data, rk, AcousticReceiptRecord { request_hash: req_hash, target_id: cid, response: dto.clone() });
        Ok(json!({ "conversation": dto, "replayed": false }))
    })?;
    Ok(no_store_json(200, &out))
}

fn read_conv(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, body) = (require_entity_id(raw_wid, "workId")?, parse_json_object(req)?);
    let (cid, self_ep, now) = (req_uuid(&body, "conversationId")?, req_uuid(&body, "selfSessionEpoch")?, unix_timestamp_ms());
    let out = with_ledger(state, ledger, false, |data| {
        let zid = data.acoustic_conversations.get(&cid).filter(|c| c.work_id == wid).map(|c| c.zone_id.as_str());
        if !acoustic_work_access(state, data, &actor, wid, zid)?.view { return Err(forbid_view()); }
        let c = data.acoustic_conversations.get(&cid).filter(|c| c.work_id == wid).ok_or_else(missing_conv)?;
        require_member(c, &actor, &self_ep)?;
        let r = reconcile(data, wid, &cid, now).ok_or_else(missing_conv)?;
        Ok(json!({ "conversation": conv_dto(&r), "replayed": false }))
    })?;
    Ok(no_store_json(200, &out))
}

fn change_conv(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, key, body) = (require_entity_id(raw_wid, "workId")?, require_idempotency_key(req)?, parse_json_object(req)?);
    let (cid, self_ep) = (req_uuid(&body, "conversationId")?, req_uuid(&body, "selfSessionEpoch")?);
    let exp_rev = req_id_str(body.get("expectedRevisionId"), 160, "expectedRevisionId")?;
    let action = body.get("action").and_then(Value::as_str).filter(|a| matches!(*a, "accept" | "decline" | "cancel" | "leave" | "block"))
        .ok_or_else(|| ApiError::bad_request("action 오류"))?.to_string();
    let target_ep = match body.get("targetSessionEpoch") {
        None => None,
        Some(Value::String(s)) if is_uuid(s) => Some(s.clone()),
        _ => return Err(ApiError::bad_request("targetSessionEpoch 오류")),
    };
    if (action == "block") != target_ep.is_some() || target_ep.as_deref() == Some(self_ep.as_str()) {
        return Err(ApiError::bad_request("targetSessionEpoch 조건 오류"));
    }
    let req_hash = canonical_sha256(&json!({ "workId": wid, "input": Value::Object(body) }));
    let (rk, now_ms) = (rkey(&actor.id, wid, "acoustic-conversation", &key), unix_timestamp_ms());
    let out = with_ledger(state, ledger, false, |data| {
        let stored = data.acoustic_conversations.get(&cid).filter(|c| c.work_id == wid).ok_or_else(missing_conv)?.clone();
        require_member(&stored, &actor, &self_ep)?;
        if let Some(rcpt) = data.acoustic_receipts.get(&rk).cloned() {
            if rcpt.request_hash != req_hash { return Err(idem_conflict()); }
            let r = reconcile(data, wid, &cid, now_ms).ok_or_else(|| a_err("proof"))?;
            return Ok(json!({ "conversation": conv_dto(&r), "replayed": true }));
        }
        let cur = reconcile(data, wid, &cid, now_ms).ok_or_else(|| a_err("proof"))?;
        if cur.status == "revoked" { return Ok(json!({ "conversation": conv_dto(&cur), "replayed": false })); }
        if cur.revision_id != exp_rev { return Err(a_err("stale")); }
        if action == "accept" {
            if !acoustic_work_access(state, data, &actor, wid, Some(&cur.zone_id))?.view { return Err(forbid_view()); }
            if cur.status != "pending" || cur.members.iter().any(|m| m.session_epoch == self_ep && m.accepted) { return Err(a_err("stale")); }
            let mut members = cur.members.clone();
            for m in &mut members { if m.session_epoch == self_ep { m.accepted = true; } }
            let all_acc = members.iter().all(|m| m.accepted);
            if all_acc && data.acoustic_conversations.values().any(|o| {
                o.work_id == wid && o.conversation_id != cid && o.status == "active" && o.expires_at_ms > now_ms
                    && o.members.iter().any(|om| members.iter().any(|m| m.session_epoch == om.session_epoch))
            }) { return Err(a_err("limit")); }
            let min_exp = if all_acc {
                members.iter().filter_map(|m| data.acoustic_sessions.get(&m.session_epoch).map(|s| s.expires_at_ms)).min().unwrap_or(cur.expires_at_ms)
            } else { cur.expires_at_ms };
            let lrev = next_clk(data);
            let t = data.acoustic_conversations.get_mut(&cid).unwrap();
            t.members = members;
            t.status = if all_acc { "active" } else { "pending" }.into();
            t.expires_at_ms = min_exp;
            t.lease_revision = Some(lrev);
            t.revision_id = new_id("acoustic-conversation");
            let dto = conv_dto(t);
            save_rcpt(data, rk, AcousticReceiptRecord { request_hash: req_hash, target_id: cid, response: dto.clone() });
            return Ok(json!({ "conversation": dto, "replayed": false }));
        }
        let (reason, pair) = if action == "block" {
            let te = target_ep.unwrap();
            if !cur.members.iter().any(|m| m.session_epoch == te) { return Err(a_err("binding")); }
            ("blocked", Some((self_ep, te)))
        } else {
            (match action.as_str() { "decline" => "declined", "cancel" => "cancelled", _ => "left" }, None)
        };
        let _ = next_clk(data);
        let t = data.acoustic_conversations.get_mut(&cid).unwrap();
        t.status = "revoked".into();
        t.reason = Some(reason.into());
        t.blocked_pair = pair;
        t.lease_revision = None;
        t.revision_id = new_id("acoustic-conversation");
        let dto = conv_dto(t);
        save_rcpt(data, rk, AcousticReceiptRecord { request_hash: req_hash, target_id: cid, response: dto.clone() });
        Ok(json!({ "conversation": dto, "replayed": false }))
    })?;
    Ok(no_store_json(200, &out))
}

fn renew_conv(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str) -> Result<HttpResponse, ApiError> {
    let actor = require_cookie_actor(state, ctx)?;
    let (wid, body) = (require_entity_id(raw_wid, "workId")?, parse_json_object(req)?);
    let (cid, self_ep) = (req_uuid(&body, "conversationId")?, req_uuid(&body, "selfSessionEpoch")?);
    let exp_rev = req_id_str(body.get("expectedRevisionId"), 160, "expectedRevisionId")?;
    let exp_lease = body.get("expectedLeaseRevision").and_then(Value::as_str).and_then(|s| s.parse::<u64>().ok()).filter(|&n| n >= 1)
        .ok_or_else(|| ApiError::bad_request("expectedLeaseRevision 오류"))?;
    let now = unix_timestamp_ms();
    let out = with_ledger(state, ledger, false, |data| {
        let zid = data.acoustic_conversations.get(&cid).filter(|c| c.work_id == wid).map(|c| c.zone_id.as_str());
        if !acoustic_work_access(state, data, &actor, wid, zid)?.view { return Err(forbid_view()); }
        let c = data.acoustic_conversations.get(&cid).filter(|c| c.work_id == wid).ok_or_else(missing_conv)?;
        require_member(c, &actor, &self_ep)?;
        let cur = reconcile(data, wid, &cid, now).ok_or_else(|| a_err("proof"))?;
        if cur.status == "revoked" { return Ok(json!({ "conversation": conv_dto(&cur), "replayed": false })); }
        if cur.status != "active" || cur.revision_id != exp_rev || cur.lease_revision != Some(exp_lease) { return Err(a_err("stale")); }
        let min_exp = cur.members.iter().filter_map(|m| data.acoustic_sessions.get(&m.session_epoch).map(|s| s.expires_at_ms)).min().unwrap_or(cur.expires_at_ms);
        let lrev = next_clk(data);
        let t = data.acoustic_conversations.get_mut(&cid).unwrap();
        t.lease_revision = Some(lrev);
        t.expires_at_ms = min_exp;
        Ok(json!({ "conversation": conv_dto(t), "replayed": false }))
    })?;
    Ok(no_store_json(200, &out))
}
