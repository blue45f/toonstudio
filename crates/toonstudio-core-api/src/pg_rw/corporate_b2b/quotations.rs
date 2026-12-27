#![forbid(unsafe_code)]
//! 법인 견적서 장부 10개 엔드포인트 PostgreSQL 17 직접 구현.
//! - 만료는 저장 상태가 아니라 파생 상태(`issued` + `validUntil <= now`)이며 `LIMIT` 전 SQL 필터링.

use std::collections::BTreeMap;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

use super::sql;
use super::validation::{
    bounded_string, clamp_limit, format_signed_iso, make_document_number, mask_business_number,
    parse_company_input, parse_date_ms, parse_optional_org_id, parse_safe_int, require_lookup_id,
    split_inclusive_amount, to_i32_amount,
};
use super::{
    decode_err, log_admin_audit_tx, map_pg_error, require_admin_mutation_tx,
    require_org_read_client, require_org_writer_tx, require_staff_read_client,
    unique_violation_constraint, CURRENCY, DAY_MS, MAX_AMOUNT_KRW, QUOTATION_WRITE_DENIED_MSG,
    QUO_ACCEPT_EXPIRED_MSG, QUO_ALREADY_CONVERTED_MSG, QUO_CANCEL_REASON_REQUIRED_MSG,
    QUO_CONV_PAYMENT_NOT_CONFIRMED_CODE, QUO_CONV_PAYMENT_NOT_CONFIRMED_MSG,
    QUO_CONV_TARGET_ID_INVALID_MSG, QUO_CONV_TARGET_TYPE_INVALID_MSG, QUO_ISSUE_EXPIRED_MSG,
    QUO_ITEMS_INVALID_MSG, QUO_TOTAL_INVALID_MSG, QUO_VALID_UNTIL_INVALID_MSG,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::pg_rw::{PgRwError, PgRwPool};

const DOC_PREFIX: &str = "TS-QUO";
const AUDIT_TARGET_TYPE: &str = "corporate-quotation";
const MAX_QUANTITY: i64 = 10_000;
const MAX_ITEMS: usize = 50;
const MAX_VALID_DAYS: u64 = 365;
const MAX_DOC_NUMBER_ATTEMPTS: usize = 3;
const QUOTATION_NOT_FOUND_MSG: &str = "견적서를 찾을 수 없어요.";
const CONV_CHARGE_NOT_FOUND_MSG: &str = "전환 대상이 되는 팀 요금제 청구를 찾을 수 없어요.";
const CONV_PAYMENT_NOT_FOUND_MSG: &str = "전환 대상이 되는 법인 결제를 찾을 수 없어요.";

struct ParsedItem {
    id: String,
    kind: String,
    description: String,
    quantity: i32,
    unit_price_krw: i32,
    amount_krw: i32,
    sort_order: i32,
}

pub(crate) fn status_label(status: &str) -> &'static str {
    match status {
        "draft" => "초안",
        "issued" => "발행됨",
        "accepted" => "수락됨",
        "cancelled" => "취소됨",
        "expired" => "만료됨",
        _ => "",
    }
}

fn item_kind_label(kind: &str) -> &'static str {
    match kind {
        "team_subscription" => "팀 요금제",
        "studio_service" => "스튜디오 서비스",
        "institution_license" => "일괄 이용권",
        "other" => "기타",
        _ => "",
    }
}

fn conversion_target_label(target_type: &str) -> &'static str {
    match target_type {
        "team_subscription_charge" => "팀 요금제 청구",
        "corporate_payment" => "법인 결제",
        _ => "",
    }
}

pub(crate) fn can_transition_quotation(from: &str, to: &str) -> bool {
    matches!(
        (from, to),
        ("draft", "issued" | "cancelled") | ("issued", "accepted" | "cancelled")
    )
}

pub(crate) fn effective_status(status: &str, is_expired: bool) -> &str {
    if status == "issued" && is_expired {
        "expired"
    } else {
        status
    }
}

fn valid_effective_status_filter(raw: Option<&str>) -> Option<String> {
    raw.filter(|s| matches!(*s, "draft" | "issued" | "accepted" | "cancelled" | "expired"))
        .map(str::to_string)
}

