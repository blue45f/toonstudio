#![forbid(unsafe_code)]
//! PG17 `commerce` 라우트 파싱·fail-closed 경계·Toss 클라이언트 단위 테스트.

use super::toss_client::{parse_toss_snapshot, DEFAULT_TOSS_API_BASE};
use super::*;
use crate::http_types::ResponseBody;
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::pg_rw::commerce::{CancelPrep, ConfirmPrep};
use crate::storage::InMemoryStorage;
use std::sync::{atomic::{AtomicUsize, Ordering}, Arc};

fn make_req(method: HttpMethod, target: &str) -> HttpRequest {
    let path_part = target.split(['?', '#']).next().unwrap_or(target);
    let raw_query = target.split_once('?').map_or("", |(_, q)| q);
    HttpRequest {
        method, raw_target: target.into(), path: path_part.into(), normalized_lower_path: path_part.to_ascii_lowercase(),
        raw_query: raw_query.into(), query: crate::http_types::parse_query_map(raw_query), headers: vec![], body: Default::default(),
    }
}
fn hdr<'a, K: AsRef<str>, V: AsRef<str>>(headers: &'a [(K, V)], name: &str) -> Option<&'a str> {
    headers.iter().find(|(k, _)| k.as_ref().eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
}

#[test]
fn route_parser_collapses_slashes_lowercases_keywords_and_preserves_ids() {
    use HttpMethod::{Get, Head, Patch, Post};
    let cases = [
        (Get, "/API//Commerce///Config?v=1", Route::GetConfig),
        (Head, "/api/commerce/config", Route::GetConfig),
        (Get, "/api/commerce//market/RelCase_01/QUOTE", Route::GetMarketQuote("RelCase_01".into())),
        (Post, "/api/commerce/market/Rel%2FCase/orders", Route::CreateMarketOrder("Rel/Case".into())),
        (Get, "/api/commerce/orders", Route::ListMyOrders),
        (Get, "/api/commerce/orders/TSM_AbC_123/receipt", Route::GetOrderReceipt("TSM_AbC_123".into())),
        (Head, "/api/commerce/orders/TSM_AbC_123/receipt", Route::GetOrderReceipt("TSM_AbC_123".into())),
        (Post, "/api/commerce/orders/TSM_AbC_123/CANCEL", Route::CancelMyOrder("TSM_AbC_123".into())),
        (Post, "/api/commerce//confirm", Route::ConfirmPayment),
        (Post, "/api/commerce//webhooks//TOSS", Route::TossWebhook),
        (Get, "/api/admin/commerce/settings", Route::AdminGetSettings),
        (Post, "/API/Admin/Commerce/Settings", Route::AdminUpdateSettings),
        (Patch, "/api/admin/commerce/settings", Route::AdminUpdateSettings),
        (Get, "/api/admin/commerce/orders", Route::AdminListOrders),
        (Post, "/api/admin/commerce/orders/TSM_XyZ_999/cancel", Route::AdminCancelOrder("TSM_XyZ_999".into())),
        (Post, "/api/admin/commerce/market/PubA%2FPkgB/price", Route::AdminSetMarketPrice("PubA/PkgB".into())),
        (Patch, "/api/admin/commerce/market/PubA%2FPkgB/price", Route::AdminSetMarketPrice("PubA/PkgB".into())),
    ];
    for (m, t, expected) in cases { assert_eq!(parse_commerce_route(&make_req(m, t)).unwrap().unwrap(), expected, "{t}"); }
    assert!(parse_commerce_route(&make_req(Get, "/api/commerce/market//quote")).is_none());
    let bad = parse_commerce_route(&make_req(Get, "/api/commerce/orders/bad%ZZ/receipt")).unwrap().unwrap_err();
    assert_eq!((bad.status, hdr(&bad.headers, "cache-control")), (400, Some(PRIVATE_NO_STORE)));
}

