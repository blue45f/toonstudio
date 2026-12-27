#![forbid(unsafe_code)]
//! `corporate_b2b` PG17 저장소 단위 테스트: 무-DDL, 플레이스홀더 순번, 읽기 경로 무잠금,
//! 정수 금액 계산, 사업자등록번호 체크섬, KST 기간·달력 검증, 상태 전이, 오류 마스킹·코드 매핑.

use std::collections::BTreeSet;

use serde_json::json;

use super::billing::{can_transition_payment, can_transition_tax_invoice};
use super::quotations::{can_transition_quotation, effective_status};
use super::sql;
use super::validation::{bounded_string, to_i32_amount};
use super::*;
use crate::crypto::format_iso8601_utc;

fn extract_placeholders(stmt: &str) -> BTreeSet<u32> {
    let bytes = stmt.as_bytes();
    let mut found = BTreeSet::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'$' {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end].is_ascii_digit() {
                end += 1;
            }
            if end > start {
                let num: u32 = stmt[start..end].parse().expect("placeholder index");
                found.insert(num);
                i = end;
                continue;
            }
        }
        i += 1;
    }
    found
}

#[test]
fn sql_has_zero_ddl_sequential_placeholders_and_no_locks_on_query_client() {
    for &stmt in sql::ALL_SQL_STATEMENTS {
        let up = stmt.to_ascii_uppercase();
        for forbidden in [
            "CREATE ",
            "ALTER ",
            "DROP ",
            "TRUNCATE ",
            "GRANT ",
            "REVOKE ",
            "SETVAL(",
            "NEXTVAL(",
        ] {
            assert!(!up.contains(forbidden), "forbidden DDL token {forbidden:?} in:\n{stmt}");
        }
        if up.contains("DELETE ") {
            assert!(
                stmt.contains("DELETE FROM public.corporate_quotation_item"),
                "unexpected DELETE target in:\n{stmt}"
            );
        }
        let placeholders = extract_placeholders(stmt);
        let expected: BTreeSet<u32> = (1..=placeholders.len() as u32).collect();
        assert_eq!(placeholders, expected, "non-sequential placeholders in:\n{stmt}");
        let to_char_count = stmt.matches("to_char(").count();
        assert_eq!(
            to_char_count,
            stmt.matches("AT TIME ZONE 'UTC'").count(),
            "missing UTC conversion on timestamptz to_char in:\n{stmt}"
        );
        assert_eq!(
            to_char_count,
            stmt.matches(r#"'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'"#).count(),
            "non-ISO to_char format in:\n{stmt}"
        );
    }

    assert!(sql::INSERT_ADMIN_AUDIT_LOG_SQL.contains("timezone('UTC', now())"));
    for &ro in sql::QUERY_CLIENT_SQL_STATEMENTS {
        let up = ro.to_ascii_uppercase();
        assert!(!up.contains("FOR SHARE"), "FOR SHARE forbidden in query client SQL:\n{ro}");
        assert!(!up.contains("FOR UPDATE"), "FOR UPDATE forbidden in query client SQL:\n{ro}");
    }
}

#[test]
fn integer_money_math_checksum_dates_and_kst_periods_match_policy() {
    assert!(is_valid_business_number("1234567891"));
    assert!(!is_valid_business_number("1234567890"));
    assert!(!is_valid_business_number("1234567892"));
    assert_eq!(mask_business_number("123-45-67891"), "123-45-*****");
    assert_eq!(mask_business_number("invalid"), "");
    assert!(is_valid_account_last4("0042"));
    assert!(!is_valid_account_last4("123a"));

    assert_eq!(split_inclusive_amount(0), (0, 0, 0));
    assert_eq!(split_inclusive_amount(110_000), (100_000, 10_000, 110_000));
    assert_eq!(split_inclusive_amount(848_000), (770_909, 77_091, 848_000));
    let (s, v, t) = split_inclusive_amount(MAX_AMOUNT_KRW);
    assert_eq!(s + v, t);
    assert_eq!(t, MAX_AMOUNT_KRW);

    assert_eq!(tax_from_supply_amount(11_000), Some((11_000, 1_100, 12_100)));
    assert_eq!(tax_from_supply_amount(15), Some((15, 2, 17)));
    assert_eq!(tax_from_supply_amount(14), Some((14, 1, 15)));
    assert_eq!(
        tax_from_supply_amount(MAX_AMOUNT_KRW),
        Some((1_000_000_000, 100_000_000, 1_100_000_000))
    );
    assert!(to_i32_amount(1_100_000_000).is_ok());
    assert!(to_i32_amount(i64::from(i32::MAX) + 1).is_err());

    assert_eq!(parse_safe_int(Some(&json!(29_000))), Some(29_000));
    assert_eq!(parse_safe_int(Some(&json!("29000"))), Some(29_000));
    assert_eq!(parse_safe_int(Some(&json!(29_000.5))), None);
    assert_eq!(parse_safe_int(Some(&json!(29_000.0))), None);
    assert_eq!(parse_safe_int(Some(&json!("1e3"))), None);

    assert_eq!(parse_limit(None), 100);
    assert_eq!(parse_limit(Some("0")), 100);
    assert_eq!(parse_limit(Some("500")), 200);
    assert_eq!(parse_limit(Some("25")), 25);

    let (from, to) = kst_period_range_ms("2026-12").unwrap();
    assert_eq!(format_iso8601_utc(from), "2026-11-30T15:00:00.000Z");
    assert_eq!(format_iso8601_utc(to), "2026-12-31T15:00:00.000Z");
    assert_eq!(kst_period_for_ms(from), "2026-12");
    assert_eq!(kst_doc_period_for_ms(from), "202612");
    assert!(parse_period("2026-12").is_ok());
    assert!(parse_period("2026-120").is_err());
    assert!(parse_period("2026-13").is_err());

    assert!(parse_date_ms(Some(&json!("2026-02-28"))).is_some());
    assert!(parse_date_ms(Some(&json!("2026-02-30"))).is_none());
    assert!(parse_date_ms(Some(&json!("2028-02-29T00:00:00.000Z"))).is_some());
    assert!(parse_date_ms(Some(&json!("2026-02-29T00:00:00.000Z"))).is_none());
    assert_eq!(format_signed_iso(-1_000), "1969-12-31T23:59:59.000Z");
}

#[test]
fn state_machines_error_codes_and_redaction_match_contract() {
    assert!(can_transition_tax_invoice("issued", "cancelled"));
    assert!(!can_transition_tax_invoice("cancelled", "issued"));
    assert!(!can_transition_tax_invoice("cancelled", "cancelled"));

    for target in ["confirmed", "failed", "cancelled"] {
        assert!(can_transition_payment("pending", target));
        assert!(!can_transition_payment("confirmed", target));
        assert!(!can_transition_payment("failed", target));
        assert!(!can_transition_payment("cancelled", target));
    }

    assert!(can_transition_quotation("draft", "issued"));
    assert!(can_transition_quotation("draft", "cancelled"));
    assert!(!can_transition_quotation("draft", "accepted"));
    assert!(can_transition_quotation("issued", "accepted"));
    assert!(can_transition_quotation("issued", "cancelled"));
    assert!(!can_transition_quotation("accepted", "cancelled"));
    assert!(!can_transition_quotation("cancelled", "issued"));
    assert_eq!(effective_status("issued", true), "expired");
    assert_eq!(effective_status("issued", false), "issued");
    assert_eq!(effective_status("draft", true), "draft");

    assert_eq!(
        billing_bad_request_code(INVOICE_ALREADY_ISSUED_MSG),
        Some("corporate_billing_invoice_already_issued")
    );
    assert_eq!(
        billing_bad_request_code("확인됨 상태는 실패(으)로 바꿀 수 없어요."),
        Some("corporate_billing_payment_invalid_transition")
    );
    assert_eq!(
        quotation_bad_request_code("1번째 품목 수량을 확인해 주세요. 1개 이상 10,000개 이하로 입력해 주세요."),
        Some("corporate_quotation_item_quantity_invalid")
    );
    assert_eq!(
        quotation_bad_request_code("발행됨 상태는 수정할 수 없어요. 초안만 수정할 수 있어요."),
        Some("corporate_quotation_not_editable")
    );
    assert_eq!(
        quotation_bad_request_code("초안 상태는 수락됨(으)로 바꿀 수 없어요."),
        Some("corporate_quotation_invalid_transition")
    );

    let redacted = redact_pg_error_text(
        concat!("connect postgres", "://", "admin:s3cr3tPass@db.internal:5432/toonstudio failed"),
        "",
    );
    assert!(matches!(
        map_pg_sqlstate("08006", redacted),
        PgRwError::Unavailable(ref msg) if !msg.contains("s3cr3tPass") && msg.contains("[REDACTED]")
    ));
    assert_eq!(map_pg_sqlstate("22P02", "raw".into()), PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    assert!(matches!(map_pg_sqlstate("23505", "raw".into()), PgRwError::Conflict { .. }));
    assert!(matches!(bounded_string(Some(&json!("abc\0def")), 20), Err(PgRwError::BadRequest(_))));
}
