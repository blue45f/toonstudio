#![forbid(unsafe_code)]
//! 관리자 요금 플랜(2)·수익 원장(5)·후원 캠페인(3) = 10개 PG 17 저장소.
//!
//! - `monetization_plan`, `revenue_ledger`, `creator_campaign` 시각 컬럼은 모두 naive UTC `timestamp`.
//! - 캠페인 `raisedAmountCents`는 항상 `revenue_ledger(status='paid', currency='KRW')` 상관 서브쿼리에서 파생한다.
//! - 수익 원장 일괄 변경은 정렬된 ID 순서로 `FOR UPDATE` 잠금을 잡고 전체 전이를 사전 검증한 뒤 원자 반영한다.

use std::collections::HashSet;

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use super::sql;
use super::{
    append_audit_utc_tx, can_transition_revenue_status, decode_err, map_admin_pg_error,
    normalize_like_filter, parse_bool_lenient, parse_bool_opt_str, parse_clamped_usize,
    parse_optional_timestamp_value_utc, parse_positive_i64, parse_revenue_status,
    parse_value_string_bounded, require_admin_tx, require_staff_client, revenue_status_label,
    spreadsheet_safe_csv_cell, AdminAccessTier, DEFAULT_CURRENCY,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwError, PgRwPool};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CampaignListQuery {
    pub creator_id: Option<String>,
    pub is_active: Option<String>,
    pub title: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedPlanInput {
    id: Option<String>,
    code: String,
    name: String,
    description: String,
    interval_days: i32,
    currency: String,
    price_cents: i64,
    perks: Vec<String>,
    is_active: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedCampaignInput {
    id: Option<String>,
    creator_id: String,
    title_id: Option<String>,
    plan_id: Option<String>,
    title: String,
    description: String,
    target_amount_cents: i64,
    is_active: bool,
    starts_at: Option<String>,
    ends_at: Option<String>,
}

fn opt_id(obj: &Map<String, Value>, key: &str) -> Option<String> {
    obj.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && !s.contains('\0')).map(str::to_string)
}

fn parse_perks(val: Option<&Value>) -> Vec<String> {
    match val {
        Some(Value::Array(arr)) => arr.iter().filter_map(|v| match v {
            Value::String(s) => Some(s.trim().to_string()),
            Value::Number(n) => Some(n.to_string()),
            Value::Bool(b) => Some(b.to_string()),
            _ => None,
        }).filter(|s| !s.is_empty() && !s.contains('\0')).take(12).collect(),
        Some(Value::String(s)) => s.split(',').map(|t| t.trim().to_string()).filter(|t| !t.is_empty() && !t.contains('\0')).take(12).collect(),
        _ => Vec::new(),
    }
}

fn parse_plan_input(body: &Value) -> Result<ParsedPlanInput, PgRwError> {
    let obj = body.as_object().ok_or_else(|| PgRwError::BadRequest("요청 본문(JSON 객체)이 필요해요.".to_string()))?;
    let code = parse_value_string_bounded(obj.get("code"), "", 36).to_ascii_lowercase();
    let name = parse_value_string_bounded(obj.get("name"), "", 64);
    let currency_raw = parse_value_string_bounded(obj.get("currency"), DEFAULT_CURRENCY, 12).to_ascii_uppercase();
    if code.is_empty() { return Err(PgRwError::BadRequest("유효한 플랜 코드를 입력해 주세요.".to_string())); }
    if name.is_empty() { return Err(PgRwError::BadRequest("플랜 이름을 입력해 주세요.".to_string())); }
    Ok(ParsedPlanInput {
        id: opt_id(obj, "id"), code, name,
        description: parse_value_string_bounded(obj.get("description"), "", 500),
        interval_days: parse_positive_i64(obj.get("intervalDays"), 30, 1, 3_650) as i32,
        currency: if currency_raw.is_empty() { DEFAULT_CURRENCY.to_string() } else { currency_raw },
        price_cents: parse_positive_i64(obj.get("priceCents"), 0, 0, 1_000_000_000),
        perks: parse_perks(obj.get("perks")),
        is_active: parse_bool_lenient(obj.get("isActive"), true),
    })
}

fn decode_plan_row(row: &Row) -> Result<Value, PgRwError> {
    let perks: Value = row.try_get(7).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "code": row.try_get::<_, String>(1).map_err(decode_err)?,
        "name": row.try_get::<_, String>(2).map_err(decode_err)?,
        "description": row.try_get::<_, String>(3).map_err(decode_err)?,
        "intervalDays": row.try_get::<_, i32>(4).map_err(decode_err)?,
        "currency": row.try_get::<_, String>(5).map_err(decode_err)?,
        "priceCents": row.try_get::<_, i64>(6).map_err(decode_err)?,
        "perks": if perks.is_array() { perks } else { json!([]) },
        "isActive": row.try_get::<_, bool>(8).map_err(decode_err)?,
        "createdAt": row.try_get::<_, Option<String>>(9).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, Option<String>>(10).map_err(decode_err)?,
    }))
}

