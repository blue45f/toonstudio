#![forbid(unsafe_code)]
//! 법인 결제·세금계산서 장부 및 월별 정산 보고서 13개 엔드포인트 PostgreSQL 17 직접 구현.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

#[cfg(test)]
pub(crate) use super::payments::can_transition_payment;
pub use super::payments::{
    cancel_corporate_payment, confirm_corporate_payment, create_corporate_payment,
    fail_corporate_payment, get_org_payment, list_admin_payments, list_org_payments,
};
use super::sql;
use super::validation::{
    bounded_string, clamp_limit, kst_period_for_ms, kst_period_range_ms, make_document_number,
    mask_business_number, parse_company_input, parse_optional_org_id, parse_period,
    require_lookup_id, split_inclusive_amount, tax_from_supply_amount, to_i32_amount,
};
use super::{
    decode_err, log_admin_audit_tx, map_pg_error, require_admin_mutation_tx,
    require_org_read_client, require_org_writer_tx, require_staff_read_client,
    unique_violation_constraint, AMOUNT_INVALID_MSG, BILLING_WRITE_DENIED_MSG, CURRENCY,
    INVOICE_ALREADY_ISSUED_MSG, INVOICE_CANCEL_REASON_REQUIRED_MSG, INVOICE_CHARGE_NOT_PAID_MSG,
    INVOICE_PAYMENT_NOT_CONFIRMED_MSG, INVOICE_SOURCE_ID_INVALID_MSG,
    INVOICE_SOURCE_TYPE_INVALID_MSG, PERIOD_INVALID_MSG,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4};
use crate::pg_rw::{PgRwError, PgRwPool};

const TAX_DOC_PREFIX: &str = "TS-TAX";
const AUDIT_TARGET_TYPE: &str = "corporate-billing";
const INVOICE_NOT_FOUND_MSG: &str = "세금계산서를 찾을 수 없어요.";
const SOURCE_CHARGE_NOT_FOUND_MSG: &str = "세금계산서 근거가 되는 청구를 찾을 수 없어요.";
const SOURCE_PAYMENT_NOT_FOUND_MSG: &str = "세금계산서 근거가 되는 법인 결제를 찾을 수 없어요.";
const MAX_DOC_NUMBER_ATTEMPTS: usize = 3;

pub(crate) fn invoice_status_label(status: &str) -> &'static str {
    match status {
        "issued" => "발행됨",
        "cancelled" => "취소됨",
        _ => "",
    }
}

pub(crate) fn can_transition_tax_invoice(from: &str, to: &str) -> bool {
    from == "issued" && to == "cancelled"
}

fn valid_invoice_status_filter(raw: Option<&str>) -> Option<String> {
    raw.filter(|s| matches!(*s, "issued" | "cancelled"))
        .map(str::to_string)
}

fn project_invoice_row(row: &Row) -> Result<Value, PgRwError> {
    let status: String = row.try_get(3).map_err(decode_err)?;
    let business_number: String = row.try_get(12).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "organizationId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "documentNumber": row.try_get::<_, String>(2).map_err(decode_err)?,
        "statusLabel": invoice_status_label(&status),
        "status": status,
        "sourceType": row.try_get::<_, String>(4).map_err(decode_err)?,
        "sourceId": row.try_get::<_, String>(5).map_err(decode_err)?,
        "period": row.try_get::<_, String>(6).map_err(decode_err)?,
        "supplyAmountKrw": row.try_get::<_, i32>(7).map_err(decode_err)?,
        "vatAmountKrw": row.try_get::<_, i32>(8).map_err(decode_err)?,
        "totalAmountKrw": row.try_get::<_, i32>(9).map_err(decode_err)?,
        "currency": row.try_get::<_, String>(10).map_err(decode_err)?,
        "companyName": row.try_get::<_, String>(11).map_err(decode_err)?,
        "businessNumberMasked": mask_business_number(&business_number),
        "representativeName": row.try_get::<_, String>(13).map_err(decode_err)?,
        "address": row.try_get::<_, String>(14).map_err(decode_err)?,
        "businessType": row.try_get::<_, String>(15).map_err(decode_err)?,
        "businessCategory": row.try_get::<_, String>(16).map_err(decode_err)?,
        "memo": row.try_get::<_, String>(17).map_err(decode_err)?,
        "issuedBy": row.try_get::<_, Option<String>>(18).map_err(decode_err)?,
        "issuedAt": row.try_get::<_, Option<String>>(19).map_err(decode_err)?,
        "cancelledAt": row.try_get::<_, Option<String>>(20).map_err(decode_err)?,
        "cancelReason": row.try_get::<_, String>(21).map_err(decode_err)?,
        "reviewedBy": row.try_get::<_, Option<String>>(22).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(23).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(24).map_err(decode_err)?,
    }))
}