fn parse_items(body: &Value) -> Result<(Vec<ParsedItem>, i64), PgRwError> {
    let Some(raw) = body.get("items").and_then(Value::as_array) else {
        return Err(PgRwError::BadRequest(QUO_ITEMS_INVALID_MSG.into()));
    };
    if raw.is_empty() || raw.len() > MAX_ITEMS {
        return Err(PgRwError::BadRequest(QUO_ITEMS_INVALID_MSG.into()));
    }
    let mut items = Vec::with_capacity(raw.len());
    let mut total: i128 = 0;
    for (idx, entry) in raw.iter().enumerate() {
        let kind = entry
            .get("kind")
            .and_then(Value::as_str)
            .filter(|s| matches!(*s, "team_subscription" | "studio_service" | "institution_license" | "other"))
            .ok_or_else(|| PgRwError::BadRequest(format!("{}번째 품목 종류를 확인해 주세요.", idx + 1)))?;
        let description = bounded_string(entry.get("description"), 200)?;
        if description.is_empty() {
            return Err(PgRwError::BadRequest(format!("{}번째 품목 설명을 입력해 주세요.", idx + 1)));
        }
        let quantity = parse_safe_int(entry.get("quantity")).unwrap_or(0);
        if !(1..=MAX_QUANTITY).contains(&quantity) {
            return Err(PgRwError::BadRequest(format!(
                "{}번째 품목 수량을 확인해 주세요. 1개 이상 10,000개 이하로 입력해 주세요.",
                idx + 1
            )));
        }
        let unit_price = parse_safe_int(entry.get("unitPriceKrw")).unwrap_or(0);
        if !(1..=MAX_AMOUNT_KRW).contains(&unit_price) {
            return Err(PgRwError::BadRequest(format!(
                "{}번째 품목 단가를 확인해 주세요. 1원 이상 10억 원 이하로 입력해 주세요.",
                idx + 1
            )));
        }
        let amount_i128 = i128::from(quantity) * i128::from(unit_price);
        total += amount_i128;
        if total > i128::from(MAX_AMOUNT_KRW) {
            return Err(PgRwError::BadRequest(QUO_TOTAL_INVALID_MSG.into()));
        }
        items.push(ParsedItem {
            id: random_uuid_v4(),
            kind: kind.to_string(),
            description,
            quantity: quantity as i32,
            unit_price_krw: unit_price as i32,
            amount_krw: amount_i128 as i32,
            sort_order: idx as i32,
        });
    }
    if total <= 0 {
        return Err(PgRwError::BadRequest(QUO_TOTAL_INVALID_MSG.into()));
    }
    Ok((items, total as i64))
}

fn parse_valid_until_iso(body: &Value, now_ms: u64) -> Result<String, PgRwError> {
    let ms = parse_date_ms(body.get("validUntil"))
        .ok_or_else(|| PgRwError::BadRequest(QUO_VALID_UNTIL_INVALID_MSG.into()))?;
    let max_ms = i128::from(now_ms) + i128::from(MAX_VALID_DAYS) * i128::from(DAY_MS);
    if i128::from(ms) <= i128::from(now_ms) || i128::from(ms) > max_ms {
        return Err(PgRwError::BadRequest(QUO_VALID_UNTIL_INVALID_MSG.into()));
    }
    Ok(format_signed_iso(ms))
}

fn project_item_json(item: &ParsedItem) -> Value {
    json!({
        "id": item.id,
        "kind": item.kind,
        "kindLabel": item_kind_label(&item.kind),
        "description": item.description,
        "quantity": item.quantity,
        "unitPriceKrw": item.unit_price_krw,
        "amountKrw": item.amount_krw,
        "sortOrder": item.sort_order,
    })
}

fn project_item_row(row: &Row, offset: usize) -> Result<Value, PgRwError> {
    let kind: String = row.try_get(offset + 1).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(offset).map_err(decode_err)?,
        "kindLabel": item_kind_label(&kind),
        "kind": kind,
        "description": row.try_get::<_, String>(offset + 2).map_err(decode_err)?,
        "quantity": row.try_get::<_, i32>(offset + 3).map_err(decode_err)?,
        "unitPriceKrw": row.try_get::<_, i32>(offset + 4).map_err(decode_err)?,
        "amountKrw": row.try_get::<_, i32>(offset + 5).map_err(decode_err)?,
        "sortOrder": row.try_get::<_, i32>(offset + 6).map_err(decode_err)?,
    }))
}