#[test]
fn missing_pg_rw_fails_closed_503_and_blocks_prod_mock() {
    let prod_cfg = ServerConfig::from_env_map(|k| match k {
        "NODE_ENV" => Some("production".into()),
        "AUTH_SESSION_SECRET" => Some("0123456789abcdef0123456789abcdef".into()),
        "COMMERCE_MOCK_PAYMENTS_ENABLED" => Some("true".into()), _ => None,
    }).unwrap();
    let dev_mock = ServerConfig::from_env_map(|k| (k == "COMMERCE_MOCK_PAYMENTS_ENABLED").then(|| "true".into())).unwrap();
    assert_eq!(resolve_provider_runtime("mock", &prod_cfg), ProviderRuntimeView {
        provider_mode: None, checkout_enabled: false, disabled_reason: Some("mock-disabled"), client_key: None,
    });
    assert!(resolve_provider_runtime("mock", &dev_mock).checkout_enabled);
    let core = CoreState::with_storage(prod_cfg, Arc::new(InMemoryStorage::new()), "test");
    let ctx = RequestContext { request_id: "r1".into(), auth_user: None, auth_source: None };
    for (m, t) in [(HttpMethod::Get, "/api/commerce/config"), (HttpMethod::Post, "/api/commerce/confirm"), (HttpMethod::Post, "/api/commerce/webhooks/toss"), (HttpMethod::Get, "/api/admin/commerce/settings")] {
        let Err(err) = handle_with_core(&core, &make_req(m, t), &ctx) else { panic!("expected 503 for {t}"); };
        assert_eq!((err.status, err.body["code"].as_str(), hdr(&err.headers, "cache-control")), (503, Some("DATABASE_UNAVAILABLE"), Some(PRIVATE_NO_STORE)));
    }
    let pub_res = public_no_store_json(200, &json!({ "ok": true }));
    assert_eq!((hdr(&pub_res.headers, "cache-control"), hdr(&pub_res.headers, "vary")), (Some(PUBLIC_NO_STORE), Some(VARY_AUTH)));
    let priv_res = private_no_store_json(200, &json!({ "ok": true }));
    assert_eq!(hdr(&priv_res.headers, "cache-control"), Some(PRIVATE_NO_STORE));
    assert!(matches!(priv_res.body, ResponseBody::Bytes(_)));
}

