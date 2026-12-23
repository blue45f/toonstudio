#![forbid(unsafe_code)]
//! 교육 기관·반·초대 코드·구성원 관리 13개 엔드포인트 구현.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::model::{
    ClassInviteRecord, ClassMemberRecord, ClassRecord, EducationLedger, InstitutionRecord,
};
use super::views::{class_view, institution_view, invite_view, member_view};
use super::policy::{
    create_invite_code, hash_invite_code, is_class_role, is_classroom_template_id,
    is_institution_kind, nfkc_normalize, normalize_education_name, parse_canonical_iso_ms,
    strict_js_int, INVITE_DEFAULT_MAX_USES, INVITE_TTL_MS,
};
use super::{conflict, parse_json_value, private_no_store_json, require_user_id};

fn generate_unique_invite_code(data: &EducationLedger, pending_hashes: &HashSet<String>) -> (String, String) {
    for _ in 0..32 {
        let code = create_invite_code();
        let hash = hash_invite_code(&code);
        if !pending_hashes.contains(&hash)
            && !data.invites.values().any(|inv| inv.code_hash == hash)
        {
            return (code, hash);
        }
    }
    let code = create_invite_code();
    let hash = hash_invite_code(&code);
    (code, hash)
}

pub(super) fn create_institution(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let Some(map) = body.as_object() else {
        return Err(ApiError::bad_request("기관 정보가 올바르지 않아요."));
    };
    let Some(name) = normalize_education_name(map.get("name")) else {
        return Err(ApiError::bad_request("기관 이름이 비어 있거나 너무 길어요."));
    };
    let Some(kind) = map
        .get("kind")
        .and_then(Value::as_str)
        .filter(|k| is_institution_kind(k))
    else {
        return Err(ApiError::bad_request("기관 종류가 올바르지 않아요."));
    };
    let region: String = map
        .get("region")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(40).collect())
        .unwrap_or_default();
    let contact_email: String = map
        .get("contactEmail")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().take(160).collect())
        .unwrap_or_default();
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let id = random_uuid_v4();
        let row = InstitutionRecord {
            id: id.clone(),
            name,
            kind: kind.to_string(),
            region,
            contact_email,
            owner_id: actor_id,
            status: "active".to_string(),
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        let view = institution_view(&row);
        data.institutions.insert(id, row);
        Ok(json!({ "institution": view }))
    })?;
    Ok(HttpResponse::json(201, &payload))
}

pub(super) fn list_my_institutions(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let mut rows: Vec<&InstitutionRecord> = data
            .institutions
            .values()
            .filter(|row| row.owner_id == actor_id)
            .collect();
        rows.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        let items: Vec<Value> = rows.into_iter().map(institution_view).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn create_class(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let institution = data.require_institution(institution_id)?;
        data.require_institution_owner(&actor_id, institution)?;
        if institution.status != "active" {
            return Err(conflict("이용이 정지된 기관이에요."));
        }
        let inst_id = institution.id.clone();
        let Some(map) = body.as_object() else {
            return Err(ApiError::bad_request("반 정보가 올바르지 않아요."));
        };
        let Some(name) = normalize_education_name(map.get("name")) else {
            return Err(ApiError::bad_request("반 이름이 비어 있거나 너무 길어요."));
        };
        let template_id = map
            .get("templateId")
            .and_then(Value::as_str)
            .filter(|t| is_classroom_template_id(t))
            .unwrap_or("webtoon-foundation")
            .to_string();
        let description: String = map
            .get("description")
            .and_then(Value::as_str)
            .map(|s| s.trim().chars().take(1200).collect())
            .unwrap_or_default();
        let id = random_uuid_v4();
        let row = ClassRecord {
            id: id.clone(),
            institution_id: inst_id,
            name,
            template_id,
            description,
            status: "active".to_string(),
            created_by: actor_id,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        let view = class_view(&row);
        data.classes.insert(id, row);
        Ok(json!({ "class": view }))
    })?;
    Ok(HttpResponse::json(201, &payload))
}

