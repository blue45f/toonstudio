#![forbid(unsafe_code)]
//! `pg_rw::commerce` 정적 SQL·ACL·락 순서·DTO 무누출·회귀 가드 단위 테스트.

use serde_json::json;

use super::admin::{
    apply_commerce_config_patch, parse_canonical_product_id, sanitize_commerce_config_lenient,
    validate_admin_filters, validate_price_amount,
};
use super::orders::{
    entitled_payment_status, evaluate_confirm_prep, resolve_next_cancel_reason, safe_receipt_url,
    should_write_admin_cancel_audit, validate_event_audit, validate_webhook_identity,
    verify_snapshot_and_regression,
};
use super::sql;
use super::{
    encode_base36, generate_mock_payment_key, generate_order_id, is_order_consumed_in_library,
    is_valid_order_id, is_valid_provider_mode_pair, is_valid_sha256_hex, is_valid_uuid_str,
    AdminOrderFilters, CommerceConfig, CommerceOrderRow, LibraryConsumptionRow,
    TossPaymentSnapshot, LOCK_ORDER,
};
use crate::pg_rw::PgRwError;

const RO_SQL: [&str; 14] = [
    sql::SELECT_APP_SETTING_SQL,
    sql::SELECT_MARKETPLACE_RELEASE_SQL,
    sql::SELECT_MARKETPLACE_HEAD_ID_SQL,
    sql::SELECT_COMMERCE_PRICE_OVERRIDE_SQL,
    sql::SELECT_LEGACY_LIBRARY_ITEM_SQL,
    sql::SELECT_COMMERCE_ENTITLEMENT_SQL,
    sql::SELECT_ORDER_BY_CREATE_KEY_SQL,
    sql::SELECT_ORDER_BY_ID_SQL,
    sql::LIST_USER_ORDERS_SQL,
    sql::SELECT_USER_LIBRARY_CONSUMPTION_SQL,
    sql::SELECT_ORDER_CONSUMPTION_LIBRARY_SQL,
    sql::FIND_WEBHOOK_ORDER_BY_ORDER_ID_SQL,
    sql::FIND_WEBHOOK_ORDER_BY_PAYMENT_KEY_SQL,
    sql::FIND_WEBHOOK_ORDER_BY_IDENTITY_SQL,
];

const RW_SQL: [&str; 10] = [
    sql::UPSERT_APP_SETTING_UTC_SQL,
    sql::INSERT_ADMIN_AUDIT_LOG_UTC_SQL,
    sql::LIST_ADMIN_ORDERS_SQL,
    sql::LOCK_COMMERCE_ORDER_BY_ORDER_ID_SQL,
    sql::INSERT_COMMERCE_ORDER_SQL,
    sql::UPDATE_ORDER_CANCEL_PREP_SQL,
    sql::UPDATE_ORDER_PAYMENT_SQL,
    sql::UPSERT_COMMERCE_ENTITLEMENT_ORDER_SQL,
    sql::REVOKE_COMMERCE_ENTITLEMENT_BY_ORDER_SQL,
    sql::INSERT_COMMERCE_PAYMENT_EVENT_SQL,
];

const ALLOWED_INSERTS: [&str; 6] = [
    "public.app_setting",
    "public.admin_audit_logs",
    "public.commerce_order",
    "public.commerce_entitlement",
    "public.commerce_payment_event",
    "public.commerce_product_price",
];

fn sample_order(status: &str, balance: i32, payment_key: Option<&str>) -> CommerceOrderRow {
    CommerceOrderRow {
        id: "row-uuid-1".into(),
        order_id: "TSM_m5abc123_0123456789abcdef".into(),
        user_id: "user-1".into(),
        product_type: "market-resource".into(),
        product_id: "pub-1/pkg/brush-a".into(),
        resource_id: "rel-1".into(),
        product_name: "거친 4B 연필".into(),
        amount: 4_900,
        balance_amount: balance,
        currency: "KRW".into(),
        provider: "toss".into(),
        provider_mode: "test".into(),
        provider_status: status.into(),
        payment_key: payment_key.map(str::to_string),
        method: "card".into(),
        receipt_url: "https://dashboard.tosspayments.com/receipt/1".into(),
        terms_version: "commerce-2026-09-18".into(),
        create_idempotency_key: "11111111-1111-4111-8111-111111111111".into(),
        confirm_idempotency_key: "22222222-2222-4222-8222-222222222222".into(),
        cancel_idempotency_key: Some("33333333-3333-4333-8333-333333333333".into()),
        cancel_reason: String::new(),
        approved_at: Some("2026-12-27T10:00:00.000Z".into()),
        canceled_at: None,
        webhook_verified_at: None,
        created_at: "2026-12-27T09:59:00.000Z".into(),
        updated_at: "2026-12-27T10:00:00.000Z".into(),
    }
}

