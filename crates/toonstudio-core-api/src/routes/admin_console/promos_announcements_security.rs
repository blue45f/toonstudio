#![forbid(unsafe_code)]
//! 관리자 프로모션(4)·공지사항(4)·보안 IP 규칙(3) 핸들러.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::guard_and_audit::{
    append_audit, json_no_store, parse_ip_address, parse_optional_timestamp_ms,
    require_admin_actor, require_body_object, AdminAccessTier,
};
use super::types::{
    AdminConsoleLedger, AnnouncementRecord, PromoRecord, SecurityIpRuleRecord,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn promos_value(data: &AdminConsoleLedger) -> Value {
    let mut rows: Vec<&PromoRecord> = data.promos.values().collect();
    rows.sort_by(|a, b| {
        let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
        let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
        tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
    });
    json!({ "items": rows })
}

pub(super) fn handle_get_promos(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(promos_value(data))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_upsert_promo(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let map = require_body_object(req)?;
        let code = map
            .get("code")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
            .to_ascii_uppercase();
        if code.is_empty() {
            return Err(ApiError::bad_request("프로모션 코드를 입력해 주세요."));
        }
        let discount_type = match map.get("discountType") {
            None | Some(Value::Null) => "percent",
            Some(Value::String(s)) => match s.trim().to_ascii_lowercase().as_str() {
                "percent" => "percent",
                "fixed" => "fixed",
                _ => return Err(ApiError::bad_request("지원하지 않는 할인 유형이에요.")),
            },
            _ => return Err(ApiError::bad_request("지원하지 않는 할인 유형이에요.")),
        };
        let parse_finite_number = |val: &Value, err_msg: &str| -> Result<f64, ApiError> {
            let num = match val {
                Value::Number(n) => n.as_f64(),
                Value::String(s) => s.trim().parse::<f64>().ok(),
                _ => None,
            };
            let Some(v) = num.filter(|v| v.is_finite()) else {
                return Err(ApiError::bad_request(err_msg));
            };
            Ok(v)
        };
        let discount_value = match map.get("discountValue") {
            None | Some(Value::Null) => 10_i64,
            Some(raw) => {
                let v = parse_finite_number(raw, "할인 값은 유한한 양수여야 해요.")?;
                if v <= 0.0 {
                    return Err(ApiError::bad_request("할인 값은 0보다 커야 해요."));
                }
                if discount_type == "percent" {
                    if !(1.0..=100.0).contains(&v) {
                        return Err(ApiError::bad_request(
                            "정률 할인 값은 1 이상 100 이하여야 해요.",
                        ));
                    }
                } else if !(1.0..=10_000_000.0).contains(&v) {
                    return Err(ApiError::bad_request(
                        "정액 할인 값은 1 이상 10,000,000 이하여야 해요.",
                    ));
                }
                v.floor() as i64
            }
        };
        let max_uses = match map.get("maxUses") {
            None | Some(Value::Null) => 100_i64,
            Some(raw) => {
                let v = parse_finite_number(raw, "최대 사용 횟수는 유한한 양수여야 해요.")?;
                if !(1.0..=1_000_000_000.0).contains(&v) {
                    return Err(ApiError::bad_request(
                        "최대 사용 횟수는 1 이상 1,000,000,000 이하여야 해요.",
                    ));
                }
                v.floor() as i64
            }
        };
        let is_active = map.get("isActive") != Some(&Value::Bool(false));
        let expires_at = parse_optional_timestamp_ms(
            map.get("expiresAt"),
            "만료 일시가 올바른 날짜가 아니에요.",
        )?
        .and_then(|ms| u64::try_from(ms).ok())
        .map(format_iso8601_utc);

        let req_id = match map.get("id") {
            None | Some(Value::Null) => None,
            Some(Value::String(s)) if !s.trim().is_empty() => Some(s.trim().to_string()),
            Some(Value::String(_)) => None,
            _ => return Err(ApiError::bad_request("프로모션 ID가 올바르지 않아요.")),
        };

        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        let saved_id = if let Some(id) = req_id {
            if data
                .promos
                .values()
                .any(|p| p.id != id && p.code.eq_ignore_ascii_case(&code))
            {
                return Err(ApiError::conflict(
                    "promo_code_duplicate",
                    "이미 사용 중인 프로모션 코드예요.",
                    None,
                ));
            }
            if let Some(p) = data.promos.get_mut(&id) {
                p.code = code.clone();
                p.discount_type = discount_type.to_string();
                p.discount_value = discount_value;
                p.max_uses = max_uses;
                p.is_active = is_active;
                p.expires_at = expires_at;
            } else {
                data.promos.insert(
                    id.clone(),
                    PromoRecord {
                        id: id.clone(),
                        code: code.clone(),
                        discount_type: discount_type.to_string(),
                        discount_value,
                        max_uses,
                        used_count: 0,
                        is_active,
                        expires_at,
                        created_at: now_iso.clone(),
                    },
                );
            }
            id
        } else if let Some(existing_id) = data
            .promos
            .values()
            .find(|p| p.code.eq_ignore_ascii_case(&code))
            .map(|p| p.id.clone())
        {
            if let Some(p) = data.promos.get_mut(&existing_id) {
                p.code = code.clone();
                p.discount_type = discount_type.to_string();
                p.discount_value = discount_value;
                p.max_uses = max_uses;
                p.is_active = is_active;
                p.expires_at = expires_at;
            }
            existing_id
        } else {
            let id = random_uuid_v4();
            data.promos.insert(
                id.clone(),
                PromoRecord {
                    id: id.clone(),
                    code: code.clone(),
                    discount_type: discount_type.to_string(),
                    discount_value,
                    max_uses,
                    used_count: 0,
                    is_active,
                    expires_at,
                    created_at: now_iso.clone(),
                },
            );
            id
        };
        append_audit(
            data,
            &actor,
            "PROMO_UPSERT",
            "promo",
            Some(&saved_id),
            json!({ "code": code, "discountType": discount_type, "discountValue": discount_value }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": saved_id, "code": code }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_toggle_promo(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
    promo_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        if let Some(p) = data.promos.get_mut(promo_id) {
            p.is_active = !p.is_active;
        }
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "PROMO_TOGGLE",
            "promo",
            Some(promo_id),
            crate::http_types::json_empty_object(),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": promo_id }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_delete_promo(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
    promo_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        data.promos.remove(promo_id);
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "PROMO_DELETE",
            "promo",
            Some(promo_id),
            crate::http_types::json_empty_object(),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": promo_id }))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn announcements_value(data: &AdminConsoleLedger) -> Value {
    let mut rows: Vec<&AnnouncementRecord> = data.announcements.values().collect();
    rows.sort_by(|a, b| {
        let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
        let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
        tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
    });
    let total = rows.len();
    json!({
        "items": rows,
        "meta": {
            "total": total,
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        },
    })
}

pub(super) fn handle_get_announcements(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(announcements_value(data))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_upsert_announcement(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let map = require_body_object(req)?;
        let title = map.get("title").and_then(Value::as_str).unwrap_or("").trim();
        if title.is_empty() {
            return Err(ApiError::bad_request("공지사항 제목을(를) 입력해 주세요."));
        }
        if title.chars().count() > 160 {
            return Err(ApiError::bad_request(
                "공지사항 제목은(는) 160자 이하로 입력해 주세요.",
            ));
        }
        let content = map
            .get("content")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        if content.chars().count() > 5_000 {
            return Err(ApiError::bad_request("내용은 5000자 이하로 입력해 주세요."));
        }
        let id = match map.get("id") {
            None | Some(Value::Null) => random_uuid_v4(),
            Some(Value::String(s)) if !s.trim().is_empty() => s.trim().to_string(),
            _ => return Err(ApiError::bad_request("공지사항 ID가 올바르지 않아요.")),
        };
        let level = map
            .get("level")
            .and_then(Value::as_str)
            .unwrap_or("info")
            .trim()
            .to_ascii_lowercase();
        if !matches!(level.as_str(), "info" | "warning" | "critical") {
            return Err(ApiError::bad_request("지원하지 않는 공지 수준 값이에요."));
        }
        let placement = map
            .get("placement")
            .and_then(Value::as_str)
            .unwrap_or("top_banner")
            .trim()
            .to_ascii_lowercase();
        if !matches!(
            placement.as_str(),
            "top_banner" | "popup_modal" | "community_top"
        ) {
            return Err(ApiError::bad_request("지원하지 않는 노출 위치 값이에요."));
        }
        let target_role = map
            .get("targetRole")
            .and_then(Value::as_str)
            .unwrap_or("all")
            .trim()
            .to_ascii_lowercase();
        if !matches!(
            target_role.as_str(),
            "all" | "user" | "creator" | "operator" | "admin"
        ) {
            return Err(ApiError::bad_request("지원하지 않는 대상 역할 값이에요."));
        }
        let is_active = map.get("isActive") != Some(&Value::Bool(false));
        let starts_ms = parse_optional_timestamp_ms(
            map.get("startsAt"),
            "시작 일시이(가) 올바른 날짜가 아니에요.",
        )?;
        let ends_ms = parse_optional_timestamp_ms(
            map.get("endsAt"),
            "종료 일시이(가) 올바른 날짜가 아니에요.",
        )?;
        if let (Some(s), Some(e)) = (starts_ms, ends_ms) {
            if e <= s {
                return Err(ApiError::bad_request(
                    "종료 일시는 시작 일시보다 뒤여야 해요.",
                ));
            }
        }
        let starts_at = starts_ms
            .and_then(|ms| u64::try_from(ms).ok())
            .map(format_iso8601_utc);
        let ends_at = ends_ms
            .and_then(|ms| u64::try_from(ms).ok())
            .map(format_iso8601_utc);
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        let created_at = data
            .announcements
            .get(&id)
            .map(|a| a.created_at.clone())
            .unwrap_or_else(|| now_iso.clone());

        data.announcements.insert(
            id.clone(),
            AnnouncementRecord {
                id: id.clone(),
                title: title.to_string(),
                content: content.to_string(),
                level: level.clone(),
                placement: placement.clone(),
                target_role: target_role.clone(),
                is_active,
                starts_at: starts_at.clone(),
                ends_at: ends_at.clone(),
                created_by: actor.id.clone(),
                created_at,
            },
        );
        append_audit(
            data,
            &actor,
            "ANNOUNCEMENT_UPSERT",
            "announcement",
            Some(&id),
            json!({
                "title": title,
                "level": level,
                "placement": placement,
                "targetRole": target_role,
                "isActive": is_active,
                "startsAt": starts_at,
                "endsAt": ends_at,
            }),
            &now_iso,
        );
        Ok(json!({
            "ok": true,
            "id": id,
            "title": title,
            "startsAt": starts_at,
            "endsAt": ends_at,
        }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_toggle_announcement(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
    ann_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        if ann_id.is_empty() {
            return Err(ApiError::bad_request("공지사항 ID가 필요해요."));
        }
        let Some(rec) = data.announcements.get_mut(ann_id) else {
            return Err(ApiError::bad_request("공지사항을 찾을 수 없어요."));
        };
        rec.is_active = !rec.is_active;
        let is_active = rec.is_active;
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "ANNOUNCEMENT_TOGGLE",
            "announcement",
            Some(ann_id),
            json!({ "isActive": is_active }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": ann_id, "isActive": is_active }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_delete_announcement(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
    ann_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        if ann_id.is_empty() {
            return Err(ApiError::bad_request("공지사항 ID가 필요해요."));
        }
        if data.announcements.remove(ann_id).is_none() {
            return Err(ApiError::bad_request("공지사항을 찾을 수 없어요."));
        }
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "ANNOUNCEMENT_DELETE",
            "announcement",
            Some(ann_id),
            crate::http_types::json_empty_object(),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": ann_id }))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_get_ip_rules(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let mut rows: Vec<&SecurityIpRuleRecord> = data.ip_rules.values().collect();
        rows.sort_by(|a, b| {
            let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
            let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
            tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
        });
        Ok(json!({ "items": rows }))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_add_ip_rule(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let map = require_body_object(req)?;
        let ip = parse_ip_address(map.get("ipAddress"))?;
        let reason = map
            .get("reason")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("보안 우려 IP 차단")
            .to_string();
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        let (saved_id, saved_reason) =
            if let Some(existing) = data.ip_rules.values().find(|r| r.ip_address == ip) {
                (existing.id.clone(), existing.reason.clone())
            } else {
                let id = random_uuid_v4();
                data.ip_rules.insert(
                    id.clone(),
                    SecurityIpRuleRecord {
                        id: id.clone(),
                        ip_address: ip.clone(),
                        reason: reason.clone(),
                        action: "block".to_string(),
                        created_by: actor.id.clone(),
                        created_at: now_iso.clone(),
                    },
                );
                (id, reason)
            };
        append_audit(
            data,
            &actor,
            "SECURITY_IP_BLOCK",
            "security",
            Some(&saved_id),
            json!({ "ipAddress": ip, "reason": saved_reason }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": saved_id, "ipAddress": ip }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_delete_ip_rule(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
    rule_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        data.ip_rules.remove(rule_id);
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "SECURITY_IP_UNBLOCK",
            "security",
            Some(rule_id),
            crate::http_types::json_empty_object(),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": rule_id }))
    })?;
    Ok(json_no_store(200, &body))
}
