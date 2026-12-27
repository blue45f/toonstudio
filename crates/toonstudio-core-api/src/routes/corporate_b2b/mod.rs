#![forbid(unsafe_code)]
//! 법인 견적서(10개) 및 법인 결제·세금계산서 장부(13개) 통합 도메인 모듈.

mod billing;
mod pg17;
mod quotations;

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::domain_store::Ledger;
use super::CoreState;
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

pub(super) const CURRENCY: &str = "KRW";
pub(super) const MAX_AMOUNT_KRW: i64 = 1_000_000_000;
pub(super) const KST_OFFSET_MS: u64 = 9 * 60 * 60 * 1_000;
pub(super) const DAY_MS: u64 = 24 * 60 * 60 * 1_000;
const BUSINESS_NUMBER_WEIGHTS: [u32; 9] = [1, 3, 7, 1, 3, 7, 1, 3, 5];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct QuotationItemRecord {
    pub id: String,
    pub kind: String,
    pub description: String,
    pub quantity: i64,
    pub unit_price_krw: i64,
    pub amount_krw: i64,
    pub sort_order: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct QuotationRecord {
    pub id: String,
    pub organization_id: String,
    pub document_number: String,
    pub status: String,
    pub total_amount_krw: i64,
    pub supply_amount_krw: i64,
    pub vat_amount_krw: i64,
    pub currency: String,
    pub company_name: String,
    pub business_number: String,
    pub representative_name: String,
    pub address: String,
    pub business_type: String,
    pub business_category: String,
    pub memo: String,
    pub valid_until_ms: i64,
    pub issued_by: Option<String>,
    pub issued_at_ms: Option<u64>,
    pub accepted_by: Option<String>,
    pub accepted_at_ms: Option<u64>,
    pub converted_to_type: Option<String>,
    pub converted_to_id: Option<String>,
    pub converted_by: Option<String>,
    pub converted_at_ms: Option<u64>,
    pub cancelled_at_ms: Option<u64>,
    pub cancel_reason: String,
    pub reviewed_by: Option<String>,
    pub items: Vec<QuotationItemRecord>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct TaxInvoiceRecord {
    pub id: String,
    pub organization_id: String,
    pub document_number: String,
    pub status: String,
    pub source_type: String,
    pub source_id: String,
    pub period: String,
    pub supply_amount_krw: i64,
    pub vat_amount_krw: i64,
    pub total_amount_krw: i64,
    pub currency: String,
    pub company_name: String,
    pub business_number: String,
    pub representative_name: String,
    pub address: String,
    pub business_type: String,
    pub business_category: String,
    pub memo: String,
    pub issued_by: Option<String>,
    pub issued_at_ms: Option<u64>,
    pub cancelled_at_ms: Option<u64>,
    pub cancel_reason: String,
    pub reviewed_by: Option<String>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct PaymentRecord {
    pub id: String,
    pub organization_id: String,
    pub method: String,
    pub status: String,
    pub amount_krw: i64,
    pub currency: String,
    pub period: String,
    pub due_at_ms: Option<i64>,
    pub reference: String,
    pub bank_name: String,
    pub account_holder: String,
    pub account_last4: String,
    pub admin_note: String,
    pub created_by: Option<String>,
    pub reviewed_by: Option<String>,
    pub confirmed_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct CorporateB2bLedger {
    pub(super) quotations: BTreeMap<String, QuotationRecord>,
    pub(super) tax_invoices: BTreeMap<String, TaxInvoiceRecord>,
    pub(super) payments: BTreeMap<String, PaymentRecord>,
}

impl Ledger for CorporateB2bLedger {
    const NAME: &'static str = "corporate_b2b";

    fn valid(&self) -> bool {
        let mut quo_docs = HashSet::new();
        let quotations_ok = self.quotations.iter().all(|(id, q)| {
            q.id == *id
                && is_valid_org_id(&q.organization_id)
                && !q.document_number.is_empty()
                && quo_docs.insert(&q.document_number)
                && matches!(q.status.as_str(), "draft" | "issued" | "accepted" | "cancelled")
                && q.currency == CURRENCY
                && q.total_amount_krw > 0
                && q.total_amount_krw <= MAX_AMOUNT_KRW
                && q.supply_amount_krw + q.vat_amount_krw == q.total_amount_krw
                && is_valid_business_number(&q.business_number)
                && !q.items.is_empty()
                && q.items.iter().all(|item| {
                    item.quantity >= 1
                        && item.unit_price_krw > 0
                        && i128::from(item.quantity) * i128::from(item.unit_price_krw)
                            == i128::from(item.amount_krw)
                })
        });
        let mut inv_docs = HashSet::new();
        let mut inv_sources = HashSet::new();
        let invoices_ok = self.tax_invoices.iter().all(|(id, inv)| {
            inv.id == *id
                && is_valid_org_id(&inv.organization_id)
                && !inv.document_number.is_empty()
                && inv_docs.insert(&inv.document_number)
                && inv_sources.insert((&inv.source_type, &inv.source_id))
                && matches!(inv.status.as_str(), "issued" | "cancelled")
                && matches!(
                    inv.source_type.as_str(),
                    "team_subscription_charge" | "corporate_payment"
                )
                && is_valid_period(&inv.period)
                && inv.currency == CURRENCY
                && inv.total_amount_krw > 0
                && inv.supply_amount_krw + inv.vat_amount_krw == inv.total_amount_krw
                && is_valid_business_number(&inv.business_number)
        });
        let payments_ok = self.payments.iter().all(|(id, p)| {
            p.id == *id
                && is_valid_org_id(&p.organization_id)
                && matches!(p.method.as_str(), "card" | "bank_transfer" | "postpaid")
                && matches!(
                    p.status.as_str(),
                    "pending" | "confirmed" | "failed" | "cancelled"
                )
                && p.currency == CURRENCY
                && p.amount_krw > 0
                && p.amount_krw <= MAX_AMOUNT_KRW
                && is_valid_period(&p.period)
        });
        quotations_ok && invoices_ok && payments_ok
    }
}

pub(super) fn matches_path(path: &str) -> bool {
    let mut segs = path.split('/').filter(|s| !s.is_empty());
    matches!(
        (segs.next(), segs.next(), segs.next(), segs.next()),
        (
            Some("api"),
            Some("admin"),
            Some("corporate-quotations" | "corporate-billing"),
            _,
        ) | (
            Some("api"),
            Some("organizations"),
            Some(_),
            Some("quotations" | "corporate-billing" | "tax-invoices" | "corporate-payments"),
        )
    )
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<CorporateB2bLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    if let Some(res) = quotations::handle(state, ledger, req, ctx)? {
        return Ok(Some(res));
    }
    billing::handle(state, ledger, req, ctx)
}

pub(super) fn unavailable() -> ApiError {
    database_unavailable_503(CorporateB2bLedger::NAME)
}

pub(super) fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

pub(super) fn bad_request_code(code: &str, message: &str) -> ApiError {
    ApiError::new(
        400,
        json!({
            "statusCode": 400,
            "error": "Bad Request",
            "code": code,
            "message": message,
        }),
    )
}

pub(super) fn parse_body_object(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    if req.body.is_empty() {
        return Ok(Map::new());
    }
    let val: Value = serde_json::from_slice(&req.body).map_err(|_| {
        bad_request_code(
            "corporate_b2b_invalid_json",
            "요청 본문 JSON 형식이 올바르지 않아요.",
        )
    })?;
    match val {
        Value::Object(map) => Ok(map),
        _ => Err(bad_request_code(
            "corporate_b2b_invalid_json",
            "요청 본문 JSON 형식이 올바르지 않아요.",
        )),
    }
}

pub(super) fn bounded_string(val: Option<&Value>, max_chars: usize) -> String {
    match val.and_then(Value::as_str) {
        Some(raw) => raw.trim().chars().take(max_chars).collect(),
        None => String::new(),
    }
}

pub(super) fn parse_safe_int(val: Option<&Value>) -> Option<i64> {
    match val? {
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                return Some(i);
            }
            let f = n.as_f64()?;
            if f.is_finite() && f.fract() == 0.0 && (-9_007_199_254_740_991.0..=9_007_199_254_740_991.0).contains(&f) {
                Some(f as i64)
            } else {
                None
            }
        }
        Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                return None;
            }
            trimmed.parse::<i64>().ok()
        }
        _ => None,
    }
}