#[test]
fn toss_confirm_cancel_query_back_redaction_and_parsers() {
    let toss = TossRuntime::from_env(|k| match k {
        "TOSS_PAYMENTS_CLIENT_KEY" => Some("test_ck_secret123".into()), "TOSS_PAYMENTS_SECRET_KEY" => Some("test_sk_supersecret".into()),
        "COMMERCE_PAYMENTS_ENABLED" => Some("true".into()), "TOSS_PAYMENTS_API_BASE_URL" => Some("http://insecure.local?x=1".into()), _ => None,
    });
    assert_eq!(toss.api_base_url, DEFAULT_TOSS_API_BASE);
    let dbg = format!("{toss:?}");
    assert!(!dbg.contains("supersecret") && !dbg.contains("secret123"));
    assert!(toss.ready_for_order(false, "test", true) && !toss.ready_for_order(true, "test", true));

    let calls = AtomicUsize::new(0);
    struct RetryClient<'a>(&'a AtomicUsize);
    impl OutboundHttpClient for RetryClient<'_> {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            let call = self.0.fetch_add(1, Ordering::SeqCst);
            if call == 0 {
                assert_eq!((req.method.as_str(), hdr(&req.headers, "idempotency-key")), ("POST", Some("confirm-uuid-1")));
                return Err(OutboundError::Timeout);
            }
            assert_eq!(req.method.as_str(), "GET");
            let (status, balance) = if call == 1 { ("DONE", 4900) } else { ("PARTIAL_CANCELED", 3000) };
            Ok(OutboundResponse { status: 200, headers: vec![], body: json!({
                "orderId": "TSM_m5_abc123", "paymentKey": "pk_secret_val", "totalAmount": 4900, "balanceAmount": balance,
                "currency": "KRW", "status": status, "method": "카드", "receipt": { "url": "https://dashboard.tosspayments.com/r/1" },
            }).to_string().into() })
        }
    }
    let prep = ConfirmPrep {
        row_id: "r1".into(), order_id: "TSM_m5_abc123".into(), product_id: "pub/pkg".into(), amount: 4_900,
        provider: "toss".into(), provider_mode: "test".into(), status: "READY".into(), payment_key: None,
        confirm_idempotency_key: "confirm-uuid-1".into(), already_done: false,
    };
    assert_eq!(confirm_toss_payment(&toss, &RetryClient(&calls), &prep, "pk_secret_val").unwrap().receipt_url.as_deref(), Some("https://dashboard.tosspayments.com/r/1"));
    assert_eq!(calls.load(Ordering::SeqCst), 2);
    let partial = query_toss_payment(&toss, &RetryClient(&calls), &prep.order_id, 4900, "pk_secret_val").unwrap();
    assert_eq!((partial.status.as_str(), partial.balance_amount, calls.load(Ordering::SeqCst)), ("PARTIAL_CANCELED", Some(3000), 3));

    struct CancelClient;
    impl OutboundHttpClient for CancelClient {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert_eq!(hdr(&req.headers, "idempotency-key"), Some("cancel-uuid-9"));
            assert_eq!(serde_json::from_slice::<Value>(req.body.as_deref().unwrap()).unwrap()["cancelReason"], "환불 사유");
            Ok(OutboundResponse { status: 200, headers: vec![], body: json!({
                "orderId": "TSM_m5_abc123", "paymentKey": "pk_secret_val", "totalAmount": 4900, "balanceAmount": 0,
                "currency": "KRW", "status": "CANCELED", "cancels": [{ "canceledAt": "2026-12-27T10:05:00.000Z" }],
            }).to_string().into() })
        }
    }
    let cprep = CancelPrep {
        row_id: "r1".into(), order_id: "TSM_m5_abc123".into(), product_id: "pub/pkg".into(), amount: 4_900,
        provider: "toss".into(), provider_mode: "test".into(), status: "DONE".into(), payment_key: Some("pk_secret_val".into()),
        cancel_idempotency_key: "cancel-uuid-9".into(), cancel_reason: "환불 사유".into(), already_canceled: false,
    };
    assert_eq!(cancel_toss_payment(&toss, &CancelClient, &cprep, "pk_secret_val").unwrap().canceled_at.as_deref(), Some("2026-12-27T10:05:00.000Z"));
    struct StatusCancelClient<'a>(u16, &'a AtomicUsize);
    impl OutboundHttpClient for StatusCancelClient<'_> {
        fn execute(&self, _: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            if self.1.fetch_add(1, Ordering::SeqCst) == 0 {
                return Ok(OutboundResponse { status: self.0, headers: vec![], body: bytes::Bytes::from_static(br#"{"code":"REJECTED"}"#) });
            }
            Ok(OutboundResponse { status: 200, headers: vec![], body: json!({"orderId":"TSM_m5_abc123","paymentKey":"pk_secret_val","totalAmount":4900,"balanceAmount":0,"currency":"KRW","status":"CANCELED"}).to_string().into() })
        }
    }
    let c400 = AtomicUsize::new(0);
    let rej = cancel_toss_payment(&toss, &StatusCancelClient(400, &c400), &cprep, "pk_secret_val").unwrap_err();
    assert_eq!((rej.status, rej.body["code"].as_str(), c400.load(Ordering::SeqCst)), (400, Some("commerce_cancel_rejected"), 1));
    for st in [429, 500] {
        let cnt = AtomicUsize::new(0);
        assert_eq!(cancel_toss_payment(&toss, &StatusCancelClient(st, &cnt), &cprep, "pk_secret_val").unwrap().status, "CANCELED");
        assert_eq!(cnt.load(Ordering::SeqCst), 2);
    }
    let mismatch = parse_toss_snapshot(&json!({"orderId":"other","paymentKey":"pk_secret_val","totalAmount":4900,"currency":"KRW","status":"DONE"}), "TSM_m5_abc123", "pk_secret_val", 4900).unwrap_err();
    assert_eq!((mismatch.status, mismatch.body["code"].as_str()), (502, Some("commerce_provider_payload_mismatch")));
    assert!(!mismatch.body.to_string().contains("pk_secret_val"));
    let bad = map_pg_rw_error(PgRwError::BadRequest("commerce_terms_required: 동의 필요".into()));
    assert_eq!((bad.status, bad.body["code"].as_str(), hdr(&bad.headers, "cache-control")), (400, Some("commerce_terms_required"), Some(PRIVATE_NO_STORE)));
    let unavail = map_pg_rw_error(PgRwError::Unavailable("postgres://u:pw@db:5432/app SQLSTATE 42P01".into()));
    assert_eq!((unavail.status, hdr(&unavail.headers, "cache-control")), (503, Some(PRIVATE_NO_STORE)));
    assert!(!unavail.body.to_string().contains("pw") && !unavail.body.to_string().contains("42P01"));
    assert_eq!(parse_price_body(&json!({ "amount": 4900 })).unwrap(), (4_900, true));
    assert_eq!(parse_price_body(&json!({ "priceKrw": 0, "purchasable": false })).unwrap(), (0, false));
    assert!(parse_price_body(&json!({ "amount": 100.5 })).is_err());
    assert!(parse_admin_order_filters(&make_req(HttpMethod::Get, "/api/admin/commerce/orders?limit=bad")).is_err());
    assert_eq!(parse_event_type(&json!({ "eventType": "PAYMENT_STATUS_CHANGED" })), "PAYMENT_STATUS_CHANGED");
    assert_eq!(parse_webhook_identity(&json!({ "data": { "orderId": "TSM_123456" } })).0, Some("TSM_123456"));
}