async fn resolve_invoice_source_tx(
    tx: &Transaction<'_>,
    org_id: &str,
    source_type: &str,
    source_id: &str,
) -> Result<(i64, String), PgRwError> {
    if source_type == "team_subscription_charge" {
        let Some(row) = tx
            .query_opt(sql::SELECT_DONE_CHARGE_BY_ORDER_FOR_SHARE_SQL, &[&source_id, &org_id])
            .await
            .map_err(map_pg_error)?
        else {
            return Err(PgRwError::NotFound(SOURCE_CHARGE_NOT_FOUND_MSG.into()));
        };
        let amount: i32 = row.try_get(0).map_err(decode_err)?;
        let Some(approved_iso) = row.try_get::<_, Option<String>>(1).map_err(decode_err)? else {
            return Err(PgRwError::BadRequest(INVOICE_CHARGE_NOT_PAID_MSG.into()));
        };
        let approved_ms = parse_iso8601_ms(&approved_iso)
            .and_then(|v| u64::try_from(v).ok())
            .ok_or_else(|| PgRwError::Unavailable("invalid approvedAt timestamp".into()))?;
        return Ok((i64::from(amount), kst_period_for_ms(approved_ms)));
    }
    let Some(row) = tx
        .query_opt(sql::SELECT_PAYMENT_SOURCE_FOR_SHARE_SQL, &[&source_id, &org_id])
        .await
        .map_err(map_pg_error)?
    else {
        return Err(PgRwError::NotFound(SOURCE_PAYMENT_NOT_FOUND_MSG.into()));
    };
    let status: String = row.try_get(0).map_err(decode_err)?;
    if status != "confirmed" {
        return Err(PgRwError::BadRequest(INVOICE_PAYMENT_NOT_CONFIRMED_MSG.into()));
    }
    let amount: i32 = row.try_get(1).map_err(decode_err)?;
    let period: String = row.try_get(2).map_err(decode_err)?;
    Ok((i64::from(amount), period))
}

pub fn get_billing_report(
    pool: &PgRwPool,
    actor_id: &str,
    raw_org_id: &str,
    period_param: Option<&str>,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let period_opt = period_param.map(str::to_string);
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let (_actor, org_id) = require_org_read_client(&client, &actor, &raw_org).await?;
            let period = match period_opt.as_deref() {
                Some(raw) => parse_period(raw)?,
                None => kst_period_for_ms(now_ms),
            };
            let (from_ms, to_ms) = kst_period_range_ms(&period)
                .ok_or_else(|| PgRwError::BadRequest(PERIOD_INVALID_MSG.into()))?;
            let (from_iso, to_iso) = (format_iso8601_utc(from_ms), format_iso8601_utc(to_ms));
            let charge_rows = client
                .query(sql::LIST_DONE_TEAM_CHARGES_SQL, &[&org_id, &from_iso, &to_iso])
                .await
                .map_err(map_pg_error)?;
            let mut team_total: i128 = 0;
            let mut team_items = Vec::with_capacity(charge_rows.len());
            for row in charge_rows {
                let amount: i32 = row.try_get(2).map_err(decode_err)?;
                team_total += i128::from(amount);
                team_items.push(json!({
                    "orderId": row.try_get::<_, String>(0).map_err(decode_err)?,
                    "orderName": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "amountKrw": amount,
                    "method": row.try_get::<_, String>(3).map_err(decode_err)?,
                    "approvedAt": row.try_get::<_, Option<String>>(4).map_err(decode_err)?,
                }));
            }
            let pay_agg = client
                .query_opt(sql::AGG_PERIOD_PAYMENTS_SQL, &[&org_id, &period])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("missing payment aggregate row".into()))?;
            let inv_agg = client
                .query_opt(sql::AGG_PERIOD_INVOICES_SQL, &[&org_id, &period])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("missing invoice aggregate row".into()))?;
            let post_agg = client
                .query_opt(sql::AGG_POSTPAID_OUTSTANDING_SQL, &[&org_id, &now_iso])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("missing postpaid aggregate row".into()))?;
            Ok(json!({
                "organizationId": org_id,
                "period": period,
                "currency": CURRENCY,
                "teamCharges": {
                    "count": team_items.len(),
                    "totalAmountKrw": i64::try_from(team_total).unwrap_or(i64::MAX),
                    "items": team_items,
                },
                "corporatePayments": {
                    "count": pay_agg.try_get::<_, i64>(0).map_err(decode_err)?,
                    "confirmedAmountKrw": pay_agg.try_get::<_, i64>(1).map_err(decode_err)?,
                    "pendingAmountKrw": pay_agg.try_get::<_, i64>(2).map_err(decode_err)?,
                },
                "taxInvoices": {
                    "count": inv_agg.try_get::<_, i64>(0).map_err(decode_err)?,
                    "totalAmountKrw": inv_agg.try_get::<_, i64>(1).map_err(decode_err)?,
                },
                "postpaidOutstanding": {
                    "count": post_agg.try_get::<_, i64>(0).map_err(decode_err)?,
                    "amountKrw": post_agg.try_get::<_, i64>(1).map_err(decode_err)?,
                    "overdueAmountKrw": post_agg.try_get::<_, i64>(2).map_err(decode_err)?,
                },
                "generatedAt": now_iso,
            }))
        })
    })
}

