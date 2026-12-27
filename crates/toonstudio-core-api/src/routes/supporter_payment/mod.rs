//! 주문·결제 검증·후원 설정을 같은 암호화 WAL 원장에 보관한다.
mod pg17;
mod provider;
use super::{
    creator_studio_store::{no_store_json, parse_json},
    domain_store::{run_ledger, Ledger},
    CoreState,
};
use crate::{
    crypto::{
        format_iso8601_utc as iso, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms,
        utc_month_key,
    },
    http_types::{HttpMethod, HttpRequest, HttpResponse},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
pub use provider::Settings;
use provider::{Action, Toss};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashSet, net::IpAddr};
const ORDER_NAME: &str = "ToonStudio 운영비 후원";
const TERMS: &str = "supporter-operations-support-2026-09-18";
#[derive(Serialize, Deserialize)]
pub(super) struct Payments {
    orders: Vec<Order>,
    goal: i64,
    wall: bool,
    updated: u64,
}

impl Default for Payments {
    fn default() -> Self {
        Self {
            orders: vec![],
            goal: 300000,
            wall: true,
            updated: 0,
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Order {
    id: String,
    order_id: String,
    amount: i64,
    balance: i64,
    mode: String,
    status: String,
    name: String,
    message: String,
    named: bool,
    show_amount: bool,
    show_message: bool,
    hidden: bool,
    terms: String,
    confirm_id: String,
    cancel_id: String,
    key: Option<String>,
    reason: String,
    receipt: String,
    method: String,
    created: u64,
    updated: u64,
    approved: Option<u64>,
    canceled: Option<u64>,
    verified: Option<u64>,
}

fn valid_status(s: &str) -> bool {
    matches!(
        s,
        "READY"
            | "IN_PROGRESS"
            | "WAITING_FOR_DEPOSIT"
            | "DONE"
            | "CANCELED"
            | "PARTIAL_CANCELED"
            | "ABORTED"
            | "EXPIRED"
    )
}

fn valid_id(id: &str) -> bool {
    (6..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

impl Ledger for Payments {
    const NAME: &'static str = "supporter_payment";
    fn valid(&self) -> bool {
        let mut ids = HashSet::new();
        let mut orders = HashSet::new();
        let mut keys = HashSet::new();
        (0..=100000000).contains(&self.goal)
            && self.orders.iter().all(|o| {
                ids.insert(&o.id)
                    && orders.insert(&o.order_id)
                    && valid_id(&o.order_id)
                    && valid_status(&o.status)
                    && matches!(o.mode.as_str(), "live" | "test")
                    && (1000..=1000000).contains(&o.amount)
                    && (0..=o.amount).contains(&o.balance)
                    && o.key
                        .as_ref()
                        .is_none_or(|k| !k.is_empty() && keys.insert(k))
                    && !o.confirm_id.is_empty()
                    && !o.cancel_id.is_empty()
            })
    }
}

fn unavailable(msg: &str) -> ApiError {
    ApiError::new(
        503,
        json!({"statusCode":503,"error":"Service Unavailable","message":msg}),
    )
}

fn bad(msg: &str) -> ApiError {
    ApiError::bad_request(msg)
}

fn clean(v: &Value, max: usize) -> String {
    let mut n = 0;
    v.as_str()
        .unwrap_or_default()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take_while(|c| {
            n += c.len_utf16();
            n <= max
        })
        .collect()
}

fn number(v: &Value) -> Option<i64> {
    v.as_f64()
        .or_else(|| v.as_str()?.trim().parse().ok())
        .filter(|n| n.fract() == 0.)
        .map(|n| n as i64)
}

fn limit(req: &HttpRequest) -> usize {
    req.query_first("limit")
        .map(str::trim)
        .and_then(|s| {
            if s.is_empty() {
                Some(1.)
            } else {
                s.parse::<f64>().ok()
            }
        })
        .filter(|x| x.is_finite())
        .map_or(100, |x| x.clamp(1., 500.) as usize)
}

impl Order {
    fn done(&self) -> bool {
        matches!(self.status.as_str(), "DONE" | "PARTIAL_CANCELED")
    }

    fn view(&self, admin: bool) -> Value {
        let mut v = json!({
            "orderId": self.order_id,
            "amount": self.amount,
            "currency": "KRW",
            "mode": self.mode,
            "status": self.status,
            "receiptUrl": self.receipt,
            "method": self.method,
            "approvedAt": self.approved.map(iso),
            "canceledAt": self.canceled.map(iso),
        });
        if admin {
            if let (Some(map), Value::Object(fields)) = (
                v.as_object_mut(),
                json!({
                    "id": self.id,
                    "balanceAmount": self.balance,
                    "supporterName": self.name,
                    "visibility": if self.named{"name"}else{"anonymous"},
                    "showAmount": self.show_amount,
                    "showMessage": self.show_message,
                    "message": self.message,
                    "publicHidden": self.hidden,
                    "cancelReason": self.reason,
                    "webhookVerifiedAt": self.verified.map(iso),
                    "createdAt": iso(self.created),
                    "updatedAt": iso(self.updated),
                }),
            ) {
                map.extend(fields)
            }
        } else {
            v["canResync"] = json!(self.key.is_some())
        }
        v
    }
}

impl Payments {
    fn settings(&self) -> Value {
        json!({"id":"default","monthlyGoalAmount":self.goal,"publicWallEnabled":self.wall,"updatedAt":iso(self.updated)})
    }

    fn configure(&mut self, b: Value) -> Result<Value, ApiError> {
        if !b.is_object() {
            return Err(bad("운영비 후원 설정을 확인해 주세요."));
        }
        let invalid = || bad("월 목표 금액 또는 공개 후원자 벽 설정을 확인해 주세요.");
        let goal = number(&b["monthlyGoalAmount"])
            .filter(|v| (0..=100000000).contains(v))
            .ok_or_else(invalid)?;
        self.wall = b["publicWallEnabled"].as_bool().ok_or_else(invalid)?;
        self.goal = goal;
        self.updated = unix_timestamp_ms();
        Ok(self.settings())
    }

    fn funding(&self, mode: Option<&str>) -> Value {
        let month_of = |t| utc_month_key(t + 32400000);
        let month = month_of(unix_timestamp_ms());
        let mut amount = 0;
        let mut count = 0;
        for r in &self.orders {
            if r.done()
                && Some(r.mode.as_str()) == mode
                && r.approved.is_some_and(|t| month_of(t) == month)
            {
                amount += r.balance;
                count += 1;
            }
        }
        json!({
            "month": month,
            "goalAmount": self.goal,
            "supportedAmount": amount,
            "progressPercent": if self.goal==0{0}else{((amount*100+self.goal/2)/self.goal).min(999)},
            "supporterCount": count,
            "publicWallEnabled": self.wall,
            "mode": mode,
        })
    }

    fn supporters(&self, mode: Option<&str>, limit: usize) -> Value {
        let mut list: Vec<_> = self
            .orders
            .iter()
            .filter(|r| {
                self.wall
                    && r.done()
                    && Some(r.mode.as_str()) == mode
                    && r.named
                    && !r.hidden
                    && r.approved.is_some()
            })
            .collect();
        list.sort_by_key(|r| std::cmp::Reverse(r.approved));
        let rows = list
            .into_iter()
            .take(limit.min(24))
            .filter(|r| r.name.trim().encode_utf16().count() >= 2)
            .map(|r| {
                json!({
                    "displayName": r.name,
                    "amount": r.show_amount.then_some(r.balance),
                    "message": if r.show_message { &r.message } else { "" },
                    "supportedAt": r.approved.map(iso),
                })
            })
            .collect();
        Value::Array(rows)
    }

    fn list(&self, req: &HttpRequest) -> Result<Value, ApiError> {
        let status = req.query_first("status").unwrap_or_default();
        let mode = req.query_first("mode").unwrap_or_default();
        if !status.is_empty() && !valid_status(status) {
            return Err(bad("결제 상태 필터를 확인해 주세요."));
        }
        if !matches!(mode, "" | "test" | "live") {
            return Err(bad("결제 환경 필터를 확인해 주세요."));
        }
        let query = req
            .query_first("q")
            .unwrap_or_default()
            .trim()
            .chars()
            .take(80)
            .collect::<String>()
            .to_lowercase();
        let (mut amount, mut done, mut waiting, mut canceled, mut total) = (0, 0, 0, 0, 0);
        let mut items = vec![];
        let max = limit(req);
        for r in self
            .orders
            .iter()
            .rev()
            .filter(|r| mode.is_empty() || r.mode == mode)
        {
            if r.done() {
                amount += r.balance;
                done += 1;
            }
            waiting += i32::from(r.status == "WAITING_FOR_DEPOSIT");
            canceled += i32::from(r.status == "CANCELED");
            if (status.is_empty() || r.status == status)
                && (query.is_empty()
                    || [&r.order_id, &r.name, &r.message]
                        .iter()
                        .any(|s| s.to_lowercase().contains(&query)))
            {
                total += 1;
                if items.len() < max {
                    items.push(r.view(true))
                }
            }
        }
        Ok(
            json!({"items":items,"total":total,"summary":{"totalAmount":amount,"doneCount":done,"waitingCount":waiting,"canceledCount":canceled}}),
        )
    }

    fn create(&mut self, b: Value, cfg: &Settings) -> Result<Value, ApiError> {
        let (mode, client) = cfg
            .checkout()
            .ok_or_else(|| unavailable("운영비 후원 결제가 현재 활성화되어 있지 않아요."))?;
        if !b.is_object() {
            return Err(bad("후원 정보를 확인해 주세요."));
        }
        if !clean(&b["website"], 300).is_empty() {
            return Ok(json!({"received":true}));
        }
        let amount = number(&b["amount"])
            .filter(|n| (1000..=1000000).contains(n))
            .ok_or_else(|| bad("후원 금액 범위를 확인해 주세요."))?;
        let named = match b["visibility"].as_str() {
            Some("name") => true,
            Some("anonymous") => false,
            _ => return Err(bad("후원자 공개 설정을 확인해 주세요.")),
        };
        if b["acceptedTerms"] != true {
            return Err(bad("운영비 후원 및 환불 안내에 동의해 주세요."));
        }
        let name = if named {
            clean(&b["supporterName"], 80)
        } else {
            String::new()
        };
        if named && name.encode_utf16().count() < 2 {
            return Err(bad("공개할 후원자 이름을 2자 이상 입력해 주세요."));
        }
        let now = unix_timestamp_ms();
        if self
            .orders
            .iter()
            .filter(|r| r.created >= now - 600000)
            .nth(299)
            .is_some()
        {
            return Err(ApiError::new(
                429,
                json!({"statusCode":429,"message":"결제 요청이 많아요. 잠시 후 다시 시도해 주세요."}),
            ));
        }
        let order_id = format!("TS_SUPPORT_{}", random_uuid_v4().replace('-', ""));
        // 결제·취소 후 WAL 쓰기가 실패해도 재사용할 수 있도록 두 멱등키를 주문 시점에 저장한다.
        self.orders.push(Order {
            id: random_uuid_v4(),
            order_id: order_id.clone(),
            amount,
            balance: amount,
            mode: mode.into(),
            status: "READY".into(),
            name,
            message: clean(&b["message"], 500),
            named,
            show_amount: named && b["showAmount"] == true,
            show_message: named && b["showMessage"] == true,
            hidden: false,
            terms: TERMS.into(),
            confirm_id: random_uuid_v4(),
            cancel_id: random_uuid_v4(),
            key: None,
            reason: String::new(),
            receipt: String::new(),
            method: String::new(),
            created: now,
            updated: now,
            approved: None,
            canceled: None,
            verified: None,
        });
        Ok(
            json!({"orderId":order_id,"orderName":ORDER_NAME,"amount":amount,"currency":"KRW","mode":mode,"clientKey":client}),
        )
    }

    fn order(&mut self, id: &str) -> Result<&mut Order, ApiError> {
        if !valid_id(id) {
            return Err(bad("주문번호를 확인해 주세요."));
        }
        self.orders
            .iter_mut()
            .find(|r| r.order_id == id)
            .ok_or_else(|| ApiError::not_found("후원 주문을 찾을 수 없어요."))
    }

    fn confirm(&mut self, b: Value, toss: &Toss) -> Result<Value, ApiError> {
        if !b.is_object() {
            return Err(bad("결제 승인 정보를 확인해 주세요."));
        }
        let key = clean(&b["paymentKey"], 200);
        let id = clean(&b["orderId"], 64);
        if key.is_empty() {
            return Err(bad("결제 키를 확인해 주세요."));
        }
        if !valid_id(&id) {
            return Err(bad("주문번호를 확인해 주세요."));
        }
        let amount = number(&b["amount"])
            .filter(|n| *n > 0)
            .ok_or_else(|| bad("결제 금액을 확인해 주세요."))?;
        let used = self
            .orders
            .iter()
            .any(|r| r.order_id != id && r.key.as_ref() == Some(&key));
        let r = self.order(&id)?;
        if r.amount != amount {
            return Err(bad("결제 금액이 주문 금액과 일치하지 않아요."));
        }
        if used || r.key.as_ref().is_some_and(|v| v != &key) {
            return Err(bad("주문의 결제 키가 일치하지 않아요."));
        }
        if r.key.is_none()
            || !matches!(
                r.status.as_str(),
                "DONE" | "WAITING_FOR_DEPOSIT" | "CANCELED" | "PARTIAL_CANCELED"
            )
        {
            toss.reconcile(r, &key, Action::Confirm)?;
        }
        Ok(r.view(false))
    }

    fn webhook(&mut self, b: Value, toss: &Toss) -> Result<Value, ApiError> {
        let data = if b["data"].is_object() {
            &b["data"]
        } else {
            &b
        };
        let id = clean(&data["orderId"], 64);
        let key = clean(&data["paymentKey"], 200);
        let by_key = |r: &Order| !key.is_empty() && r.key.as_ref() == Some(&key);
        if id.is_empty() || valid_id(&id) {
            if let Some(row) = self
                .orders
                .iter_mut()
                .find(|r| by_key(r) || r.order_id == id)
            {
                let key = if key.is_empty() {
                    row.key.clone()
                } else {
                    Some(key)
                };
                if let Some(k) = key {
                    toss.reconcile(row, &k, Action::Query)?;
                }
            }
        }
        Ok(json!({"received":true}))
    }

    fn moderate(
        &mut self,
        id: &str,
        action: &str,
        b: Value,
        toss: &Toss,
    ) -> Result<Value, ApiError> {
        let reason = clean(&b["reason"], 200);
        let id = id.trim();
        if action == "cancel" {
            if reason.encode_utf16().count() < 2 {
                return Err(bad("환불 사유를 2자 이상 입력해 주세요."));
            }
            if id.is_empty() || id.encode_utf16().count() > 100 {
                return Err(bad("결제 ID를 확인해 주세요."));
            }
        }
        if action == "public-visibility" && !b["hidden"].is_boolean() {
            return Err(bad("공개 후원자 숨김 설정을 확인해 주세요."));
        }
        let r = self
            .orders
            .iter_mut()
            .find(|r| r.id == id)
            .ok_or_else(|| ApiError::not_found("후원 결제를 찾을 수 없어요."))?;
        match action {
            "public-visibility" => {
                r.hidden = b["hidden"] == true;
                r.updated = unix_timestamp_ms();
            }
            "resync" => {
                let k = r
                    .key
                    .clone()
                    .ok_or_else(|| bad("아직 결제 키가 없는 주문이에요."))?;
                toss.reconcile(r, &k, Action::Query)?;
            }
            "cancel" => {
                let k = r
                    .key
                    .clone()
                    .ok_or_else(|| bad("승인된 결제 키가 없어요."))?;
                if r.status == "CANCELED" {
                    return Ok(r.view(true));
                }
                if !matches!(r.status.as_str(), "DONE" | "WAITING_FOR_DEPOSIT") {
                    return Err(bad("현재 상태에서는 전액 취소할 수 없어요."));
                }
                if r.method == "가상계좌" && r.status == "DONE" {
                    return Err(bad("입금 완료 가상계좌는 환불계좌 확인이 필요해 Toss 결제관리에서 처리해 주세요."));
                }
                toss.reconcile(r, &k, Action::Cancel(&reason))?;
            }
            _ => return Err(ApiError::not_found("후원 경로를 찾을 수 없어요.")),
        }
        Ok(r.view(true))
    }
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    if state.config.is_pg17_domain_enabled("supporter-payment") {
        return pg17::handle(req, ctx, state, peer);
    }
    use HttpMethod::*;
    let admin = req.normalized_lower_path.starts_with("/api/admin/");
    let parts: Vec<_> = req
        .path
        .trim_end_matches('/')
        .split('/')
        .skip(if admin { 4 } else { 3 })
        .collect();
    let path = parts.as_slice();
    let cfg = &state.config.supporter;
    if admin {
        let actor = state
            .domain_actor(ctx)?
            .filter(|a| a.staff())
            .ok_or_else(|| ApiError::forbidden("운영자 권한이 필요해요."))?;
        if req.method == Post
            && matches!(path, ["settings"] | [_, "cancel"])
            && actor.role != "admin"
        {
            return Err(ApiError::new(
                403,
                json!({"error":"이 고위험 변경은 관리자만 실행할 수 있어요."}),
            ));
        }
    } else if req.method == Post && path == ["orders"] {
        state.order_limits.check(req, state, peer, 10, 600000)?;
    }
    if !state.storage.is_ready() {
        return Err(database_unavailable_503(Payments::NAME));
    }
    let toss = Toss {
        cfg,
        client: state.outbound.as_ref(),
    };
    let body = || {
        if req.body.is_empty() {
            Ok(Value::Null)
        } else {
            parse_json(req)
        }
    };
    let result = run_ledger(
        state,
        &state.payments,
        req.method.is_read_only(),
        |p| match (admin, &req.method, path) {
            (false, Get | Head, ["config"]) => Ok(cfg.public()),
            (false, Get | Head, ["funding"]) => Ok(p.funding(cfg.mode)),
            (false, Get | Head, ["supporters"]) => Ok(p.supporters(cfg.mode, limit(req))),
            (false, Get | Head, ["orders", id]) => Ok(p.order(id.trim())?.view(false)),
            (false, Post, ["orders"]) => p.create(body()?, cfg),
            (false, Post, ["confirm"]) => p.confirm(body()?, &toss),
            (false, Post, ["webhooks", "toss"]) => p.webhook(body()?, &toss),
            (true, Get | Head, []) => p.list(req),
            (true, Get | Head, ["settings"]) => Ok(p.settings()),
            (true, Post, ["settings"]) => p.configure(body()?),
            (true, Post, [id, action]) => p.moderate(id, action, body()?, &toss),
            _ => Err(ApiError::not_found("후원 경로를 찾을 수 없어요.")),
        },
    )?;
    Ok(no_store_json(
        if req.method == Post { 201 } else { 200 },
        &result,
    ))
}
