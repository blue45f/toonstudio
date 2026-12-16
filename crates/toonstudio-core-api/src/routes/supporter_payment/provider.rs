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
    pub(super) fn reconcile(
        &self,
        row: &mut Order,
        key: &str,
        action: Action,
    ) -> Result<(), ApiError> {
        if !self.cfg.ready || self.cfg.mode != Some(&row.mode) {
            return Err(unavailable(
                "결제 제공자 설정이 주문 환경과 일치하지 않아요.",
            ));
        }
        let mismatch = || unavailable("결제 응답을 확인할 수 없어요.");
        if matches!(key, "" | "." | "..") || row.key.as_deref().is_some_and(|s| s != key) {
            return Err(mismatch());
        }
        let path = percent_encode_component(key);
        // 시간 초과는 결제 거절이 아니다. 인증된 재조회 결과로만 상태를 맞춘다.
        let query = || {
            self.request(&path, None).map_err(|_| {
                unavailable("결제 승인 결과를 확인하고 있어요. 잠시 후 다시 시도해 주세요.")
            })
        };
        let result = match action {
            Action::Confirm => self.request(
                "confirm",
                Some((
                    &row.confirm_id,
                    json!({"orderId":row.order_id,"paymentKey":key,"amount":row.amount}),
                )),
            ),
            Action::Cancel(reason) => self.request(
                &format!("{path}/cancel"),
                Some((&row.cancel_id, json!({"cancelReason":reason}))),
            ),
            Action::Query => self.request(&path, None),
        };
        let p = match result {
            Ok(v) => v,
            Err(_) if matches!(action, Action::Query) => {
                return Err(unavailable("결제 상태를 확인할 수 없어요."))
            }
            Err(Failure::Uncertain) => query()?,
            Err(Failure::Rejected) => {
                return Err(ApiError::bad_request(
                    if matches!(action, Action::Confirm) {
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
        if p["orderId"] != row.order_id || p["totalAmount"] != row.amount || p["currency"] != "KRW"
        {
            return Err(mismatch());
        }
        let date = |v: &Value| {
            v.as_str()
                .and_then(parse_iso8601_ms)
                .and_then(|t| u64::try_from(t).ok())
        };
        row.key = Some(key.into());
        row.status = status.into();
        row.balance = p["balanceAmount"]
            .as_i64()
            .unwrap_or(row.amount)
            .clamp(0, row.amount);
        row.method = p["method"].as_str().unwrap_or_default().into();
        row.receipt = p["receipt"]["url"]
            .as_str()
            .and_then(|s| Url::parse(s).ok())
            .filter(|u| u.scheme() == "https" && u.username().is_empty() && u.password().is_none())
            .map(String::from)
            .unwrap_or_default();
        row.approved = date(&p["approvedAt"]);
        row.canceled = p["cancels"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|c| date(&c["canceledAt"]))
            .max();
        row.updated = unix_timestamp_ms();
        match action {
            Action::Cancel(reason) => row.reason = reason.into(),
            Action::Query => row.verified = Some(row.updated),
            Action::Confirm => {}
        }
        Ok(())
    }
}
