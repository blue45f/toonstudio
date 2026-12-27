use super::*;
use crate::{
    crypto::base64_encode,
    http_types::percent_encode_component,
    outbound_http::{OutboundHttpClient, OutboundRequest},
};
use url::Url;
#[derive(Clone)]
pub struct Settings {
    pub(super) mode: Option<&'static str>,
    reason: Option<&'static str>,
    client: String,
    secret: String,
    ready: bool,
    url: String,
    timeout: u64,
}

impl std::fmt::Debug for Settings {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Settings")
            .field("mode", &self.mode)
            .field("disabled", &self.reason)
            .finish_non_exhaustive()
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self::from_env(|_| None)
    }
}

impl Settings {
    pub fn from_env(get: impl Fn(&str) -> Option<String>) -> Self {
        let read = |k: &str| get(k).unwrap_or_default().trim().to_owned();
        let client = read("TOSS_PAYMENTS_CLIENT_KEY");
        let secret = read("TOSS_PAYMENTS_SECRET_KEY");
        let key_mode = |s: &str| {
            if s.starts_with("test_") {
                Some("test")
            } else if s.starts_with("live_") {
                Some("live")
            } else {
                None
            }
        };
        let live = get("PRODUCTION_INTEGRATION_COST_POLICY").as_deref()
            == Some("explicit-cost-enabled")
            && get("PRODUCTION_TOSS_ALLOW_LIVE").as_deref() == Some("true");
        let mode = key_mode(&client).filter(|m| Some(*m) == key_mode(&secret));
        let ready = mode == Some("test") || mode == Some("live") && live;
        let reason = if !read("SUPPORTER_PAYMENTS_ENABLED").eq_ignore_ascii_case("true") {
            Some("disabled")
        } else if client.is_empty() || secret.is_empty() {
            Some("missing-keys")
        } else if key_mode(&client).is_none() || key_mode(&secret).is_none() {
            Some("invalid-keys")
        } else if mode.is_none() {
            Some("key-mode-mismatch")
        } else if !ready {
            Some("live-disabled")
        } else {
            None
        };
        let url = Url::parse(&read("TOSS_PAYMENTS_API_BASE_URL"))
            .ok()
            .filter(|u| {
                u.scheme() == "https"
                    && u.username().is_empty()
                    && u.password().is_none()
                    && u.query().is_none()
                    && u.fragment().is_none()
            })
            .map(|u| u.as_str().trim_end_matches('/').to_owned())
            .unwrap_or_else(|| "https://api.tosspayments.com".into());
        let timeout = read("PRODUCTION_INTEGRATION_TIMEOUT_MS")
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite())
            .map_or(15000, |n| n.clamp(1000., 60000.) as u64);
        Self {
            mode,
            reason,
            ready,
            secret,
            client,
            url,
            timeout,
        }
    }
    pub(super) fn checkout(&self) -> Option<(&str, &str)> {
        self.mode
            .filter(|_| self.reason.is_none())
            .map(|m| (m, self.client.as_str()))
    }
    pub(super) fn public(&self) -> Value {
        let checkout = self.checkout();
        json!({
            "enabled": checkout.is_some(),
            "mode": checkout.map(|c|c.0),
            "clientKey": checkout.map(|c|c.1),
            "disabledReason": self.reason,
            "currency": "KRW",
            "minAmount": 1000,
            "maxAmount": 1000000,
            "presets": [3000,5000,10000,30000],
            "orderName": ORDER_NAME,
        })
    }
}

pub(super) struct Toss<'a> {
    pub cfg: &'a Settings,
    pub client: &'a dyn OutboundHttpClient,
}

#[derive(Clone, Copy)]
pub(super) enum Action<'a> {
    Confirm,
    Cancel(&'a str),
    Query,
}

pub(super) struct ReconcileParams<'a> {
    pub order_id: &'a str,
    pub amount: i64,
    pub mode: &'a str,
    pub existing_key: Option<&'a str>,
    pub confirm_id: &'a str,
    pub cancel_id: &'a str,
    pub key: &'a str,
    pub action: Action<'a>,
}

pub(super) struct VerifiedPayment {
    pub payment_key: String,
    pub order_id: String,
    pub status: String,
    pub currency: String,
    pub total_amount: i64,
    pub balance_amount: i64,
    pub method: String,
    pub receipt_url: String,
    pub approved_at_ms: Option<u64>,
    pub canceled_at_ms: Option<u64>,
}

enum Failure {
    Rejected,
    Uncertain,
}