pub(super) fn list_classes(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let institution = data.require_institution(institution_id)?;
        let is_owner = institution.owner_id == actor_id;
        let inst_id = institution.id.clone();
        let mut rows: Vec<&ClassRecord> = data
            .classes
            .values()
            .filter(|row| row.institution_id == inst_id)
            .filter(|row| is_owner || data.find_active_class_member(&row.id, actor_id).is_some())
            .collect();
        rows.sort_by_key(|row| row.created_at_ms);
        let items: Vec<Value> = rows.into_iter().map(class_view).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn list_my_classes(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let mut memberships: Vec<&ClassMemberRecord> = data
            .members
            .values()
            .filter(|m| m.user_id == actor_id && m.status == "active")
            .collect();
        memberships.sort_by_key(|m| m.joined_at_ms);
        let mut items = Vec::with_capacity(memberships.len());
        for membership in memberships {
            let Some(class_row) = data.classes.get(&membership.class_id) else {
                continue;
            };
            let institution_name = data
                .institutions
                .get(&class_row.institution_id)
                .map(|i| i.name.as_str())
                .unwrap_or("");
            items.push(json!({
                "class": class_view(class_row),
                "institutionName": institution_name,
                "role": membership.role,
            }));
        }
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn create_invite(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    class_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let class_row = data.require_class(class_id)?.clone();
        data.require_class_instructor(&actor_id, &class_row)?;
        if class_row.status != "active" {
            return Err(conflict("보관된 반에는 초대할 수 없어요."));
        }
        let role = body
            .as_object()
            .and_then(|m| m.get("role"))
            .and_then(Value::as_str)
            .filter(|r| is_class_role(r))
            .unwrap_or("student")
            .to_string();
        let max_uses = body
            .as_object()
            .and_then(|m| m.get("maxUses"))
            .and_then(strict_js_int)
            .filter(|&v| v > 0)
            .map(|v| (v.min(1000)) as u32)
            .unwrap_or(INVITE_DEFAULT_MAX_USES);
        let (code, code_hash) = generate_unique_invite_code(data, &HashSet::new());
        let id = random_uuid_v4();
        let row = ClassInviteRecord {
            id: id.clone(),
            class_id: class_row.id,
            role,
            code_hash,
            created_by: actor_id,
            expires_at_ms: now_ms.saturating_add(INVITE_TTL_MS),
            max_uses,
            used_count: 0,
            revoked_at_ms: None,
            created_at_ms: now_ms,
        };
        let view = invite_view(&row);
        data.invites.insert(id, row);
        Ok(json!({ "invite": view, "code": code }))
    })?;
    Ok(private_no_store_json(201, &payload))
}

pub(super) fn create_student_invites(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    class_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let class_row = data.require_class(class_id)?.clone();
        let (institution, _) = data.require_class_instructor(&actor_id, &class_row)?;
        if class_row.status != "active" || institution.status != "active" {
            return Err(conflict("운영 중인 기관과 반에만 초대할 수 있어요."));
        }
        let count = body
            .as_object()
            .filter(|m| m.len() == 1)
            .and_then(|m| m.get("count"))
            .and_then(strict_js_int)
            .filter(|&c| (1..=50).contains(&c))
            .ok_or_else(|| {
                ApiError::bad_request("학생 수를 1명부터 50명 사이의 정수로 입력해 주세요.")
            })? as usize;
        if !data.can_manage_class(&class_row.id, &actor_id) {
            return Err(conflict("반과 강사 권한을 다시 확인해 주세요."));
        }
        let expires_at_ms = now_ms.saturating_add(INVITE_TTL_MS);
        let mut used_hashes = HashSet::with_capacity(count);
        let mut items = Vec::with_capacity(count);
        for _ in 0..count {
            let (code, code_hash) = generate_unique_invite_code(data, &used_hashes);
            used_hashes.insert(code_hash.clone());
            let id = random_uuid_v4();
            let row = ClassInviteRecord {
                id: id.clone(),
                class_id: class_row.id.clone(),
                role: "student".to_string(),
                code_hash,
                created_by: actor_id.clone(),
                expires_at_ms,
                max_uses: 1,
                used_count: 0,
                revoked_at_ms: None,
                created_at_ms: now_ms,
            };
            let view = invite_view(&row);
            data.invites.insert(id, row);
            items.push(json!({ "invite": view, "code": code }));
        }
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(201, &payload))
}