/// `GET /api/admin/plans` — 요금 플랜 목록 조회 (비잠금 읽기 전용).
pub fn get_plans(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff_client(&client, &uid).await?;
            let rows = client.query(sql::LIST_PLANS_SQL, &[]).await.map_err(map_admin_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows { items.push(decode_plan_row(row)?); }
            Ok(json!({ "items": items, "currency": DEFAULT_CURRENCY }))
        })
    })
}

/// `POST /api/admin/plans` — 요금 플랜 생성·수정 (`admin` 단독 + naive UTC 감사).
pub fn upsert_plan(pool: &PgRwPool, actor_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let p = parse_plan_input(body)?;
    let perks_json = Value::Array(p.perks.iter().cloned().map(Value::String).collect());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::AdminMutation).await?;
            let details = json!({ "code": p.code, "name": p.name, "intervalDays": p.interval_days, "currency": p.currency, "priceCents": p.price_cents, "isActive": p.is_active });
            let (target_id, action, row) = if let Some(ref existing_id) = p.id {
                if tx.query_opt(sql::SELECT_PLAN_BY_ID_SQL, &[existing_id]).await.map_err(map_admin_pg_error)?.is_none() {
                    return Err(PgRwError::BadRequest("수정 대상 플랜을 찾을 수 없어요.".to_string()));
                }
                if tx.query_opt(sql::SELECT_PLAN_BY_CODE_EXCLUDING_ID_SQL, &[&p.code, existing_id]).await.map_err(map_admin_pg_error)?.is_some() {
                    return Err(PgRwError::BadRequest("같은 플랜 코드가 이미 있어요.".to_string()));
                }
                let r = tx.query_opt(sql::UPDATE_PLAN_SQL, &[existing_id, &p.code, &p.name, &p.description, &p.interval_days, &p.currency, &p.price_cents, &perks_json, &p.is_active]).await.map_err(map_admin_pg_error)?
                    .ok_or_else(|| PgRwError::BadRequest("수정 대상 플랜을 찾을 수 없어요.".to_string()))?;
                (existing_id.clone(), "PLAN_UPDATE", r)
            } else {
                if tx.query_opt(sql::SELECT_PLAN_BY_CODE_SQL, &[&p.code]).await.map_err(map_admin_pg_error)?.is_some() {
                    return Err(PgRwError::BadRequest("중복된 플랜 코드예요.".to_string()));
                }
                let new_id = random_uuid_v4();
                let r = tx.query_opt(sql::INSERT_PLAN_SQL, &[&new_id, &p.code, &p.name, &p.description, &p.interval_days, &p.currency, &p.price_cents, &perks_json, &p.is_active]).await.map_err(map_admin_pg_error)?
                    .ok_or_else(|| PgRwError::Unavailable("plan insert missing".to_string()))?;
                (new_id, "PLAN_CREATE", r)
            };
            let item = decode_plan_row(&row)?;
            append_audit_utc_tx(tx, &actor, action, "plan", Some(&target_id), &details).await?;
            Ok(json!({ "ok": true, "item": item }))
        })
    })
}

