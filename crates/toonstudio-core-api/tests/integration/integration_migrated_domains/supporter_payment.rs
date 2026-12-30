use super::{
    ledger_http::{call, restart},
    *,
};
use std::sync::Mutex;
use toonstudio_core_api::{
    crypto::{format_iso8601_utc, unix_timestamp_ms},
    outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse},
    routes::supporter_payment::Settings,
};
const ADMIN: &str = "/api/admin/supporter-payments";
const ORDERS: &str = "/api/supporter-payments/orders";
const CONFIRM: &str = "/api/supporter-payments/confirm";
const WALL: &str = "/api/supporter-payments/supporters";
const SETTINGS: &str = "/api/admin/supporter-payments/settings";
const WEBHOOK: &str = "/api/supporter-payments/webhooks/toss";
#[derive(Default)]
struct Provider {
    order: Mutex<String>,
    keys: Mutex<Vec<String>>,
}

impl OutboundHttpClient for Provider {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        assert!(req
            .url
            .starts_with("https://api.tosspayments.com/v1/payments/"));
        assert!(req
            .headers
            .iter()
            .any(|(k, v)| k == "Authorization" && v == "Basic dGVzdF9zZWNyZXQ6"));
        let mut id = self.order.lock().expect("order");
        let mut keys = self.keys.lock().expect("keys");
        if req.method == "POST" {
            keys.push(
                req.headers
                    .iter()
                    .find(|(k, _)| k == "Idempotency-Key")
                    .expect("idempotency")
                    .1
                    .clone(),
            );
            if req.url.ends_with("/confirm") {
                let body: Value =
                    serde_json::from_slice(req.body.as_ref().expect("body")).expect("json");
                *id = body["orderId"].as_str().expect("id").into();
                if keys.len() == 1 {
                    return Err(OutboundError::Timeout);
                }
            }
        }
        let canceled = req.url.ends_with("/cancel");
        let now = format_iso8601_utc(unix_timestamp_ms());
        let p = json!({
            "orderId": *id,
            "paymentKey": "verified",
            "currency": "KRW",
            "status": if canceled{"CANCELED"}else{"DONE"},
            "totalAmount": 5000,
            "balanceAmount": if canceled{0}else{5000},
            "approvedAt": now,
            "method": "카드",
            "receipt": {"url":"https://user@example.org/"},
        });
        Ok(OutboundResponse {
            status: 200,
            headers: vec![],
            body: p.to_string().into_bytes().into(),
        })
    }
}

