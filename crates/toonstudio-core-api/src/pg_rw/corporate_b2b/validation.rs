#![forbid(unsafe_code)]
//! `corporate_b2b` 입력 검증, 정수(`i64`/`i128`) 금액 계산, 사업자등록번호 체크섬,
//! KST 기간·달력 검증 및 NestJS 오류 코드 매핑 유틸리티.

use serde_json::Value;

use super::{
    AMOUNT_INVALID_MSG, BUSINESS_INFO_INVALID_MSG, BUSINESS_NUMBER_INVALID_MSG,
    FUTURE_PERIOD_MSG, INVALID_INPUT_MSG, INVOICE_ALREADY_ISSUED_MSG,
    INVOICE_CANCEL_REASON_REQUIRED_MSG, INVOICE_CHARGE_NOT_PAID_MSG,
    INVOICE_PAYMENT_NOT_CONFIRMED_MSG, INVOICE_SOURCE_ID_INVALID_MSG,
    INVOICE_SOURCE_TYPE_INVALID_MSG, KST_OFFSET_MS, ORG_ID_INVALID_MSG,
    PAYMENT_ACCOUNT_LAST4_INVALID_MSG, PAYMENT_BANK_INFO_INVALID_MSG, PAYMENT_DUE_INVALID_MSG,
    PAYMENT_FAIL_REASON_REQUIRED_MSG, PAYMENT_METHOD_INVALID_MSG, PERIOD_INVALID_MSG,
    QUO_ACCEPT_EXPIRED_MSG, QUO_ALREADY_CONVERTED_MSG, QUO_CANCEL_REASON_REQUIRED_MSG,
    QUO_CONV_TARGET_ID_INVALID_MSG, QUO_CONV_TARGET_TYPE_INVALID_MSG, QUO_ISSUE_EXPIRED_MSG,
    QUO_ITEMS_INVALID_MSG, QUO_TOTAL_INVALID_MSG, QUO_VALID_UNTIL_INVALID_MSG,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4};
use crate::pg_rw::PgRwError;

const BUSINESS_NUMBER_WEIGHTS: [u32; 9] = [1, 3, 7, 1, 3, 7, 1, 3, 5];

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CompanyInput {
    pub company_name: String,
    pub business_number: String,
    pub representative_name: String,
    pub address: String,
    pub business_type: String,
    pub business_category: String,
}

/// NestJS `corporate-billing` 오류 코드 매핑 (`PgRwError::BadRequest` 원문은 순수 한글 유지).
pub fn billing_bad_request_code(message: &str) -> Option<&'static str> {
    match message {
        PERIOD_INVALID_MSG | FUTURE_PERIOD_MSG => Some("corporate_billing_period_invalid"),
        AMOUNT_INVALID_MSG => Some("corporate_billing_amount_invalid"),
        INVOICE_SOURCE_TYPE_INVALID_MSG | INVOICE_SOURCE_ID_INVALID_MSG => {
            Some("corporate_billing_invoice_source_invalid")
        }
        BUSINESS_NUMBER_INVALID_MSG => Some("corporate_billing_business_number_invalid"),
        BUSINESS_INFO_INVALID_MSG => Some("corporate_billing_invoice_business_info_invalid"),
        INVOICE_CHARGE_NOT_PAID_MSG | INVOICE_PAYMENT_NOT_CONFIRMED_MSG => {
            Some("corporate_billing_invoice_source_not_paid")
        }
        INVOICE_ALREADY_ISSUED_MSG => Some("corporate_billing_invoice_already_issued"),
        INVOICE_CANCEL_REASON_REQUIRED_MSG => {
            Some("corporate_billing_invoice_cancel_reason_required")
        }
        PAYMENT_METHOD_INVALID_MSG => Some("corporate_billing_payment_method_invalid"),
        PAYMENT_BANK_INFO_INVALID_MSG | PAYMENT_ACCOUNT_LAST4_INVALID_MSG => {
            Some("corporate_billing_payment_bank_info_invalid")
        }
        PAYMENT_DUE_INVALID_MSG => Some("corporate_billing_payment_due_invalid"),
        PAYMENT_FAIL_REASON_REQUIRED_MSG => Some("corporate_billing_payment_reason_required"),
        m if m.ends_with(" 상태는 취소할 수 없어요.") => {
            Some("corporate_billing_invoice_invalid_transition")
        }
        m if m.contains(" 상태는 ") && m.ends_with("(으)로 바꿀 수 없어요.") => {
            Some("corporate_billing_payment_invalid_transition")
        }
        _ => None,
    }
}