fn project_quotation_row(row: &Row, items: Vec<Value>) -> Result<Value, PgRwError> {
    let status: String = row.try_get(3).map_err(decode_err)?;
    let is_expired: bool = row.try_get(4).map_err(decode_err)?;
    let eff = effective_status(&status, is_expired).to_string();
    let business_number: String = row.try_get(10).map_err(decode_err)?;
    let converted_to_type: Option<String> = row.try_get(21).map_err(decode_err)?;
    let converted_label = converted_to_type.as_deref().map(conversion_target_label);
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "organizationId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "documentNumber": row.try_get::<_, String>(2).map_err(decode_err)?,
        "statusLabel": status_label(&eff),
        "effectiveStatus": eff,
        "status": status,
        "isExpired": eff == "expired",
        "totalAmountKrw": row.try_get::<_, i32>(5).map_err(decode_err)?,
        "supplyAmountKrw": row.try_get::<_, i32>(6).map_err(decode_err)?,
        "vatAmountKrw": row.try_get::<_, i32>(7).map_err(decode_err)?,
        "currency": row.try_get::<_, String>(8).map_err(decode_err)?,
        "companyName": row.try_get::<_, String>(9).map_err(decode_err)?,
        "businessNumberMasked": mask_business_number(&business_number),
        "representativeName": row.try_get::<_, String>(11).map_err(decode_err)?,
        "address": row.try_get::<_, String>(12).map_err(decode_err)?,
        "businessType": row.try_get::<_, String>(13).map_err(decode_err)?,
        "businessCategory": row.try_get::<_, String>(14).map_err(decode_err)?,
        "memo": row.try_get::<_, String>(15).map_err(decode_err)?,
        "validUntil": row.try_get::<_, String>(16).map_err(decode_err)?,
        "issuedBy": row.try_get::<_, Option<String>>(17).map_err(decode_err)?,
        "issuedAt": row.try_get::<_, Option<String>>(18).map_err(decode_err)?,
        "acceptedBy": row.try_get::<_, Option<String>>(19).map_err(decode_err)?,
        "acceptedAt": row.try_get::<_, Option<String>>(20).map_err(decode_err)?,
        "convertedToType": converted_to_type,
        "convertedToTypeLabel": converted_label,
        "convertedToId": row.try_get::<_, Option<String>>(22).map_err(decode_err)?,
        "convertedBy": row.try_get::<_, Option<String>>(23).map_err(decode_err)?,
        "convertedAt": row.try_get::<_, Option<String>>(24).map_err(decode_err)?,
        "cancelledAt": row.try_get::<_, Option<String>>(25).map_err(decode_err)?,
        "cancelReason": row.try_get::<_, String>(26).map_err(decode_err)?,
        "reviewedBy": row.try_get::<_, Option<String>>(27).map_err(decode_err)?,
        "items": items,
        "createdAt": row.try_get::<_, String>(28).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(29).map_err(decode_err)?,
    }))
}

async fn insert_items_batch_tx(
    tx: &Transaction<'_>,
    quotation_id: &str,
    items: &[ParsedItem],
    now_iso: &str,
) -> Result<Vec<Value>, PgRwError> {
    let ids: Vec<&str> = items.iter().map(|i| i.id.as_str()).collect();
    let kinds: Vec<&str> = items.iter().map(|i| i.kind.as_str()).collect();
    let descs: Vec<&str> = items.iter().map(|i| i.description.as_str()).collect();
    let qtys: Vec<i32> = items.iter().map(|i| i.quantity).collect();
    let prices: Vec<i32> = items.iter().map(|i| i.unit_price_krw).collect();
    let amounts: Vec<i32> = items.iter().map(|i| i.amount_krw).collect();
    let orders: Vec<i32> = items.iter().map(|i| i.sort_order).collect();
    tx.execute(
        sql::INSERT_ITEMS_BATCH_SQL,
        &[&quotation_id, &ids, &kinds, &descs, &qtys, &prices, &amounts, &orders, &now_iso],
    )
    .await
    .map_err(map_pg_error)?;
    Ok(items.iter().map(project_item_json).collect())
}

