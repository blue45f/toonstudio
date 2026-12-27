#![forbid(unsafe_code)]
//! 법인 결제·세금계산서 장부 및 월별 정산 보고서 13개 엔드포인트 구현.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::{
    bad_request_code, bounded_string, format_signed_iso, is_valid_account_last4,
    is_valid_business_number, is_valid_period, kst_doc_period_for_ms, kst_period_for_ms,
    kst_period_range_ms, mask_business_number, normalize_business_number, parse_body_object,
    parse_date_ms, parse_limit, parse_optional_query_org_id, parse_safe_int, private_no_store_json,
    require_admin_mutation, require_admin_read, require_org_access, route_segments,
    split_inclusive_amount, tax_from_supply_amount, CorporateB2bLedger, PaymentRecord,
    TaxInvoiceRecord, CURRENCY, MAX_AMOUNT_KRW,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::{team_billing, CoreState};
use crate::security_middleware::{ApiError, RequestContext};

const TAX_DOC_PREFIX: &str = "TS-TAX";
const WRITE_DENIED_MSG: &str = "법인 결제·세금계산서 변경은 조직 소유자나 관리자만 할 수 있어요.";
const CONFIRM_PAYMENT_NOTE: &str =
    "실결제가 아니라 장부 확인 기록입니다. 실제 입금 확인은 별도 절차로 진행해 주세요.";

fn invoice_status_label(status: &str) -> &'static str {
    match status {
        "issued" => "발행됨",
        "cancelled" => "취소됨",
        _ => "",
    }
}

fn payment_method_label(method: &str) -> &'static str {
    match method {
        "card" => "법인카드",
        "bank_transfer" => "계좌이체",
        "postpaid" => "후불",
        _ => "",
    }
}

fn payment_status_label(status: &str) -> &'static str {
    match status {
        "pending" => "확인 대기",
        "confirmed" => "확인됨",
        "failed" => "실패",
        "cancelled" => "취소됨",
        _ => "",
    }
}

fn parse_period_str(raw: &str) -> Result<String, ApiError> {
    let trimmed: String = raw.trim().chars().take(7).collect();
    if !is_valid_period(&trimmed) {
        return Err(bad_request_code(
            "corporate_billing_period_invalid",
            "보고 기간 형식이 올바르지 않아요. YYYY-MM 형식이어야 해요.",
        ));
    }
    Ok(trimmed)
}

fn parse_optional_query_period(req: &HttpRequest) -> Result<Option<String>, ApiError> {
    match req.query.get("period") {
        Some(vals) => parse_period_str(vals.first().map(String::as_str).unwrap_or("")).map(Some),
        None => Ok(None),
    }
}

fn is_payment_overdue(payment: &PaymentRecord, now_ms: u64) -> bool {
    payment.method == "postpaid"
        && payment.status == "pending"
        && payment.due_at_ms.is_some_and(|due| due < now_ms as i64)
}

fn project_tax_invoice(rec: &TaxInvoiceRecord) -> Value {
    json!({
        "id": rec.id,
        "organizationId": rec.organization_id,
        "documentNumber": rec.document_number,
        "status": rec.status,
        "statusLabel": invoice_status_label(&rec.status),
        "sourceType": rec.source_type,
        "sourceId": rec.source_id,
        "period": rec.period,
        "supplyAmountKrw": rec.supply_amount_krw,
        "vatAmountKrw": rec.vat_amount_krw,
        "totalAmountKrw": rec.total_amount_krw,
        "currency": rec.currency,
        "companyName": rec.company_name,
        "businessNumberMasked": mask_business_number(&rec.business_number),
        "representativeName": rec.representative_name,
        "address": rec.address,
        "businessType": rec.business_type,
        "businessCategory": rec.business_category,
        "memo": rec.memo,
        "issuedBy": rec.issued_by,
        "issuedAt": rec.issued_at_ms.map(format_iso8601_utc),
        "cancelledAt": rec.cancelled_at_ms.map(format_iso8601_utc),
        "cancelReason": rec.cancel_reason,
        "reviewedBy": rec.reviewed_by,
        "createdAt": format_iso8601_utc(rec.created_at_ms),
        "updatedAt": format_iso8601_utc(rec.updated_at_ms),
    })
}