fn decode_revenue_row(row: &Row, include_meta: bool) -> Result<Value, PgRwError> {
    let status_raw: String = row.try_get(1).map_err(decode_err)?;
    let created_at: Option<String> = row.try_get(13).map_err(decode_err)?;
    let mut obj = json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "status": parse_revenue_status(&status_raw).unwrap_or("pending"),
        "kind": row.try_get::<_, String>(2).map_err(decode_err)?,
        "amountCents": row.try_get::<_, i64>(3).map_err(decode_err)?,
        "currency": row.try_get::<_, String>(4).map_err(decode_err)?,
        "planId": row.try_get::<_, Option<String>>(5).map_err(decode_err)?,
        "campaignId": row.try_get::<_, Option<String>>(6).map_err(decode_err)?,
        "payerId": row.try_get::<_, String>(7).map_err(decode_err)?,
        "recipientId": row.try_get::<_, String>(8).map_err(decode_err)?,
        "reviewedBy": row.try_get::<_, Option<String>>(9).map_err(decode_err)?,
        "reviewedAt": row.try_get::<_, Option<String>>(10).map_err(decode_err)?,
        "reviewNote": row.try_get::<_, Option<String>>(11).map_err(decode_err)?,
        "settledAt": row.try_get::<_, Option<String>>(12).map_err(decode_err)?,
        "createdAt": created_at,
    });
    if include_meta {
        let meta: Value = row.try_get(14).map_err(decode_err)?;
        if let Some(m) = obj.as_object_mut() {
            m.insert("updatedAt".to_string(), json!(created_at));
            m.insert("metadata".to_string(), if meta.is_object() { meta } else { crate::http_types::json_empty_object() });
        }
    }
    Ok(obj)
}

/// `GET /api/admin/revenue` — 수익 원장 기간 집계·플랜별 합계·최근 24건 (비잠금 읽기 전용).
pub fn get_revenue(pool: &PgRwPool, actor_id: &str, days_raw: Option<&str>, status_raw: Option<&str>) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let days = parse_clamped_usize(days_raw, 30, 1, 365) as i32;
    let status_filter = status_raw.and_then(parse_revenue_status).map(str::to_string);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff_client(&client, &uid).await?;
            let sum = client.query_opt(sql::REVENUE_PERIOD_SUMMARY_SQL, &[&days]).await.map_err(map_admin_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("revenue summary missing".to_string()))?;
            let plan_rows = client.query(sql::REVENUE_BY_PLAN_SQL, &[&days]).await.map_err(map_admin_pg_error)?;
            let event_rows = client.query(sql::LIST_REVENUE_EVENTS_SQL, &[&days, &status_filter]).await.map_err(map_admin_pg_error)?;
            let s = |i: usize| sum.try_get::<_, i64>(i).map_err(decode_err);
            let total_events = s(5)? + s(6)? + s(7)? + s(8)? + s(9)?;
            let mut plans = Vec::with_capacity(plan_rows.len());
            for row in &plan_rows {
                plans.push(json!({
                    "planId": row.try_get::<_, Option<String>>(0).map_err(decode_err)?,
                    "planName": row.try_get::<_, Option<String>>(1).map_err(decode_err)?,
                    "events": row.try_get::<_, i64>(2).map_err(decode_err)?,
                    "amountCents": row.try_get::<_, i64>(3).map_err(decode_err)?,
                }));
            }
            let mut events = Vec::with_capacity(event_rows.len());
            for row in &event_rows { events.push(decode_revenue_row(row, true)?); }
            Ok(json!({
                "period": { "from": sum.try_get::<_, String>(10).map_err(decode_err)?, "to": sum.try_get::<_, String>(11).map_err(decode_err)?, "days": days },
                "currency": DEFAULT_CURRENCY,
                "summary": {
                    "pendingAmountCents": s(0)?, "approvedAmountCents": s(1)?, "paidAmountCents": s(2)?,
                    "rejectedAmountCents": s(3)?, "revokedAmountCents": s(4)?,
                    "pendingEvents": s(5)?, "approvedEvents": s(6)?, "paidEvents": s(7)?,
                    "rejectedEvents": s(8)?, "revokedEvents": s(9)?, "totalEvents": total_events,
                },
                "plans": plans, "events": events, "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
            }))
        })
    })
}