impl Toss<'_> {
    fn request(&self, path: &str, post: Option<(&str, Value)>) -> Result<Value, Failure> {
        let auth = base64_encode(format!("{}:", self.cfg.secret).as_bytes());
        let mut headers = vec![("Authorization".into(), format!("Basic {auth}"))];
        let body = post.map(|(id, data)| {
            headers.push(("Idempotency-Key".into(), id.into()));
            headers.push(("Content-Type".into(), "application/json".into()));
            data.to_string().into()
        });
        let r = self
            .client
            .execute(&OutboundRequest {
                url: format!("{}/v1/payments/{path}", self.cfg.url),
                method: if body.is_some() { "POST" } else { "GET" }.into(),
                body,
                headers,
                timeout_ms: self.cfg.timeout,
                max_response_bytes: 1048576,
            })
            .map_err(|_| Failure::Uncertain)?;
        if !(200..300).contains(&r.status) {
            return Err(if (400..500).contains(&r.status) && r.status != 429 {
                Failure::Rejected
            } else {
                Failure::Uncertain
            });
        }
        serde_json::from_slice(&r.body).map_err(|_| Failure::Uncertain)
    }
    pub(super) fn fetch_verified(
        &self,
        params: ReconcileParams<'_>,
    ) -> Result<VerifiedPayment, ApiError> {
        if !self.cfg.ready || self.cfg.mode != Some(params.mode) {
            return Err(unavailable(
                "결제 제공자 설정이 주문 환경과 일치하지 않아요.",
            ));
        }
        let mismatch = || unavailable("결제 응답을 확인할 수 없어요.");
        let key = params.key;
        if matches!(key, "" | "." | "..") || params.existing_key.is_some_and(|s| s != key) {
            return Err(mismatch());
        }
        let path = percent_encode_component(key);
        // 시간 초과는 결제 거절이 아니다. 인증된 재조회 결과로만 상태를 맞춘다.
        let query = || {
            self.request(&path, None).map_err(|_| {
                unavailable("결제 승인 결과를 확인하고 있어요. 잠시 후 다시 시도해 주세요.")
            })
        };
        let result = match params.action {
            Action::Confirm => self.request(
                "confirm",
                Some((
                    params.confirm_id,
                    json!({"orderId": params.order_id, "paymentKey": key, "amount": params.amount}),
                )),
            ),
            Action::Cancel(reason) => self.request(
                &format!("{path}/cancel"),
                Some((params.cancel_id, json!({"cancelReason": reason}))),
            ),
            Action::Query => self.request(&path, None),
        };
        let p = match result {
            Ok(v) => v,
            Err(_) if matches!(params.action, Action::Query) => {
                return Err(unavailable("결제 상태를 확인할 수 없어요."))
            }
            Err(Failure::Uncertain) => query()?,
            Err(Failure::Rejected) => {
                return Err(ApiError::bad_request(
                    if matches!(params.action, Action::Confirm) {
                        "결제 승인에 실패했어요. 결제 상태를 확인해 주세요."
                    } else {
                        "결제 취소에 실패했어요. Toss 결제 상태를 확인해 주세요."
                    },
                ))
            }
        };
        if p["paymentKey"] != key {
            return Err(ApiError::bad_request("결제 응답을 확인할 수 없어요."));
        }
        let status = p["status"]
            .as_str()
            .filter(|s| valid_status(s))
            .ok_or_else(mismatch)?;
        if p["orderId"] != params.order_id
            || p["totalAmount"] != params.amount
            || p["currency"] != "KRW"
        {
            return Err(mismatch());
        }
        let date = |v: &Value| {
            v.as_str()
                .and_then(parse_iso8601_ms)
                .and_then(|t| u64::try_from(t).ok())
        };
        let balance_amount = p["balanceAmount"]
            .as_i64()
            .filter(|&v| (0..=params.amount).contains(&v))
            .ok_or_else(mismatch)?;
        let receipt_url = p["receipt"]["url"]
            .as_str()
            .and_then(|s| Url::parse(s).ok())
            .filter(|u| u.scheme() == "https" && u.username().is_empty() && u.password().is_none())
            .map(String::from)
            .unwrap_or_default();
        Ok(VerifiedPayment {
            payment_key: key.into(),
            order_id: params.order_id.into(),
            status: status.into(),
            currency: "KRW".into(),
            total_amount: params.amount,
            balance_amount,
            method: p["method"].as_str().unwrap_or_default().into(),
            receipt_url,
            approved_at_ms: date(&p["approvedAt"]),
            canceled_at_ms: p["cancels"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|c| date(&c["canceledAt"]))
                .max(),
        })
    }
    pub(super) fn fetch_snapshot(
        &self,
        params: ReconcileParams<'_>,
    ) -> Result<crate::pg_rw::supporter_payment::TossPaymentSnapshot, ApiError> {
        let verified = self.fetch_verified(params)?;
        let total_amount = i32::try_from(verified.total_amount)
            .map_err(|_| unavailable("결제 응답을 확인할 수 없어요."))?;
        let balance_amount = i32::try_from(verified.balance_amount).ok();
        Ok(crate::pg_rw::supporter_payment::TossPaymentSnapshot {
            payment_key: verified.payment_key,
            order_id: verified.order_id,
            status: verified.status,
            currency: verified.currency,
            total_amount,
            balance_amount,
            method: (!verified.method.is_empty()).then_some(verified.method),
            receipt_url: (!verified.receipt_url.is_empty()).then_some(verified.receipt_url),
            approved_at_ms: verified
                .approved_at_ms
                .and_then(|ms| i64::try_from(ms).ok()),
            canceled_at_ms: verified
                .canceled_at_ms
                .and_then(|ms| i64::try_from(ms).ok()),
        })
    }
    pub(super) fn reconcile(
        &self,
        row: &mut Order,
        key: &str,
        action: Action,
    ) -> Result<(), ApiError> {
        let verified = self.fetch_verified(ReconcileParams {
            order_id: &row.order_id,
            amount: row.amount,
            mode: &row.mode,
            existing_key: row.key.as_deref(),
            confirm_id: &row.confirm_id,
            cancel_id: &row.cancel_id,
            key,
            action,
        })?;
        row.key = Some(verified.payment_key);
        row.status = verified.status;
        row.balance = verified.balance_amount;
        row.method = verified.method;
        row.receipt = verified.receipt_url;
        row.approved = verified.approved_at_ms;
        row.canceled = verified.canceled_at_ms;
        row.updated = unix_timestamp_ms();
        match action {
            Action::Cancel(reason) => row.reason = reason.into(),
            Action::Query => row.verified = Some(row.updated),
            Action::Confirm => {}
        }
        Ok(())
    }
}
