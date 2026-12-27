#![forbid(unsafe_code)]
//! 법인 결제 장부 7개 엔드포인트 PostgreSQL 17 직접 구현 (`billing` 모듈에서 재수출).

use serde_json::{json, Value};
use tokio_postgres::Row;

use super::sql;
use super::validation::{
    bounded_string, clamp_limit, format_signed_iso, is_valid_account_last4, kst_period_for_ms,
    parse_date_ms, parse_optional_org_id, parse_period, parse_safe_int, require_lookup_id,
    to_i32_amount,
};
use super::{
    decode_err, log_admin_audit_tx, map_pg_error, require_admin_mutation_tx,
    require_org_read_client, require_org_writer_tx, require_staff_read_client, AMOUNT_INVALID_MSG,
    BILLING_WRITE_DENIED_MSG, CURRENCY, FUTURE_PERIOD_MSG, MAX_AMOUNT_KRW,
    PAYMENT_ACCOUNT_LAST4_INVALID_MSG, PAYMENT_BANK_INFO_INVALID_MSG, PAYMENT_DUE_INVALID_MSG,
    PAYMENT_FAIL_REASON_REQUIRED_MSG, PAYMENT_METHOD_INVALID_MSG,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::pg_rw::{PgRwError, PgRwPool};

const AUDIT_TARGET_TYPE: &str = "corporate-billing";
const PAYMENT_NOT_FOUND_MSG: &str = "법인 결제를 찾을 수 없어요.";
const CONFIRM_PAYMENT_NOTE: &str =
    "실결제가 아니라 장부 확인 기록입니다. 실제 입금 확인은 별도 절차로 진행해 주세요.";

pub(crate) fn payment_method_label(method: &str) -> &'static str {
    match method {
        "card" => "법인카드",
        "bank_transfer" => "계좌이체",
        "postpaid" => "후불",
        _ => "",
    }
}

pub(crate) fn payment_status_label(status: &str) -> &'static str {
    match status {
        "pending" => "확인 대기",
        "confirmed" => "확인됨",
        "failed" => "실패",
        "cancelled" => "취소됨",
        _ => "",
    }
}

pub(crate) fn can_transition_payment(from: &str, to: &str) -> bool {
    from == "pending" && matches!(to, "confirmed" | "failed" | "cancelled")
}

fn valid_payment_status_filter(raw: Option<&str>) -> Option<String> {
    raw.filter(|s| matches!(*s, "pending" | "confirmed" | "failed" | "cancelled"))
        .map(str::to_string)
}

fn project_payment_row(row: &Row) -> Result<Value, PgRwError> {
    let method: String = row.try_get(2).map_err(decode_err)?;
    let status: String = row.try_get(3).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "organizationId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "methodLabel": payment_method_label(&method),
        "method": method,
        "statusLabel": payment_status_label(&status),
        "status": status,
        "isOverdue": row.try_get::<_, bool>(4).map_err(decode_err)?,
        "amountKrw": row.try_get::<_, i32>(5).map_err(decode_err)?,
        "currency": row.try_get::<_, String>(6).map_err(decode_err)?,
        "period": row.try_get::<_, String>(7).map_err(decode_err)?,
        "dueAt": row.try_get::<_, Option<String>>(8).map_err(decode_err)?,
        "reference": row.try_get::<_, String>(9).map_err(decode_err)?,
        "bankName": row.try_get::<_, String>(10).map_err(decode_err)?,
        "accountHolder": row.try_get::<_, String>(11).map_err(decode_err)?,
        "accountLast4": row.try_get::<_, String>(12).map_err(decode_err)?,
        "adminNote": row.try_get::<_, String>(13).map_err(decode_err)?,
        "createdBy": row.try_get::<_, Option<String>>(14).map_err(decode_err)?,
        "reviewedBy": row.try_get::<_, Option<String>>(15).map_err(decode_err)?,
        "confirmedAt": row.try_get::<_, Option<String>>(16).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(17).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(18).map_err(decode_err)?,
    }))
}

struct PaymentListQuery<'a> {
    actor_id: &'a str,
    raw_org: Option<&'a str>,
    status: Option<&'a str>,
    period_param: Option<&'a str>,
    limit: usize,
    now_ms: u64,
    admin_scope: bool,
}