async fn transition_revenue_tx(tx: &Transaction<'_>, id: &str, next_status: &str) -> Result<&'static str, PgRwError> {
    let row = tx.query_opt(sql::LOCK_REVENUE_EVENT_FOR_UPDATE_SQL, &[&id]).await.map_err(map_admin_pg_error)?
        .ok_or_else(|| PgRwError::BadRequest("수익 이벤트를 찾을 수 없어요.".to_string()))?;
    let current_raw: String = row.try_get(1).map_err(decode_err)?;
    let current = parse_revenue_status(&current_raw).ok_or_else(|| PgRwError::BadRequest("수익 이벤트 상태가 손상되어 있어요.".to_string()))?;
    if !can_transition_revenue_status(current, next_status) {
        return Err(PgRwError::BadRequest(format!("{} 상태는 {}로 바로 변경할 수 없어요.", revenue_status_label(current), revenue_status_label(next_status))));
    }
    Ok(current)
}

/// `POST /api/admin/revenue/:id/status` — 수익 상태 전이 (`admin` 단독 + `FOR UPDATE` + UTC 감사).
pub fn set_revenue_status(pool: &PgRwPool, actor_id: &str, event_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let id = event_id.trim().to_string();
    if id.is_empty() || id.chars().count() > 64 || id.contains('\0') {
        return Err(PgRwError::BadRequest("이벤트 ID가 필요해요.".to_string()));
    }
    let obj = body.as_object().ok_or_else(|| PgRwError::BadRequest("요청 본문(JSON 객체)이 필요해요.".to_string()))?;
    let next_status = obj.get("status").and_then(Value::as_str).and_then(parse_revenue_status)
        .ok_or_else(|| PgRwError::BadRequest("유효한 수익 상태가 아니에요.".to_string()))?;
    let has_note = obj.contains_key("note");
    let note = has_note.then(|| parse_value_string_bounded(obj.get("note"), "", 400));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::AdminMutation).await?;
            let prev = transition_revenue_tx(tx, &id, next_status).await?;
            let updated = tx.query_opt(sql::UPDATE_REVENUE_STATUS_SQL, &[&id, &next_status, &actor.id, &has_note, &note]).await.map_err(map_admin_pg_error)?
                .ok_or_else(|| PgRwError::BadRequest("상태 변경에 실패했어요.".to_string()))?;
            let event = decode_revenue_row(&updated, false)?;
            append_audit_utc_tx(tx, &actor, "REVENUE_STATUS_CHANGE", "revenue", Some(&id), &json!({ "previousStatus": prev, "nextStatus": next_status, "note": note })).await?;
            Ok(json!({ "ok": true, "event": event }))
        })
    })
}

/// `POST /api/admin/revenue/:id/settle` — 지급 완료 건 정산 일시 기록 (`admin` 단독 + naive UTC).
pub fn settle_revenue_event(pool: &PgRwPool, actor_id: &str, event_id: &str, body: Option<&Value>) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let id = event_id.trim().to_string();
    if id.is_empty() || id.chars().count() > 64 || id.contains('\0') {
        return Err(PgRwError::BadRequest("이벤트 ID가 필요해요.".to_string()));
    }
    let empty = Map::new();
    let obj = match body {
        None | Some(Value::Null) => &empty,
        Some(Value::Object(m)) => m,
        Some(_) => return Err(PgRwError::BadRequest("요청 본문(JSON 객체)이 필요해요.".to_string())),
    };
    let settled_iso = parse_optional_timestamp_value_utc(obj.get("settledAt"), "정산 일시 형식이 올바르지 않아요.")?.map(|(_, iso)| iso);
    let has_note = obj.contains_key("note");
    let note = has_note.then(|| parse_value_string_bounded(obj.get("note"), "", 400));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::AdminMutation).await?;
            let row = tx.query_opt(sql::LOCK_REVENUE_EVENT_FOR_UPDATE_SQL, &[&id]).await.map_err(map_admin_pg_error)?
                .ok_or_else(|| PgRwError::BadRequest("수익 이벤트를 찾을 수 없어요.".to_string()))?;
            let cur_raw: String = row.try_get(1).map_err(decode_err)?;
            let cur = parse_revenue_status(&cur_raw).ok_or_else(|| PgRwError::BadRequest("수익 이벤트 상태가 손상되어 있어요.".to_string()))?;
            if cur != "paid" { return Err(PgRwError::BadRequest("정산은 지급 완료 상태에서만 처리할 수 있어요.".to_string())); }
            let updated = tx.query_opt(sql::UPDATE_REVENUE_SETTLE_SQL, &[&id, &settled_iso, &actor.id, &has_note, &note]).await.map_err(map_admin_pg_error)?
                .ok_or_else(|| PgRwError::BadRequest("정산 처리에 실패했어요.".to_string()))?;
            let event = decode_revenue_row(&updated, false)?;
            append_audit_utc_tx(tx, &actor, "REVENUE_SETTLEMENT_CHANGE", "revenue", Some(&id), &json!({ "settledAt": event.get("settledAt").cloned().unwrap_or(Value::Null), "note": note })).await?;
            Ok(json!({ "ok": true, "event": event }))
        })
    })
}

