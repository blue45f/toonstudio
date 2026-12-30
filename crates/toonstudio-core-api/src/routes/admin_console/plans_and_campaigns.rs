#![forbid(unsafe_code)]
//! 관리자 요금 플랜(2) 및 후원 캠페인(3) 핸들러 — 원장 파생 `raisedAmountCents` 강제.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::guard_and_audit::{
    append_audit, json_no_store, parse_bool_lenient, parse_bool_query_opt,
    parse_optional_timestamp_ms, parse_positive_i64, parse_string_bounded, require_admin_actor,
    require_body_object, resolve_effective_user, AdminAccessTier,
};
use super::types::{AdminConsoleLedger, CampaignRecord, PlanRecord};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn get_plans_value(data: &AdminConsoleLedger) -> Value {
    let mut rows: Vec<&PlanRecord> = data.plans.values().collect();
    rows.sort_by(|a, b| {
        let ta = parse_iso8601_ms(&a.updated_at).unwrap_or(0);
        let tb = parse_iso8601_ms(&b.updated_at).unwrap_or(0);
        tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
    });
    json!({ "items": rows, "currency": "KRW" })
}

pub(super) fn handle_get_plans(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(get_plans_value(data))
    })?;
    Ok(json_no_store(200, &body))
}

fn parse_perks(val: Option<&Value>) -> Vec<String> {
    match val {
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(|v| match v {
                Value::String(s) => Some(s.trim().to_string()),
                Value::Number(n) => Some(n.to_string()),
                Value::Bool(b) => Some(b.to_string()),
                _ => None,
            })
            .filter(|s| !s.is_empty())
            .take(12)
            .collect(),
        Some(Value::String(s)) => s
            .split(',')
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .take(12)
            .collect(),
        _ => Vec::new(),
    }
}