#[test]
fn orders_verify_provider_before_exposure_and_recover_after_failed_commit() {
    let mut config = base_config();
    config.supporter = Settings::from_env(|k| {
        Some(
            match k {
                "SUPPORTER_PAYMENTS_ENABLED" => "true",
                "TOSS_PAYMENTS_CLIENT_KEY" => "test_client",
                "TOSS_PAYMENTS_SECRET_KEY" => "test_secret",
                _ => return None,
            }
            .into(),
        )
    });
    let provider = Arc::new(Provider::default());
    let mut id = String::new();
    restart(config, provider.clone(), |c, db, admin, op, again| {
        let get = |c: &mut KeepAliveClient, path: &str| call(c, "", "GET", path, Value::Null, 200);
        if !again {
            let cfg = get(c, "/api/supporter-payments/config");
            assert_eq!(cfg["enabled"], true);
            assert!(!cfg.to_string().contains("secret"));
            call(c, "", "GET", ADMIN, Value::Null, 403);
            let settings = json!({"monthlyGoalAmount":10000,"publicWallEnabled":true});
            call(c, op, "POST", SETTINGS, settings.clone(), 403);
            call(c, admin, "POST", SETTINGS, settings, 201);
            call(c, "", "POST", ORDERS, json!({"amount":5000}), 400);
            let checkout = call(
                c,
                "",
                "POST",
                ORDERS,
                json!({
                    "amount": "5000",
                    "acceptedTerms": true,
                    "visibility": "name",
                    "supporterName": "  a  b ",
                    "message": "private",
                    "showAmount": true,
                }),
                201,
            );
            id = checkout["orderId"].as_str().expect("order id").into();
            let mut input = json!({"paymentKey":"verified","orderId":id,"amount":5001});
            call(c, "", "POST", CONFIRM, input.clone(), 400);
            input["amount"] = json!(5000);
            db.set_fail_next_writes(1);
            call(c, "", "POST", CONFIRM, input.clone(), 503);
            assert_eq!(get(c, &format!("{ORDERS}/{id}"))["status"], "READY");
            let verified = call(c, "", "POST", CONFIRM, input.clone(), 201);
            assert_eq!(verified["status"], "DONE");
            assert_eq!(verified["receiptUrl"], "");
            assert_eq!(call(c, "", "POST", CONFIRM, input, 201), verified);
            let keys = provider.keys.lock().expect("keys");
            assert_eq!(keys.len(), 2);
            assert_eq!(keys[0], keys[1]);
            drop(keys);
            call(
                c,
                "",
                "POST",
                WEBHOOK,
                json!({"data":{"orderId":id,"status":"CANCELED"}}),
                201,
            );
            for n in 0..9 {
                call(
                    c,
                    "",
                    "POST",
                    ORDERS,
                    json!({"website":"spam"}),
                    if n == 8 { 429 } else { 201 },
                );
            }
            return;
        }
        assert_eq!(get(c, &format!("{ORDERS}/{id}"))["status"], "DONE");
        assert_eq!(
            call(c, op, "GET", SETTINGS, Value::Null, 200)["monthlyGoalAmount"],
            10000
        );
        let wall = get(c, WALL);
        assert_eq!(wall[0]["displayName"], "a b");
        assert_eq!(wall[0]["message"], "");
        assert_eq!(
            get(c, "/api/supporter-payments/funding")["progressPercent"],
            50
        );
        let list = call(
            c,
            op,
            "GET",
            &format!("{ADMIN}?mode=test&q=private&status=DONE"),
            Value::Null,
            200,
        );
        assert_eq!(list["total"], 1);
        assert!(list["items"][0]["webhookVerifiedAt"].is_string());
        assert!(!list.to_string().contains("verified"));
        let row = format!("{ADMIN}/{}", list["items"][0]["id"].as_str().expect("id"));
        call(
            c,
            op,
            "POST",
            &format!("{row}/public-visibility"),
            json!({"hidden":true}),
            201,
        );
        assert_eq!(get(c, WALL), json!([]));
        call(c, op, "POST", &format!("{row}/resync"), Value::Null, 201);
        let cancel = format!("{row}/cancel");
        let reason = json!({"reason":"테스트"});
        call(c, op, "POST", &cancel, reason.clone(), 403);
        db.set_fail_next_writes(1);
        call(c, admin, "POST", &cancel, reason.clone(), 503);
        let canceled = call(c, admin, "POST", &cancel, reason, 201);
        assert_eq!(canceled["status"], "CANCELED");
        let keys = provider.keys.lock().expect("keys");
        assert_eq!(keys[2], keys[3]);
        assert_ne!(keys[1], keys[2]);
    });
}

#[test]
fn live_checkout_needs_both_policy_and_explicit_permission() {
    for (cost, allow) in [(true, false), (false, true)] {
        let mut cfg = base_config();
        cfg.supporter = Settings::from_env(|k| {
            Some(
                match k {
                    "SUPPORTER_PAYMENTS_ENABLED" => "true",
                    "TOSS_PAYMENTS_CLIENT_KEY" => "live_client",
                    "TOSS_PAYMENTS_SECRET_KEY" => "live_secret",
                    "PRODUCTION_INTEGRATION_COST_POLICY" if cost => "explicit-cost-enabled",
                    "PRODUCTION_TOSS_ALLOW_LIVE" if allow => "true",
                    _ => return None,
                }
                .into(),
            )
        });
        let (_app, server) = spawn_server(cfg);
        let mut c = KeepAliveClient::connect(server.addr());
        let public = call(
            &mut c,
            "",
            "GET",
            "/api/supporter-payments/config",
            Value::Null,
            200,
        );
        assert_eq!(public["disabledReason"], "live-disabled");
        assert!(public["mode"].is_null());
        assert!(public["clientKey"].is_null());
        call(
            &mut c,
            "",
            "POST",
            ORDERS,
            json!({"visibility":"anonymous","acceptedTerms":true,"amount":1000}),
            503,
        );
        drop(c);
        server.shutdown();
    }
}
