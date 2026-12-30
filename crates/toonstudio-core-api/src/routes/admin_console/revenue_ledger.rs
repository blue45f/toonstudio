#![forbid(unsafe_code)]
//! 관리자 수익 원장(5개) 핸들러 — 상태 전이표, 정산 처리, 일괄 변경, BOM 없는 CSV 내보내기.

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;

use serde_json::{json, Value};

use super::guard_and_audit::{
    append_audit, csv_response, json_no_store, optional_body_object, parse_optional_timestamp_ms,
    parse_positive_usize, parse_revenue_status, parse_string_bounded, require_admin_actor,
    require_body_object, revenue_status_label, spreadsheet_safe_csv_cell, AdminAccessTier, DAY_MS,
};
use super::types::{AdminConsoleLedger, RevenueEventRecord};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) struct RevenuePeriodTotals {
    pub pending_amount: i64,
    pub approved_amount: i64,
    pub paid_amount: i64,
    pub rejected_amount: i64,
    pub revoked_amount: i64,
    pub pending_events: u64,
    pub approved_events: u64,
    pub paid_events: u64,
    pub rejected_events: u64,
    pub revoked_events: u64,
}

impl RevenuePeriodTotals {
    pub fn total_events(&self) -> u64 {
        self.pending_events
            + self.approved_events
            + self.paid_events
            + self.rejected_events
            + self.revoked_events
    }
}

pub(super) fn summarize_revenue_since(
    ledger: &AdminConsoleLedger,
    from_ms: i64,
) -> RevenuePeriodTotals {
    let mut t = RevenuePeriodTotals {
        pending_amount: 0,
        approved_amount: 0,
        paid_amount: 0,
        rejected_amount: 0,
        revoked_amount: 0,
        pending_events: 0,
        approved_events: 0,
        paid_events: 0,
        rejected_events: 0,
        revoked_events: 0,
    };
    for ev in ledger.revenue_ledger.values() {
        let ts = parse_iso8601_ms(&ev.created_at).unwrap_or(0);
        if ts < from_ms {
            continue;
        }
        match ev.status.as_str() {
            "pending" => {
                t.pending_amount += ev.amount_cents;
                t.pending_events += 1;
            }
            "approved" => {
                t.approved_amount += ev.amount_cents;
                t.approved_events += 1;
            }
            "paid" => {
                t.paid_amount += ev.amount_cents;
                t.paid_events += 1;
            }
            "rejected" => {
                t.rejected_amount += ev.amount_cents;
                t.rejected_events += 1;
            }
            "revoked" => {
                t.revoked_amount += ev.amount_cents;
                t.revoked_events += 1;
            }
            _ => {}
        }
    }
    t
}

pub(super) fn can_transition_revenue_status(current: &str, next: &str) -> bool {
    if current == next {
        return true;
    }
    matches!(
        (current, next),
        ("pending", "approved" | "rejected")
            | ("approved", "paid" | "rejected" | "revoked")
            | ("paid", "revoked")
    )
}

fn normalize_revenue_event_json(ev: &RevenueEventRecord) -> Value {
    let safe_status = parse_revenue_status(&ev.status).unwrap_or("pending");
    json!({
        "id": ev.id,
        "status": safe_status,
        "kind": ev.kind,
        "amountCents": ev.amount_cents,
        "currency": ev.currency,
        "planId": ev.plan_id,
        "campaignId": ev.campaign_id,
        "payerId": ev.payer_id,
        "recipientId": ev.recipient_id,
        "reviewedBy": ev.reviewed_by,
        "reviewedAt": ev.reviewed_at,
        "reviewNote": ev.review_note,
        "settledAt": ev.settled_at,
        "createdAt": ev.created_at,
    })
}