pub(super) fn revoke_invite(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    class_id: &str,
    invite_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let class_row = data.require_class(class_id)?.clone();
        data.require_class_instructor(actor_id, &class_row)?;
        if !data.can_manage_class(&class_row.id, actor_id) {
            return Err(ApiError::not_found("이 반의 초대 코드를 찾을 수 없어요."));
        }
        let Some(invite) = data.invites.get_mut(invite_id) else {
            return Err(ApiError::not_found("이 반의 초대 코드를 찾을 수 없어요."));
        };
        if invite.class_id != class_row.id {
            return Err(ApiError::not_found("이 반의 초대 코드를 찾을 수 없어요."));
        }
        if invite.revoked_at_ms.is_none() {
            invite.revoked_at_ms = Some(now_ms);
        }
        Ok(json!({ "invite": invite_view(invite) }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn list_invites(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    class_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let class_row = data.require_class(class_id)?;
        data.require_class_instructor(actor_id, class_row)?;
        let cid = class_row.id.clone();
        let mut rows: Vec<&ClassInviteRecord> = data
            .invites
            .values()
            .filter(|row| row.class_id == cid)
            .collect();
        rows.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        let items: Vec<Value> = rows.into_iter().map(invite_view).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn join_class_with_invite(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let raw_code = body
        .as_object()
        .and_then(|m| m.get("code"))
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| ApiError::bad_request("초대 코드를 입력해 주세요."))?;
    let normalized = nfkc_normalize(raw_code).trim().to_uppercase();
    let code_hash = hash_invite_code(&normalized);
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let invite = data
            .invites
            .values()
            .find(|row| row.code_hash == code_hash)
            .cloned()
            .ok_or_else(|| ApiError::not_found("초대 코드를 찾을 수 없어요."))?;
        if invite.revoked_at_ms.is_some() {
            return Err(conflict("취소된 초대 코드예요."));
        }
        if invite.expires_at_ms < now_ms {
            return Err(conflict("만료된 초대 코드예요."));
        }
        if invite.used_count >= invite.max_uses {
            return Err(conflict("사용 횟수를 다 쓴 초대 코드예요."));
        }
        let class_row = data.require_class(&invite.class_id)?.clone();
        if class_row.status != "active" {
            return Err(conflict("보관된 반에는 들어갈 수 없어요."));
        }
        let inst_active = data
            .institutions
            .get(&class_row.institution_id)
            .is_some_and(|i| i.status == "active");
        if !inst_active || invite.expires_at_ms <= now_ms {
            return Err(conflict("이 초대 코드를 더 이상 사용할 수 없어요."));
        }
        let existing_id = data
            .find_class_member(&class_row.id, &actor_id)
            .map(|m| m.id.clone());
        let member = if let Some(member_id) = existing_id {
            let current = data.members.get(&member_id).cloned().ok_or_else(|| {
                conflict("이 초대 코드를 더 이상 사용할 수 없어요.")
            })?;
            if current.status == "active" {
                current
            } else {
                if let Some(inv_mut) = data.invites.get_mut(&invite.id) {
                    inv_mut.used_count += 1;
                }
                let updated = data
                    .members
                    .get_mut(&member_id)
                    .ok_or_else(|| conflict("이 초대 코드를 더 이상 사용할 수 없어요."))?;
                updated.role = invite.role.clone();
                updated.status = "active".to_string();
                updated.joined_at_ms = now_ms.max(updated.joined_at_ms.saturating_add(1));
                updated.updated_at_ms = now_ms;
                updated.clone()
            }
        } else {
            if let Some(inv_mut) = data.invites.get_mut(&invite.id) {
                inv_mut.used_count += 1;
            }
            let id = random_uuid_v4();
            let row = ClassMemberRecord {
                id: id.clone(),
                class_id: class_row.id.clone(),
                user_id: actor_id.clone(),
                role: invite.role.clone(),
                status: "active".to_string(),
                joined_at_ms: now_ms,
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
            };
            data.members.insert(id, row.clone());
            row
        };
        if member.role == "student" {
            let open_ids: Vec<String> = data
                .list_assignments_sorted(&class_row.id)
                .into_iter()
                .filter(|a| a.status == "open")
                .map(|a| a.id)
                .collect();
            let students = [actor_id];
            for assignment_id in open_ids {
                data.ensure_assigned_submissions(&assignment_id, &students, now_ms);
            }
        }
        Ok(json!({
            "class": class_view(&class_row),
            "member": member_view(&member),
        }))
    })?;
    Ok(HttpResponse::json(200, &payload))
}

pub(super) fn enrollment(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let institution = data.require_institution(institution_id)?;
        data.require_institution_owner(actor_id, institution)?;
        if institution.status != "active" {
            return Err(conflict("기관 운영 상태와 권한을 다시 확인해 주세요."));
        }
        let active_classes: HashSet<&str> = data
            .classes
            .values()
            .filter(|c| c.institution_id == institution.id && c.status == "active")
            .map(|c| c.id.as_str())
            .collect();
        let mut distinct_students: HashSet<&str> = HashSet::new();
        let mut memberships: usize = 0;
        for m in data.members.values() {
            if active_classes.contains(m.class_id.as_str())
                && m.role == "student"
                && m.status == "active"
            {
                memberships += 1;
                distinct_students.insert(m.user_id.as_str());
            }
        }
        let recorded_seats: i64 = data
            .licenses
            .values()
            .filter(|l| l.institution_id == institution.id && l.status == "recorded")
            .map(|l| l.seats)
            .sum();
        Ok(json!({
            "institutionId": institution.id,
            "students": distinct_students.len(),
            "memberships": memberships,
            "recordedSeats": recorded_seats,
        }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn remove_student(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    class_id: &str,
    member_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let body = parse_json_value(req)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let class_row = data.require_class(class_id)?.clone();
        data.require_class_instructor(actor_id, &class_row)?;
        let Some(map) = body.as_object().filter(|m| m.len() == 2) else {
            return Err(ApiError::bad_request(
                "제외할 학생과 참여 시각을 확인해 주세요.",
            ));
        };
        let Some(student_id) = map
            .get("studentId")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
        else {
            return Err(ApiError::bad_request(
                "제외할 학생과 참여 시각을 확인해 주세요.",
            ));
        };
        let Some(expected_joined_ms) = map
            .get("joinedAt")
            .and_then(Value::as_str)
            .and_then(parse_canonical_iso_ms)
        else {
            return Err(ApiError::bad_request(
                "제외할 학생과 참여 시각을 확인해 주세요.",
            ));
        };
        let owner_id = data
            .institutions
            .get(&class_row.institution_id)
            .map(|i| i.owner_id.as_str());
        if !data.can_manage_class(&class_row.id, actor_id)
            || student_id == actor_id
            || owner_id == Some(student_id)
        {
            return Err(conflict(
                "반 구성원이나 권한이 바뀌었어요. 목록을 다시 확인해 주세요.",
            ));
        }
        let Some(target) = data.members.get_mut(member_id) else {
            return Err(conflict(
                "반 구성원이나 권한이 바뀌었어요. 목록을 다시 확인해 주세요.",
            ));
        };
        if target.class_id != class_row.id
            || target.role != "student"
            || target.status != "active"
            || target.user_id != student_id
            || target.joined_at_ms != expected_joined_ms
        {
            return Err(conflict(
                "반 구성원이나 권한이 바뀌었어요. 목록을 다시 확인해 주세요.",
            ));
        }
        target.status = "removed".to_string();
        target.joined_at_ms = now_ms.max(target.joined_at_ms.saturating_add(1));
        target.updated_at_ms = now_ms;
        Ok(json!({ "member": member_view(target) }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn list_class_members(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    class_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let class_row = data.require_class(class_id)?;
        let (institution, member) = data.require_class_access(actor_id, class_row)?;
        let manager =
            institution.owner_id == actor_id || member.is_some_and(|m| m.role == "instructor");
        let inst_active = institution.status == "active";
        let inst_owner = institution.owner_id.as_str();
        let class_active = class_row.status == "active";
        let cid = class_row.id.as_str();
        let mut rows: Vec<&ClassMemberRecord> = data
            .members
            .values()
            .filter(|row| row.class_id == cid && (manager || row.status == "active"))
            .collect();
        rows.sort_by_key(|row| row.joined_at_ms);
        let items: Vec<Value> = rows
            .into_iter()
            .map(|row| {
                let mut val = member_view(row);
                let can_remove = manager
                    && inst_active
                    && class_active
                    && row.status == "active"
                    && row.role == "student"
                    && row.user_id != actor_id
                    && row.user_id != inst_owner;
                if let Value::Object(ref mut obj) = val {
                    obj.insert("canRemove".to_string(), json!(can_remove));
                }
                val
            })
            .collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}