pub(super) fn handle_upsert_plan(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let map = require_body_object(req)?;
        let id = map
            .get("id")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let code = parse_string_bounded(map.get("code"), "", 36).to_ascii_lowercase();
        let name = parse_string_bounded(map.get("name"), "", 64);
        let description = parse_string_bounded(map.get("description"), "", 500);
        let currency_raw = parse_string_bounded(map.get("currency"), "KRW", 12).to_ascii_uppercase();
        let currency = if currency_raw.is_empty() {
            "KRW".to_string()
        } else {
            currency_raw
        };
        let interval_days = parse_positive_i64(map.get("intervalDays"), 30, 1, 3_650) as u32;
        let price_cents = parse_positive_i64(map.get("priceCents"), 0, 0, 1_000_000_000);
        let perks = parse_perks(map.get("perks"));
        let is_active = parse_bool_lenient(map.get("isActive"), true);

        if code.is_empty() {
            return Err(ApiError::bad_request("유효한 플랜 코드를 입력해 주세요."));
        }
        if name.is_empty() {
            return Err(ApiError::bad_request("플랜 이름을 입력해 주세요."));
        }

        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        if let Some(existing_id) = id {
            if !data.plans.contains_key(&existing_id) {
                return Err(ApiError::bad_request("수정 대상 플랜을 찾을 수 없어요."));
            }
            if data
                .plans
                .values()
                .any(|p| p.code == code && p.id != existing_id)
            {
                return Err(ApiError::bad_request("같은 플랜 코드가 이미 있어요."));
            }
            let created_at = data.plans[&existing_id].created_at.clone();
            let updated = PlanRecord {
                id: existing_id.clone(),
                code: code.clone(),
                name: name.clone(),
                description,
                interval_days,
                currency: currency.clone(),
                price_cents,
                perks,
                is_active,
                created_at,
                updated_at: now_iso.clone(),
            };
            data.plans.insert(existing_id.clone(), updated.clone());
            append_audit(
                data,
                &actor,
                "PLAN_UPDATE",
                "plan",
                Some(&existing_id),
                json!({
                    "code": code,
                    "name": name,
                    "intervalDays": interval_days,
                    "currency": currency,
                    "priceCents": price_cents,
                    "isActive": is_active,
                }),
                &now_iso,
            );
            return Ok(json!({ "ok": true, "item": updated }));
        }

        if data.plans.values().any(|p| p.code == code) {
            return Err(ApiError::bad_request("중복된 플랜 코드예요."));
        }
        let new_id = random_uuid_v4();
        let inserted = PlanRecord {
            id: new_id.clone(),
            code: code.clone(),
            name: name.clone(),
            description,
            interval_days,
            currency: currency.clone(),
            price_cents,
            perks,
            is_active,
            created_at: now_iso.clone(),
            updated_at: now_iso.clone(),
        };
        data.plans.insert(new_id.clone(), inserted.clone());
        append_audit(
            data,
            &actor,
            "PLAN_CREATE",
            "plan",
            Some(&new_id),
            json!({
                "code": code,
                "name": name,
                "intervalDays": interval_days,
                "currency": currency,
                "priceCents": price_cents,
                "isActive": is_active,
            }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "item": inserted }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn compute_campaign_raised_cents(ledger: &AdminConsoleLedger, campaign_id: &str) -> i64 {
    ledger
        .revenue_ledger
        .values()
        .filter(|ev| {
            ev.campaign_id.as_deref() == Some(campaign_id)
                && ev.status == "paid"
                && ev.currency == "KRW"
        })
        .map(|ev| ev.amount_cents)
        .sum()
}

pub(super) fn get_campaigns_value(
    state: &CoreState,
    ledger: &AdminConsoleLedger,
    req: Option<&HttpRequest>,
) -> Value {
    let creator_filter = req
        .and_then(|r| r.query_first("creatorId"))
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let title_filter = req
        .and_then(|r| r.query_first("title"))
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());
    let active_filter = req.and_then(|r| parse_bool_query_opt(r.query_first("isActive")));

    let mut rows: Vec<&CampaignRecord> = ledger
        .campaigns
        .values()
        .filter(|c| {
            if let Some(cf) = creator_filter {
                if c.creator_id != cf {
                    return false;
                }
            }
            if let Some(af) = active_filter {
                if c.is_active != af {
                    return false;
                }
            }
            if let Some(ref tf) = title_filter {
                if !c.title.to_ascii_lowercase().contains(tf) {
                    return false;
                }
            }
            true
        })
        .collect();
    rows.sort_by(|a, b| {
        let ta = parse_iso8601_ms(&a.updated_at).unwrap_or(0);
        let tb = parse_iso8601_ms(&b.updated_at).unwrap_or(0);
        tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
    });

    let items: Vec<Value> = rows
        .into_iter()
        .map(|c| {
            let creator = resolve_effective_user(state, ledger, &c.creator_id);
            let plan = c.plan_id.as_deref().and_then(|pid| ledger.plans.get(pid));
            json!({
                "id": c.id,
                "creatorId": c.creator_id,
                "titleId": c.title_id,
                "planId": c.plan_id,
                "title": c.title,
                "description": c.description,
                "targetAmountCents": c.target_amount_cents,
                "raisedAmountCents": compute_campaign_raised_cents(ledger, &c.id),
                "isActive": c.is_active,
                "startsAt": c.starts_at,
                "endsAt": c.ends_at,
                "createdAt": c.created_at,
                "updatedAt": c.updated_at,
                "creatorName": creator.as_ref().and_then(|u| u.name.clone()),
                "creatorEmail": creator.map(|u| u.email),
                "planName": plan.map(|p| p.name.clone()),
                "planCode": plan.map(|p| p.code.clone()),
            })
        })
        .collect();
    json!({ "items": items, "currency": "KRW" })
}

pub(super) fn handle_get_campaigns(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(get_campaigns_value(state, data, Some(req)))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_upsert_campaign(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let map = require_body_object(req)?;
        let id = map
            .get("id")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let creator_id = parse_string_bounded(map.get("creatorId"), "", 64);
        let title_id = parse_string_bounded(map.get("titleId"), "", 64);
        let plan_id = parse_string_bounded(map.get("planId"), "", 64);
        let title = parse_string_bounded(map.get("title"), "", 120);
        let description = parse_string_bounded(map.get("description"), "", 1_000);
        let target_amount_cents =
            parse_positive_i64(map.get("targetAmountCents"), 0, 0, 10_000_000_000);
        let is_active = parse_bool_lenient(map.get("isActive"), true);
        let starts_ms =
            parse_optional_timestamp_ms(map.get("startsAt"), "날짜 형식이 올바르지 않아요.")?;
        let ends_ms =
            parse_optional_timestamp_ms(map.get("endsAt"), "날짜 형식이 올바르지 않아요.")?;

        if creator_id.is_empty() {
            return Err(ApiError::bad_request("크리에이터 ID가 필요해요."));
        }
        if title.is_empty() {
            return Err(ApiError::bad_request("캠페인 제목을 입력해 주세요."));
        }
        if let (Some(s), Some(e)) = (starts_ms, ends_ms) {
            if s >= e {
                return Err(ApiError::bad_request("캠페인 기간이 올바르지 않아요."));
            }
        }
        let creator = resolve_effective_user(state, data, &creator_id);
        if !creator.is_some_and(|u| u.role == "creator" || u.has_creator_profile) {
            return Err(ApiError::bad_request(
                "지정한 사용자는 크리에이터가 아니에요.",
            ));
        }
        let plan_id_opt = (!plan_id.is_empty()).then_some(plan_id);
        if let Some(ref pid) = plan_id_opt {
            if !data.plans.contains_key(pid) {
                return Err(ApiError::bad_request(
                    "지정한 수익 플랜을 찾을 수 없어요.",
                ));
            }
        }

        let starts_at = starts_ms
            .and_then(|ms| u64::try_from(ms).ok())
            .map(format_iso8601_utc);
        let ends_at = ends_ms
            .and_then(|ms| u64::try_from(ms).ok())
            .map(format_iso8601_utc);
        let title_id_opt = (!title_id.is_empty()).then_some(title_id);
        let now_iso = format_iso8601_utc(unix_timestamp_ms());

        let (camp_id, action, created_at) = if let Some(existing_id) = id {
            let Some(existing) = data.campaigns.get(&existing_id) else {
                return Err(ApiError::bad_request("수정 대상 캠페인을 찾을 수 없어요."));
            };
            (existing_id, "CAMPAIGN_UPDATE", existing.created_at.clone())
        } else {
            (random_uuid_v4(), "CAMPAIGN_CREATE", now_iso.clone())
        };

        let rec = CampaignRecord {
            id: camp_id.clone(),
            creator_id: creator_id.clone(),
            title_id: title_id_opt.clone(),
            plan_id: plan_id_opt.clone(),
            title: title.clone(),
            description,
            target_amount_cents,
            is_active,
            starts_at,
            ends_at,
            created_at,
            updated_at: now_iso.clone(),
        };
        data.campaigns.insert(camp_id.clone(), rec.clone());
        let raised = compute_campaign_raised_cents(data, &camp_id);
        append_audit(
            data,
            &actor,
            action,
            "campaign",
            Some(&camp_id),
            json!({
                "creatorId": creator_id,
                "planId": plan_id_opt,
                "titleId": title_id_opt,
                "title": title,
                "targetAmountCents": target_amount_cents,
                "isActive": is_active,
            }),
            &now_iso,
        );
        Ok(json!({
            "ok": true,
            "item": {
                "id": rec.id,
                "creatorId": rec.creator_id,
                "titleId": rec.title_id,
                "planId": rec.plan_id,
                "title": rec.title,
                "description": rec.description,
                "targetAmountCents": rec.target_amount_cents,
                "raisedAmountCents": raised,
                "isActive": rec.is_active,
                "startsAt": rec.starts_at,
                "endsAt": rec.ends_at,
                "createdAt": rec.created_at,
                "updatedAt": rec.updated_at,
            },
        }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_delete_campaign(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
    campaign_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let id = campaign_id.trim();
        if id.is_empty() || id.chars().count() > 64 {
            return Err(ApiError::bad_request("캠페인 id가 필요해요."));
        }
        if data
            .revenue_ledger
            .values()
            .any(|ev| ev.campaign_id.as_deref() == Some(id))
        {
            return Err(ApiError::bad_request(
                "후원 거래가 연결된 캠페인은 삭제할 수 없어요. 비활성화해 주세요.",
            ));
        }
        if data.campaigns.remove(id).is_none() {
            return Err(ApiError::bad_request("삭제할 캠페인을 찾을 수 없어요."));
        }
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "CAMPAIGN_DELETE",
            "campaign",
            Some(id),
            crate::http_types::json_empty_object(),
            &now_iso,
        );
        Ok(json!({ "ok": true, "deletedId": id }))
    })?;
    Ok(json_no_store(200, &body))
}