async fn load_items_tx(tx: &Transaction<'_>, quotation_id: &str) -> Result<Vec<Value>, PgRwError> {
    let rows = tx
        .query(sql::LIST_ITEMS_FOR_ONE_SQL, &[&quotation_id])
        .await
        .map_err(map_pg_error)?;
    rows.iter().map(|r| project_item_row(r, 0)).collect()
}

fn list_quotations_inner(
    pool: &PgRwPool,
    actor_id: &str,
    raw_org: Option<&str>,
    status: Option<&str>,
    limit: usize,
    now_ms: u64,
    admin_scope: bool,
) -> Result<Value, PgRwError> {
    let status_filter = valid_effective_status_filter(status);
    let max_rows = clamp_limit(limit);
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    let raw_org_owned = raw_org.map(str::to_string);
    pool.with_query_client(|client| {
        Box::pin(async move {
            let org_opt = if admin_scope {
                require_staff_read_client(&client, &actor).await?;
                parse_optional_org_id(raw_org_owned.as_deref())?
            } else {
                let (_actor, org_id) = require_org_read_client(
                    &client,
                    &actor,
                    raw_org_owned.as_deref().unwrap_or(""),
                )
                .await?;
                Some(org_id)
            };
            let rows = client
                .query(sql::LIST_QUOTATIONS_SQL, &[&org_opt, &status_filter, &max_rows, &now_iso])
                .await
                .map_err(map_pg_error)?;
            let ids: Vec<String> = rows
                .iter()
                .map(|r| r.try_get::<_, String>(0).map_err(decode_err))
                .collect::<Result<_, _>>()?;
            let mut grouped: BTreeMap<String, Vec<Value>> = BTreeMap::new();
            if !ids.is_empty() {
                let item_rows = client
                    .query(sql::LIST_ITEMS_BY_QUOTATION_IDS_SQL, &[&ids])
                    .await
                    .map_err(map_pg_error)?;
                for ir in &item_rows {
                    let qid: String = ir.try_get(0).map_err(decode_err)?;
                    grouped.entry(qid).or_default().push(project_item_row(ir, 1)?);
                }
            }
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                let qid: String = row.try_get(0).map_err(decode_err)?;
                items.push(project_quotation_row(row, grouped.remove(&qid).unwrap_or_default())?);
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn list_org_quotations(
    pool: &PgRwPool, actor_id: &str, raw_org_id: &str, status: Option<&str>, limit: usize, now_ms: u64,
) -> Result<Value, PgRwError> {
    list_quotations_inner(pool, actor_id, Some(raw_org_id), status, limit, now_ms, false)
}

pub fn list_admin_quotations(
    pool: &PgRwPool, actor_id: &str, org_filter: Option<&str>, status: Option<&str>, limit: usize, now_ms: u64,
) -> Result<Value, PgRwError> {
    list_quotations_inner(pool, actor_id, org_filter, status, limit, now_ms, true)
}

pub fn get_org_quotation(
    pool: &PgRwPool, actor_id: &str, raw_org_id: &str, quotation_id: &str, now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let raw_id = quotation_id.to_string();
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let (_actor, org_id) = require_org_read_client(&client, &actor, &raw_org).await?;
            let id = require_lookup_id(&raw_id, QUOTATION_NOT_FOUND_MSG)?;
            let row = client
                .query_opt(sql::SELECT_ORG_QUOTATION_SQL, &[&id, &org_id, &now_iso])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()))?;
            let item_rows = client
                .query(sql::LIST_ITEMS_FOR_ONE_SQL, &[&id])
                .await
                .map_err(map_pg_error)?;
            let items: Vec<Value> = item_rows.iter().map(|r| project_item_row(r, 0)).collect::<Result<_, _>>()?;
            Ok(json!({ "quotation": project_quotation_row(&row, items)? }))
        })
    })
}