/// NestJS `corporate-quotation` 오류 코드 매핑 (`PgRwError::BadRequest` 원문은 순수 한글 유지).
pub fn quotation_bad_request_code(message: &str) -> Option<&'static str> {
    match message {
        BUSINESS_NUMBER_INVALID_MSG => Some("corporate_quotation_business_number_invalid"),
        BUSINESS_INFO_INVALID_MSG => Some("corporate_quotation_business_info_invalid"),
        QUO_ITEMS_INVALID_MSG => Some("corporate_quotation_items_invalid"),
        QUO_TOTAL_INVALID_MSG => Some("corporate_quotation_total_invalid"),
        QUO_VALID_UNTIL_INVALID_MSG | QUO_ISSUE_EXPIRED_MSG => {
            Some("corporate_quotation_valid_until_invalid")
        }
        QUO_ACCEPT_EXPIRED_MSG => Some("corporate_quotation_expired"),
        QUO_CANCEL_REASON_REQUIRED_MSG => Some("corporate_quotation_cancel_reason_required"),
        QUO_ALREADY_CONVERTED_MSG => Some("corporate_quotation_already_converted"),
        QUO_CONV_TARGET_TYPE_INVALID_MSG | QUO_CONV_TARGET_ID_INVALID_MSG => {
            Some("corporate_quotation_conversion_target_invalid")
        }
        m if m.ends_with("번째 품목 종류를 확인해 주세요.") => {
            Some("corporate_quotation_item_kind_invalid")
        }
        m if m.ends_with("번째 품목 설명을 입력해 주세요.") => {
            Some("corporate_quotation_item_description_invalid")
        }
        m if m.ends_with("번째 품목 수량을 확인해 주세요. 1개 이상 10,000개 이하로 입력해 주세요.") => {
            Some("corporate_quotation_item_quantity_invalid")
        }
        m if m.ends_with("번째 품목 단가를 확인해 주세요. 1원 이상 10억 원 이하로 입력해 주세요.") => {
            Some("corporate_quotation_item_price_invalid")
        }
        m if m.ends_with(" 상태는 수정할 수 없어요. 초안만 수정할 수 있어요.") => {
            Some("corporate_quotation_not_editable")
        }
        m if m.ends_with(" 상태는 전환할 수 없어요. 수락된 견적서만 전환할 수 있어요.") => {
            Some("corporate_quotation_not_convertible")
        }
        m if m.contains(" 상태는 ") && m.ends_with("(으)로 바꿀 수 없어요.") => {
            Some("corporate_quotation_invalid_transition")
        }
        _ => None,
    }
}

pub fn is_valid_org_id(raw: &str) -> bool {
    (1..=100).contains(&raw.len())
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn require_org_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if !is_valid_org_id(trimmed) {
        return Err(PgRwError::BadRequest(ORG_ID_INVALID_MSG.into()));
    }
    Ok(trimmed.to_string())
}

pub fn parse_optional_org_id(raw: Option<&str>) -> Result<Option<String>, PgRwError> {
    raw.map(require_org_id).transpose()
}

pub fn parse_limit(raw: Option<&str>) -> usize {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|&n| n >= 1)
        .map_or(100, |n| (n as usize).min(200))
}

pub(crate) fn clamp_limit(limit: usize) -> i64 {
    i64::try_from(limit.clamp(1, 200)).unwrap_or(200)
}

pub(crate) fn require_actor_id(raw: &str, msg: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || raw.contains('\0') {
        return Err(PgRwError::Forbidden(msg.into()));
    }
    Ok(trimmed.to_string())
}

pub(crate) fn require_lookup_id(raw: &str, not_found_msg: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || raw.contains('\0') || trimmed.len() > 200 {
        return Err(PgRwError::NotFound(not_found_msg.into()));
    }
    Ok(trimmed.to_string())
}

pub(crate) fn bounded_string(val: Option<&Value>, max_chars: usize) -> Result<String, PgRwError> {
    let Some(raw) = val.and_then(Value::as_str) else {
        return Ok(String::new());
    };
    if raw.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    Ok(raw.trim().chars().take(max_chars).collect())
}