pub(super) fn get_revenue_value(
    ledger: &AdminConsoleLedger,
    days_raw: Option<&str>,
    status_raw: Option<&str>,
) -> Value {
    let days = parse_positive_usize(days_raw, 30, 1, 365);
    let status_filter = status_raw.and_then(parse_revenue_status);
    let now_ms = unix_timestamp_ms();
    let from_ms = now_ms.saturating_sub((days as u64) * DAY_MS);
    let summary = summarize_revenue_since(ledger, from_ms as i64);

    let mut plan_agg: BTreeMap<Option<String>, (u64, i64)> = BTreeMap::new();
    let mut events: Vec<&RevenueEventRecord> = Vec::new();
    for ev in ledger.revenue_ledger.values() {
        let ts = parse_iso8601_ms(&ev.created_at).unwrap_or(0);
        if ts < from_ms as i64 {
            continue;
        }
        let slot = plan_agg.entry(ev.plan_id.clone()).or_insert((0, 0));
        slot.0 += 1;
        slot.1 += ev.amount_cents;
        if status_filter.is_none_or(|st| ev.status == st) {
            events.push(ev);
        }
    }

    let mut plans_vec: Vec<(Option<String>, u64, i64)> = plan_agg
        .into_iter()
        .map(|(pid, (cnt, amt))| (pid, cnt, amt))
        .collect();
    plans_vec.sort_by(|a, b| b.2.cmp(&a.2).then_with(|| a.0.cmp(&b.0)));
    plans_vec.truncate(10);

    events.sort_by(|a, b| {
        let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
        let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
        tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
    });
    events.truncate(24);

    json!({
        "period": {
            "from": format_iso8601_utc(from_ms),
            "to": format_iso8601_utc(now_ms),
            "days": days,
        },
        "currency": "KRW",
        "summary": {
            "pendingAmountCents": summary.pending_amount,
            "approvedAmountCents": summary.approved_amount,
            "paidAmountCents": summary.paid_amount,
            "rejectedAmountCents": summary.rejected_amount,
            "revokedAmountCents": summary.revoked_amount,
            "pendingEvents": summary.pending_events,
            "approvedEvents": summary.approved_events,
            "paidEvents": summary.paid_events,
            "rejectedEvents": summary.rejected_events,
            "revokedEvents": summary.revoked_events,
            "totalEvents": summary.total_events(),
        },
        "plans": plans_vec.into_iter().map(|(plan_id, count, amount)| {
            let plan_name = plan_id
                .as_deref()
                .and_then(|pid| ledger.plans.get(pid))
                .map(|p| p.name.clone());
            json!({
                "planId": plan_id,
                "planName": plan_name,
                "events": count,
                "amountCents": amount,
            })
        }).collect::<Vec<_>>(),
        "events": events.into_iter().map(|ev| {
            let metadata = if ev.metadata.is_object() {
                ev.metadata.clone()
            } else {
                crate::http_types::json_empty_object()
            };
            json!({
                "id": ev.id,
                "status": parse_revenue_status(&ev.status).unwrap_or("pending"),
                "kind": ev.kind,
                "amountCents": ev.amount_cents,
                "currency": ev.currency,
                "planId": ev.plan_id,
                "campaignId": ev.campaign_id,
                "payerId": ev.payer_id,
                "recipientId": ev.recipient_id,
                "reviewedBy": ev.reviewed_by,
                "reviewedAt": ev.reviewed_at,
                "reviewNote": ev.review_note,
                "settledAt": ev.settled_at,
                "createdAt": ev.created_at,
                "updatedAt": ev.created_at,
                "metadata": metadata,
            })
        }).collect::<Vec<_>>(),
        "generatedAt": format_iso8601_utc(now_ms),
    })
}

pub(super) fn handle_get_revenue(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(get_revenue_value(
            data,
            req.query_first("days"),
            req.query_first("status"),
        ))
    })?;
    Ok(json_no_store(200, &body))
}