fn project_payment(rec: &PaymentRecord, now_ms: u64) -> Value {
    json!({
        "id": rec.id,
        "organizationId": rec.organization_id,
        "method": rec.method,
        "methodLabel": payment_method_label(&rec.method),
        "status": rec.status,
        "statusLabel": payment_status_label(&rec.status),
        "isOverdue": is_payment_overdue(rec, now_ms),
        "amountKrw": rec.amount_krw,
        "currency": rec.currency,
        "period": rec.period,
        "dueAt": rec.due_at_ms.map(format_signed_iso),
        "reference": rec.reference,
        "bankName": rec.bank_name,
        "accountHolder": rec.account_holder,
        "accountLast4": rec.account_last4,
        "adminNote": rec.admin_note,
        "createdBy": rec.created_by,
        "reviewedBy": rec.reviewed_by,
        "confirmedAt": rec.confirmed_at_ms.map(format_iso8601_utc),
        "createdAt": format_iso8601_utc(rec.created_at_ms),
        "updatedAt": format_iso8601_utc(rec.updated_at_ms),
    })
}

fn list_invoices_vec<'a>(
    ledger: &'a CorporateB2bLedger,
    org_filter: Option<&str>,
    status_filter: Option<&str>,
    limit: usize,
) -> Vec<&'a TaxInvoiceRecord> {
    let valid_status = status_filter.filter(|s| matches!(*s, "issued" | "cancelled"));
    let mut rows: Vec<&TaxInvoiceRecord> = ledger
        .tax_invoices
        .values()
        .filter(|r| org_filter.is_none_or(|o| r.organization_id == o))
        .filter(|r| valid_status.is_none_or(|s| r.status == s))
        .collect();
    rows.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms).then_with(|| a.id.cmp(&b.id)));
    rows.truncate(limit);
    rows
}

fn list_payments_vec<'a>(
    ledger: &'a CorporateB2bLedger,
    org_filter: Option<&str>,
    status_filter: Option<&str>,
    period_filter: Option<&str>,
    limit: usize,
) -> Vec<&'a PaymentRecord> {
    let valid_status =
        status_filter.filter(|s| matches!(*s, "pending" | "confirmed" | "failed" | "cancelled"));
    let mut rows: Vec<&PaymentRecord> = ledger
        .payments
        .values()
        .filter(|r| org_filter.is_none_or(|o| r.organization_id == o))
        .filter(|r| valid_status.is_none_or(|s| r.status == s))
        .filter(|r| period_filter.is_none_or(|p| r.period == p))
        .collect();
    rows.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms).then_with(|| a.id.cmp(&b.id)));
    rows.truncate(limit);
    rows
}

fn assert_payment_transition(rec: &PaymentRecord, next: &str) -> Result<(), ApiError> {
    let allowed = rec.status == "pending" && matches!(next, "confirmed" | "failed" | "cancelled");
    if !allowed {
        return Err(bad_request_code(
            "corporate_billing_payment_invalid_transition",
            &format!(
                "{} 상태는 {}(으)로 바꿀 수 없어요.",
                payment_status_label(&rec.status),
                payment_status_label(next)
            ),
        ));
    }
    Ok(())
}