fn list_invoices_inner(
    pool: &PgRwPool,
    actor_id: &str,
    raw_org: Option<&str>,
    status: Option<&str>,
    limit: usize,
    admin_scope: bool,
) -> Result<Value, PgRwError> {
    let status_filter = valid_invoice_status_filter(status);
    let max_rows = clamp_limit(limit);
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
                .query(sql::LIST_INVOICES_SQL, &[&org_opt, &status_filter, &max_rows])
                .await
                .map_err(map_pg_error)?;
            let items: Vec<Value> = rows
                .iter()
                .map(project_invoice_row)
                .collect::<Result<_, _>>()?;
            Ok(json!({ "items": items }))
        })
    })
}

pub fn list_org_tax_invoices(
    pool: &PgRwPool,
    actor_id: &str,
    raw_org_id: &str,
    status: Option<&str>,
    limit: usize,
) -> Result<Value, PgRwError> {
    list_invoices_inner(pool, actor_id, Some(raw_org_id), status, limit, false)
}

pub fn list_admin_tax_invoices(
    pool: &PgRwPool,
    actor_id: &str,
    org_filter: Option<&str>,
    status: Option<&str>,
    limit: usize,
) -> Result<Value, PgRwError> {
    list_invoices_inner(pool, actor_id, org_filter, status, limit, true)
}

pub fn get_org_tax_invoice(
    pool: &PgRwPool,
    actor_id: &str,
    raw_org_id: &str,
    invoice_id: &str,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let raw_id = invoice_id.to_string();
    let actor = actor_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let (_actor, org_id) = require_org_read_client(&client, &actor, &raw_org).await?;
            let id = require_lookup_id(&raw_id, INVOICE_NOT_FOUND_MSG)?;
            let row = client
                .query_opt(sql::SELECT_ORG_INVOICE_SQL, &[&id, &org_id])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(INVOICE_NOT_FOUND_MSG.into()))?;
            Ok(json!({ "invoice": project_invoice_row(&row)? }))
        })
    })
}