pub fn create_quotation(
    pool: &PgRwPool, actor_id: &str, raw_org_id: &str, body: &Value, now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let body_owned = body.clone();
    let currency = CURRENCY;
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (actor, org_id) =
                require_org_writer_tx(tx, &actor, &raw_org, QUOTATION_WRITE_DENIED_MSG).await?;
            let company = parse_company_input(&body_owned)?;
            let (items, total) = parse_items(&body_owned)?;
            let valid_until_iso = parse_valid_until_iso(&body_owned, now_ms)?;
            let memo = bounded_string(body_owned.get("memo"), 500)?;
            let (supply, vat, total_amount) = split_inclusive_amount(total);
            let (total_i32, supply_i32, vat_i32) = (to_i32_amount(total_amount)?, to_i32_amount(supply)?, to_i32_amount(vat)?);
            let id = random_uuid_v4();
            let mut inserted = None;
            let mut doc_number = String::new();
            for _ in 0..MAX_DOC_NUMBER_ATTEMPTS {
                doc_number = make_document_number(DOC_PREFIX, now_ms);
                tx.batch_execute(sql::SAVEPOINT_INSERT_QUO_SQL).await.map_err(map_pg_error)?;
                let res = tx
                    .query_opt(
                        sql::INSERT_QUOTATION_SQL,
                        &[
                            &id, &org_id, &doc_number, &total_i32, &supply_i32, &vat_i32,
                            &currency, &company.company_name, &company.business_number,
                            &company.representative_name, &company.address,
                            &company.business_type, &company.business_category, &memo,
                            &valid_until_iso, &now_iso,
                        ],
                    )
                    .await;
                match res {
                    Ok(Some(row)) => {
                        tx.batch_execute(sql::RELEASE_SAVEPOINT_INSERT_QUO_SQL).await.map_err(map_pg_error)?;
                        inserted = Some(row);
                        break;
                    }
                    Ok(None) => {
                        tx.batch_execute(sql::ROLLBACK_SAVEPOINT_INSERT_QUO_SQL).await.map_err(map_pg_error)?;
                        return Err(PgRwError::Unavailable("quotation insert returned no row".into()));
                    }
                    Err(err) => {
                        let constraint = unique_violation_constraint(&err).map(str::to_string);
                        tx.batch_execute(sql::ROLLBACK_SAVEPOINT_INSERT_QUO_SQL).await.map_err(map_pg_error)?;
                        if constraint.as_deref() == Some("uq_corporate_quotation_document_number") {
                            continue;
                        }
                        return Err(map_pg_error(err));
                    }
                }
            }
            let row = inserted.ok_or_else(|| PgRwError::Unavailable("document number retry exhausted".into()))?;
            let item_views = insert_items_batch_tx(tx, &id, &items, &now_iso).await?;
            let details = json!({ "organizationId": org_id, "documentNumber": doc_number, "totalAmountKrw": total_amount });
            log_admin_audit_tx(tx, &actor, "CORPORATE_QUOTATION_CREATE", AUDIT_TARGET_TYPE, Some(&id), &details).await?;
            Ok(json!({ "quotation": project_quotation_row(&row, item_views)? }))
        })
    })
}