pub type BulkRevenuePayload = (Vec<String>, &'static str, bool, Option<String>);

pub fn parse_bulk_revenue_payload(body: &Value) -> Result<BulkRevenuePayload, PgRwError> {
    let obj = body.as_object().ok_or_else(|| PgRwError::BadRequest("요청 본문(JSON 객체)이 필요해요.".to_string()))?;
    let raw_ids = obj.get("eventIds").and_then(Value::as_array).filter(|a| !a.is_empty())
        .ok_or_else(|| PgRwError::BadRequest("대상 정산건을 선택해 주세요.".to_string()))?;
    if raw_ids.len() > 200 || raw_ids.iter().any(|v| !v.as_str().is_some_and(|s| !s.trim().is_empty() && !s.contains('\0'))) {
        return Err(PgRwError::BadRequest("유효한 정산 이벤트 ID를 최대 200개까지 전달해 주세요.".to_string()));
    }
    let next_status = obj.get("status").and_then(Value::as_str).and_then(parse_revenue_status)
        .ok_or_else(|| PgRwError::BadRequest("유효한 수익 상태가 아니에요.".to_string()))?;
    let has_note = obj.contains_key("note");
    let note = has_note.then(|| parse_value_string_bounded(obj.get("note"), "", 400));
    let (mut seen, mut unique) = (HashSet::with_capacity(raw_ids.len()), Vec::with_capacity(raw_ids.len()));
    for v in raw_ids {
        let id = v.as_str().unwrap_or("").trim().to_string();
        if seen.insert(id.clone()) { unique.push(id); }
    }
    Ok((unique, next_status, has_note, note))
}

/// `POST /api/admin/revenue/bulk-status` — 일괄 수익 상태 전이 (정렬 락 순서 + 전체 사전 검증).
pub fn bulk_set_revenue_status(pool: &PgRwPool, actor_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let (mut unique_ids, next_status, has_note, note) = parse_bulk_revenue_payload(body)?;
    unique_ids.sort();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::AdminMutation).await?;
            let mut transitions = Vec::with_capacity(unique_ids.len());
            for id in &unique_ids { transitions.push((id.clone(), transition_revenue_tx(tx, id, next_status).await?)); }
            for (id, prev) in &transitions {
                tx.execute(sql::UPDATE_REVENUE_STATUS_SQL, &[id, &next_status, &actor.id, &has_note, &note]).await.map_err(map_admin_pg_error)?;
                append_audit_utc_tx(tx, &actor, "REVENUE_STATUS_CHANGE", "revenue", Some(id), &json!({ "previousStatus": prev, "nextStatus": next_status, "note": note })).await?;
            }
            append_audit_utc_tx(tx, &actor, "REVENUE_BULK_STATUS_CHANGE", "revenue", None, &json!({ "eventIds": unique_ids, "status": next_status, "note": note })).await?;
            Ok(json!({ "ok": true, "count": unique_ids.len() }))
        })
    })
}

pub type RevenueCsvRow<'a> = (&'a str, &'a str, &'a str, &'a str, &'a str, i64, &'a str, &'a str, &'a str);

