#![forbid(unsafe_code)]
//! RBAC 권한·감사 및 구인 광장(파티·슬롯·메시지·프레즌스) 핸들러.

use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::plaza_cafes::public_read_short_json;
use super::rbac_catalog::{
    can_assign_target_role, evaluate_security_permission, roles_catalog_json, ALL_PERMISSIONS,
    ROLE_IDS,
};
use super::sse_runtime::StudioEcosystemRuntime;
use super::types::{
    EcosystemPlazaMessageRecord, EcosystemPlazaPartyRecord, EcosystemPlazaPresenceRecord,
    EcosystemPlazaSlot, RoleAssignmentRecord, SecurityAuditEntry, StudioEcosystemLedger,
    AVAILABILITIES, FACINGS, MAX_ASSIGNMENTS, MAX_AUDIT_LOGS, MAX_PLAZA_MESSAGES,
    MAX_PLAZA_PARTIES, MAX_PLAZA_PRESENCE, SCOPE_TYPES,
};
use super::{
    bounded_integer, bounded_text, enum_value, handle_public_stateless_catalog, new_id,
    no_store_json, now_iso, optional_bool, optional_text, parse_json_object,
    plaza_public_read_json, require_actor, with_ledger,
};
use crate::crypto::random_uuid_v4;
use crate::http_types::{percent_encode_component, HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn handle_rbac_roles(req: &HttpRequest, ctx: &RequestContext) -> HttpResponse {
    if ctx.auth_user.is_none() {
        if let Some(res) = handle_public_stateless_catalog(req) {
            return res;
        }
    }
    let mut res = HttpResponse::json(200, &roles_catalog_json());
    res.set_header("Cache-Control", "private, no-store");
    res.set_header("Vary", "Authorization, Cookie");
    res
}

pub(super) fn handle_rbac_evaluate(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let permission = enum_value(body.get("permission"), "권한", ALL_PERMISSIONS)?.to_string();
    // 본문 clientIp는 위조 가능하므로 형식만 검증하고 판정 근거로 쓰지 않는다.
    optional_text(body.get("clientIp"), "접속 IP", 64)?;
    let requested_target = optional_text(body.get("userId"), "평가 대상", 128)?;
    let target_user_id = if requested_target.is_empty() {
        actor.clone()
    } else {
        requested_target
    };

    let result = with_ledger(state, ledger, true, |data| {
        if target_user_id != actor && !data.has_permission(&actor, "rbac:manage_roles") {
            return Err(ApiError::forbidden(
                "다른 사용자의 권한은 역할 관리 권한자만 평가할 수 있어요.",
            ));
        }
        let assignment = data
            .assignments
            .get(&target_user_id)
            .cloned()
            .unwrap_or_else(|| RoleAssignmentRecord {
                user_id: target_user_id.clone(),
                display_name: "미지정 게스트".to_string(),
                role_id: "guest_reviewer".to_string(),
                scope_type: "project".to_string(),
                scope_id: "default".to_string(),
                extra_granted: None,
                explicitly_revoked: None,
                allowed_ip_cidrs: None,
            });
        let mut eval = evaluate_security_permission(&assignment, &permission);
        let has_ip_limit = assignment
            .allowed_ip_cidrs
            .as_ref()
            .is_some_and(|ips| !ips.is_empty());
        if eval.get("allowed").and_then(Value::as_bool) == Some(true) && has_ip_limit {
            if let Value::Object(ref mut map) = eval {
                map.insert("allowed".into(), json!(false));
                map.insert("enforceWatermark".into(), json!(true));
                map.insert(
                    "reasonKo".into(),
                    json!("접속 IP를 확인할 수 없어 IP 제한이 걸린 권한은 허용하지 않아요."),
                );
            }
        }
        Ok(eval)
    })?;
    Ok(no_store_json(201, &result))
}

pub(super) fn handle_rbac_assign(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let target_user_id = bounded_text(body.get("targetUserId"), "대상 사용자", 128, true)?;
    let role_id = enum_value(body.get("roleId"), "역할", ROLE_IDS)?.to_string();
    let scope_type = enum_value(body.get("scopeType"), "범위 종류", SCOPE_TYPES)?.to_string();
    let scope_id = bounded_text(body.get("scopeId"), "범위", 128, true)?;
    let raw_display = optional_text(body.get("displayName"), "표시 이름", 80)?;
    let display_name = if raw_display.is_empty() {
        target_user_id.clone()
    } else {
        raw_display
    };

    let (response_val, evt_payload) = with_ledger(state, ledger, false, |data| {
        let actor_rec = data.assignments.get(&actor_id).cloned();
        let allowed = actor_rec.as_ref().is_some_and(|a| {
            let scope_allowed = data.is_studio_owner_for_workspace(&actor_id, &scope_id)
                || (a.scope_type == scope_type && a.scope_id == scope_id);
            target_user_id != actor_id
                && can_assign_target_role(&a.role_id, &role_id)
                && data.has_permission(&actor_id, "rbac:manage_roles")
                && scope_allowed
        });
        if !allowed {
            return Err(ApiError::forbidden(
                "해당 보안 역할을 부여할 수 있는 권한이 없어요.",
            ));
        }
        if !data.assignments.contains_key(&target_user_id)
            && data.assignments.len() >= MAX_ASSIGNMENTS
        {
            return Err(ApiError::bad_request("역할 배정 저장 공간이 가득 찼어요."));
        }
        let previous_role = data
            .assignments
            .get(&target_user_id)
            .map(|a| a.role_id.clone())
            .unwrap_or_else(|| "none".to_string());
        let assignment = RoleAssignmentRecord {
            user_id: target_user_id.clone(),
            display_name,
            role_id: role_id.clone(),
            scope_type: scope_type.clone(),
            scope_id: scope_id.clone(),
            extra_granted: None,
            explicitly_revoked: None,
            allowed_ip_cidrs: None,
        };
        data.assignments
            .insert(target_user_id.clone(), assignment.clone());
        let audit = SecurityAuditEntry {
            id: format!("audit-{}", &random_uuid_v4()[..12]),
            actor_user_id: actor_id.clone(),
            action: format!("role.assigned:{previous_role}->{role_id}"),
            target_user_id: target_user_id.clone(),
            scope_type: scope_type.clone(),
            scope_id: scope_id.clone(),
            created_at: now_iso(),
        };
        data.audit_logs.push_front(audit.clone());
        if data.audit_logs.len() > MAX_AUDIT_LOGS {
            data.audit_logs.truncate(MAX_AUDIT_LOGS);
        }
        let evt = json!({
            "targetUserId": target_user_id,
            "roleId": role_id,
            "scopeType": scope_type,
            "scopeId": scope_id,
        });
        Ok((json!({ "assignment": assignment, "audit": audit }), evt))
    })?;

    runtime.emit("rbac.role_assigned", evt_payload);
    Ok(no_store_json(201, &response_val))
}

pub(super) fn handle_rbac_audit_logs(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let val = with_ledger(state, ledger, true, |data| {
        if !data.has_permission(&actor, "audit:view_logs") {
            return Err(ApiError::forbidden(
                "보안 감사 로그를 볼 수 있는 권한이 없어요.",
            ));
        }
        let slice: Vec<&SecurityAuditEntry> = data.audit_logs.iter().take(50).collect();
        Ok(json!({ "items": slice }))
    })?;
    Ok(no_store_json(200, &val))
}

pub(super) fn handle_list_plaza_parties(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let val = with_ledger(state, ledger, true, |data| {
        Ok(json!({ "parties": &data.plaza_parties }))
    })?;
    Ok(plaza_public_read_json(req, ctx, &val))
}

pub(super) fn handle_create_plaza_party(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let title = bounded_text(body.get("title"), "파티 모집 제목", 120, true)?;
    if title.chars().count() < 2 {
        return Err(ApiError::bad_request(
            "파티 모집 제목은 2자 이상이어야 해요.",
        ));
    }
    let collab_raw = optional_text(body.get("collaborationPostId"), "연결 공고", 80)?;
    let collaboration_post_id = (!collab_raw.is_empty()).then_some(collab_raw);
    let studio_raw = optional_text(body.get("studioName"), "스튜디오 이름", 80)?;
    let genre_raw = optional_text(body.get("genre"), "장르", 40)?;
    let role_raw = optional_text(body.get("roleCode"), "역할 코드", 32)?;
    let raw_budget = match body.get("budgetPerCutKrw") {
        None => 15_000,
        Some(v) => bounded_integer(Some(v), "컷당 예산", 0, 10_000_000)?,
    };
    let urgent = optional_bool(body.get("urgent"), "긴급 여부")?.unwrap_or(false);

    let party = EcosystemPlazaPartyRecord {
        party_id: new_id("party"),
        title,
        studio_name: if studio_raw.is_empty() {
            "독립 스튜디오".to_string()
        } else {
            studio_raw
        },
        genre: if genre_raw.is_empty() {
            "modern-fantasy".to_string()
        } else {
            genre_raw
        },
        creator_user_id: Some(actor.clone()),
        collaboration_post_id: collaboration_post_id.clone(),
        slots: vec![EcosystemPlazaSlot {
            slot_id: new_id("slot"),
            role_code: if role_raw.is_empty() {
                "001.003".to_string()
            } else {
                role_raw
            },
            required_count: 1,
            filled_avatar_ids: Vec::new(),
            budget_per_cut_krw: raw_budget.max(5_000) as u64,
            urgent,
        }],
    };

    let (response_val, evt_payload) = with_ledger(state, ledger, false, |data| {
        data.plaza_parties.push_front(party.clone());
        if data.plaza_parties.len() > MAX_PLAZA_PARTIES {
            data.plaza_parties.truncate(MAX_PLAZA_PARTIES);
        }
        let mut evt = Map::new();
        evt.insert("partyId".into(), json!(party.party_id));
        evt.insert("title".into(), json!(party.title));
        evt.insert("genre".into(), json!(party.genre));
        evt.insert("creatorUserId".into(), json!(actor));
        if let Some(ref post_id) = collaboration_post_id {
            evt.insert("collaborationPostId".into(), json!(post_id));
        }
        Ok((json!(party), Value::Object(evt)))
    })?;

    runtime.emit("plaza.party_created", evt_payload);
    Ok(no_store_json(201, &response_val))
}

pub(super) fn handle_assign_plaza_slot(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    party_id_param: &str,
    slot_id_param: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let clean_party_id = bounded_text(
        Some(&Value::String(party_id_param.to_string())),
        "파티 식별자",
        128,
        true,
    )?;
    let clean_slot_id = bounded_text(
        Some(&Value::String(slot_id_param.to_string())),
        "슬롯 식별자",
        128,
        true,
    )?;
    let clean_avatar_id = bounded_text(body.get("avatarId"), "아바타 식별자", 128, true)?;
    let handoff_review_path = format!(
        "/collaborate/workspace?party={}&slot={}",
        percent_encode_component(&clean_party_id),
        percent_encode_component(&clean_slot_id),
    );

    let (response_val, emit_evt) = with_ledger(state, ledger, false, |data| {
        let Some(party) = data
            .plaza_parties
            .iter_mut()
            .find(|p| p.party_id == clean_party_id)
        else {
            return Err(ApiError::bad_request("존재하지 않는 구인 광장 파티예요."));
        };
        if party.creator_user_id.as_deref() != Some(actor.as_str()) {
            return Err(ApiError::forbidden(
                "파티 슬롯은 파티를 만든 사람만 배정할 수 있어요.",
            ));
        }
        let Some(slot_idx) = party.slots.iter().position(|s| s.slot_id == clean_slot_id) else {
            return Err(ApiError::bad_request("존재하지 않는 파티 슬롯이에요."));
        };
        if party.slots[slot_idx]
            .filled_avatar_ids
            .iter()
            .any(|id| id == &clean_avatar_id)
        {
            return Ok((
                json!({
                    "party": &*party,
                    "assigned": true,
                    "brokerageFeeRate": 0,
                    "handoffReviewPath": handoff_review_path,
                }),
                None,
            ));
        }
        if party.slots[slot_idx].filled_avatar_ids.len() >= party.slots[slot_idx].required_count {
            return Err(ApiError::bad_request(
                "해당 파티 슬롯 정원이 이미 마감됐어요.",
            ));
        }
        party.slots[slot_idx]
            .filled_avatar_ids
            .push(clean_avatar_id.clone());
        Ok((
            json!({
                "party": &*party,
                "assigned": true,
                "brokerageFeeRate": 0,
                "handoffReviewPath": handoff_review_path,
            }),
            Some(json!({
                "partyId": clean_party_id,
                "slotId": clean_slot_id,
                "avatarId": clean_avatar_id,
                "handoffReviewPath": handoff_review_path,
            })),
        ))
    })?;

    if let Some(evt) = emit_evt {
        runtime.emit("plaza.slot_assigned", evt);
    }
    Ok(no_store_json(201, &response_val))
}

pub(super) fn handle_list_plaza_messages(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let party_filter = match req.query_first("partyId") {
        None => None,
        Some(raw) => {
            let clean = optional_text(Some(&Value::String(raw.to_string())), "파티 식별자", 128)?;
            (!clean.is_empty()).then_some(clean)
        }
    };
    let val = with_ledger(state, ledger, true, |data| {
        let items: Vec<&EcosystemPlazaMessageRecord> = match party_filter.as_deref() {
            Some(pid) => data
                .plaza_messages
                .iter()
                .filter(|m| m.party_id.as_deref() == Some(pid) || m.party_id.is_none())
                .take(50)
                .collect(),
            None => data.plaza_messages.iter().take(50).collect(),
        };
        Ok(json!({ "items": items }))
    })?;
    Ok(public_read_short_json(req, ctx, &val))
}

pub(super) fn handle_post_plaza_message(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let text = bounded_text(body.get("text"), "광장 소통 메시지", 280, true)?;
    if text.chars().count() < 2 {
        return Err(ApiError::bad_request(
            "광장 소통 메시지는 2자 이상 280자 이하로 입력해 주세요.",
        ));
    }
    let party_raw = optional_text(body.get("partyId"), "파티 식별자", 128)?;
    let sender_raw = optional_text(body.get("senderName"), "보낸 사람 이름", 40)?;
    let role_raw = optional_text(body.get("roleLabel"), "역할 표시", 30)?;
    let record = EcosystemPlazaMessageRecord {
        id: new_id("plaza-msg"),
        party_id: (!party_raw.is_empty()).then_some(party_raw),
        sender_id: Some(actor),
        sender_name: if sender_raw.is_empty() {
            "광장 창작자".to_string()
        } else {
            sender_raw
        },
        role_label: if role_raw.is_empty() {
            "어시스턴트·작가".to_string()
        } else {
            role_raw
        },
        text,
        created_at: now_iso(),
    };
    let val = with_ledger(state, ledger, false, |data| {
        data.plaza_messages.push_front(record.clone());
        if data.plaza_messages.len() > MAX_PLAZA_MESSAGES {
            data.plaza_messages.truncate(MAX_PLAZA_MESSAGES);
        }
        Ok(json!(record))
    })?;

    runtime.emit("plaza.message_posted", val.clone());
    Ok(no_store_json(201, &val))
}

pub(super) fn handle_list_plaza_presence(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
) -> Result<HttpResponse, ApiError> {
    let val = with_ledger(state, ledger, true, |data| {
        Ok(json!({ "items": &data.plaza_presence }))
    })?;
    Ok(no_store_json(200, &val))
}

pub(super) fn handle_upsert_plaza_presence(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let availability = match body.get("availability") {
        None => "online-ready".to_string(),
        Some(v) => enum_value(Some(v), "대기 상태", AVAILABILITIES)?.to_string(),
    };
    let parsed_tools: Option<Vec<String>> = match body.get("tools") {
        None => None,
        Some(Value::Array(arr)) if arr.len() <= 10 => {
            let mut list = Vec::with_capacity(arr.len());
            for item in arr {
                list.push(bounded_text(Some(item), "사용 도구", 40, true)?);
            }
            Some(list)
        }
        Some(_) => {
            return Err(ApiError::bad_request(
                "사용 도구는 최대 10개까지 입력해 주세요.",
            ));
        }
    };
    let nickname_raw = optional_text(body.get("nickname"), "닉네임", 40)?;
    let role_raw = optional_text(body.get("roleCode"), "역할 코드", 32)?;
    let avatar_in = optional_text(body.get("avatarArchetype"), "아바타 종류", 32)?;
    let has_headline_key = body.contains_key("headline");
    let headline_in = if has_headline_key {
        let s = optional_text(body.get("headline"), "한줄 간판", 48)?;
        (!s.is_empty()).then_some(s)
    } else {
        None
    };
    let emote_in = optional_text(body.get("emoteId"), "감정 동작", 32)?;
    let floor_x_in = match body.get("floorX") {
        None => None,
        Some(v) => Some(bounded_integer(Some(v), "가로 좌표", 0, 2000)? as u32),
    };
    let floor_y_in = match body.get("floorY") {
        None => None,
        Some(v) => Some(bounded_integer(Some(v), "세로 좌표", 0, 2000)? as u32),
    };
    let facing_in = match body.get("facing") {
        None => None,
        Some(v) => Some(enum_value(Some(v), "아바타 방향", FACINGS)?.to_string()),
    };
    let raw_rate = match body.get("cutRateKrw") {
        None => 15_000,
        Some(v) => bounded_integer(Some(v), "컷 단가", 0, 10_000_000)?,
    };

    let (response_val, evt_payload) = with_ledger(state, ledger, false, |data| {
        let existing = data.plaza_presence.iter().find(|p| p.user_id == actor).cloned();
        let avatar_archetype = (!avatar_in.is_empty())
            .then_some(avatar_in)
            .or_else(|| existing.as_ref().and_then(|e| e.avatar_archetype.clone()));
        let headline = if has_headline_key {
            headline_in
        } else {
            existing.as_ref().and_then(|e| e.headline.clone())
        };
        let emote_id = (!emote_in.is_empty())
            .then_some(emote_in)
            .or_else(|| existing.as_ref().and_then(|e| e.emote_id.clone()));
        let floor_x = floor_x_in.or_else(|| existing.as_ref().and_then(|e| e.floor_x));
        let floor_y = floor_y_in.or_else(|| existing.as_ref().and_then(|e| e.floor_y));
        let facing = facing_in.or_else(|| existing.as_ref().and_then(|e| e.facing.clone()));
        let tools = match parsed_tools {
            Some(ref list) if !list.is_empty() => list.clone(),
            _ => vec!["clip-studio-ex".to_string()],
        };
        let record = EcosystemPlazaPresenceRecord {
            user_id: actor.clone(),
            nickname: if nickname_raw.is_empty() {
                "익명 어시스턴트".to_string()
            } else {
                nickname_raw
            },
            role_code: if role_raw.is_empty() {
                "001.003".to_string()
            } else {
                role_raw
            },
            availability,
            tools,
            cut_rate_krw: raw_rate.max(5_000) as u64,
            avatar_archetype: avatar_archetype.clone(),
            headline: headline.clone(),
            emote_id: emote_id.clone(),
            floor_x,
            floor_y,
            facing: facing.clone(),
            updated_at: now_iso(),
        };
        data.plaza_presence.retain(|p| p.user_id != actor);
        data.plaza_presence.push(record.clone());
        if data.plaza_presence.len() > MAX_PLAZA_PRESENCE {
            let drain_count = data.plaza_presence.len() - MAX_PLAZA_PRESENCE;
            data.plaza_presence.drain(0..drain_count);
        }
        let mut evt = Map::new();
        evt.insert("userId".into(), json!(record.user_id));
        evt.insert("nickname".into(), json!(record.nickname));
        evt.insert("roleCode".into(), json!(record.role_code));
        evt.insert("availability".into(), json!(record.availability));
        if let Some(ref v) = avatar_archetype {
            evt.insert("avatarArchetype".into(), json!(v));
        }
        if let Some(ref v) = headline {
            evt.insert("headline".into(), json!(v));
        }
        if let Some(ref v) = emote_id {
            evt.insert("emoteId".into(), json!(v));
        }
        if let Some(v) = floor_x {
            evt.insert("floorX".into(), json!(v));
        }
        if let Some(v) = floor_y {
            evt.insert("floorY".into(), json!(v));
        }
        if let Some(ref v) = facing {
            evt.insert("facing".into(), json!(v));
        }
        Ok((json!(record), Value::Object(evt)))
    })?;

    runtime.emit("plaza.presence_updated", evt_payload);
    Ok(no_store_json(201, &response_val))
}