pub fn update_quotation(
    pool: &PgRwPool, actor_id: &str, raw_org_id: &str, quotation_id: &str, body: &Value, now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let raw_id = quotation_id.to_string();
    let now_iso = format_iso8601_utc(now_ms);
    let body_owned = body.clone();
    let actor = actor_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (actor, org_id) =
                require_org_writer_tx(tx, &actor, &raw_org, QUOTATION_WRITE_DENIED_MSG).await?;
            let id = require_lookup_id(&raw_id, QUOTATION_NOT_FOUND_MSG)?;
            let Some(cur) = tx.query_opt(sql::LOCK_ORG_QUOTATION_SQL, &[&id, &org_id, &now_iso]).await.map_err(map_pg_error)? else {
                return Err(PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()));
            };
            let status: String = cur.try_get(1).map_err(decode_err)?;
            if status != "draft" {
                return Err(PgRwError::BadRequest(format!("{} 상태는 수정할 수 없어요. 초안만 수정할 수 있어요.", status_label(&status))));
            }
            let company = parse_company_input(&body_owned)?;
            let (items, total) = parse_items(&body_owned)?;
            let valid_until_iso = parse_valid_until_iso(&body_owned, now_ms)?;
            let memo = bounded_string(body_owned.get("memo"), 500)?;
            let (supply, vat, total_amount) = split_inclusive_amount(total);
            let (total_i32, supply_i32, vat_i32) = (to_i32_amount(total_amount)?, to_i32_amount(supply)?, to_i32_amount(vat)?);
            let updated = tx
                .query_opt(
                    sql::UPDATE_DRAFT_QUOTATION_SQL,
                    &[
                        &id, &org_id, &total_i32, &supply_i32, &vat_i32,
                        &company.company_name, &company.business_number,
                        &company.representative_name, &company.address,
                        &company.business_type, &company.business_category, &memo,
                        &valid_until_iso, &now_iso,
                    ],
                )
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()))?;
            tx.execute(sql::DELETE_ITEMS_FOR_QUOTATION_SQL, &[&id]).await.map_err(map_pg_error)?;
            let item_views = insert_items_batch_tx(tx, &id, &items, &now_iso).await?;
            let details = json!({ "organizationId": org_id, "totalAmountKrw": total_amount });
            log_admin_audit_tx(tx, &actor, "CORPORATE_QUOTATION_UPDATE", AUDIT_TARGET_TYPE, Some(&id), &details).await?;
            Ok(json!({ "quotation": project_quotation_row(&updated, item_views)? }))
        })
    })
}

pub fn issue_quotation(
    pool: &PgRwPool, actor_id: &str, raw_org_id: &str, quotation_id: &str, now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let raw_id = quotation_id.to_string();
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (actor, org_id) =
                require_org_writer_tx(tx, &actor, &raw_org, QUOTATION_WRITE_DENIED_MSG).await?;
            let id = require_lookup_id(&raw_id, QUOTATION_NOT_FOUND_MSG)?;
            let Some(cur) = tx.query_opt(sql::LOCK_ORG_QUOTATION_SQL, &[&id, &org_id, &now_iso]).await.map_err(map_pg_error)? else {
                return Err(PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()));
            };
            let doc_number: String = cur.try_get(0).map_err(decode_err)?;
            let status: String = cur.try_get(1).map_err(decode_err)?;
            let is_expired: bool = cur.try_get(3).map_err(decode_err)?;
            if !can_transition_quotation(&status, "issued") {
                return Err(PgRwError::BadRequest(format!("{} 상태는 {}(으)로 바꿀 수 없어요.", status_label(&status), status_label("issued"))));
            }
            if is_expired {
                return Err(PgRwError::BadRequest(QUO_ISSUE_EXPIRED_MSG.into()));
            }
            let updated = tx.query_opt(sql::ISSUE_QUOTATION_SQL, &[&id, &org_id, &actor, &now_iso]).await.map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()))?;
            let items = load_items_tx(tx, &id).await?;
            let details = json!({ "organizationId": org_id, "documentNumber": doc_number });
            log_admin_audit_tx(tx, &actor, "CORPORATE_QUOTATION_ISSUE", AUDIT_TARGET_TYPE, Some(&id), &details).await?;
            Ok(json!({ "quotation": project_quotation_row(&updated, items)? }))
        })
    })
}