pub fn format_revenue_csv(rows: &[RevenueCsvRow<'_>]) -> String {
    let header = ["ID", "PayerID", "RecipientID", "Kind", "Status", "AmountCents", "Currency", "SettledAt", "CreatedAt"]
        .into_iter().map(spreadsheet_safe_csv_cell).collect::<Vec<_>>().join(",");
    let mut out = String::with_capacity(header.len() + rows.len() * 100);
    out.push_str(&header);
    for &(id, payer, recipient, kind, status, amt, currency, settled_at, created_at) in rows {
        out.push('\n');
        let amt_s = amt.to_string();
        out.push_str(&[id, payer, recipient, kind, status, amt_s.as_str(), currency, settled_at, created_at].into_iter().map(spreadsheet_safe_csv_cell).collect::<Vec<_>>().join(","));
    }
    out
}

/// `GET /api/admin/revenue/export/csv` — BOM 없는 수식 중화 수익 원장 CSV (최대 5,000건) + 감사 기록.
pub fn export_revenue_csv(pool: &PgRwPool, actor_id: &str) -> Result<String, PgRwError> {
    let uid = actor_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::AdminMutation).await?;
            let rows = tx.query(sql::EXPORT_REVENUE_CSV_SQL, &[]).await.map_err(map_admin_pg_error)?;
            let mut owned = Vec::with_capacity(rows.len());
            for row in &rows {
                owned.push((
                    row.try_get::<_, String>(0).map_err(decode_err)?,
                    row.try_get::<_, String>(1).map_err(decode_err)?,
                    row.try_get::<_, String>(2).map_err(decode_err)?,
                    row.try_get::<_, String>(3).map_err(decode_err)?,
                    row.try_get::<_, String>(4).map_err(decode_err)?,
                    row.try_get::<_, i64>(5).map_err(decode_err)?,
                    row.try_get::<_, String>(6).map_err(decode_err)?,
                    row.try_get::<_, Option<String>>(7).map_err(decode_err)?.unwrap_or_default(),
                    row.try_get::<_, Option<String>>(8).map_err(decode_err)?.unwrap_or_default(),
                ));
            }
            let refs: Vec<_> = owned.iter().map(|r| (r.0.as_str(), r.1.as_str(), r.2.as_str(), r.3.as_str(), r.4.as_str(), r.5, r.6.as_str(), r.7.as_str(), r.8.as_str())).collect();
            let csv = format_revenue_csv(&refs);
            append_audit_utc_tx(tx, &actor, "REVENUE_EXPORT_CSV", "revenue", None, &json!({ "exportedCount": owned.len() })).await?;
            Ok(csv)
        })
    })
}

fn parse_campaign_input(body: &Value) -> Result<ParsedCampaignInput, PgRwError> {
    let obj = body.as_object().ok_or_else(|| PgRwError::BadRequest("요청 본문(JSON 객체)이 필요해요.".to_string()))?;
    let creator_id = parse_value_string_bounded(obj.get("creatorId"), "", 64);
    let title_id = parse_value_string_bounded(obj.get("titleId"), "", 64);
    let plan_id = parse_value_string_bounded(obj.get("planId"), "", 64);
    let title = parse_value_string_bounded(obj.get("title"), "", 120);
    let starts = parse_optional_timestamp_value_utc(obj.get("startsAt"), "날짜 형식이 올바르지 않아요.")?;
    let ends = parse_optional_timestamp_value_utc(obj.get("endsAt"), "날짜 형식이 올바르지 않아요.")?;
    if creator_id.is_empty() { return Err(PgRwError::BadRequest("크리에이터 ID가 필요해요.".to_string())); }
    if title.is_empty() { return Err(PgRwError::BadRequest("캠페인 제목을 입력해 주세요.".to_string())); }
    if let (Some((s_ms, _)), Some((e_ms, _))) = (&starts, &ends) {
        if s_ms >= e_ms { return Err(PgRwError::BadRequest("캠페인 기간이 올바르지 않아요.".to_string())); }
    }
    Ok(ParsedCampaignInput {
        id: opt_id(obj, "id"), creator_id,
        title_id: (!title_id.is_empty()).then_some(title_id),
        plan_id: (!plan_id.is_empty()).then_some(plan_id),
        title, description: parse_value_string_bounded(obj.get("description"), "", 1_000),
        target_amount_cents: parse_positive_i64(obj.get("targetAmountCents"), 0, 0, 10_000_000_000),
        is_active: parse_bool_lenient(obj.get("isActive"), true),
        starts_at: starts.map(|(_, iso)| iso), ends_at: ends.map(|(_, iso)| iso),
    })
}

