#![forbid(unsafe_code)]
//! 외부 결제 승인·조회·취소 결과의 신뢰 경계. 운영 모의 결제는 항상 차단한다.

use super::commerce::CommerceOrderRecord;
use crate::crypto::base64_encode;
use crate::http_types::percent_encode_component;
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::security_middleware::ApiError;
use serde_json::{json, Value};

#[derive(Clone, Default)]
pub struct Settings {
    client: String,
    secret: String,
    webhook_secret: String,
    mode: Option<&'static str>,
    enabled: bool,
    ready: bool,
    mock: bool,
}

impl std::fmt::Debug for Settings {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CommercePaymentSettings")
            .field("mode", &self.mode)
            .field("enabled", &self.enabled)
            .finish_non_exhaustive()
    }
}

impl Settings {
    pub fn from_env(get: impl Fn(&str) -> Option<String>) -> Self {
        let read = |key| get(key).unwrap_or_default().trim().to_owned();
        let first = |a, b| {
            let value = read(a);
            if value.is_empty() {
                read(b)
            } else {
                value
            }
        };
        let client = first("TOSS_PAYMENTS_CLIENT_KEY", "TOSS_CLIENT_KEY");
        let secret = first("TOSS_PAYMENTS_SECRET_KEY", "TOSS_SECRET_KEY");
        let mode_of = |key: &str| {
            if key.starts_with("test_") {
                Some("test")
            } else if key.starts_with("live_") {
                Some("live")
            } else {
                None
            }
        };
        let mode = mode_of(&client).filter(|mode| Some(*mode) == mode_of(&secret));
        let live_allowed = read("PRODUCTION_INTEGRATION_COST_POLICY") == "explicit-cost-enabled"
            && read("PRODUCTION_TOSS_ALLOW_LIVE") == "true";
        let ready = mode == Some("test") || mode == Some("live") && live_allowed;
        let enabled = read("COMMERCE_PAYMENTS_ENABLED").eq_ignore_ascii_case("true") && ready;
        let mock = client.is_empty()
            && secret.is_empty()
            && read("COMMERCE_MOCK_PAYMENTS_ENABLED").eq_ignore_ascii_case("true");
        Self {
            client,
            secret,
            webhook_secret: read("TOSS_WEBHOOK_SECRET"),
            mode,
            enabled,
            ready,
            mock,
        }
    }
    pub(super) fn provider(&self) -> &'static str {
        if self.client.is_empty() && self.secret.is_empty() {
            "mock"
        } else {
            "toss"
        }
    }
    pub(super) fn mode(&self) -> &'static str {
        if self.provider() == "mock" {
            "mock"
        } else {
            self.mode.unwrap_or("test")
        }
    }
    pub(super) fn checkout_enabled(&self, production: bool) -> bool {
        if self.provider() == "mock" {
            self.mock && !production
        } else {
            self.enabled && (!production || self.mode == Some("live"))
        }
    }
    pub(super) fn client_key(&self, production: bool) -> Option<String> {
        (self.provider() == "toss" && self.checkout_enabled(production))
            .then(|| self.client.clone())
    }
    pub(super) fn require_mock(&self, production: bool) -> Result<(), ApiError> {
        if self.mock && !production {
            Ok(())
        } else {
            Err(ApiError::forbidden("개발용 모의 결제를 사용할 수 없어요."))
        }
    }
    pub(super) fn verify_webhook_signature(&self, provided: &str) -> Result<(), ApiError> {
        // 결제 통지는 인증된 공급자 재조회로 검증하며, 설정된 서명도 반드시 일치해야 한다.
        if !self.webhook_secret.is_empty()
            && !crate::crypto::constant_time_eq(provided.as_bytes(), self.webhook_secret.as_bytes())
        {
            return Err(ApiError::unauthorized(
                None,
                "유효하지 않은 웹훅 서명이에요.",
            ));
        }
        Ok(())
    }
}

#[derive(Clone, Copy)]
pub(super) enum Action {
    Confirm,
    Query,
    Cancel,
}

pub(super) struct VerifiedPayment {
    pub payment_key: String,
    pub status: String,
    pub balance: u64,
    pub method: Option<String>,
    pub approved_at: Option<String>,
    pub provider_mode: Option<String>,
}