pub(super) fn build_billing_report(
    data: &CorporateB2bLedger,
    org_id: &str,
    period: &str,
    team_charges: &[team_billing::DoneTeamCharge],
    now_ms: u64,
) -> Value {
    let period_payments: Vec<&PaymentRecord> = data
        .payments
        .values()
        .filter(|p| p.organization_id == org_id && p.period == period)
        .collect();
    let period_invoices: Vec<&TaxInvoiceRecord> = data
        .tax_invoices
        .values()
        .filter(|i| i.organization_id == org_id && i.period == period)
        .collect();
    let postpaid_pending: Vec<&PaymentRecord> = data
        .payments
        .values()
        .filter(|p| {
            p.organization_id == org_id && p.method == "postpaid" && p.status == "pending"
        })
        .collect();

    let team_total: i64 = team_charges.iter().map(|c| c.amount_krw).sum();
    let team_items: Vec<Value> = team_charges
        .iter()
        .map(|c| {
            json!({
                "orderId": c.order_id,
                "orderName": c.order_name,
                "amountKrw": c.amount_krw,
                "method": c.method,
                "approvedAt": c.approved_at_ms.map(format_iso8601_utc),
            })
        })
        .collect();
    let confirmed_amt: i64 = period_payments
        .iter()
        .filter(|p| p.status == "confirmed")
        .map(|p| p.amount_krw)
        .sum();
    let pending_amt: i64 = period_payments
        .iter()
        .filter(|p| p.status == "pending")
        .map(|p| p.amount_krw)
        .sum();
    let invoice_total: i64 = period_invoices
        .iter()
        .filter(|i| i.status == "issued")
        .map(|i| i.total_amount_krw)
        .sum();
    let postpaid_amt: i64 = postpaid_pending.iter().map(|p| p.amount_krw).sum();
    let overdue_amt: i64 = postpaid_pending
        .iter()
        .filter(|p| is_payment_overdue(p, now_ms))
        .map(|p| p.amount_krw)
        .sum();

    json!({
        "organizationId": org_id,
        "period": period,
        "currency": CURRENCY,
        "teamCharges": {
            "count": team_charges.len(),
            "totalAmountKrw": team_total,
            "items": team_items,
        },
        "corporatePayments": {
            "count": period_payments.len(),
            "confirmedAmountKrw": confirmed_amt,
            "pendingAmountKrw": pending_amt,
        },
        "taxInvoices": {
            "count": period_invoices.len(),
            "totalAmountKrw": invoice_total,
        },
        "postpaidOutstanding": {
            "count": postpaid_pending.len(),
            "amountKrw": postpaid_amt,
            "overdueAmountKrw": overdue_amt,
        },
        "generatedAt": format_iso8601_utc(now_ms),
    })
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<CorporateB2bLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let (lower, orig) = route_segments(req);
    if let Some(res) = super::pg17::try_handle_billing(state, req, ctx, &lower, &orig)? {
        return Ok(Some(res));
    }
    if let Some(res) = handle_admin(state, ledger, req, ctx, &lower, &orig)? {
        return Ok(Some(res));
    }
    handle_org(state, ledger, req, ctx, &lower, &orig)
}

