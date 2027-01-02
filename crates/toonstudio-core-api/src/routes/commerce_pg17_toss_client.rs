#![forbid(unsafe_code)]
//! PG17 `commerce` 라우트의 Toss 런타임 해석, 외부 HTTP 호출, 스냅샷 검증 및 mock 헬퍼.

use serde_json::{json, Value};
use url::Url;

use super::super::CoreState;
use super::{bad_request_code, coded_error, forbidden_code, provider_unavailable, CONFIRM_INVALID_MSG};
use crate::config::ServerConfig;
use crate::crypto::{base64_encode, format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::percent_encode_component;
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::pg_rw::commerce::{self as pg_commerce, CancelPrep, ConfirmPrep, TossPaymentSnapshot};
use crate::security_middleware::ApiError;

pub(super) const DEFAULT_TOSS_API_BASE: &str = "https://api.tosspayments.com";
const DEFAULT_TOSS_TIMEOUT_MS: u64 = 15_000;
const MAX_TOSS_RESPONSE_BYTES: usize = 1_048_576;

#[derive(Clone)]
pub(super) struct TossRuntime {
    client: String,
    secret: String,
    mode: Option<&'static str>,
    requested: bool,
    server_ready: bool,
    disabled_reason: Option<&'static str>,
    pub(super) api_base_url: String,
    timeout_ms: u64,
}

impl std::fmt::Debug for TossRuntime {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TossRuntime")
            .field("mode", &self.mode)
            .field("requested", &self.requested)
            .field("server_ready", &self.server_ready)
            .field("disabled_reason", &self.disabled_reason)
            .finish_non_exhaustive()
    }
}

