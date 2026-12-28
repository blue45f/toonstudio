#![forbid(unsafe_code)]
//! 법인 견적서 장부 10개 엔드포인트 구현.

use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::{
    bad_request_code, bounded_string, format_signed_iso, is_valid_business_number,
    kst_doc_period_for_ms, mask_business_number, normalize_business_number, parse_body_object,
    parse_date_ms, parse_limit, parse_optional_query_org_id, parse_safe_int, private_no_store_json,
    require_admin_mutation, require_admin_read, require_org_access, route_segments,
    split_inclusive_amount, CorporateB2bLedger, QuotationItemRecord, QuotationRecord, CURRENCY,
    DAY_MS, MAX_AMOUNT_KRW,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::{team_billing, CoreState};
use crate::security_middleware::{ApiError, RequestContext};

const DOC_PREFIX: &str = "TS-QUO";
const MAX_QUANTITY: i64 = 10_000;
const MAX_ITEMS: usize = 50;
const MAX_VALID_DAYS: u64 = 365;
const WRITE_DENIED_MSG: &str = "견적서 변경은 조직 소유자나 관리자만 할 수 있어요.";

struct CompanyInput {
    company_name: String,
    business_number: String,
    representative_name: String,
    address: String,
    business_type: String,
    business_category: String,
}

fn status_label(status: &str) -> &'static str {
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

fn is_effective_status(s: &str) -> bool {
    matches!(s, "draft" | "issued" | "accepted" | "cancelled" | "expired")
}

fn can_transition(from: &str, to: &str) -> bool {
    matches!(
        (from, to),
        ("draft", "issued" | "cancelled") | ("issued", "accepted" | "cancelled")
    )
}

fn effective_status(status: &str, valid_until_ms: i64, now_ms: u64) -> &str {
    if status == "issued" && valid_until_ms <= now_ms as i64 {
        "expired"
    } else {
        status
    }
}

fn assert_transition(record: &QuotationRecord, next: &str) -> Result<(), ApiError> {
    if !can_transition(&record.status, next) {
        return Err(bad_request_code(
            "corporate_quotation_invalid_transition",
            &format!(
                "{} 상태는 {}(으)로 바꿀 수 없어요.",
                status_label(&record.status),
                status_label(next)
            ),
        ));
    }
    Ok(())
}

fn parse_company(input: &Map<String, Value>) -> Result<CompanyInput, ApiError> {
    let business_number = normalize_business_number(input.get("businessNumber"));
    if !is_valid_business_number(&business_number) {
        return Err(bad_request_code(
            "corporate_quotation_business_number_invalid",
            "사업자등록번호를 확인해 주세요. 10자리 숫자와 검사 숫자가 맞아야 해요.",
        ));
    }
    let company_name = bounded_string(input.get("companyName"), 200);
    let representative_name = bounded_string(input.get("representativeName"), 100);
    let address = bounded_string(input.get("address"), 300);
    if company_name.is_empty() || representative_name.is_empty() || address.is_empty() {
        return Err(bad_request_code(
            "corporate_quotation_business_info_invalid",
            "상호·대표자명·주소를 모두 입력해 주세요.",
        ));
    }
    Ok(CompanyInput {
        company_name,
        business_number,
        representative_name,
        address,
        business_type: bounded_string(input.get("businessType"), 100),
        business_category: bounded_string(input.get("businessCategory"), 100),
    })
}

fn parse_items(input: &Map<String, Value>) -> Result<(Vec<QuotationItemRecord>, i64), ApiError> {
    let Some(raw) = input.get("items").and_then(Value::as_array) else {
        return Err(bad_request_code(
            "corporate_quotation_items_invalid",
            "견적 품목은 1개 이상 50개 이하로 입력해 주세요.",
        ));
    };
    if raw.is_empty() || raw.len() > MAX_ITEMS {
        return Err(bad_request_code(
            "corporate_quotation_items_invalid",
            "견적 품목은 1개 이상 50개 이하로 입력해 주세요.",
        ));
    }
    let mut items = Vec::with_capacity(raw.len());
    let mut total: i128 = 0;
    for (idx, entry) in raw.iter().enumerate() {
        let row = entry.as_object();
        let kind = row
            .and_then(|o| o.get("kind"))
            .and_then(Value::as_str)
            .unwrap_or("");
        if !matches!(
            kind,
            "team_subscription" | "studio_service" | "institution_license" | "other"
        ) {
            return Err(bad_request_code(
                "corporate_quotation_item_kind_invalid",
                &format!("{}번째 품목 종류를 확인해 주세요.", idx + 1),
            ));
        }
        let description = bounded_string(row.and_then(|o| o.get("description")), 200);
        if description.is_empty() {
            return Err(bad_request_code(
                "corporate_quotation_item_description_invalid",
                &format!("{}번째 품목 설명을 입력해 주세요.", idx + 1),
            ));
        }
        let quantity = parse_safe_int(row.and_then(|o| o.get("quantity"))).unwrap_or(0);
        if !(1..=MAX_QUANTITY).contains(&quantity) {
            return Err(bad_request_code(
                "corporate_quotation_item_quantity_invalid",
                &format!(
                    "{}번째 품목 수량을 확인해 주세요. 1개 이상 10,000개 이하로 입력해 주세요.",
                    idx + 1
                ),
            ));
        }
        let unit_price = parse_safe_int(row.and_then(|o| o.get("unitPriceKrw"))).unwrap_or(0);
        if !(1..=MAX_AMOUNT_KRW).contains(&unit_price) {
            return Err(bad_request_code(
                "corporate_quotation_item_price_invalid",
                &format!(
                    "{}번째 품목 단가를 확인해 주세요. 1원 이상 10억 원 이하로 입력해 주세요.",
                    idx + 1
                ),
            ));
        }
        let amount_i128 = i128::from(quantity) * i128::from(unit_price);
        total += amount_i128;
        let amount_krw = i64::try_from(amount_i128).unwrap_or(i64::MAX);
        items.push(QuotationItemRecord {
            id: random_uuid_v4(),
            kind: kind.to_string(),
            description,
            quantity,
            unit_price_krw: unit_price,
            amount_krw,
            sort_order: idx,
        });
    }
    if total <= 0 || total > i128::from(MAX_AMOUNT_KRW) {
        return Err(bad_request_code(
            "corporate_quotation_total_invalid",
            "견적 총액을 확인해 주세요. 1원 이상 10억 원 이하로 입력해 주세요.",
        ));
    }
    Ok((items, total as i64))
}

fn parse_valid_until(input: &Map<String, Value>, now_ms: u64) -> Result<i64, ApiError> {
    let Some(ms) = parse_date_ms(input.get("validUntil")) else {
        return Err(bad_request_code(
            "corporate_quotation_valid_until_invalid",
            "견적 유효기간을 확인해 주세요. 지금보다 뒤이고 365일 이내여야 해요.",
        ));
    };
    let max_ms = (now_ms + MAX_VALID_DAYS * DAY_MS) as i64;
    if ms <= now_ms as i64 || ms > max_ms {
        return Err(bad_request_code(
            "corporate_quotation_valid_until_invalid",
            "견적 유효기간을 확인해 주세요. 지금보다 뒤이고 365일 이내여야 해요.",
        ));
    }
    Ok(ms)
}

fn parse_cancel_reason(input: &Map<String, Value>) -> Result<String, ApiError> {
    let reason = bounded_string(input.get("reason"), 500);
    if reason.is_empty() {
        return Err(bad_request_code(
            "corporate_quotation_cancel_reason_required",
            "견적서 취소 사유를 입력해 주세요.",
        ));
    }
    Ok(reason)
}

fn project_quotation(record: &QuotationRecord, now_ms: u64) -> Value {
    let eff = effective_status(&record.status, record.valid_until_ms, now_ms);
    let mut items = record.items.clone();
    items.sort_by_key(|item| item.sort_order);
    let projected_items: Vec<Value> = items
        .iter()
        .map(|item| {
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
        })
        .collect();
    json!({
        "id": record.id,
        "organizationId": record.organization_id,
        "documentNumber": record.document_number,
        "status": record.status,
        "effectiveStatus": eff,
        "statusLabel": status_label(eff),
        "isExpired": eff == "expired",
        "totalAmountKrw": record.total_amount_krw,
        "supplyAmountKrw": record.supply_amount_krw,
        "vatAmountKrw": record.vat_amount_krw,
        "currency": record.currency,
        "companyName": record.company_name,
        "businessNumberMasked": mask_business_number(&record.business_number),
        "representativeName": record.representative_name,
        "address": record.address,
        "businessType": record.business_type,
        "businessCategory": record.business_category,
        "memo": record.memo,
        "validUntil": format_signed_iso(record.valid_until_ms),
        "issuedBy": record.issued_by,
        "issuedAt": record.issued_at_ms.map(format_iso8601_utc),
        "acceptedBy": record.accepted_by,
        "acceptedAt": record.accepted_at_ms.map(format_iso8601_utc),
        "convertedToType": record.converted_to_type,
        "convertedToTypeLabel": record.converted_to_type.as_deref().map(conversion_target_label),
        "convertedToId": record.converted_to_id,
        "convertedBy": record.converted_by,
        "convertedAt": record.converted_at_ms.map(format_iso8601_utc),
        "cancelledAt": record.cancelled_at_ms.map(format_iso8601_utc),
        "cancelReason": record.cancel_reason,
        "reviewedBy": record.reviewed_by,
        "items": projected_items,
        "createdAt": format_iso8601_utc(record.created_at_ms),
        "updatedAt": format_iso8601_utc(record.updated_at_ms),
    })
}

pub(super) fn list_filtered(
    ledger: &CorporateB2bLedger,
    org_filter: Option<&str>,
    status_raw: Option<&str>,
    limit: usize,
    now_ms: u64,
) -> Value {
    let eff_filter = status_raw.filter(|s| is_effective_status(s));
    let mut rows: Vec<&QuotationRecord> = ledger
        .quotations
        .values()
        .filter(|r| org_filter.is_none_or(|o| r.organization_id == o))
        .filter(|r| {
            eff_filter.is_none_or(|target| {
                effective_status(&r.status, r.valid_until_ms, now_ms) == target
            })
        })
        .collect();
    rows.sort_by(|a, b| {
        b.created_at_ms
            .cmp(&a.created_at_ms)
            .then_with(|| a.id.cmp(&b.id))
    });
    rows.truncate(limit);
    let items: Vec<Value> = rows
        .into_iter()
        .map(|r| project_quotation(r, now_ms))
        .collect();
    json!({ "items": items })
}

fn require_owned_mut<'a>(
    ledger: &'a mut CorporateB2bLedger,
    org_id: &str,
    id: &str,
) -> Result<&'a mut QuotationRecord, ApiError> {
    let rec = ledger
        .quotations
        .get_mut(id)
        .filter(|r| r.organization_id == org_id)
        .ok_or_else(|| ApiError::not_found("견적서를 찾을 수 없어요."))?;
    Ok(rec)
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<CorporateB2bLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    use HttpMethod::{Get, Head, Post};
    let (lower, orig) = route_segments(req);

    if let Some(res) = super::pg17::try_handle_quotations(state, req, ctx, &lower, &orig)? {
        return Ok(Some(res));
    }
    if let Some(res) = handle_admin(state, ledger, req, ctx, &lower, &orig)? {
        return Ok(Some(res));
    }

    let ["api", "organizations", _, "quotations", rest @ ..] = lower.as_slice() else {
        return Ok(None);
    };
    let raw_org = orig.get(2).copied().unwrap_or(lower[2]);
    let orig_id = || orig.get(4).copied().unwrap_or_else(|| lower[4]);
    match (&req.method, rest) {
        (Get | Head, []) => {
            let (_, org_id) = require_org_access(state, ctx, raw_org, false, WRITE_DENIED_MSG)?;
            let limit = parse_limit(req.query_first("limit"));
            let status = req.query_first("status");
            let body = run_ledger(state, ledger, true, |data| {
                Ok(list_filtered(data, Some(&org_id), status, limit, unix_timestamp_ms()))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, []) => {
            let (actor_id, org_id) = require_org_access(state, ctx, raw_org, true, WRITE_DENIED_MSG)?;
            let input = parse_body_object(req)?;
            let company = parse_company(&input)?;
            let (items, total) = parse_items(&input)?;
            let now_ms = unix_timestamp_ms();
            let valid_until_ms = parse_valid_until(&input, now_ms)?;
            let (supply, vat, total_amount) = split_inclusive_amount(total);
            let doc_suffix = &random_uuid_v4().replace('-', "")[..8];
            let document_number = format!("{DOC_PREFIX}-{}-{doc_suffix}", kst_doc_period_for_ms(now_ms));
            let record = QuotationRecord {
                id: random_uuid_v4(),
                organization_id: org_id,
                document_number,
                status: "draft".to_string(),
                total_amount_krw: total_amount,
                supply_amount_krw: supply,
                vat_amount_krw: vat,
                currency: CURRENCY.to_string(),
                company_name: company.company_name,
                business_number: company.business_number,
                representative_name: company.representative_name,
                address: company.address,
                business_type: company.business_type,
                business_category: company.business_category,
                memo: bounded_string(input.get("memo"), 500),
                valid_until_ms,
                issued_by: None,
                issued_at_ms: None,
                accepted_by: None,
                accepted_at_ms: None,
                converted_to_type: None,
                converted_to_id: None,
                converted_by: None,
                converted_at_ms: None,
                cancelled_at_ms: None,
                cancel_reason: String::new(),
                reviewed_by: None,
                items,
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
            };
            let _ = actor_id;
            let body = run_ledger(state, ledger, false, |data| {
                let view = project_quotation(&record, now_ms);
                data.quotations.insert(record.id.clone(), record);
                Ok(json!({ "quotation": view }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Get | Head, [_]) => {
            let id = orig_id();
            let (_, org_id) = require_org_access(state, ctx, raw_org, false, WRITE_DENIED_MSG)?;
            let body = run_ledger(state, ledger, true, |data| {
                let rec = data
                    .quotations
                    .get(id)
                    .filter(|r| r.organization_id == org_id)
                    .ok_or_else(|| ApiError::not_found("견적서를 찾을 수 없어요."))?;
                Ok(json!({ "quotation": project_quotation(rec, unix_timestamp_ms()) }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, [_, "update"]) => {
            let id = orig_id();
            let (_, org_id) = require_org_access(state, ctx, raw_org, true, WRITE_DENIED_MSG)?;
            let input = parse_body_object(req)?;
            let body = run_ledger(state, ledger, false, |data| {
                let rec = require_owned_mut(data, &org_id, id)?;
                if rec.status != "draft" {
                    return Err(bad_request_code(
                        "corporate_quotation_not_editable",
                        &format!(
                            "{} 상태는 수정할 수 없어요. 초안만 수정할 수 있어요.",
                            status_label(&rec.status)
                        ),
                    ));
                }
                let company = parse_company(&input)?;
                let (items, total) = parse_items(&input)?;
                let now_ms = unix_timestamp_ms();
                let valid_until_ms = parse_valid_until(&input, now_ms)?;
                let (supply, vat, total_amount) = split_inclusive_amount(total);
                rec.total_amount_krw = total_amount;
                rec.supply_amount_krw = supply;
                rec.vat_amount_krw = vat;
                rec.company_name = company.company_name;
                rec.business_number = company.business_number;
                rec.representative_name = company.representative_name;
                rec.address = company.address;
                rec.business_type = company.business_type;
                rec.business_category = company.business_category;
                rec.memo = bounded_string(input.get("memo"), 500);
                rec.valid_until_ms = valid_until_ms;
                rec.items = items;
                rec.updated_at_ms = now_ms;
                Ok(json!({ "quotation": project_quotation(rec, now_ms) }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, [_, "issue"]) => {
            let id = orig_id();
            let (actor_id, org_id) = require_org_access(state, ctx, raw_org, true, WRITE_DENIED_MSG)?;
            let body = run_ledger(state, ledger, false, |data| {
                let rec = require_owned_mut(data, &org_id, id)?;
                assert_transition(rec, "issued")?;
                let now_ms = unix_timestamp_ms();
                if rec.valid_until_ms <= now_ms as i64 {
                    return Err(bad_request_code(
                        "corporate_quotation_valid_until_invalid",
                        "유효기간이 지난 견적서는 발행할 수 없어요. 유효기간을 바꾸고 다시 발행해 주세요.",
                    ));
                }
                rec.status = "issued".to_string();
                rec.issued_by = Some(actor_id);
                rec.issued_at_ms = Some(now_ms);
                rec.updated_at_ms = now_ms;
                Ok(json!({ "quotation": project_quotation(rec, now_ms) }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, [_, "accept"]) => {
            let id = orig_id();
            let (actor_id, org_id) = require_org_access(state, ctx, raw_org, true, WRITE_DENIED_MSG)?;
            let body = run_ledger(state, ledger, false, |data| {
                let rec = require_owned_mut(data, &org_id, id)?;
                assert_transition(rec, "accepted")?;
                let now_ms = unix_timestamp_ms();
                if effective_status(&rec.status, rec.valid_until_ms, now_ms) == "expired" {
                    return Err(bad_request_code(
                        "corporate_quotation_expired",
                        "유효기간이 지난 견적서는 수락할 수 없어요. 새로 견적을 받아 주세요.",
                    ));
                }
                rec.status = "accepted".to_string();
                rec.accepted_by = Some(actor_id);
                rec.accepted_at_ms = Some(now_ms);
                rec.updated_at_ms = now_ms;
                Ok(json!({ "quotation": project_quotation(rec, now_ms) }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, [_, "cancel"]) => {
            let id = orig_id();
            let (actor_id, org_id) = require_org_access(state, ctx, raw_org, true, WRITE_DENIED_MSG)?;
            let input = parse_body_object(req)?;
            let body = run_ledger(state, ledger, false, |data| {
                let rec = require_owned_mut(data, &org_id, id)?;
                let reason = parse_cancel_reason(&input)?;
                assert_transition(rec, "cancelled")?;
                let now_ms = unix_timestamp_ms();
                rec.status = "cancelled".to_string();
                rec.cancelled_at_ms = Some(now_ms);
                rec.cancel_reason = reason;
                rec.reviewed_by = Some(actor_id);
                rec.updated_at_ms = now_ms;
                Ok(json!({ "quotation": project_quotation(rec, now_ms) }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, [_, "convert"]) => {
            let id = orig_id();
            let (actor_id, org_id) = require_org_access(state, ctx, raw_org, true, WRITE_DENIED_MSG)?;
            let input = parse_body_object(req)?;
            let target_type = input.get("targetType").and_then(Value::as_str).unwrap_or("");
            if !matches!(target_type, "team_subscription_charge" | "corporate_payment") {
                return Err(bad_request_code(
                    "corporate_quotation_conversion_target_invalid",
                    "전환 대상 종류를 확인해 주세요.",
                ));
            }
            let target_id = bounded_string(input.get("targetId"), 200);
            if target_id.is_empty() {
                return Err(bad_request_code(
                    "corporate_quotation_conversion_target_invalid",
                    "전환 대상을 확인해 주세요.",
                ));
            }
            let preloaded_charge = if target_type == "team_subscription_charge" {
                Some(team_billing::find_done_charge_by_order_id(state, &target_id)?)
            } else {
                None
            };
            let body = run_ledger(state, ledger, false, |data| {
                let (status, already_converted) = {
                    let rec = data
                        .quotations
                        .get(id)
                        .filter(|r| r.organization_id == org_id)
                        .ok_or_else(|| ApiError::not_found("견적서를 찾을 수 없어요."))?;
                    (rec.status.clone(), rec.converted_to_id.is_some())
                };
                if status != "accepted" {
                    return Err(bad_request_code(
                        "corporate_quotation_not_convertible",
                        &format!(
                            "{} 상태는 전환할 수 없어요. 수락된 견적서만 전환할 수 있어요.",
                            status_label(&status)
                        ),
                    ));
                }
                if already_converted {
                    return Err(bad_request_code(
                        "corporate_quotation_already_converted",
                        "이 견적서는 이미 전환했어요.",
                    ));
                }
                if target_type == "team_subscription_charge" {
                    if !preloaded_charge
                        .flatten()
                        .is_some_and(|c| c.organization_id == org_id)
                    {
                        return Err(ApiError::not_found(
                            "전환 대상이 되는 팀 요금제 청구를 찾을 수 없어요.",
                        ));
                    }
                } else {
                    let payment = data
                        .payments
                        .get(&target_id)
                        .filter(|p| p.organization_id == org_id)
                        .ok_or_else(|| {
                            ApiError::not_found("전환 대상이 되는 법인 결제를 찾을 수 없어요.")
                        })?;
                    if payment.status != "confirmed" {
                        return Err(ApiError::conflict(
                            "corporate_quotation_conversion_target_not_confirmed",
                            "확인된 법인 결제만 전환할 수 있어요.",
                            None,
                        ));
                    }
                }
                let now_ms = unix_timestamp_ms();
                let rec = require_owned_mut(data, &org_id, id)?;
                rec.converted_to_type = Some(target_type.to_string());
                rec.converted_to_id = Some(target_id);
                rec.converted_by = Some(actor_id);
                rec.converted_at_ms = Some(now_ms);
                rec.updated_at_ms = now_ms;
                Ok(json!({ "quotation": project_quotation(rec, now_ms) }))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        _ => Ok(None),
    }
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
    match (&req.method, lower) {
        (Get | Head, ["api", "admin", "corporate-quotations"]) => {
            require_admin_read(state, ctx)?;
            let org_filter = parse_optional_query_org_id(req)?;
            let status = req.query_first("status");
            let limit = parse_limit(req.query_first("limit"));
            let body = run_ledger(state, ledger, true, |data| {
                Ok(list_filtered(
                    data,
                    org_filter.as_deref(),
                    status,
                    limit,
                    unix_timestamp_ms(),
                ))
            })?;
            Ok(Some(private_no_store_json(200, &body)))
        }
        (Post, ["api", "admin", "corporate-quotations", _, "cancel"]) => {
            let id = orig.get(3).copied().unwrap_or(lower[3]);
            let admin_id = require_admin_mutation(state, ctx)?;
            let input = parse_body_object(req)?;
            let body = run_ledger(state, ledger, false, |data| {
                let rec = data
                    .quotations
                    .get_mut(id)
                    .ok_or_else(|| ApiError::not_found("견적서를 찾을 수 없어요."))?;
                let reason = parse_cancel_reason(&input)?;
                assert_transition(rec, "cancelled")?;
                let now_ms = unix_timestamp_ms();
                rec.status = "cancelled".to_string();
                rec.cancelled_at_ms = Some(now_ms);
                rec.cancel_reason = reason;
                rec.reviewed_by = Some(admin_id);
                rec.updated_at_ms = now_ms;
                Ok(json!({ "quotation": project_quotation(rec, now_ms) }))
            })?;
            Ok(Some(private_no_store_json(201, &body)))
        }
        _ => Ok(None),
    }
}