fn validate_revenue_transition(
    data: &AdminConsoleLedger,
    event_id: &str,
    next_status: &str,
) -> Result<&'static str, ApiError> {
    let ev = data
        .revenue_ledger
        .get(event_id)
        .ok_or_else(|| ApiError::bad_request("수익 이벤트를 찾을 수 없어요."))?;
    let current = parse_revenue_status(&ev.status)
        .ok_or_else(|| ApiError::bad_request("수익 이벤트 상태가 손상되어 있어요."))?;
    if !can_transition_revenue_status(current, next_status) {
        return Err(ApiError::bad_request(&format!(
            "{} 상태는 {}로 바로 변경할 수 없어요.",
            revenue_status_label(current),
            revenue_status_label(next_status),
        )));
    }
    Ok(current)
}

pub(super) fn handle_set_revenue_status(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    event_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let map = require_body_object(req)?;
        let id = event_id.trim();
        if id.is_empty() || id.chars().count() > 64 {
            return Err(ApiError::bad_request("이벤트 ID가 필요해요."));
        }
        let next_status = map
            .get("status")
            .and_then(Value::as_str)
            .and_then(parse_revenue_status)
            .ok_or_else(|| ApiError::bad_request("유효한 수익 상태가 아니에요."))?;
        let note = map
            .contains_key("note")
            .then(|| parse_string_bounded(map.get("note"), "", 400));

        let previous_status = validate_revenue_transition(data, id, next_status)?;
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        let ev = data
            .revenue_ledger
            .get_mut(id)
            .ok_or_else(|| ApiError::bad_request("수익 이벤트를 찾을 수 없어요."))?;
        ev.status = next_status.to_string();
        ev.reviewed_by = Some(actor.id.clone());
        ev.reviewed_at = Some(now_iso.clone());
        if let Some(ref n) = note {
            ev.review_note = Some(n.clone());
        }
        if next_status != "paid" {
            ev.settled_at = None;
        }
        let normalized = normalize_revenue_event_json(ev);
        append_audit(
            data,
            &actor,
            "REVENUE_STATUS_CHANGE",
            "revenue",
            Some(id),
            json!({
                "previousStatus": previous_status,
                "nextStatus": next_status,
                "note": note,
            }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "event": normalized }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_settle_revenue(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    event_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let map = optional_body_object(req)?;
        let id = event_id.trim();
        if id.is_empty() || id.chars().count() > 64 {
            return Err(ApiError::bad_request("이벤트 ID가 필요해요."));
        }
        let settled_ms = parse_optional_timestamp_ms(
            map.get("settledAt"),
            "정산 일시 형식이 올바르지 않아요.",
        )?;
        let now_ms = unix_timestamp_ms();
        let now_iso = format_iso8601_utc(now_ms);
        let settled_iso = settled_ms
            .and_then(|ms| u64::try_from(ms).ok())
            .map(format_iso8601_utc)
            .unwrap_or_else(|| now_iso.clone());
        let note = map
            .contains_key("note")
            .then(|| parse_string_bounded(map.get("note"), "", 400));

        let ev = data
            .revenue_ledger
            .get_mut(id)
            .ok_or_else(|| ApiError::bad_request("수익 이벤트를 찾을 수 없어요."))?;
        let current = parse_revenue_status(&ev.status)
            .ok_or_else(|| ApiError::bad_request("수익 이벤트 상태가 손상되어 있어요."))?;
        if current != "paid" {
            return Err(ApiError::bad_request(
                "정산은 지급 완료 상태에서만 처리할 수 있어요.",
            ));
        }
        ev.settled_at = Some(settled_iso.clone());
        ev.reviewed_by = Some(actor.id.clone());
        ev.reviewed_at = Some(now_iso.clone());
        if let Some(ref n) = note {
            ev.review_note = Some(n.clone());
        }
        let normalized = normalize_revenue_event_json(ev);
        append_audit(
            data,
            &actor,
            "REVENUE_SETTLEMENT_CHANGE",
            "revenue",
            Some(id),
            json!({ "settledAt": settled_iso, "note": note }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "event": normalized }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_bulk_set_revenue_status(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let map = require_body_object(req)?;
        let raw_ids = map
            .get("eventIds")
            .and_then(Value::as_array)
            .filter(|arr| !arr.is_empty())
            .ok_or_else(|| ApiError::bad_request("대상 정산건을 선택해 주세요."))?;
        if raw_ids.len() > 200
            || raw_ids
                .iter()
                .any(|v| !v.as_str().is_some_and(|s| !s.trim().is_empty()))
        {
            return Err(ApiError::bad_request(
                "유효한 정산 이벤트 ID를 최대 200개까지 전달해 주세요.",
            ));
        }
        let next_status = map
            .get("status")
            .and_then(Value::as_str)
            .and_then(parse_revenue_status)
            .ok_or_else(|| ApiError::bad_request("유효한 수익 상태가 아니에요."))?;
        let note = map
            .contains_key("note")
            .then(|| parse_string_bounded(map.get("note"), "", 400));

        let mut seen = HashSet::new();
        let mut unique_ids = Vec::with_capacity(raw_ids.len());
        for v in raw_ids {
            let trimmed = v.as_str().unwrap_or("").trim().to_string();
            if seen.insert(trimmed.clone()) {
                unique_ids.push(trimmed);
            }
        }
        let mut transitions = Vec::with_capacity(unique_ids.len());
        for id in &unique_ids {
            let prev = validate_revenue_transition(data, id, next_status)?;
            transitions.push((id.clone(), prev));
        }

        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        for (id, prev) in &transitions {
            if let Some(ev) = data.revenue_ledger.get_mut(id) {
                ev.status = next_status.to_string();
                ev.reviewed_by = Some(actor.id.clone());
                ev.reviewed_at = Some(now_iso.clone());
                if let Some(ref n) = note {
                    ev.review_note = Some(n.clone());
                }
                if next_status != "paid" {
                    ev.settled_at = None;
                }
            }
            append_audit(
                data,
                &actor,
                "REVENUE_STATUS_CHANGE",
                "revenue",
                Some(id),
                json!({
                    "previousStatus": prev,
                    "nextStatus": next_status,
                    "note": note,
                }),
                &now_iso,
            );
        }
        append_audit(
            data,
            &actor,
            "REVENUE_BULK_STATUS_CHANGE",
            "revenue",
            None,
            json!({ "eventIds": unique_ids, "status": next_status, "note": note }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "count": unique_ids.len() }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_export_revenue_csv(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let csv_val = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let mut rows: Vec<&RevenueEventRecord> = data.revenue_ledger.values().collect();
        rows.sort_by(|a, b| {
            let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
            let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
            tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
        });
        rows.truncate(5_000);

        let header = [
            "ID",
            "PayerID",
            "RecipientID",
            "Kind",
            "Status",
            "AmountCents",
            "Currency",
            "SettledAt",
            "CreatedAt",
        ]
        .into_iter()
        .map(spreadsheet_safe_csv_cell)
        .collect::<Vec<_>>()
        .join(",");
        let body = rows
            .iter()
            .map(|r| {
                let amt = r.amount_cents.to_string();
                [
                    r.id.as_str(),
                    r.payer_id.as_str(),
                    r.recipient_id.as_str(),
                    r.kind.as_str(),
                    r.status.as_str(),
                    amt.as_str(),
                    r.currency.as_str(),
                    r.settled_at.as_deref().unwrap_or(""),
                    r.created_at.as_str(),
                ]
                .into_iter()
                .map(spreadsheet_safe_csv_cell)
                .collect::<Vec<_>>()
                .join(",")
            })
            .collect::<Vec<_>>()
            .join("\n");

        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "REVENUE_EXPORT_CSV",
            "revenue",
            None,
            json!({ "exportedCount": rows.len() }),
            &now_iso,
        );
        Ok(Value::String(format!("{header}\n{body}")))
    })?;
    Ok(csv_response(
        "revenue_ledger.csv",
        false,
        csv_val.as_str().unwrap_or_default().to_string(),
    ))
}