fn list_payments_inner(pool: &PgRwPool, q: PaymentListQuery<'_>) -> Result<Value, PgRwError> {
    let status_filter = valid_payment_status_filter(q.status);
    let period_raw = q.period_param.map(str::to_string);
    let max_rows = clamp_limit(q.limit);
    let now_iso = format_iso8601_utc(q.now_ms);
    let actor = q.actor_id.to_string();
    let raw_org = q.raw_org.map(str::to_string);
    let admin_scope = q.admin_scope;
    pool.with_query_client(|client| {
        Box::pin(async move {
            let org_opt = if admin_scope {
                require_staff_read_client(&client, &actor).await?;
                parse_optional_org_id(raw_org.as_deref())?
            } else {
                let (_actor, org_id) =
                    require_org_read_client(&client, &actor, raw_org.as_deref().unwrap_or(""))
                        .await?;
                Some(org_id)
            };
            let period_filter = period_raw.as_deref().map(parse_period).transpose()?;
            let rows = client
                .query(
                    sql::LIST_PAYMENTS_SQL,
                    &[&org_opt, &status_filter, &period_filter, &max_rows, &now_iso],
                )
                .await
                .map_err(map_pg_error)?;
            let items: Vec<Value> = rows
                .iter()
                .map(project_payment_row)
                .collect::<Result<_, _>>()?;
            Ok(json!({ "items": items }))
        })
    })
}

pub fn list_org_payments(
    pool: &PgRwPool,
    actor_id: &str,
    raw_org_id: &str,
    status: Option<&str>,
    period_param: Option<&str>,
    limit: usize,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    list_payments_inner(
        pool,
        PaymentListQuery {
            actor_id,
            raw_org: Some(raw_org_id),
            status,
            period_param,
            limit,
            now_ms,
            admin_scope: false,
        },
    )
}

pub fn list_admin_payments(
    pool: &PgRwPool,
    actor_id: &str,
    org_filter: Option<&str>,
    status: Option<&str>,
    period_param: Option<&str>,
    limit: usize,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    list_payments_inner(
        pool,
        PaymentListQuery {
            actor_id,
            raw_org: org_filter,
            status,
            period_param,
            limit,
            now_ms,
            admin_scope: true,
        },
    )
}

pub fn get_org_payment(
    pool: &PgRwPool,
    actor_id: &str,
    raw_org_id: &str,
    payment_id: &str,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let raw_id = payment_id.to_string();
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let (_actor, org_id) = require_org_read_client(&client, &actor, &raw_org).await?;
            let id = require_lookup_id(&raw_id, PAYMENT_NOT_FOUND_MSG)?;
            let row = client
                .query_opt(sql::SELECT_ORG_PAYMENT_SQL, &[&id, &org_id, &now_iso])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PAYMENT_NOT_FOUND_MSG.into()))?;
            Ok(json!({ "payment": project_payment_row(&row)? }))
        })
    })
}

pub fn create_corporate_payment(
    pool: &PgRwPool,
    actor_id: &str,
    raw_org_id: &str,
    body: &Value,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_org = raw_org_id.to_string();
    let body_owned = body.clone();
    let currency = CURRENCY;
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (actor, org_id) =
                require_org_writer_tx(tx, &actor, &raw_org, BILLING_WRITE_DENIED_MSG).await?;
            let method = body_owned
                .get("method")
                .and_then(Value::as_str)
                .filter(|s| matches!(*s, "card" | "bank_transfer" | "postpaid"))
                .ok_or_else(|| PgRwError::BadRequest(PAYMENT_METHOD_INVALID_MSG.into()))?
                .to_string();
            let amount_krw = parse_safe_int(body_owned.get("amountKrw")).unwrap_or(0);
            if !(1..=MAX_AMOUNT_KRW).contains(&amount_krw) {
                return Err(PgRwError::BadRequest(AMOUNT_INVALID_MSG.into()));
            }
            let period = parse_period(&bounded_string(body_owned.get("period"), 20)?)?;
            if kst_period_for_ms(now_ms) < period {
                return Err(PgRwError::BadRequest(FUTURE_PERIOD_MSG.into()));
            }
            let reference = bounded_string(body_owned.get("reference"), 200)?;
            let bank_name = bounded_string(body_owned.get("bankName"), 100)?;
            let account_holder = bounded_string(body_owned.get("accountHolder"), 100)?;
            let account_last4 = bounded_string(body_owned.get("accountLast4"), 4)?;
            if method == "bank_transfer" {
                if bank_name.is_empty()
                    || account_holder.is_empty()
                    || !is_valid_account_last4(&account_last4)
                {
                    return Err(PgRwError::BadRequest(PAYMENT_BANK_INFO_INVALID_MSG.into()));
                }
            } else if !account_last4.is_empty() && !is_valid_account_last4(&account_last4) {
                return Err(PgRwError::BadRequest(
                    PAYMENT_ACCOUNT_LAST4_INVALID_MSG.into(),
                ));
            }
            let due_at_iso = if method == "postpaid" {
                let ms = parse_date_ms(body_owned.get("dueAt"))
                    .ok_or_else(|| PgRwError::BadRequest(PAYMENT_DUE_INVALID_MSG.into()))?;
                Some(format_signed_iso(ms))
            } else {
                None
            };
            let amount_i32 = to_i32_amount(amount_krw)?;
            let id = random_uuid_v4();
            let row = tx
                .query_opt(
                    sql::INSERT_PAYMENT_SQL,
                    &[
                        &id,
                        &org_id,
                        &method,
                        &amount_i32,
                        &currency,
                        &period,
                        &due_at_iso,
                        &reference,
                        &bank_name,
                        &account_holder,
                        &account_last4,
                        &actor,
                        &now_iso,
                    ],
                )
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("payment insert returned no row".into()))?;
            let view = project_payment_row(&row)?;
            let details = json!({
                "organizationId": org_id,
                "method": method,
                "amountKrw": amount_krw,
                "period": period,
            });
            log_admin_audit_tx(
                tx,
                &actor,
                "CORPORATE_PAYMENT_CREATE",
                AUDIT_TARGET_TYPE,
                Some(&id),
                &details,
            )
            .await?;
            Ok(json!({ "payment": view }))
        })
    })
}