pub fn accept_quotation(
    pool: &PgRwPool, actor_id: &str, raw_org_id: &str, quotation_id: &str, now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let raw_id = quotation_id.to_string();
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (actor, org_id) =
                require_org_writer_tx(tx, &actor, &raw_org, QUOTATION_WRITE_DENIED_MSG).await?;
            let id = require_lookup_id(&raw_id, QUOTATION_NOT_FOUND_MSG)?;
            let Some(cur) = tx.query_opt(sql::LOCK_ORG_QUOTATION_SQL, &[&id, &org_id, &now_iso]).await.map_err(map_pg_error)? else {
                return Err(PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()));
            };
            let doc_number: String = cur.try_get(0).map_err(decode_err)?;
            let status: String = cur.try_get(1).map_err(decode_err)?;
            let is_expired: bool = cur.try_get(3).map_err(decode_err)?;
            let total_amount: i32 = cur.try_get(4).map_err(decode_err)?;
            if !can_transition_quotation(&status, "accepted") {
                return Err(PgRwError::BadRequest(format!("{} 상태는 {}(으)로 바꿀 수 없어요.", status_label(&status), status_label("accepted"))));
            }
            if effective_status(&status, is_expired) == "expired" {
                return Err(PgRwError::BadRequest(QUO_ACCEPT_EXPIRED_MSG.into()));
            }
            let updated = tx.query_opt(sql::ACCEPT_QUOTATION_SQL, &[&id, &org_id, &actor, &now_iso]).await.map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()))?;
            let items = load_items_tx(tx, &id).await?;
            let details = json!({ "organizationId": org_id, "documentNumber": doc_number, "totalAmountKrw": total_amount });
            log_admin_audit_tx(tx, &actor, "CORPORATE_QUOTATION_ACCEPT", AUDIT_TARGET_TYPE, Some(&id), &details).await?;
            Ok(json!({ "quotation": project_quotation_row(&updated, items)? }))
        })
    })
}

fn cancel_quotation_inner(
    pool: &PgRwPool, actor_id: &str, raw_org: Option<&str>, quotation_id: &str,
    body: &Value, now_ms: u64, admin_scope: bool,
) -> Result<Value, PgRwError> {
    let raw_org_owned = raw_org.map(str::to_string);
    let raw_id = quotation_id.to_string();
    let body_owned = body.clone();
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (actor, org_id, id, doc_number, status, audit_action) = if admin_scope {
                let admin_id = require_admin_mutation_tx(tx, &actor).await?;
                let id = require_lookup_id(&raw_id, QUOTATION_NOT_FOUND_MSG)?;
                let Some(cur) = tx.query_opt(sql::LOCK_ADMIN_QUOTATION_SQL, &[&id]).await.map_err(map_pg_error)? else {
                    return Err(PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()));
                };
                (admin_id, cur.try_get::<_, String>(0).map_err(decode_err)?, id, cur.try_get::<_, String>(1).map_err(decode_err)?, cur.try_get::<_, String>(2).map_err(decode_err)?, "CORPORATE_QUOTATION_ADMIN_CANCEL")
            } else {
                let (actor, org_id) = require_org_writer_tx(
                    tx, &actor, raw_org_owned.as_deref().unwrap_or(""), QUOTATION_WRITE_DENIED_MSG,
                ).await?;
                let id = require_lookup_id(&raw_id, QUOTATION_NOT_FOUND_MSG)?;
                let Some(cur) = tx.query_opt(sql::LOCK_ORG_QUOTATION_SQL, &[&id, &org_id, &now_iso]).await.map_err(map_pg_error)? else {
                    return Err(PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()));
                };
                (actor, org_id, id, cur.try_get::<_, String>(0).map_err(decode_err)?, cur.try_get::<_, String>(1).map_err(decode_err)?, "CORPORATE_QUOTATION_CANCEL")
            };
            let reason = bounded_string(body_owned.get("reason"), 500)?;
            if reason.is_empty() {
                return Err(PgRwError::BadRequest(QUO_CANCEL_REASON_REQUIRED_MSG.into()));
            }
            if !can_transition_quotation(&status, "cancelled") {
                return Err(PgRwError::BadRequest(format!("{} 상태는 {}(으)로 바꿀 수 없어요.", status_label(&status), status_label("cancelled"))));
            }
            let updated = tx.query_opt(sql::CANCEL_QUOTATION_SQL, &[&id, &now_iso, &reason, &actor]).await.map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()))?;
            let items = load_items_tx(tx, &id).await?;
            let details = json!({ "organizationId": org_id, "documentNumber": doc_number, "reason": reason });
            log_admin_audit_tx(tx, &actor, audit_action, AUDIT_TARGET_TYPE, Some(&id), &details).await?;
            Ok(json!({ "quotation": project_quotation_row(&updated, items)? }))
        })
    })
}