fn decode_campaign_base(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "creatorId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "titleId": row.try_get::<_, Option<String>>(2).map_err(decode_err)?,
        "planId": row.try_get::<_, Option<String>>(3).map_err(decode_err)?,
        "title": row.try_get::<_, String>(4).map_err(decode_err)?,
        "description": row.try_get::<_, String>(5).map_err(decode_err)?,
        "targetAmountCents": row.try_get::<_, i64>(6).map_err(decode_err)?,
        "raisedAmountCents": row.try_get::<_, i64>(7).map_err(decode_err)?,
        "isActive": row.try_get::<_, bool>(8).map_err(decode_err)?,
        "startsAt": row.try_get::<_, Option<String>>(9).map_err(decode_err)?,
        "endsAt": row.try_get::<_, Option<String>>(10).map_err(decode_err)?,
        "createdAt": row.try_get::<_, Option<String>>(11).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, Option<String>>(12).map_err(decode_err)?,
    }))
}

/// `GET /api/admin/campaigns` — 후원 캠페인 목록 (원장 파생 `raisedAmountCents`, 비잠금 읽기 전용).
pub fn get_campaigns(pool: &PgRwPool, actor_id: &str, query: &CampaignListQuery) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let creator_id = query.creator_id.as_deref().map(str::trim).filter(|s| !s.is_empty() && !s.contains('\0')).map(|s| s.chars().take(64).collect::<String>());
    let is_active = parse_bool_opt_str(query.is_active.as_deref());
    let title_like = normalize_like_filter(query.title.as_deref());
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff_client(&client, &uid).await?;
            let rows = client.query(sql::LIST_CAMPAIGNS_SQL, &[&creator_id, &is_active, &title_like]).await.map_err(map_admin_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                let mut item = decode_campaign_base(row)?;
                if let Some(m) = item.as_object_mut() {
                    m.insert("creatorName".to_string(), json!(row.try_get::<_, Option<String>>(13).map_err(decode_err)?));
                    m.insert("creatorEmail".to_string(), json!(row.try_get::<_, Option<String>>(14).map_err(decode_err)?));
                    m.insert("planName".to_string(), json!(row.try_get::<_, Option<String>>(15).map_err(decode_err)?));
                    m.insert("planCode".to_string(), json!(row.try_get::<_, Option<String>>(16).map_err(decode_err)?));
                }
                items.push(item);
            }
            Ok(json!({ "items": items, "currency": DEFAULT_CURRENCY }))
        })
    })
}

/// `POST /api/admin/campaigns` — 캠페인 생성·수정 (`raisedAmountCents` 입력 무시, 원장 파생 강제).
pub fn upsert_campaign(pool: &PgRwPool, actor_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let c = parse_campaign_input(body)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::AdminMutation).await?;
            if tx.query_opt(sql::SELECT_CREATOR_EXISTS_SQL, &[&c.creator_id]).await.map_err(map_admin_pg_error)?.is_none() {
                return Err(PgRwError::BadRequest("지정한 사용자는 크리에이터가 아니에요.".to_string()));
            }
            if let Some(ref pid) = c.plan_id {
                if tx.query_opt(sql::SELECT_PLAN_BY_ID_SQL, &[pid]).await.map_err(map_admin_pg_error)?.is_none() {
                    return Err(PgRwError::BadRequest("지정한 수익 플랜을 찾을 수 없어요.".to_string()));
                }
            }
            let details = json!({ "creatorId": c.creator_id, "planId": c.plan_id, "titleId": c.title_id, "title": c.title, "targetAmountCents": c.target_amount_cents, "isActive": c.is_active });
            let (target_id, action, row) = if let Some(ref existing_id) = c.id {
                if tx.query_opt(sql::LOCK_CAMPAIGN_FOR_UPDATE_SQL, &[existing_id]).await.map_err(map_admin_pg_error)?.is_none() {
                    return Err(PgRwError::BadRequest("수정 대상 캠페인을 찾을 수 없어요.".to_string()));
                }
                let r = tx.query_opt(sql::UPDATE_CAMPAIGN_SQL, &[existing_id, &c.creator_id, &c.title_id, &c.plan_id, &c.title, &c.description, &c.target_amount_cents, &c.is_active, &c.starts_at, &c.ends_at]).await.map_err(map_admin_pg_error)?
                    .ok_or_else(|| PgRwError::BadRequest("수정 대상 캠페인을 찾을 수 없어요.".to_string()))?;
                (existing_id.clone(), "CAMPAIGN_UPDATE", r)
            } else {
                let new_id = random_uuid_v4();
                let r = tx.query_opt(sql::INSERT_CAMPAIGN_SQL, &[&new_id, &c.creator_id, &c.title_id, &c.plan_id, &c.title, &c.description, &c.target_amount_cents, &c.is_active, &c.starts_at, &c.ends_at]).await.map_err(map_admin_pg_error)?
                    .ok_or_else(|| PgRwError::Unavailable("campaign insert missing".to_string()))?;
                (new_id, "CAMPAIGN_CREATE", r)
            };
            let item = decode_campaign_base(&row)?;
            append_audit_utc_tx(tx, &actor, action, "campaign", Some(&target_id), &details).await?;
            Ok(json!({ "ok": true, "item": item }))
        })
    })
}