// Commerce와 membership wallet은 별도 CAS 원장이다. 단일 origin을
// 단일 writer 보증으로 간주하지 않는다. 기존 Nest authority는 이 경로를 호출하지 않는다.
pub(super) const NATIVE_PURCHASE_DISABLED_CODE: &str = "commerce_native_purchase_unavailable";
pub(super) const NATIVE_PURCHASE_DISABLED_REASON: &str =
    "안전한 결제 정산 전환을 준비 중이에요. 현재 새 유료 구매를 시작할 수 없어요.";

pub(super) fn require_new_native_purchase(production: bool) -> Result<(), ApiError> {
    if production {
        return Err(ApiError::new(
            503,
            json!({
                "code": NATIVE_PURCHASE_DISABLED_CODE,
                "message": NATIVE_PURCHASE_DISABLED_REASON,
            }),
        ));
    }
    Ok(())
}

pub(super) fn unavailable() -> ApiError {
    ApiError::new(
        503,
        json!({ "code": "commerce_provider_unavailable", "error": "결제 공급자 응답을 확인할 수 없어요. 결제 내역을 확인한 뒤 다시 시도해 주세요." }),
    )
}

fn request(
    settings: &Settings,
    client: &dyn OutboundHttpClient,
    path: &str,
    post: Option<(&str, Value)>,
) -> Result<Value, ApiError> {
    let auth = base64_encode(format!("{}:", settings.secret).as_bytes());
    let mut headers = vec![("Authorization".into(), format!("Basic {auth}"))];
    let body = post.map(|(id, data)| {
        headers.push(("Idempotency-Key".into(), id.into()));
        headers.push(("Content-Type".into(), "application/json".into()));
        data.to_string().into()
    });
    let res = client
        .execute(&OutboundRequest {
            method: if body.is_some() { "POST" } else { "GET" }.into(),
            url: format!("https://api.tosspayments.com/v1/payments/{path}"),
            headers,
            body,
            timeout_ms: 15000,
            max_response_bytes: 1048576,
        })
        .map_err(|_| unavailable())?;
    if !(200..300).contains(&res.status) {
        return Err(unavailable());
    }
    serde_json::from_slice(&res.body).map_err(|_| unavailable())
}