/// JSON 정수 또는 정수 문자열만 허용한다(부동소수 미사용).
pub fn parse_safe_int(val: Option<&Value>) -> Option<i64> {
    match val? {
        Value::Number(n) => n
            .as_i64()
            .or_else(|| n.as_u64().and_then(|u| i64::try_from(u).ok())),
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

pub fn normalize_business_number(val: Option<&Value>) -> String {
    match val.and_then(Value::as_str) {
        Some(raw) => raw
            .chars()
            .filter(|&c| c != '-' && !c.is_whitespace())
            .collect(),
        None => String::new(),
    }
}

pub fn is_valid_business_number(digits: &str) -> bool {
    let bytes = digits.as_bytes();
    if bytes.len() != 10 || !bytes.iter().all(u8::is_ascii_digit) {
        return false;
    }
    let mut sum: u32 = bytes[..9]
        .iter()
        .zip(BUSINESS_NUMBER_WEIGHTS)
        .map(|(&b, w)| u32::from(b - b'0') * w)
        .sum();
    sum += (u32::from(bytes[8] - b'0') * 5) / 10;
    let check_digit = (10 - (sum % 10)) % 10;
    check_digit == u32::from(bytes[9] - b'0')
}

pub fn mask_business_number(digits: &str) -> String {
    let normalized: String = digits
        .chars()
        .filter(|&c| c != '-' && !c.is_whitespace())
        .collect();
    if normalized.len() != 10 || !normalized.bytes().all(|b| b.is_ascii_digit()) {
        return String::new();
    }
    format!("{}-{}-*****", &normalized[0..3], &normalized[3..5])
}

pub fn is_valid_account_last4(value: &str) -> bool {
    value.len() == 4 && value.bytes().all(|b| b.is_ascii_digit())
}

/// 부가세 포함 총액을 `(공급가액, 부가세, 총액)`으로 분할한다(`i128` 정수 연산).
pub fn split_inclusive_amount(total: i64) -> (i64, i64, i64) {
    if total <= 0 {
        return (0, 0, 0);
    }
    let supply = ((i128::from(total) * 10) / 11) as i64;
    (supply, total - supply, total)
}

/// 부가세 별도 공급가액에서 `(공급가액, 부가세, 총액)`을 계산한다(`i128` 정수 연산).
pub fn tax_from_supply_amount(supply: i64) -> Option<(i64, i64, i64)> {
    if supply <= 0 {
        return Some((0, 0, 0));
    }
    let s = i128::from(supply);
    let vat = (s + 5) / 10;
    let total = s.checked_add(vat)?;
    Some((supply, i64::try_from(vat).ok()?, i64::try_from(total).ok()?))
}

pub fn is_valid_period(period: &str) -> bool {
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

pub fn parse_period(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if raw.contains('\0') || !is_valid_period(trimmed) {
        return Err(PgRwError::BadRequest(PERIOD_INVALID_MSG.into()));
    }
    Ok(trimmed.to_string())
}

pub fn kst_period_for_ms(ms: u64) -> String {
    format_iso8601_utc(ms.saturating_add(KST_OFFSET_MS))[..7].to_string()
}

pub fn kst_doc_period_for_ms(ms: u64) -> String {
    let iso = format_iso8601_utc(ms.saturating_add(KST_OFFSET_MS));
    format!("{}{}", &iso[0..4], &iso[5..7])
}

pub fn kst_period_range_ms(period: &str) -> Option<(u64, u64)> {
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

fn is_leap_year(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

fn max_day_in_month(year: i64, month: u32) -> Option<u32> {
    Some(match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap_year(year) => 29,
        2 => 28,
        _ => return None,
    })
}

fn has_valid_calendar_date(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() < 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    let (Ok(year), Ok(month), Ok(day)) = (
        raw[0..4].parse::<i64>(),
        raw[5..7].parse::<u32>(),
        raw[8..10].parse::<u32>(),
    ) else {
        return false;
    };
    max_day_in_month(year, month).is_some_and(|max| (1..=max).contains(&day))
}

pub fn parse_date_ms(val: Option<&Value>) -> Option<i64> {
    let raw = val.and_then(Value::as_str)?.trim();
    if raw.is_empty() || raw.contains('\0') || !has_valid_calendar_date(raw) {
        return None;
    }
    if raw.len() == 10 {
        return parse_iso8601_ms(&format!("{raw}T00:00:00.000Z"));
    }
    parse_iso8601_ms(raw)
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + i64::from(m <= 2);
    (year, m as u32, d as u32)
}

pub fn format_signed_iso(ms: i64) -> String {
    if let Ok(unsigned) = u64::try_from(ms) {
        return format_iso8601_utc(unsigned);
    }
    let total_secs = ms.div_euclid(1_000);
    let millis = ms.rem_euclid(1_000);
    let days = total_secs.div_euclid(86_400);
    let rem = total_secs.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    let hour = rem / 3_600;
    let min = (rem % 3_600) / 60;
    let sec = rem % 60;
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{min:02}:{sec:02}.{millis:03}Z")
}

pub(crate) fn parse_company_input(input: &Value) -> Result<CompanyInput, PgRwError> {
    let business_number = normalize_business_number(input.get("businessNumber"));
    if !is_valid_business_number(&business_number) {
        return Err(PgRwError::BadRequest(BUSINESS_NUMBER_INVALID_MSG.into()));
    }
    let company_name = bounded_string(input.get("companyName"), 200)?;
    let representative_name = bounded_string(input.get("representativeName"), 100)?;
    let address = bounded_string(input.get("address"), 300)?;
    if company_name.is_empty() || representative_name.is_empty() || address.is_empty() {
        return Err(PgRwError::BadRequest(BUSINESS_INFO_INVALID_MSG.into()));
    }
    Ok(CompanyInput {
        company_name,
        business_number,
        representative_name,
        address,
        business_type: bounded_string(input.get("businessType"), 100)?,
        business_category: bounded_string(input.get("businessCategory"), 100)?,
    })
}

pub(crate) fn make_document_number(prefix: &str, now_ms: u64) -> String {
    let suffix: String = random_uuid_v4()
        .chars()
        .filter(|&c| c != '-')
        .take(8)
        .collect();
    format!("{prefix}-{}-{suffix}", kst_doc_period_for_ms(now_ms))
}

pub(crate) fn to_i32_amount(amount: i64) -> Result<i32, PgRwError> {
    i32::try_from(amount).map_err(|_| PgRwError::BadRequest(AMOUNT_INVALID_MSG.into()))
}