/// `DELETE /api/admin/campaigns/:id` — 연결 수익 이벤트 없는 캠페인 삭제 (`admin` 단독 + `FOR UPDATE`).
pub fn delete_campaign(pool: &PgRwPool, actor_id: &str, campaign_id: &str) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let id = campaign_id.trim().to_string();
    if id.is_empty() || id.chars().count() > 64 || id.contains('\0') {
        return Err(PgRwError::BadRequest("캠페인 id가 필요해요.".to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::AdminMutation).await?;
            if tx.query_opt(sql::LOCK_CAMPAIGN_FOR_UPDATE_SQL, &[&id]).await.map_err(map_admin_pg_error)?.is_none() {
                return Err(PgRwError::BadRequest("삭제할 캠페인을 찾을 수 없어요.".to_string()));
            }
            if tx.query_opt(sql::CHECK_CAMPAIGN_HAS_REVENUE_SQL, &[&id]).await.map_err(map_admin_pg_error)?.is_some() {
                return Err(PgRwError::BadRequest("후원 거래가 연결된 캠페인은 삭제할 수 없어요. 비활성화해 주세요.".to_string()));
            }
            let deleted = tx.query_opt(sql::DELETE_CAMPAIGN_SQL, &[&id]).await.map_err(map_admin_pg_error)?
                .ok_or_else(|| PgRwError::BadRequest("삭제할 캠페인을 찾을 수 없어요.".to_string()))?;
            let deleted_id: String = deleted.try_get(0).map_err(decode_err)?;
            append_audit_utc_tx(tx, &actor, "CAMPAIGN_DELETE", "campaign", Some(&deleted_id), &crate::http_types::json_empty_object()).await?;
            Ok(json!({ "ok": true, "deletedId": deleted_id }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plan_campaign_revenue_csv_and_bulk_validate_strictly() {
        let p = parse_plan_input(&json!({ "code": " PRO_MONTHLY ", "name": "프로", "perks": "a, b, c", "priceCents": 9900 })).unwrap();
        assert_eq!((p.code.as_str(), p.currency.as_str(), p.perks.len()), ("pro_monthly", "KRW", 3));
        assert!(parse_plan_input(&json!({ "code": "", "name": "프로" })).is_err());

        let c = parse_campaign_input(&json!({ "creatorId": "c1", "title": "후원", "raisedAmountCents": 999_999, "startsAt": "2026-12-01T00:00:00Z", "endsAt": "2026-12-31T00:00:00Z" })).unwrap();
        assert_eq!(c.starts_at.as_deref(), Some("2026-12-01T00:00:00.000Z"));
        assert!(parse_campaign_input(&json!({ "creatorId": "c1", "title": "역전", "startsAt": "2026-12-31T00:00:00Z", "endsAt": "2026-12-01T00:00:00Z" })).is_err());

        let csv = format_revenue_csv(&[("ev1", "=payer", "rec1", "plan", "paid", 5000, "KRW", "", "2026-12-27T00:00:00.000Z")]);
        assert!(!csv.starts_with('\u{FEFF}') && csv.contains("\"'=payer\""));

        let (ids, status, has_note, note) = parse_bulk_revenue_payload(&json!({ "eventIds": ["e2", " e1 ", "e2"], "status": "approved", "note": "완료" })).unwrap();
        assert_eq!((ids, status, has_note, note.as_deref()), (vec!["e2".to_string(), "e1".to_string()], "approved", true, Some("완료")));
        assert!(parse_bulk_revenue_payload(&json!({ "eventIds": [], "status": "approved" })).is_err());
        assert!(parse_bulk_revenue_payload(&json!({ "eventIds": ["e1"], "status": "bad" })).is_err());
    }
}