pub(super) fn verify_payment(
    settings: &Settings,
    client: &dyn OutboundHttpClient,
    production: bool,
    order: &CommerceOrderRecord,
    key: &str,
    action: Action,
) -> Result<VerifiedPayment, ApiError> {
    // A production native request may reconcile an existing charge, never create one.
    if production && matches!(action, Action::Confirm) {
        require_new_native_purchase(true)?;
    }
    if !settings.ready
        || (production && settings.mode != Some("live"))
        || (matches!(action, Action::Confirm) && !settings.enabled)
        || settings.provider() != "toss"
        || order.provider != "toss"
        || (order.provider_mode.as_deref() != settings.mode
            && !(order.provider_mode.is_none() && matches!(action, Action::Query)))
    {
        return Err(unavailable());
    }
    if key.is_empty()
        || key.len() > 200
        || matches!(key, "." | "..")
        || order
            .payment_key
            .as_deref()
            .is_some_and(|existing| existing != key)
    {
        return Err(ApiError::bad_request(
            "주문의 결제 식별자가 일치하지 않아요.",
        ));
    }
    let path = percent_encode_component(key);
    let idempotency = format!(
        "{}-{}",
        order.id,
        if matches!(action, Action::Cancel) {
            "cancel"
        } else {
            "confirm"
        }
    );
    let res = match action {
        Action::Confirm => request(
            settings,
            client,
            "confirm",
            Some((
                &idempotency,
                json!({ "orderId": order.id, "paymentKey": key, "amount": order.amount }),
            )),
        ),
        Action::Cancel => request(
            settings,
            client,
            &format!("{path}/cancel"),
            Some((&idempotency, json!({ "cancelReason": "마켓 주문 취소" }))),
        ),
        Action::Query => request(settings, client, &path, None),
    };
    // 승인/취소 응답 유실 시 동일 키로 인증된 상태만 재조회한다. 금액과 식별자가 모두 같아야 반영할 수 있다.
    let value = match res {
        Ok(value) => value,
        Err(_) if !matches!(action, Action::Query) => request(settings, client, &path, None)?,
        Err(err) => return Err(err),
    };
    if value["orderId"] != order.id
        || value["paymentKey"] != key
        || value["totalAmount"] != order.amount
        || value["currency"] != "KRW"
    {
        return Err(unavailable());
    }
    let status = value["status"]
        .as_str()
        .filter(|status| {
            matches!(
                *status,
                "READY"
                    | "IN_PROGRESS"
                    | "WAITING_FOR_DEPOSIT"
                    | "DONE"
                    | "CANCELED"
                    | "PARTIAL_CANCELED"
                    | "ABORTED"
                    | "EXPIRED"
            )
        })
        .ok_or_else(unavailable)?;
    let balance = value["balanceAmount"]
        .as_u64()
        .filter(|balance| *balance <= order.amount)
        .ok_or_else(unavailable)?;
    if (status == "DONE" && balance != order.amount)
        || (status == "CANCELED" && balance != 0)
        || (status == "PARTIAL_CANCELED" && (balance == 0 || balance >= order.amount))
    {
        return Err(unavailable());
    }
    if matches!(action, Action::Cancel) && status != "CANCELED" {
        return Err(unavailable());
    }
    Ok(VerifiedPayment {
        payment_key: key.to_string(),
        status: status.to_string(),
        balance,
        method: value["method"].as_str().map(str::to_string),
        approved_at: value["approvedAt"].as_str().map(str::to_string),
        provider_mode: settings.mode.map(str::to_string),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outbound_http::{OutboundError, OutboundResponse};

    fn test_settings() -> Settings {
        Settings::from_env(|key| match key {
            "TOSS_PAYMENTS_CLIENT_KEY" => Some("test_ck_fixture".into()),
            "TOSS_PAYMENTS_SECRET_KEY" => Some("test_sk_fixture".into()),
            "COMMERCE_PAYMENTS_ENABLED" => Some("true".into()),
            _ => None,
        })
    }

    #[test]
    fn mock_and_test_keys_never_enable_production_checkout() {
        assert!(!Settings::default().checkout_enabled(false));
        let mock = Settings::from_env(|key| {
            (key == "COMMERCE_MOCK_PAYMENTS_ENABLED").then(|| "true".into())
        });
        assert!(mock.checkout_enabled(false));
        assert!(!mock.checkout_enabled(true));
        assert!(mock.require_mock(true).is_err());
        let toss = test_settings();
        assert!(toss.checkout_enabled(false));
        assert!(!toss.checkout_enabled(true));
        let incomplete = Settings::from_env(|key| match key {
            "TOSS_PAYMENTS_CLIENT_KEY" => Some("live_ck_fixture".into()),
            "COMMERCE_PAYMENTS_ENABLED" => Some("true".into()),
            "COMMERCE_MOCK_PAYMENTS_ENABLED" => Some("true".into()),
            _ => None,
        });
        assert!(!incomplete.checkout_enabled(false));
        assert!(!incomplete.checkout_enabled(true));
    }

    #[test]
    fn legacy_order_is_readable_but_payment_mode_only_learned_by_authenticated_query() {
        struct Fake;
        impl OutboundHttpClient for Fake {
            fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
                assert_eq!(req.method, "GET");
                assert_eq!(
                    req.url,
                    "https://api.tosspayments.com/v1/payments/fixture-key"
                );
                Ok(OutboundResponse { status: 200, headers: vec![], body: json!({"orderId":"ord_old","paymentKey":"fixture-key","totalAmount":300,"balanceAmount":300,"currency":"KRW","status":"DONE"}).to_string().into() })
            }
        }
        let order: CommerceOrderRecord = serde_json::from_value(json!({"id":"ord_old","userId":"viewer","titleId":"pack","amount":300,"currency":"KRW","provider":"toss","status":"DONE","paymentKey":"fixture-key","idempotencyKey":null,"createdAt":"2026-12-01T00:00:00Z","updatedAt":"2026-12-01T00:00:00Z"})).expect("old order schema reads unchanged");
        assert!(!order.provider_verified);
        assert!(order.provider_mode.is_none());
        assert!(verify_payment(
            &test_settings(),
            &Fake,
            false,
            &order,
            "fixture-key",
            Action::Confirm
        )
        .is_err());
        let verified = verify_payment(
            &test_settings(),
            &Fake,
            false,
            &order,
            "fixture-key",
            Action::Query,
        )
        .unwrap();
        assert_eq!(verified.provider_mode.as_deref(), Some("test"));
        assert_eq!(verified.status, "DONE");
    }
}