pub fn issue_tax_invoice(
    pool: &PgRwPool,
    actor_id: &str,
    raw_org_id: &str,
    body: &Value,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let body_owned = body.clone();
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (actor, org_id) =
                require_org_writer_tx(tx, &actor, &raw_org, BILLING_WRITE_DENIED_MSG).await?;
            let source_type = body_owned
                .get("sourceType")
                .and_then(Value::as_str)
                .filter(|s| matches!(*s, "team_subscription_charge" | "corporate_payment"))
                .ok_or_else(|| PgRwError::BadRequest(INVOICE_SOURCE_TYPE_INVALID_MSG.into()))?
                .to_string();
            let source_id = bounded_string(body_owned.get("sourceId"), 200)?;
            if source_id.is_empty() {
                return Err(PgRwError::BadRequest(INVOICE_SOURCE_ID_INVALID_MSG.into()));
            }
            let company = parse_company_input(&body_owned)?;
            let memo = bounded_string(body_owned.get("memo"), 500)?;
            let (amount_krw, period) =
                resolve_invoice_source_tx(tx, &org_id, &source_type, &source_id).await?;
            if amount_krw <= 0 {
                return Err(PgRwError::BadRequest(AMOUNT_INVALID_MSG.into()));
            }
            if tx
                .query_opt(sql::SELECT_INVOICE_EXISTS_BY_SOURCE_SQL, &[&source_type, &source_id])
                .await
                .map_err(map_pg_error)?
                .is_some()
            {
                return Err(PgRwError::BadRequest(INVOICE_ALREADY_ISSUED_MSG.into()));
            }
            let (supply, vat, total) = if source_type == "team_subscription_charge" {
                tax_from_supply_amount(amount_krw)
                    .ok_or_else(|| PgRwError::BadRequest(AMOUNT_INVALID_MSG.into()))?
            } else {
                split_inclusive_amount(amount_krw)
            };
            let (supply_i32, vat_i32, total_i32) = (
                to_i32_amount(supply)?,
                to_i32_amount(vat)?,
                to_i32_amount(total)?,
            );
            let id = random_uuid_v4();
            let currency = CURRENCY;
            let mut inserted = None;
            let mut doc_number = String::new();
            for _ in 0..MAX_DOC_NUMBER_ATTEMPTS {
                doc_number = make_document_number(TAX_DOC_PREFIX, now_ms);
                tx.batch_execute(sql::SAVEPOINT_ISSUE_INVOICE_SQL)
                    .await
                    .map_err(map_pg_error)?;
                let res = tx
                    .query_opt(
                        sql::INSERT_INVOICE_SQL,
                        &[
                            &id, &org_id, &doc_number, &source_type, &source_id, &period,
                            &supply_i32, &vat_i32, &total_i32, &currency,
                            &company.company_name, &company.business_number,
                            &company.representative_name, &company.address,
                            &company.business_type, &company.business_category, &memo,
                            &actor, &now_iso,
                        ],
                    )
                    .await;
                match res {
                    Ok(Some(row)) => {
                        tx.batch_execute(sql::RELEASE_SAVEPOINT_ISSUE_INVOICE_SQL)
                            .await
                            .map_err(map_pg_error)?;
                        inserted = Some(row);
                        break;
                    }
                    Ok(None) => {
                        tx.batch_execute(sql::ROLLBACK_SAVEPOINT_ISSUE_INVOICE_SQL)
                            .await
                            .map_err(map_pg_error)?;
                        return Err(PgRwError::Unavailable("invoice insert returned no row".into()));
                    }
                    Err(err) => {
                        let constraint = unique_violation_constraint(&err).map(str::to_string);
                        tx.batch_execute(sql::ROLLBACK_SAVEPOINT_ISSUE_INVOICE_SQL)
                            .await
                            .map_err(map_pg_error)?;
                        match constraint.as_deref() {
                            Some("uq_corporate_tax_invoice_source") => {
                                return Err(PgRwError::BadRequest(INVOICE_ALREADY_ISSUED_MSG.into()));
                            }
                            Some("uq_corporate_tax_invoice_document_number") => continue,
                            _ => return Err(map_pg_error(err)),
                        }
                    }
                }
            }
            let row = inserted
                .ok_or_else(|| PgRwError::Unavailable("document number retry exhausted".into()))?;
            let view = project_invoice_row(&row)?;
            let details = json!({
                "organizationId": org_id,
                "documentNumber": doc_number,
                "sourceType": source_type,
                "sourceId": source_id,
                "totalAmountKrw": total,
            });
            log_admin_audit_tx(
                tx, &actor, "CORPORATE_TAX_INVOICE_ISSUE", AUDIT_TARGET_TYPE, Some(&id), &details,
            )
            .await?;
            Ok(json!({ "invoice": view }))
        })
    })
}

pub fn cancel_tax_invoice(
    pool: &PgRwPool,
    actor_id: &str,
    invoice_id: &str,
    body: &Value,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_id = invoice_id.to_string();
    let body_owned = body.clone();
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let admin_id = require_admin_mutation_tx(tx, &actor).await?;
            let id = require_lookup_id(&raw_id, INVOICE_NOT_FOUND_MSG)?;
            let Some(cur) = tx
                .query_opt(sql::LOCK_INVOICE_FOR_CANCEL_SQL, &[&id])
                .await
                .map_err(map_pg_error)?
            else {
                return Err(PgRwError::NotFound(INVOICE_NOT_FOUND_MSG.into()));
            };
            let org_id: String = cur.try_get(0).map_err(decode_err)?;
            let doc_number: String = cur.try_get(1).map_err(decode_err)?;
            let status: String = cur.try_get(2).map_err(decode_err)?;
            if !can_transition_tax_invoice(&status, "cancelled") {
                return Err(PgRwError::BadRequest(format!(
                    "{} 상태는 취소할 수 없어요.",
                    invoice_status_label(&status)
                )));
            }
            let reason = bounded_string(body_owned.get("reason"), 500)?;
            if reason.is_empty() {
                return Err(PgRwError::BadRequest(INVOICE_CANCEL_REASON_REQUIRED_MSG.into()));
            }
            let updated = tx
                .query_opt(sql::CANCEL_INVOICE_SQL, &[&id, &now_iso, &reason, &admin_id])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(INVOICE_NOT_FOUND_MSG.into()))?;
            let view = project_invoice_row(&updated)?;
            let details = json!({
                "organizationId": org_id,
                "documentNumber": doc_number,
                "reason": reason,
            });
            log_admin_audit_tx(
                tx, &admin_id, "CORPORATE_TAX_INVOICE_CANCEL", AUDIT_TARGET_TYPE, Some(&id), &details,
            )
            .await?;
            Ok(json!({ "invoice": view }))
        })
    })
}