pub(super) fn parse_limit(raw: Option<&str>) -> usize {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|&n| n >= 1)
        .map_or(100, |n| (n as usize).min(200))
}

pub(super) fn is_valid_org_id(raw: &str) -> bool {
    (1..=100).contains(&raw.len())
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub(super) fn require_org_id(raw: &str) -> Result<String, ApiError> {
    let trimmed = raw.trim();
    if !is_valid_org_id(trimmed) {
        return Err(ApiError::bad_request("조직 ID를 확인해 주세요."));
    }
    Ok(trimmed.to_string())
}

pub(super) fn parse_optional_query_org_id(req: &HttpRequest) -> Result<Option<String>, ApiError> {
    match req.query.get("organizationId") {
        Some(vals) => require_org_id(vals.first().map(String::as_str).unwrap_or("")).map(Some),
        None => Ok(None),
    }
}

pub(super) fn route_segments(req: &HttpRequest) -> (Vec<&str>, Vec<&str>) {
    let lower: Vec<&str> = req
        .normalized_lower_path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let orig: Vec<&str> = req
        .path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    (lower, orig)
}

pub(super) fn normalize_business_number(val: Option<&Value>) -> String {
    match val.and_then(Value::as_str) {
        Some(raw) => raw
            .chars()
            .filter(|&c| c != '-' && !c.is_whitespace())
            .collect(),
        None => String::new(),
    }
}

pub(super) fn is_valid_business_number(digits: &str) -> bool {
    let bytes = digits.as_bytes();
    if bytes.len() != 10 || !bytes.iter().all(u8::is_ascii_digit) {
        return false;
    }
    let mut sum: u32 = 0;
    for i in 0..9 {
        sum += u32::from(bytes[i] - b'0') * BUSINESS_NUMBER_WEIGHTS[i];
    }
    sum += (u32::from(bytes[8] - b'0') * 5) / 10;
    let check_digit = (10 - (sum % 10)) % 10;
    check_digit == u32::from(bytes[9] - b'0')
}

pub(super) fn mask_business_number(digits: &str) -> String {
    let normalized: String = digits
        .chars()
        .filter(|&c| c != '-' && !c.is_whitespace())
        .collect();
    if normalized.len() != 10 || !normalized.bytes().all(|b| b.is_ascii_digit()) {
        return String::new();
    }
    format!("{}-{}-*****", &normalized[0..3], &normalized[3..5])
}

pub(super) fn is_valid_account_last4(value: &str) -> bool {
    value.len() == 4 && value.bytes().all(|b| b.is_ascii_digit())
}

pub(super) fn split_inclusive_amount(total: i64) -> (i64, i64, i64) {
    if total <= 0 {
        return (0, 0, 0);
    }
    let supply = (total * 10) / 11;
    (supply, total - supply, total)
}

pub(super) fn tax_from_supply_amount(supply: i64) -> (i64, i64, i64) {
    if supply <= 0 {
        return (0, 0, 0);
    }
    let vat = (supply + 5) / 10;
    (supply, vat, supply + vat)
}

pub(super) fn is_valid_period(period: &str) -> bool {
    let b = period.as_bytes();
    if b.len() != 7 || b[4] != b'-' {
        return false;
    }
    b[0..4].iter().all(u8::is_ascii_digit)
        && matches!(
            &period[5..7],
            "01" | "02" | "03" | "04" | "05" | "06" | "07" | "08" | "09" | "10" | "11" | "12"
        )
}

pub(super) fn kst_period_for_ms(ms: u64) -> String {
    format_iso8601_utc(ms.saturating_add(KST_OFFSET_MS))[..7].to_string()
}

pub(super) fn kst_doc_period_for_ms(ms: u64) -> String {
    let iso = format_iso8601_utc(ms.saturating_add(KST_OFFSET_MS));
    format!("{}{}", &iso[0..4], &iso[5..7])
}

pub(super) fn kst_period_range_ms(period: &str) -> Option<(u64, u64)> {
    if !is_valid_period(period) {
        return None;
    }
    let year: i64 = period[0..4].parse().ok()?;
    let month: u32 = period[5..7].parse().ok()?;
    let (next_year, next_month) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let from = parse_iso8601_ms(&format!("{year:04}-{month:02}-01T00:00:00.000+09:00"))?;
    let to = parse_iso8601_ms(&format!(
        "{next_year:04}-{next_month:02}-01T00:00:00.000+09:00"
    ))?;
    Some((u64::try_from(from).ok()?, u64::try_from(to).ok()?))
}

pub(super) fn parse_date_ms(val: Option<&Value>) -> Option<i64> {
    let raw = match val? {
        Value::String(s) => s.trim(),
        _ => return None,
    };
    if raw.is_empty() {
        return None;
    }
    if raw.len() == 10 && raw.as_bytes()[4] == b'-' && raw.as_bytes()[7] == b'-' {
        let expanded = format!("{raw}T00:00:00.000Z");
        let ms = parse_iso8601_ms(&expanded)?;
        if ms >= 0 && format_iso8601_utc(ms as u64).starts_with(raw) {
            return Some(ms);
        }
        return None;
    }
    parse_iso8601_ms(raw)
}

pub(super) fn format_signed_iso(ms: i64) -> String {
    format_iso8601_utc(ms.max(0) as u64)
}

pub(super) fn require_org_access(
    state: &CoreState,
    ctx: &RequestContext,
    raw_org_id: &str,
    writing: bool,
    write_denied_message: &str,
) -> Result<(String, String), ApiError> {
    if ctx.auth_user.is_none() {
        return Err(ApiError::forbidden("로그인이 필요합니다."));
    }
    let org_id = require_org_id(raw_org_id)?;
    if !state.storage.is_ready() {
        return Err(unavailable());
    }
    let actor = state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요합니다."))?;
    let role: Option<String> = if let Some(pg) = &state.pg_read {
        pg.query_opt(
            "SELECT role::text FROM production_organization_member WHERE organization_id::text=$1 AND user_id::text=$2 LIMIT 1",
            &[&org_id, &actor.id],
        )
        .map_err(|_| unavailable())?
        .map(|row| row.try_get(0).map_err(|_| unavailable()))
        .transpose()?
    } else {
        let members: BTreeMap<String, BTreeMap<String, String>> = state
            .journal
            .projection(state, "production_organization_member")?;
        members.get(&org_id).and_then(|m| m.get(&actor.id)).cloned()
    };
    match role.as_deref() {
        Some("owner" | "admin") => Ok((actor.id, org_id)),
        Some("manager" | "member" | "guest") if !writing => Ok((actor.id, org_id)),
        Some("manager" | "member" | "guest") => Err(ApiError::forbidden(write_denied_message)),
        _ => Err(ApiError::not_found("접근 가능한 조직이 없습니다.")),
    }
}

pub(super) fn require_admin_read(
    state: &CoreState,
    ctx: &RequestContext,
) -> Result<String, ApiError> {
    if ctx.auth_user.is_none() {
        return Err(ApiError::forbidden("로그인이 필요합니다."));
    }
    if !state.storage.is_ready() {
        return Err(unavailable());
    }
    let actor = state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요합니다."))?;
    if !actor.staff() {
        return Err(ApiError::forbidden("관리자 권한이 필요해요."));
    }
    Ok(actor.id)
}

pub(super) fn require_admin_mutation(
    state: &CoreState,
    ctx: &RequestContext,
) -> Result<String, ApiError> {
    if ctx.auth_user.is_none() {
        return Err(ApiError::forbidden("로그인이 필요해요."));
    }
    if !state.storage.is_ready() {
        return Err(unavailable());
    }
    let actor = state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))?;
    if !actor.staff() {
        return Err(ApiError::forbidden("관리자 전용 페이지예요."));
    }
    if actor.role != "admin" {
        return Err(ApiError::new(
            403,
            json!({ "error": "이 고위험 변경은 관리자만 실행할 수 있어요." }),
        ));
    }
    Ok(actor.id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nts_business_number_and_tax_and_kst_period_match_policy() {
        assert!(is_valid_business_number("1234567891"));
        assert!(!is_valid_business_number("1234567890"));
        assert!(!is_valid_business_number("1234567892"));
        assert_eq!(mask_business_number("123-45-67891"), "123-45-*****");

        assert_eq!(split_inclusive_amount(110_000), (100_000, 10_000, 110_000));
        assert_eq!(split_inclusive_amount(848_000), (770_909, 77_091, 848_000));
        assert_eq!(tax_from_supply_amount(11_000), (11_000, 1_100, 12_100));

        let (from, to) = kst_period_range_ms("2026-12").unwrap();
        assert_eq!(format_iso8601_utc(from), "2026-11-30T15:00:00.000Z");
        assert_eq!(format_iso8601_utc(to), "2026-12-31T15:00:00.000Z");
        assert_eq!(kst_period_for_ms(from), "2026-12");
        assert_eq!(kst_doc_period_for_ms(from), "202612");
        assert!(kst_period_range_ms("2026-13").is_none());
    }

    fn sample_quotation(id: &str, valid_until_ms: i64, created_at_ms: u64) -> QuotationRecord {
        QuotationRecord {
            id: id.into(),
            organization_id: "org-1".into(),
            document_number: format!("TS-QUO-202612-{id}"),
            status: "issued".into(),
            total_amount_krw: 11_000,
            supply_amount_krw: 10_000,
            vat_amount_krw: 1_000,
            currency: CURRENCY.into(),
            company_name: "테스트".into(),
            business_number: "1234567891".into(),
            representative_name: "홍길동".into(),
            address: "서울".into(),
            business_type: String::new(),
            business_category: String::new(),
            memo: String::new(),
            valid_until_ms,
            issued_by: Some("u1".into()),
            issued_at_ms: Some(created_at_ms),
            accepted_by: None,
            accepted_at_ms: None,
            converted_to_type: None,
            converted_to_id: None,
            converted_by: None,
            converted_at_ms: None,
            cancelled_at_ms: None,
            cancel_reason: String::new(),
            reviewed_by: None,
            items: vec![QuotationItemRecord {
                id: format!("item-{id}"),
                kind: "other".into(),
                description: "품목".into(),
                quantity: 1,
                unit_price_krw: 11_000,
                amount_krw: 11_000,
                sort_order: 0,
            }],
            created_at_ms,
            updated_at_ms: created_at_ms,
        }
    }

    #[test]
    fn quotation_list_filters_effective_status_before_truncation() {
        let mut ledger = CorporateB2bLedger::default();
        ledger
            .quotations
            .insert("q-expired".into(), sample_quotation("q-expired", 1_000, 100));
        for idx in 0..5_u64 {
            let id = format!("q-live-{idx}");
            ledger
                .quotations
                .insert(id.clone(), sample_quotation(&id, 10_000, 200 + idx));
        }
        let res = quotations::list_filtered(&ledger, Some("org-1"), Some("expired"), 2, 5_000);
        let items = res["items"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["id"], json!("q-expired"));
        assert_eq!(items[0]["effectiveStatus"], json!("expired"));
    }

    #[test]
    fn billing_report_aggregates_without_200_item_truncation() {
        let mut ledger = CorporateB2bLedger::default();
        let make_pay = |id: String, org: &str, method: &str, status: &str, period: &str, amount: i64, due: Option<i64>, created: u64| PaymentRecord {
            id,
            organization_id: org.into(),
            method: method.into(),
            status: status.into(),
            amount_krw: amount,
            currency: CURRENCY.into(),
            period: period.into(),
            due_at_ms: due,
            reference: String::new(),
            bank_name: String::new(),
            account_holder: String::new(),
            account_last4: String::new(),
            admin_note: String::new(),
            created_by: Some("u1".into()),
            reviewed_by: None,
            confirmed_at_ms: None,
            created_at_ms: created,
            updated_at_ms: created,
        };
        let make_inv = |id: String, org: &str, period: &str, created: u64| TaxInvoiceRecord {
            id: id.clone(),
            organization_id: org.into(),
            document_number: format!("TS-TAX-{id}"),
            status: "issued".into(),
            source_type: "corporate_payment".into(),
            source_id: format!("src-{id}"),
            period: period.into(),
            supply_amount_krw: 1_000,
            vat_amount_krw: 100,
            total_amount_krw: 1_100,
            currency: CURRENCY.into(),
            company_name: "테스트".into(),
            business_number: "1234567891".into(),
            representative_name: "홍길동".into(),
            address: "서울".into(),
            business_type: String::new(),
            business_category: String::new(),
            memo: String::new(),
            issued_by: Some("u1".into()),
            issued_at_ms: Some(created),
            cancelled_at_ms: None,
            cancel_reason: String::new(),
            reviewed_by: None,
            created_at_ms: created,
            updated_at_ms: created,
        };

        ledger.payments.insert(
            "p-old-postpaid".into(),
            make_pay("p-old-postpaid".into(), "org-1", "postpaid", "pending", "2026-11", 7_000, Some(1_000), 10),
        );
        for i in 0..205_u64 {
            let id = format!("p-cur-{i}");
            ledger.payments.insert(
                id.clone(),
                make_pay(id, "org-1", "card", "confirmed", "2026-12", 1_000, None, 1_000 + i),
            );
            let inv_id = format!("inv-cur-{i}");
            ledger.tax_invoices.insert(
                inv_id.clone(),
                make_inv(inv_id, "org-1", "2026-12", 1_000 + i),
            );
        }
        ledger.payments.insert(
            "p-cur-postpaid".into(),
            make_pay("p-cur-postpaid".into(), "org-1", "postpaid", "pending", "2026-12", 5_000, Some(10_000), 2_000),
        );
        for i in 0..10_u64 {
            let inv_id = format!("inv-next-{i}");
            ledger.tax_invoices.insert(
                inv_id.clone(),
                make_inv(inv_id, "org-1", "2027-01", 3_000 + i),
            );
        }
        ledger.payments.insert(
            "p-other".into(),
            make_pay("p-other".into(), "org-other", "card", "confirmed", "2026-12", 99_000, None, 4_000),
        );

        let report = billing::build_billing_report(&ledger, "org-1", "2026-12", &[], 5_000);
        assert_eq!(report["corporatePayments"]["count"], json!(206));
        assert_eq!(report["corporatePayments"]["confirmedAmountKrw"], json!(205_000));
        assert_eq!(report["corporatePayments"]["pendingAmountKrw"], json!(5_000));
        assert_eq!(report["taxInvoices"]["count"], json!(205));
        assert_eq!(report["taxInvoices"]["totalAmountKrw"], json!(225_500));
        assert_eq!(report["postpaidOutstanding"]["count"], json!(2));
        assert_eq!(report["postpaidOutstanding"]["amountKrw"], json!(12_000));
        assert_eq!(report["postpaidOutstanding"]["overdueAmountKrw"], json!(7_000));
    }

    #[test]
    fn matches_path_collapses_double_slashes_and_rejects_empty_org() {
        for p in [
            "/api//admin///corporate-quotations/",
            "/api/admin//corporate-billing//payments//p1//confirm",
            "/api//organizations//org-1//quotations",
            "/api/organizations/org-1//corporate-billing/report",
            "/api/organizations/org-1//tax-invoices/inv-1",
            "/api/organizations/org-1//corporate-payments",
        ] {
            assert!(matches_path(p), "expected match: {p}");
        }
        for p in [
            "/api/organizations//quotations",
            "/api/organizations//corporate-billing/report",
            "/api/admin/corporate-billing-extra",
            "/api/organizations/org-1/other",
        ] {
            assert!(!matches_path(p), "expected reject: {p}");
        }
    }

    #[test]
    fn parse_body_object_rejects_non_object_json_and_allows_empty() {
        let mk = |body: &'static [u8]| HttpRequest {
            method: crate::http_types::HttpMethod::Post,
            raw_target: String::new(),
            path: "/api/admin/corporate-billing/payments/p1/confirm".into(),
            normalized_lower_path: "/api/admin/corporate-billing/payments/p1/confirm".into(),
            raw_query: String::new(),
            query: std::collections::HashMap::new(),
            headers: Vec::new(),
            body: bytes::Bytes::from_static(body),
        };
        assert!(parse_body_object(&mk(b"")).unwrap().is_empty());
        assert_eq!(parse_body_object(&mk(br#"{"a":1}"#)).unwrap()["a"], json!(1));
        for raw in [b"[]".as_slice(), b"123", br#""x""#, b"null", b"true", b"   "] {
            let err = parse_body_object(&mk(raw)).unwrap_err();
            assert_eq!(err.status, 400);
            assert_eq!(err.body["code"], json!("corporate_b2b_invalid_json"));
        }
    }
}