fn transition_corporate_payment(
    pool: &PgRwPool,
    actor_id: &str,
    payment_id: &str,
    target: &'static str,
    body: &Value,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let raw_id = payment_id.to_string();
    let body_owned = body.clone();
    let now_iso = format_iso8601_utc(now_ms);
    let actor = actor_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let admin_id = require_admin_mutation_tx(tx, &actor).await?;
            let id = require_lookup_id(&raw_id, PAYMENT_NOT_FOUND_MSG)?;
            let Some(cur) = tx
                .query_opt(sql::LOCK_PAYMENT_FOR_UPDATE_SQL, &[&id])
                .await
                .map_err(map_pg_error)?
            else {
                return Err(PgRwError::NotFound(PAYMENT_NOT_FOUND_MSG.into()));
            };
            let org_id: String = cur.try_get(0).map_err(decode_err)?;
            let method: String = cur.try_get(1).map_err(decode_err)?;
            let status: String = cur.try_get(2).map_err(decode_err)?;
            let amount_krw: i32 = cur.try_get(3).map_err(decode_err)?;
            if !can_transition_payment(&status, target) {
                return Err(PgRwError::BadRequest(format!(
                    "{} 상태는 {}(으)로 바꿀 수 없어요.",
                    payment_status_label(&status),
                    payment_status_label(target)
                )));
            }
            let note = if target == "failed" {
                bounded_string(body_owned.get("reason"), 500)?
            } else {
                bounded_string(body_owned.get("note"), 500)?
            };
            if target == "failed" && note.is_empty() {
                return Err(PgRwError::BadRequest(
                    PAYMENT_FAIL_REASON_REQUIRED_MSG.into(),
                ));
            }
            let updated = tx
                .query_opt(
                    sql::TRANSITION_PAYMENT_SQL,
                    &[&id, &target, &note, &admin_id, &now_iso],
                )
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PAYMENT_NOT_FOUND_MSG.into()))?;
            let view = project_payment_row(&updated)?;
            let (audit_action, details) = match target {
                "confirmed" => (
                    "CORPORATE_PAYMENT_CONFIRM",
                    json!({ "organizationId": org_id, "method": method, "amountKrw": amount_krw }),
                ),
                "failed" => (
                    "CORPORATE_PAYMENT_FAIL",
                    json!({ "organizationId": org_id, "method": method, "reason": note }),
                ),
                _ => (
                    "CORPORATE_PAYMENT_CANCEL",
                    json!({ "organizationId": org_id, "method": method }),
                ),
            };
            log_admin_audit_tx(
                tx,
                &admin_id,
                audit_action,
                AUDIT_TARGET_TYPE,
                Some(&id),
                &details,
            )
            .await?;
            Ok(if target == "confirmed" {
                json!({ "payment": view, "paymentNote": CONFIRM_PAYMENT_NOTE })
            } else {
                json!({ "payment": view })
            })
        })
    })
}

pub fn confirm_corporate_payment(
    pool: &PgRwPool,
    actor_id: &str,
    payment_id: &str,
    body: &Value,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    transition_corporate_payment(pool, actor_id, payment_id, "confirmed", body, now_ms)
}

pub fn fail_corporate_payment(
    pool: &PgRwPool,
    actor_id: &str,
    payment_id: &str,
    body: &Value,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    transition_corporate_payment(pool, actor_id, payment_id, "failed", body, now_ms)
}

pub fn cancel_corporate_payment(
    pool: &PgRwPool,
    actor_id: &str,
    payment_id: &str,
    body: &Value,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    transition_corporate_payment(pool, actor_id, payment_id, "cancelled", body, now_ms)
}