impl TossRuntime {
    pub(super) fn from_process_env() -> Self { Self::from_env(|k| std::env::var(k).ok()) }
    pub(super) fn from_env(get: impl Fn(&str) -> Option<String>) -> Self {
        let read = |k: &str| get(k).unwrap_or_default().trim().to_owned();
        let first = |a: &str, b: &str| { let v = read(a); if v.is_empty() { read(b) } else { v } };
        let client = first("TOSS_PAYMENTS_CLIENT_KEY", "TOSS_CLIENT_KEY");
        let secret = first("TOSS_PAYMENTS_SECRET_KEY", "TOSS_SECRET_KEY");
        let mode_of = |k: &str| {
            if k.starts_with("test_") { Some("test") } else if k.starts_with("live_") { Some("live") } else { None }
        };
        let mode = mode_of(&client).filter(|m| Some(*m) == mode_of(&secret));
        let live_ok = read("PRODUCTION_INTEGRATION_COST_POLICY") == "explicit-cost-enabled"
            && read("PRODUCTION_TOSS_ALLOW_LIVE") == "true";
        let server_ready = mode == Some("test") || (mode == Some("live") && live_ok);
        let requested = read("COMMERCE_PAYMENTS_ENABLED").eq_ignore_ascii_case("true");
        let disabled_reason = if !requested { Some("commerce-payments-disabled") }
            else if client.is_empty() || secret.is_empty() { Some("missing-keys") }
            else if mode_of(&client).is_none() || mode_of(&secret).is_none() { Some("invalid-keys") }
            else if mode.is_none() { Some("key-mode-mismatch") }
            else if !server_ready { Some("live-disabled") }
            else { None };
        let api_base_url = Url::parse(&read("TOSS_PAYMENTS_API_BASE_URL")).ok()
            .filter(|u| u.scheme() == "https" && u.host_str().is_some()
                && u.username().is_empty() && u.password().is_none() && u.query().is_none() && u.fragment().is_none())
            .map(|u| u.as_str().trim_end_matches('/').to_owned())
            .unwrap_or_else(|| DEFAULT_TOSS_API_BASE.to_owned());
        let timeout_ms = read("PRODUCTION_INTEGRATION_TIMEOUT_MS").parse::<f64>().ok()
            .filter(|n| n.is_finite()).map_or(DEFAULT_TOSS_TIMEOUT_MS, |n| n.clamp(1_000.0, 60_000.0) as u64);
        Self { client, secret, mode, requested, server_ready, disabled_reason, api_base_url, timeout_ms }
    }
    pub(super) fn ready_for_order(&self, prod: bool, order_mode: &str, require_enabled: bool) -> bool {
        self.server_ready && (!require_enabled || self.requested)
            && (!prod || self.mode == Some("live")) && self.mode == Some(order_mode)
    }
    fn has_env_keys(&self) -> bool { !self.client.is_empty() || !self.secret.is_empty() }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct ProviderRuntimeView {
    pub(super) provider_mode: Option<&'static str>,
    pub(super) checkout_enabled: bool,
    pub(super) disabled_reason: Option<&'static str>,
    pub(super) client_key: Option<String>,
}

pub(super) fn resolve_provider_runtime(provider: &str, config: &ServerConfig) -> ProviderRuntimeView {
    let prod = config.is_production();
    if provider == "mock" {
        let ok = !prod && config.commerce_payment.provider() == "mock" && config.commerce_payment.checkout_enabled(false);
        return ProviderRuntimeView { provider_mode: ok.then_some("mock"), checkout_enabled: ok, disabled_reason: (!ok).then_some("mock-disabled"), client_key: None };
    }
    if provider != "toss" {
        return ProviderRuntimeView { provider_mode: None, checkout_enabled: false, disabled_reason: Some("provider-not-ready"), client_key: None };
    }
    let s = &config.commerce_payment;
    if s.provider() == "toss" && s.checkout_enabled(prod) {
        return ProviderRuntimeView { provider_mode: Some(s.mode()), checkout_enabled: true, disabled_reason: None, client_key: s.client_key(prod) };
    }
    let env_rt = TossRuntime::from_process_env();
    let provider_mode = env_rt.mode.or_else(|| (s.provider() == "toss" && !env_rt.has_env_keys()).then_some(s.mode()));
    let disabled_reason = if prod && provider_mode == Some("test") { Some("live-disabled") }
        else if s.provider() == "toss" && !env_rt.has_env_keys() { Some("commerce-payments-disabled") }
        else { env_rt.disabled_reason.or(Some("provider-not-ready")) };
    ProviderRuntimeView { provider_mode, checkout_enabled: false, disabled_reason, client_key: None }
}

fn is_valid_toss_key(key: &str) -> bool { !key.is_empty() && key.len() <= 200 && !key.contains('\0') && !matches!(key, "." | "..") }

enum TossHttpError { Rejected4xx, RetryableOrUnavailable }

fn toss_request_json_raw(toss: &TossRuntime, outbound: &dyn OutboundHttpClient, path: &str, post: Option<(&str, Value)>) -> Result<Value, TossHttpError> {
    let auth = base64_encode(format!("{}:", toss.secret).as_bytes());
    let mut headers = vec![("Authorization".into(), format!("Basic {auth}"))];
    let body = post.map(|(idem, data)| {
        headers.push(("Idempotency-Key".into(), idem.into()));
        headers.push(("Content-Type".into(), "application/json".into()));
        data.to_string().into()
    });
    let res = outbound.execute(&OutboundRequest {
        method: if body.is_some() { "POST" } else { "GET" }.into(),
        url: format!("{}/v1/payments/{path}", toss.api_base_url),
        headers, body, timeout_ms: toss.timeout_ms, max_response_bytes: MAX_TOSS_RESPONSE_BYTES,
    }).map_err(|_| TossHttpError::RetryableOrUnavailable)?;
    if (400..500).contains(&res.status) && res.status != 429 { return Err(TossHttpError::Rejected4xx); }
    if !(200..300).contains(&res.status) { return Err(TossHttpError::RetryableOrUnavailable); }
    serde_json::from_slice(&res.body).map_err(|_| TossHttpError::RetryableOrUnavailable)
}

fn toss_request_json(toss: &TossRuntime, outbound: &dyn OutboundHttpClient, path: &str, post: Option<(&str, Value)>) -> Result<Value, ApiError> {
    toss_request_json_raw(toss, outbound, path, post).map_err(|_| provider_unavailable())
}

pub(super) fn parse_toss_snapshot(val: &Value, order_id: &str, payment_key: &str, amount: u64) -> Result<TossPaymentSnapshot, ApiError> {
    let ok = val.get("orderId").and_then(Value::as_str) == Some(order_id)
        && val.get("paymentKey").and_then(Value::as_str) == Some(payment_key)
        && val.get("totalAmount").and_then(Value::as_u64) == Some(amount)
        && val.get("currency").and_then(Value::as_str) == Some(pg_commerce::COMMERCE_CURRENCY);
    if !ok {
        return Err(coded_error(502, "Bad Gateway", "commerce_provider_payload_mismatch", "결제 공급자 응답과 서버 주문이 일치하지 않아요."));
    }
    let status = val.get("status").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or_else(provider_unavailable)?;
    Ok(TossPaymentSnapshot {
        payment_key: payment_key.to_string(), order_id: order_id.to_string(), status: status.to_string(),
        currency: pg_commerce::COMMERCE_CURRENCY.to_string(), total_amount: amount,
        balance_amount: val.get("balanceAmount").and_then(Value::as_u64),
        method: val.get("method").and_then(Value::as_str).map(str::to_string),
        receipt_url: val.get("receipt").and_then(|r| r.get("url")).and_then(Value::as_str).map(str::to_string),
        approved_at: val.get("approvedAt").and_then(Value::as_str).map(str::to_string),
        canceled_at: val.get("cancels").and_then(Value::as_array).and_then(|a| a.last())
            .and_then(|c| c.get("canceledAt")).and_then(Value::as_str).map(str::to_string),
    })
}

pub(super) fn confirm_toss_payment(toss: &TossRuntime, outbound: &dyn OutboundHttpClient, prep: &ConfirmPrep, key: &str) -> Result<TossPaymentSnapshot, ApiError> {
    if !is_valid_toss_key(key) { return Err(bad_request_code("commerce_confirm_invalid", CONFIRM_INVALID_MSG)); }
    let encoded = percent_encode_component(key);
    let payload = json!({ "paymentKey": key, "orderId": prep.order_id, "amount": prep.amount });
    let val = toss_request_json(toss, outbound, "confirm", Some((&prep.confirm_idempotency_key, payload)))
        .or_else(|_| toss_request_json(toss, outbound, &encoded, None))?;
    parse_toss_snapshot(&val, &prep.order_id, key, prep.amount as u64)
}

pub(super) fn query_toss_payment(toss: &TossRuntime, outbound: &dyn OutboundHttpClient, order_id: &str, amount: u64, key: &str) -> Result<TossPaymentSnapshot, ApiError> {
    if !is_valid_toss_key(key) { return Err(provider_unavailable()); }
    let val = toss_request_json(toss, outbound, &percent_encode_component(key), None)?;
    parse_toss_snapshot(&val, order_id, key, amount)
}

pub(super) fn cancel_toss_payment(toss: &TossRuntime, outbound: &dyn OutboundHttpClient, prep: &CancelPrep, key: &str) -> Result<TossPaymentSnapshot, ApiError> {
    if !is_valid_toss_key(key) { return Err(provider_unavailable()); }
    let encoded = percent_encode_component(key);
    let val = match toss_request_json_raw(toss, outbound, &format!("{encoded}/cancel"), Some((&prep.cancel_idempotency_key, json!({ "cancelReason": prep.cancel_reason })))) {
        Ok(v) => v,
        Err(TossHttpError::Rejected4xx) => return Err(bad_request_code("commerce_cancel_rejected", "결제 공급자에서 취소 요청이 거부됐어요.")),
        Err(TossHttpError::RetryableOrUnavailable) => toss_request_json(toss, outbound, &encoded, None)?,
    };
    let snap = parse_toss_snapshot(&val, &prep.order_id, key, prep.amount as u64)?;
    if snap.status != "CANCELED" { return Err(provider_unavailable()); }
    Ok(snap)
}

pub(super) fn mock_snapshot(order_id: &str, payment_key: &str, amount: u64, status: &str, balance: u64) -> TossPaymentSnapshot {
    let now = format_iso8601_utc(unix_timestamp_ms());
    TossPaymentSnapshot {
        payment_key: payment_key.into(), order_id: order_id.into(), status: status.into(),
        currency: pg_commerce::COMMERCE_CURRENCY.into(), total_amount: amount, balance_amount: Some(balance),
        method: Some("mock".into()), receipt_url: None,
        approved_at: (status == "DONE").then(|| now.clone()), canceled_at: (status == "CANCELED").then_some(now),
    }
}

pub(super) fn check_mock_access(core: &CoreState, stored: Option<&str>, supplied: &str) -> Result<(), ApiError> {
    core.config.commerce_payment.require_mock(core.config.is_production())?;
    if stored != Some(supplied) { return Err(forbidden_code("commerce_mock_payment_forbidden", "개발용 모의 결제를 사용할 수 없어요.")); }
    Ok(())
}