fn handle_org(
    state: &CoreState,
    ledger: &Mutex<CorporateB2bLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
    orig: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    use HttpMethod::{Get, Head, Post};
    let ["api", "organizations", _, rest @ ..] = lower else {
        return Ok(None);
    };
    let raw_org = orig.get(2).copied().unwrap_or(lower[2]);
    let orig_id = || orig.get(4).copied().unwrap_or_else(|| lower[4]);
    match (&req.method, rest) {
        (Get | Head, ["corporate-billing", "report"]) => {
            let (_, org_id) = require_org_access(state, ctx, raw_org, false, WRITE_DENIED_MSG)?;
            let now_ms = unix_timestamp_ms();
            let period = match parse_optional_query_period(req)? {
                Some(p) => p,
                None => kst_period_for_ms(now_ms),
            };
            let (from_ms, to_ms) = kst_period_range_ms(&period).ok_or_else(|| {
                bad_request_code(
                    "corporate_billing_period_invalid",
                    "보고 기간 형식이 올바르지 않아요. YYYY-MM 형식이어야 해요.",
                )
            })?;
            let team_charges =
                team_billing::list_done_charges_in_range(state, &org_id, from_ms, to_ms)?;
            let body = run_ledger(state, ledger, true, |data| {
                Ok(build_billing_report(
                    data,
                    &org_id,
                    &period,
                    &team_charges,
                    now_ms,
                ))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Get | Head, ["tax-invoices"]) => {
            let (_, org_id) = require_org_access(state, ctx, raw_org, false, WRITE_DENIED_MSG)?;
            let status = req.query_first("status");
            let limit = parse_limit(req.query_first("limit"));
            let body = run_ledger(state, ledger, true, |data| {
                let items: Vec<Value> = list_invoices_vec(data, Some(&org_id), status, limit)
                    .into_iter()
                    .map(project_tax_invoice)
                    .collect();
                Ok(json!({ "items": items }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, ["tax-invoices"]) => issue_tax_invoice(state, ledger, req, ctx, raw_org).map(Some),
        (Get | Head, ["tax-invoices", _]) => {
            let id = orig_id();
            let (_, org_id) = require_org_access(state, ctx, raw_org, false, WRITE_DENIED_MSG)?;
            let body = run_ledger(state, ledger, true, |data| {
                let rec = data
                    .tax_invoices
                    .get(id)
                    .filter(|r| r.organization_id == org_id)
                    .ok_or_else(|| ApiError::not_found("세금계산서를 찾을 수 없어요."))?;
                Ok(json!({ "invoice": project_tax_invoice(rec) }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Get | Head, ["corporate-payments"]) => {
            let (_, org_id) = require_org_access(state, ctx, raw_org, false, WRITE_DENIED_MSG)?;
            let status = req.query_first("status");
            let period = parse_optional_query_period(req)?;
            let limit = parse_limit(req.query_first("limit"));
            let now_ms = unix_timestamp_ms();
            let body = run_ledger(state, ledger, true, |data| {
                let items: Vec<Value> =
                    list_payments_vec(data, Some(&org_id), status, period.as_deref(), limit)
                        .into_iter()
                        .map(|r| project_payment(r, now_ms))
                        .collect();
                Ok(json!({ "items": items }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, ["corporate-payments"]) => {
            create_corporate_payment(state, ledger, req, ctx, raw_org).map(Some)
        }
        (Get | Head, ["corporate-payments", _]) => {
            let id = orig_id();
            let (_, org_id) = require_org_access(state, ctx, raw_org, false, WRITE_DENIED_MSG)?;
            let now_ms = unix_timestamp_ms();
            let body = run_ledger(state, ledger, true, |data| {
                let rec = data
                    .payments
                    .get(id)
                    .filter(|r| r.organization_id == org_id)
                    .ok_or_else(|| ApiError::not_found("법인 결제를 찾을 수 없어요."))?;
                Ok(json!({ "payment": project_payment(rec, now_ms) }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        _ => Ok(None),
    }
}

fn issue_tax_invoice(
    state: &CoreState,
    ledger: &Mutex<CorporateB2bLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_org: &str,
) -> Result<HttpResponse, ApiError> {
    let (actor_id, org_id) = require_org_access(state, ctx, raw_org, true, WRITE_DENIED_MSG)?;
    let input = parse_body_object(req)?;
    let source_type = input.get("sourceType").and_then(Value::as_str).unwrap_or("");
    if !matches!(source_type, "team_subscription_charge" | "corporate_payment") {
        return Err(bad_request_code(
            "corporate_billing_invoice_source_invalid",
            "세금계산서 근거 종류를 확인해 주세요.",
        ));
    }
    let source_id = bounded_string(input.get("sourceId"), 200);
    if source_id.is_empty() {
        return Err(bad_request_code(
            "corporate_billing_invoice_source_invalid",
            "세금계산서 근거를 확인해 주세요.",
        ));
    }
    let business_number = normalize_business_number(input.get("businessNumber"));
    if !is_valid_business_number(&business_number) {
        return Err(bad_request_code(
            "corporate_billing_business_number_invalid",
            "사업자등록번호를 확인해 주세요. 10자리 숫자와 검사 숫자가 맞아야 해요.",
        ));
    }
    let company_name = bounded_string(input.get("companyName"), 200);
    let representative_name = bounded_string(input.get("representativeName"), 100);
    let address = bounded_string(input.get("address"), 300);
    if company_name.is_empty() || representative_name.is_empty() || address.is_empty() {
        return Err(bad_request_code(
            "corporate_billing_invoice_business_info_invalid",
            "상호·대표자명·주소를 모두 입력해 주세요.",
        ));
    }

    let preloaded_charge = if source_type == "team_subscription_charge" {
        Some(team_billing::find_done_charge_by_order_id(state, &source_id)?)
    } else {
        None
    };

    let body = run_ledger(state, ledger, false, |data| {
        let (amount_krw, period) = if source_type == "team_subscription_charge" {
            let charge = preloaded_charge
                .flatten()
                .filter(|c| c.organization_id == org_id)
                .ok_or_else(|| {
                    ApiError::not_found("세금계산서 근거가 되는 청구를 찾을 수 없어요.")
                })?;
            let approved_ms = charge.approved_at_ms.ok_or_else(|| {
                bad_request_code(
                    "corporate_billing_invoice_source_not_paid",
                    "결제 완료된 청구만 세금계산서를 발행할 수 있어요.",
                )
            })?;
            (charge.amount_krw, kst_period_for_ms(approved_ms))
        } else {
            let payment = data
                .payments
                .get(&source_id)
                .filter(|p| p.organization_id == org_id)
                .ok_or_else(|| {
                    ApiError::not_found("세금계산서 근거가 되는 법인 결제를 찾을 수 없어요.")
                })?;
            if payment.status != "confirmed" {
                return Err(bad_request_code(
                    "corporate_billing_invoice_source_not_paid",
                    "확인된 법인 결제만 세금계산서를 발행할 수 있어요.",
                ));
            }
            (payment.amount_krw, payment.period.clone())
        };

        if data
            .tax_invoices
            .values()
            .any(|i| i.source_type == source_type && i.source_id == source_id)
        {
            return Err(bad_request_code(
                "corporate_billing_invoice_already_issued",
                "이 근거로는 이미 세금계산서를 발행했어요.",
            ));
        }

        let (supply, vat, total) = if source_type == "team_subscription_charge" {
            tax_from_supply_amount(amount_krw)
        } else {
            split_inclusive_amount(amount_krw)
        };
        let now_ms = unix_timestamp_ms();
        let doc_suffix = &random_uuid_v4().replace('-', "")[..8];
        let document_number =
            format!("{TAX_DOC_PREFIX}-{}-{doc_suffix}", kst_doc_period_for_ms(now_ms));
        let rec = TaxInvoiceRecord {
            id: random_uuid_v4(),
            organization_id: org_id,
            document_number,
            status: "issued".to_string(),
            source_type: source_type.to_string(),
            source_id,
            period,
            supply_amount_krw: supply,
            vat_amount_krw: vat,
            total_amount_krw: total,
            currency: CURRENCY.to_string(),
            company_name,
            business_number,
            representative_name,
            address,
            business_type: bounded_string(input.get("businessType"), 100),
            business_category: bounded_string(input.get("businessCategory"), 100),
            memo: bounded_string(input.get("memo"), 500),
            issued_by: Some(actor_id),
            issued_at_ms: Some(now_ms),
            cancelled_at_ms: None,
            cancel_reason: String::new(),
            reviewed_by: None,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        let view = project_tax_invoice(&rec);
        data.tax_invoices.insert(rec.id.clone(), rec);
        Ok(json!({ "invoice": view }))
    })?;
    Ok(private_no_store_json(200, &body))
}

fn create_corporate_payment(
    state: &CoreState,
    ledger: &Mutex<CorporateB2bLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_org: &str,
) -> Result<HttpResponse, ApiError> {
    let (actor_id, org_id) = require_org_access(state, ctx, raw_org, true, WRITE_DENIED_MSG)?;
    let input = parse_body_object(req)?;
    let method = input.get("method").and_then(Value::as_str).unwrap_or("");
    if !matches!(method, "card" | "bank_transfer" | "postpaid") {
        return Err(bad_request_code(
            "corporate_billing_payment_method_invalid",
            "법인 결제 방식을 확인해 주세요.",
        ));
    }
    let amount_krw = parse_safe_int(input.get("amountKrw")).unwrap_or(0);
    if !(1..=MAX_AMOUNT_KRW).contains(&amount_krw) {
        return Err(bad_request_code(
            "corporate_billing_amount_invalid",
            "결제 금액을 확인해 주세요. 1원 이상 10억 원 이하로 입력해 주세요.",
        ));
    }
    let period = parse_period_str(&bounded_string(input.get("period"), 7))?;
    let now_ms = unix_timestamp_ms();
    if kst_period_for_ms(now_ms) < period {
        return Err(bad_request_code(
            "corporate_billing_period_invalid",
            "다음 달 이후 귀속 결제는 기록할 수 없어요.",
        ));
    }
    let reference = bounded_string(input.get("reference"), 200);
    let bank_name = bounded_string(input.get("bankName"), 100);
    let account_holder = bounded_string(input.get("accountHolder"), 100);
    let account_last4 = bounded_string(input.get("accountLast4"), 4);
    if method == "bank_transfer" {
        if bank_name.is_empty() || account_holder.is_empty() || !is_valid_account_last4(&account_last4)
        {
            return Err(bad_request_code(
                "corporate_billing_payment_bank_info_invalid",
                "계좌이체는 은행명·예금주·계좌 뒤 4자리를 모두 입력해 주세요.",
            ));
        }
    } else if !account_last4.is_empty() && !is_valid_account_last4(&account_last4) {
        return Err(bad_request_code(
            "corporate_billing_payment_bank_info_invalid",
            "계좌 뒤 4자리는 숫자 4자리로 입력해 주세요.",
        ));
    }
    let due_at_ms = if method == "postpaid" {
        Some(parse_date_ms(input.get("dueAt")).ok_or_else(|| {
            bad_request_code(
                "corporate_billing_payment_due_invalid",
                "후불 결제는 납부기한을 입력해 주세요.",
            )
        })?)
    } else {
        None
    };

    let rec = PaymentRecord {
        id: random_uuid_v4(),
        organization_id: org_id,
        method: method.to_string(),
        status: "pending".to_string(),
        amount_krw,
        currency: CURRENCY.to_string(),
        period,
        due_at_ms,
        reference,
        bank_name,
        account_holder,
        account_last4,
        admin_note: String::new(),
        created_by: Some(actor_id),
        reviewed_by: None,
        confirmed_at_ms: None,
        created_at_ms: now_ms,
        updated_at_ms: now_ms,
    };
    let body = run_ledger(state, ledger, false, |data| {
        let view = project_payment(&rec, now_ms);
        data.payments.insert(rec.id.clone(), rec);
        Ok(json!({ "payment": view }))
    })?;
    Ok(private_no_store_json(200, &body))
}

fn handle_admin(
    state: &CoreState,
    ledger: &Mutex<CorporateB2bLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
    orig: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    use HttpMethod::{Get, Head, Post};
    let ["api", "admin", "corporate-billing", rest @ ..] = lower else {
        return Ok(None);
    };
    let orig_id = || orig.get(4).copied().unwrap_or_else(|| lower[4]);
    match (&req.method, rest) {
        (Get | Head, ["tax-invoices"]) => {
            require_admin_read(state, ctx)?;
            let org_filter = parse_optional_query_org_id(req)?;
            let status = req.query_first("status");
            let limit = parse_limit(req.query_first("limit"));
            let body = run_ledger(state, ledger, true, |data| {
                let items: Vec<Value> = list_invoices_vec(data, org_filter.as_deref(), status, limit)
                    .into_iter()
                    .map(project_tax_invoice)
                    .collect();
                Ok(json!({ "items": items }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, ["tax-invoices", _, "cancel"]) => {
            let id = orig_id();
            let admin_id = require_admin_mutation(state, ctx)?;
            let input = parse_body_object(req)?;
            let body = run_ledger(state, ledger, false, |data| {
                let rec = data
                    .tax_invoices
                    .get_mut(id)
                    .ok_or_else(|| ApiError::not_found("세금계산서를 찾을 수 없어요."))?;
                if rec.status != "issued" {
                    return Err(bad_request_code(
                        "corporate_billing_invoice_invalid_transition",
                        &format!("{} 상태는 취소할 수 없어요.", invoice_status_label(&rec.status)),
                    ));
                }
                let reason = bounded_string(input.get("reason"), 500);
                if reason.is_empty() {
                    return Err(bad_request_code(
                        "corporate_billing_invoice_cancel_reason_required",
                        "세금계산서 취소 사유를 입력해 주세요.",
                    ));
                }
                let now_ms = unix_timestamp_ms();
                rec.status = "cancelled".to_string();
                rec.cancelled_at_ms = Some(now_ms);
                rec.cancel_reason = reason;
                rec.reviewed_by = Some(admin_id);
                rec.updated_at_ms = now_ms;
                Ok(json!({ "invoice": project_tax_invoice(rec) }))
            })?;
            Ok(Some(private_no_store_json(201, &body)))
        }
        (Get | Head, ["payments"]) => {
            require_admin_read(state, ctx)?;
            let org_filter = parse_optional_query_org_id(req)?;
            let status = req.query_first("status");
            let period = parse_optional_query_period(req)?;
            let limit = parse_limit(req.query_first("limit"));
            let now_ms = unix_timestamp_ms();
            let body = run_ledger(state, ledger, true, |data| {
                let items: Vec<Value> = list_payments_vec(
                    data,
                    org_filter.as_deref(),
                    status,
                    period.as_deref(),
                    limit,
                )
                .into_iter()
                .map(|r| project_payment(r, now_ms))
                .collect();
                Ok(json!({ "items": items }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, ["payments", _, action @ ("confirm" | "fail" | "cancel")]) => {
            let id = orig_id();
            let admin_id = require_admin_mutation(state, ctx)?;
            let input = parse_body_object(req)?;
            let target = match *action {
                "confirm" => "confirmed",
                "fail" => "failed",
                _ => "cancelled",
            };
            let body = run_ledger(state, ledger, false, |data| {
                let rec = data
                    .payments
                    .get_mut(id)
                    .ok_or_else(|| ApiError::not_found("법인 결제를 찾을 수 없어요."))?;
                assert_payment_transition(rec, target)?;
                let note = if target == "failed" {
                    let reason = bounded_string(input.get("reason"), 500);
                    if reason.is_empty() {
                        return Err(bad_request_code(
                            "corporate_billing_payment_reason_required",
                            "법인 결제 실패 사유를 입력해 주세요.",
                        ));
                    }
                    reason
                } else {
                    bounded_string(input.get("note"), 500)
                };
                let now_ms = unix_timestamp_ms();
                rec.status = target.to_string();
                rec.admin_note = note;
                rec.reviewed_by = Some(admin_id);
                if target == "confirmed" {
                    rec.confirmed_at_ms = Some(now_ms);
                }
                rec.updated_at_ms = now_ms;
                let view = project_payment(rec, now_ms);
                Ok(if target == "confirmed" {
                    json!({ "payment": view, "paymentNote": CONFIRM_PAYMENT_NOTE })
                } else {
                    json!({ "payment": view })
                })
            })?;
            Ok(Some(private_no_store_json(201, &body)))
        }
        _ => Ok(None),
    }
}