pub fn cancel_org_quotation(
    pool: &PgRwPool, actor_id: &str, raw_org_id: &str, quotation_id: &str, body: &Value, now_ms: u64,
) -> Result<Value, PgRwError> {
    cancel_quotation_inner(pool, actor_id, Some(raw_org_id), quotation_id, body, now_ms, false)
}

pub fn cancel_admin_quotation(
    pool: &PgRwPool, actor_id: &str, quotation_id: &str, body: &Value, now_ms: u64,
) -> Result<Value, PgRwError> {
    cancel_quotation_inner(pool, actor_id, None, quotation_id, body, now_ms, true)
}

pub fn convert_quotation(
    pool: &PgRwPool, actor_id: &str, raw_org_id: &str, quotation_id: &str, body: &Value, now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let raw_id = quotation_id.to_string();
    let now_iso = format_iso8601_utc(now_ms);
    let body_owned = body.clone();
    let actor = actor_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (actor, org_id) =
                require_org_writer_tx(tx, &actor, &raw_org, QUOTATION_WRITE_DENIED_MSG).await?;
            let id = require_lookup_id(&raw_id, QUOTATION_NOT_FOUND_MSG)?;
            let Some(cur) = tx.query_opt(sql::LOCK_ORG_QUOTATION_SQL, &[&id, &org_id, &now_iso]).await.map_err(map_pg_error)? else {
                return Err(PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()));
            };
            let status: String = cur.try_get(1).map_err(decode_err)?;
            if status != "accepted" {
                return Err(PgRwError::BadRequest(format!("{} 상태는 전환할 수 없어요. 수락된 견적서만 전환할 수 있어요.", status_label(&status))));
            }
            if cur.try_get::<_, Option<String>>(5).map_err(decode_err)?.is_some() {
                return Err(PgRwError::BadRequest(QUO_ALREADY_CONVERTED_MSG.into()));
            }
            let target_type = body_owned
                .get("targetType")
                .and_then(Value::as_str)
                .filter(|s| matches!(*s, "team_subscription_charge" | "corporate_payment"))
                .ok_or_else(|| PgRwError::BadRequest(QUO_CONV_TARGET_TYPE_INVALID_MSG.into()))?;
            let target_id = bounded_string(body_owned.get("targetId"), 200)?;
            if target_id.is_empty() {
                return Err(PgRwError::BadRequest(QUO_CONV_TARGET_ID_INVALID_MSG.into()));
            }
            if target_type == "team_subscription_charge" {
                if tx.query_opt(sql::SELECT_DONE_CHARGE_BY_ORDER_FOR_SHARE_SQL, &[&target_id, &org_id]).await.map_err(map_pg_error)?.is_none() {
                    return Err(PgRwError::NotFound(CONV_CHARGE_NOT_FOUND_MSG.into()));
                }
            } else {
                let Some(pay) = tx.query_opt(sql::SELECT_CONV_PAYMENT_FOR_SHARE_SQL, &[&target_id, &org_id]).await.map_err(map_pg_error)? else {
                    return Err(PgRwError::NotFound(CONV_PAYMENT_NOT_FOUND_MSG.into()));
                };
                if pay.try_get::<_, String>(0).map_err(decode_err)? != "confirmed" {
                    return Err(PgRwError::Conflict {
                        code: Some(QUO_CONV_PAYMENT_NOT_CONFIRMED_CODE.into()),
                        message: QUO_CONV_PAYMENT_NOT_CONFIRMED_MSG.into(),
                        details: None,
                    });
                }
            }
            let updated = tx.query_opt(sql::CONVERT_QUOTATION_SQL, &[&id, &org_id, &target_type, &target_id, &actor, &now_iso]).await.map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(QUOTATION_NOT_FOUND_MSG.into()))?;
            let items = load_items_tx(tx, &id).await?;
            let details = json!({ "organizationId": org_id, "targetType": target_type, "targetId": target_id });
            log_admin_audit_tx(tx, &actor, "CORPORATE_QUOTATION_CONVERT", AUDIT_TARGET_TYPE, Some(&id), &details).await?;
            Ok(json!({ "quotation": project_quotation_row(&updated, items)? }))
        })
    })
}