fn sample_snapshot(status: &str, balance: Option<u64>, pkey: &str) -> TossPaymentSnapshot {
    TossPaymentSnapshot {
        payment_key: pkey.into(),
        order_id: "TSM_m5abc123_0123456789abcdef".into(),
        status: status.into(),
        currency: "KRW".into(),
        total_amount: 4_900,
        balance_amount: balance,
        method: Some("card".into()),
        receipt_url: Some("https://dashboard.tosspayments.com/receipt/1".into()),
        approved_at: Some("2026-12-27T10:00:00.000Z".into()),
        canceled_at: None,
    }
}

#[test]
fn sql_has_zero_ddl_deletes_and_zero_row_locks_on_ro_paths() {
    for stmt in RO_SQL {
        let up = stmt.to_ascii_uppercase();
        assert!(!up.contains("FOR SHARE"), "FOR SHARE found in RO SQL:\n{stmt}");
        assert!(!up.contains("FOR UPDATE"), "FOR UPDATE found in RO SQL:\n{stmt}");
    }
    for stmt in RO_SQL
        .into_iter()
        .chain(RW_SQL)
        .chain([sql::UPSERT_COMMERCE_PRODUCT_PRICE_SQL])
    {
        let up = stmt.to_ascii_uppercase();
        for forbidden in [
            "CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "DELETE ", "GRANT ", "REVOKE ", "SETVAL(",
            "NEXTVAL(",
        ] {
            assert!(!up.contains(forbidden), "forbidden token {forbidden:?} in:\n{stmt}");
        }
        if let Some(pos) = up.find("INSERT INTO ") {
            let table = stmt[pos + 12..]
                .split(|c: char| c.is_whitespace() || c == '(')
                .next()
                .unwrap();
            assert!(ALLOWED_INSERTS.contains(&table), "disallowed INSERT table {table:?}");
        }
        let tc = stmt.matches("to_char(").count();
        assert_eq!(tc, stmt.matches("AT TIME ZONE 'UTC'").count(), "UTC missing:\n{stmt}");
        assert_eq!(
            tc,
            stmt.matches(r#"'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'"#).count(),
            "ISO fmt missing:\n{stmt}"
        );
    }
}

#[test]
fn naive_utc_tables_use_timezone_utc_now_and_lock_order_contract_holds() {
    for naive_sql in [sql::UPSERT_APP_SETTING_UTC_SQL, sql::INSERT_ADMIN_AUDIT_LOG_UTC_SQL] {
        assert!(naive_sql.contains("timezone('UTC', now())"));
        let stripped = naive_sql.replace("timezone('UTC', now())", "");
        assert!(!stripped.to_ascii_lowercase().contains("now()"), "bare now() left in:\n{naive_sql}");
    }
    assert_eq!(
        LOCK_ORDER,
        ["commerce_order", "commerce_entitlement", "commerce_payment_event", "admin_audit_logs"]
    );
    assert!(sql::LOCK_COMMERCE_ORDER_BY_ORDER_ID_SQL.to_ascii_uppercase().contains("FOR UPDATE"));
    assert!(sql::REVOKE_COMMERCE_ENTITLEMENT_BY_ORDER_SQL.contains(r#""sourceOrderId" = $4::text"#));
    assert!(sql::UPSERT_COMMERCE_ENTITLEMENT_ORDER_SQL.contains(r#""sourceOrderId" = EXCLUDED."sourceOrderId""#));
    assert!(sql::UPSERT_COMMERCE_ENTITLEMENT_ORDER_SQL.contains(r#"WHERE (commerce_entitlement."sourceOrderId" = EXCLUDED."sourceOrderId" AND commerce_entitlement."revokedAt" IS NULL)"#));
    assert!(sql::UPSERT_COMMERCE_ENTITLEMENT_ORDER_SQL.contains(r#"OR ($7::boolean AND commerce_entitlement."revokedAt" IS NOT NULL)"#));
    assert!(entitled_payment_status("DONE", 4_900));
    assert!(entitled_payment_status("PARTIAL_CANCELED", 1_000));
    assert!(!entitled_payment_status("PARTIAL_CANCELED", 0));
    assert!(!entitled_payment_status("READY", 4_900));
    assert!(sql::INSERT_COMMERCE_PAYMENT_EVENT_SQL.contains(r#"ON CONFLICT (provider, "eventKey") DO NOTHING"#));
    assert!(sql::INSERT_COMMERCE_ORDER_SQL.contains(r#"ON CONFLICT ("userId", "createIdempotencyKey") DO NOTHING"#));
    let (insert_head, _) = sql::INSERT_COMMERCE_ORDER_SQL.split_once("RETURNING").unwrap();
    assert!(!insert_head.contains("cancelIdempotencyKey"));
    assert!(sql::UPDATE_ORDER_CANCEL_PREP_SQL.contains(r#""cancelIdempotencyKey" = $2::text"#));
    assert!(!sql::UPDATE_ORDER_CANCEL_PREP_SQL.contains("cancelReason"));
    assert!(sql::UPDATE_ORDER_PAYMENT_SQL.contains(r#""cancelReason" = $10::text"#));
}

#[test]
fn public_dtos_never_expose_payment_key_or_idempotency_keys() {
    let toss_order = sample_order("DONE", 4_900, Some("toss_secret_pk_123"));
    let public_json = serde_json::to_value(toss_order.to_public_entry(Some(true))).unwrap();
    let created_json = serde_json::to_value(toss_order.to_created_response(false)).unwrap();
    let receipt_json = serde_json::to_value(toss_order.to_receipt("2026-12-27T10:01:00.000Z".into())).unwrap();
    for payload in [&public_json, &created_json, &receipt_json] {
        let obj = payload.as_object().unwrap();
        for (idx, secret_key) in [
            "paymentKey",
            "createIdempotencyKey",
            "confirmIdempotencyKey",
            "cancelIdempotencyKey",
        ].iter().enumerate() {
            assert!(!obj.contains_key(*secret_key), "leaked forbidden field #{idx}");
        }
        let text = payload.to_string();
        assert!(!text.contains("toss_secret_pk_123"));
        assert!(!text.contains("11111111-1111-4111-8111-111111111111"));
        assert!(!text.contains("22222222-2222-4222-8222-222222222222"));
        assert!(!text.contains("33333333-3333-4333-8333-333333333333"));
    }
    assert!(created_json["mockPaymentKey"].is_null());

    let mut mock_order = sample_order("READY", 4_900, Some("mock_0123456789abcdef0123456789abcdef"));
    mock_order.provider = "mock".into();
    mock_order.provider_mode = "mock".into();
    let mock_created = serde_json::to_value(mock_order.to_created_response(false)).unwrap();
    assert_eq!(mock_created["mockPaymentKey"], json!("mock_0123456789abcdef0123456789abcdef"));
    assert!(mock_created.get("paymentKey").is_none());

    let canceled = sample_order("CANCELED", 4_900, Some("pk_c"));
    assert_eq!(canceled.to_receipt("2026-12-27T10:02:00.000Z".into()).balance_amount, 0);
}

#[test]
fn confirm_prep_amount_mismatch_and_regression_guards_work() {
    let ready = sample_order("READY", 4_900, None);
    let err = evaluate_confirm_prep(&ready, "user-1", "pk_1", 5_000).unwrap_err();
    assert!(matches!(
        err,
        PgRwError::Conflict { code: Some(ref c), .. } if c == "commerce_amount_mismatch"
    ));
    let other_user = evaluate_confirm_prep(&ready, "user-2", "pk_1", 4_900).unwrap_err();
    assert!(matches!(other_user, PgRwError::NotFound(_)));
    let prep = evaluate_confirm_prep(&ready, "user-1", "pk_1", 4_900).unwrap();
    assert!(!prep.already_done);
    assert_eq!(prep.confirm_idempotency_key, "22222222-2222-4222-8222-222222222222");

    let canceled = sample_order("CANCELED", 0, Some("pk_1"));
    assert!(verify_snapshot_and_regression(&canceled, &sample_snapshot("DONE", Some(4_900), "pk_1")).is_err());
    assert!(verify_snapshot_and_regression(&canceled, &sample_snapshot("PARTIAL_CANCELED", Some(1_000), "pk_1")).is_err());
    assert_eq!(
        verify_snapshot_and_regression(&canceled, &sample_snapshot("CANCELED", Some(0), "pk_1")).unwrap(),
        ("CANCELED".into(), 0)
    );

    let done = sample_order("DONE", 4_900, Some("pk_1"));
    assert!(verify_snapshot_and_regression(&done, &sample_snapshot("READY", Some(4_900), "pk_1")).is_err());
    assert!(verify_snapshot_and_regression(&done, &sample_snapshot("DONE", Some(3_000), "pk_1")).is_err());
    assert!(verify_snapshot_and_regression(&done, &sample_snapshot("DONE", Some(4_900), "pk_other")).is_err());

    let partial = sample_order("PARTIAL_CANCELED", 3_000, Some("pk_1"));
    assert!(evaluate_confirm_prep(&partial, "user-1", "pk_1", 4_900).unwrap().already_done);
    assert!(evaluate_confirm_prep(&partial, "user-1", "pk_other", 4_900).is_err());
    let unbound_partial = sample_order("PARTIAL_CANCELED", 3_000, None);
    let query_only = evaluate_confirm_prep(&unbound_partial, "user-1", "pk_1", 4_900).unwrap();
    assert!(query_only.already_done && query_only.payment_key.is_none());
    assert!(verify_snapshot_and_regression(&partial, &sample_snapshot("DONE", Some(4_900), "pk_1")).is_err());
    assert!(verify_snapshot_and_regression(&partial, &sample_snapshot("PARTIAL_CANCELED", Some(3_500), "pk_1")).is_err());
    assert_eq!(
        verify_snapshot_and_regression(&partial, &sample_snapshot("PARTIAL_CANCELED", Some(2_000), "pk_1")).unwrap(),
        ("PARTIAL_CANCELED".into(), 2_000)
    );
    assert_eq!(
        verify_snapshot_and_regression(&partial, &sample_snapshot("PARTIAL_CANCELED", Some(0), "pk_1")).unwrap(),
        ("PARTIAL_CANCELED".into(), 0)
    );
}

#[test]
fn ids_consumption_config_price_webhook_and_event_validators_hold() {
    let oid = generate_order_id(1_798_368_878_000);
    assert!(oid.starts_with("TSM_"));
    assert!(is_valid_order_id(&oid));
    assert_eq!(encode_base36(0), "0");
    let mock_key = generate_mock_payment_key();
    assert!(mock_key.starts_with("mock_") && mock_key.len() == 37);
    assert!(is_valid_uuid_str("11111111-1111-4111-8111-111111111111"));
    assert!(!is_valid_uuid_str("not-a-uuid"));

    let order = sample_order("DONE", 4_900, Some("pk_1"));
    let consumed = LibraryConsumptionRow {
        publisher_id: Some("pub-1".into()),
        package_id: "pkg/brush-a".into(),
        added_from_release_id: None,
        last_confirmed_release_id: None,
        added_at: "2026-12-27T10:05:00.000Z".into(),
        archived_at: None,
        last_confirmed_at: None,
        updated_at: "2026-12-27T10:05:00.000Z".into(),
    };
    assert!(is_order_consumed_in_library(&order, std::slice::from_ref(&consumed)));
    let old_archived = LibraryConsumptionRow {
        added_at: "2026-12-27T09:00:00.000Z".into(),
        archived_at: Some("2026-12-27T09:10:00.000Z".into()),
        updated_at: "2026-12-27T10:05:00.000Z".into(),
        ..consumed
    };
    assert!(!is_order_consumed_in_library(&order, &[old_archived]));

    let cfg = sanitize_commerce_config_lenient(Some(&json!({ "operationMode": "invalid", "defaultMarketPriceKrw": -1 })));
    assert_eq!(cfg, CommerceConfig::default());
    let patched = apply_commerce_config_patch(&cfg, &json!({ "operationMode": "paid", "defaultMarketPriceKrw": 9900 })).unwrap();
    assert_eq!(patched.operation_mode, "paid");
    assert_eq!(patched.default_market_price_krw, 9_900);
    assert!(apply_commerce_config_patch(&cfg, &json!({ "paymentMethods": [] })).is_err());

    assert_eq!(parse_canonical_product_id("pub-1/pkg/sub").unwrap(), "pub-1/pkg/sub");
    assert!(parse_canonical_product_id("no-slash").is_err());
    assert!(parse_canonical_product_id("pub-1/").is_err());
    assert!(parse_canonical_product_id("pub-1//pkg").is_err());
    assert!(is_valid_provider_mode_pair("toss", "test"));
    assert!(is_valid_provider_mode_pair("toss", "live"));
    assert!(is_valid_provider_mode_pair("mock", "mock"));
    assert!(!is_valid_provider_mode_pair("toss", "mock"));
    assert!(!is_valid_provider_mode_pair("mock", "live"));
    assert_eq!(validate_price_amount(0).unwrap(), 0);
    assert_eq!(validate_price_amount(10_000_000).unwrap(), 10_000_000);
    assert!(validate_price_amount(-1).is_err());
    assert!(validate_price_amount(10_000_001).is_err());

    assert!(validate_webhook_identity(None, None).is_err());
    assert!(validate_webhook_identity(Some("bad"), None).is_err());
    assert_eq!(validate_webhook_identity(Some(&oid), None).unwrap().0, oid);
    assert_eq!(validate_webhook_identity(None, Some("pk_abc")).unwrap().1, "pk_abc");

    let good_hash = "a".repeat(64);
    assert!(is_valid_sha256_hex(&good_hash));
    assert!(!is_valid_sha256_hex(&"A".repeat(64)));
    assert!(validate_event_audit(None, "", None).unwrap().is_none());
    assert!(validate_event_audit(Some("evt_1"), "", Some(&good_hash)).unwrap().is_some());
    assert!(validate_event_audit(Some("evt_1"), "DONE", Some("bad")).is_err());

    let filters = AdminOrderFilters { limit: Some(999), ..AdminOrderFilters::default() };
    assert_eq!(validate_admin_filters(&filters).unwrap().4, 200);
    assert!(validate_admin_filters(&AdminOrderFilters { status: Some("BOGUS".into()), ..AdminOrderFilters::default() }).is_err());

    let mut neg = sample_order("READY", 0, None);
    neg.amount = -1;
    assert!(evaluate_confirm_prep(&neg, "user-1", "pk_1", 0).is_err());
    assert!(verify_snapshot_and_regression(&neg, &sample_snapshot("READY", Some(0), "pk_1")).is_err());

    assert_eq!(safe_receipt_url(Some("https://dashboard.tosspayments.com/r/1")), "https://dashboard.tosspayments.com/r/1");
    assert!(safe_receipt_url(Some("http://dashboard.tosspayments.com/r/1")).is_empty());
    assert!(safe_receipt_url(Some("https://user:pw@dashboard.tosspayments.com/r/1")).is_empty());
    assert!(safe_receipt_url(Some("javascript:alert(1)")).is_empty());
    assert!(safe_receipt_url(Some("https://dashboard.tosspayments.com/r/1\0x")).is_empty());
    assert!(safe_receipt_url(Some(&format!("https://a.example/{}", "x".repeat(990)))).is_empty());

    assert!(should_write_admin_cancel_audit("DONE", "CANCELED", Some("admin-1")));
    assert!(should_write_admin_cancel_audit("PARTIAL_CANCELED", "CANCELED", Some("admin-1")));
    assert!(!should_write_admin_cancel_audit("CANCELED", "CANCELED", Some("admin-1")));
    assert!(!should_write_admin_cancel_audit("DONE", "CANCELED", None));
    assert!(!should_write_admin_cancel_audit("DONE", "DONE", Some("admin-1")));
    assert!(!should_write_admin_cancel_audit("DONE", "PARTIAL_CANCELED", Some("admin-1")));

    assert_eq!(resolve_next_cancel_reason("DONE", "", "CANCELED", Some("환불")), "환불");
    assert_eq!(resolve_next_cancel_reason("DONE", "", "PARTIAL_CANCELED", Some("부분 환불")), "부분 환불");
    assert_eq!(resolve_next_cancel_reason("DONE", "", "DONE", Some("무시")), "");
    assert_eq!(resolve_next_cancel_reason("CANCELED", "기존 사유", "CANCELED", Some("변경")), "기존 사유");
}
