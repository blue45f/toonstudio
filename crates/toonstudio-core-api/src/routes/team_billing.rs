//! 팀 구독은 수동 장부 기록이다. Toss 결제와 자동 반복 청구는 하지 않는다.
use super::{
    creator_studio_store::{no_store_json, parse_json},
    domain_store::{run_ledger, Ledger},
    CoreState,
};
use crate::{
    crypto::{format_iso8601_utc as iso, next_month_ms, random_uuid_v4, unix_timestamp_ms},
    http_types::{HttpMethod, HttpRequest, HttpResponse},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Tier {
    id: &'static str,
    name: &'static str,
    monthly_price_krw: u32,
    storage_gb: Option<u32>,
    seat_cap: Option<u8>,
}

const TIERS: [Tier; 4] = [
    Tier {
        id: "personal",
        name: "개인 구독",
        monthly_price_krw: 9900,
        storage_gb: Some(20),
        seat_cap: Some(1),
    },
    Tier {
        id: "team5",
        name: "팀 5석",
        monthly_price_krw: 29000,
        storage_gb: Some(80),
        seat_cap: Some(5),
    },
    Tier {
        id: "team15",
        name: "팀 15석",
        monthly_price_krw: 79000,
        storage_gb: Some(250),
        seat_cap: Some(15),
    },
    Tier {
        id: "studio",
        name: "제작사",
        monthly_price_krw: 990000,
        storage_gb: None,
        seat_cap: None,
    },
];
fn tier(id: &str) -> Option<&'static Tier> {
    TIERS.iter().find(|t| t.id == id)
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Subscriptions(BTreeMap<String, Subscription>);
#[derive(Serialize, Deserialize)]
struct Subscription {
    tier: String,
    seats: u8,
    status: String,
    failed: u8,
    next: Option<u64>,
    retry: Option<u64>,
    cancelled: Option<u64>,
    charges: Vec<Charge>,
    created: u64,
    updated: u64,
}

#[derive(Serialize, Deserialize)]
struct Charge {
    id: String,
    amount: u32,
    at: u64,
}

impl Charge {
    fn view(&self) -> Value {
        json!({
            "orderId": self.id,
            "orderName": "ToonStudio 팀 요금제 월 이용료(장부)",
            "amount": self.amount,
            "currency": "KRW",
            "status": "DONE",
            "paymentKey": null,
            "method": "ledger",
            "receiptUrl": "",
            "failureCode": "",
            "approvedAt": iso(self.at),
            "refundedAt": null,
            "createdAt": iso(self.at),
        })
    }
}

fn valid_org(org: &str) -> bool {
    (1..=100).contains(&org.len())
        && org
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
}

impl Ledger for Subscriptions {
    const NAME: &'static str = "team_subscription_billing";
    fn valid(&self) -> bool {
        let mut ids = HashSet::new();
        self.0.iter().all(|(org, r)| {
            valid_org(org)
                && tier(&r.tier).is_some_and(|t| t.seat_cap.is_none_or(|n| n == r.seats))
                && (1..=100).contains(&r.seats)
                && r.failed <= 3
                && matches!(
                    r.status.as_str(),
                    "active" | "past_due" | "suspended" | "cancelled"
                )
                && (r.status == "cancelled") == r.cancelled.is_some()
                && (r.status == "past_due") == r.retry.is_some()
                && r.charges.iter().all(|c| {
                    c.amount > 0 && ids.insert(&c.id) && c.id.starts_with("TS_TEAM_LEDGER_")
                })
        })
    }
}

fn view(org: &str, r: Option<&Subscription>, mode: &str) -> Value {
    let t = r.and_then(|s| tier(&s.tier));
    let paid = mode == "paid";
    json!({
        "organizationId": org,
        "status": r.map_or("none",|s|s.status.as_str()),
        "tierId": t.map(|t|t.id),
        "tierName": t.map(|t|t.name),
        "seatCount": r.map(|s|s.seats),
        "monthlyAmountKrw": t.map(|t|t.monthly_price_krw),
        "storageGb": t.and_then(|t|t.storage_gb),
        "seatCap": t.and_then(|t|t.seat_cap),
        "billingMode": mode,
        "failedAttempts": r.map_or(0,|s|s.failed),
        "nextBillingAt": r.and_then(|s|s.next).map(iso),
        "nextRetryAt": r.and_then(|s|s.retry).map(iso),
        "lastChargeAt": r.and_then(|s|s.charges.last()).map(|c|iso(c.at)),
        "cancelledAt": r.and_then(|s|s.cancelled).map(iso),
        "recurringSupported": paid,
        "disabledReason": (!paid).then_some("free-mode"),
    })
}

impl Subscriptions {
    fn assign(&mut self, org: &str, b: Value) -> Result<(), ApiError> {
        let t = b["tierId"]
            .as_str()
            .and_then(tier)
            .ok_or_else(|| ApiError::bad_request("요금제를 확인해 주세요."))?;
        let existing = self.0.remove(org);
        let now = unix_timestamp_ms();
        let seats = t
            .seat_cap
            .or_else(|| {
                b["seatCount"]
                    .as_f64()
                    .filter(|n| n.fract() == 0. && (1.0..=100.).contains(n))
                    .map(|n| n as u8)
            })
            .unwrap_or_else(|| existing.as_ref().map_or(1, |s| s.seats));
        self.0.insert(
            org.into(),
            Subscription {
                tier: t.id.into(),
                seats,
                status: "active".into(),
                failed: 0,
                next: Some(next_month_ms(now)),
                retry: None,
                cancelled: None,
                created: existing.as_ref().map_or(now, |r| r.created),
                updated: now,
                charges: existing.map(|r| r.charges).unwrap_or_default(),
            },
        );
        Ok(())
    }

    fn record(&mut self, org: &str) -> Result<&mut Subscription, ApiError> {
        self.0
            .get_mut(org)
            .ok_or_else(|| ApiError::not_found("팀 구독이 없어요. 먼저 요금제를 선택해 주세요."))
    }

    fn change(&mut self, org: &str, b: Value) -> Result<(), ApiError> {
        let status = b["status"]
            .as_str()
            .filter(|s| matches!(*s, "active" | "past_due" | "suspended"))
            .ok_or_else(|| ApiError::bad_request("정산 상태를 확인해 주세요."))?;
        let r = self.record(org)?;
        if r.cancelled.is_some() {
            return Err(ApiError::bad_request(
                "해지된 구독은 상태를 바꿀 수 없어요.",
            ));
        }
        r.updated = unix_timestamp_ms();
        r.failed = match status {
            "active" => 0,
            "suspended" => 3,
            _ => (r.failed + 1).min(3),
        };
        r.status = if r.failed == 3 { "suspended" } else { status }.into();
        r.retry = match r.failed {
            1 => Some(r.updated + 86400000),
            2 => Some(r.updated + 3 * 86400000),
            _ => None,
        };
        Ok(())
    }

    fn cancel(&mut self, org: &str) -> Result<(), ApiError> {
        let r = self
            .0
            .get_mut(org)
            .ok_or_else(|| ApiError::not_found("팀 구독이 없어요."))?;
        if r.cancelled.is_none() {
            r.updated = unix_timestamp_ms();
            r.cancelled = Some(r.updated);
            r.status = "cancelled".into();
            r.next = None;
            r.retry = None;
        }
        Ok(())
    }

    fn charge(&mut self, org: &str, mode: &str) -> Result<Value, ApiError> {
        if mode != "paid" {
            return Err(ApiError::bad_request(
                "무료 모드에서는 청구 기록을 만들지 않아요.",
            ));
        }
        let r = self.record(org)?;
        match r.status.as_str() {
            "cancelled" => {
                return Err(ApiError::bad_request(
                    "해지된 구독은 청구 기록을 만들 수 없어요.",
                ))
            }
            "suspended" => {
                return Err(ApiError::bad_request(
                    "중단된 구독은 상태를 활성으로 바꾼 뒤 청구 기록을 만들어 주세요.",
                ))
            }
            _ => {}
        }
        let now = unix_timestamp_ms();
        let t = tier(&r.tier).ok_or_else(unavailable)?;
        let charge = Charge {
            id: format!("TS_TEAM_LEDGER_{}", random_uuid_v4().replace('-', "")),
            amount: t.monthly_price_krw,
            at: now,
        };
        let item = charge.view();
        r.charges.push(charge);
        r.updated = now;
        r.status = "active".into();
        r.failed = 0;
        r.next = Some(next_month_ms(now));
        r.retry = None;
        Ok(json!({"subscription":view(org,Some(r),mode),"charge":item}))
    }
}

#[derive(Debug, Clone)]
pub(super) struct DoneTeamCharge {
    pub organization_id: String,
    pub order_id: String,
    pub order_name: String,
    pub amount_krw: i64,
    pub method: String,
    pub approved_at_ms: Option<u64>,
}

const TEAM_LEDGER_ORDER_NAME: &str = "ToonStudio 팀 요금제 월 이용료(장부)";

pub(super) fn list_done_charges_in_range(
    state: &CoreState,
    org: &str,
    from_ms: u64,
    to_ms: u64,
) -> Result<Vec<DoneTeamCharge>, ApiError> {
    state
        .journal
        .run(state, &state.subscriptions, true, || {
            let ledger = state.subscriptions.lock().map_err(|_| unavailable())?;
            let mut items: Vec<DoneTeamCharge> = ledger
                .0
                .get(org)
                .into_iter()
                .flat_map(|sub| sub.charges.iter())
                .filter(|c| c.at >= from_ms && c.at < to_ms)
                .map(|c| DoneTeamCharge {
                    organization_id: org.to_string(),
                    order_id: c.id.clone(),
                    order_name: TEAM_LEDGER_ORDER_NAME.to_string(),
                    amount_krw: i64::from(c.amount),
                    method: "ledger".to_string(),
                    approved_at_ms: Some(c.at),
                })
                .collect();
            items.sort_by_key(|c| c.approved_at_ms.unwrap_or(0));
            Ok(items)
        })
}

pub(super) fn find_done_charge_by_order_id(
    state: &CoreState,
    order_id: &str,
) -> Result<Option<DoneTeamCharge>, ApiError> {
    state
        .journal
        .run(state, &state.subscriptions, true, || {
            let ledger = state.subscriptions.lock().map_err(|_| unavailable())?;
            for (org, sub) in &ledger.0 {
                if let Some(c) = sub.charges.iter().find(|c| c.id == order_id) {
                    return Ok(Some(DoneTeamCharge {
                        organization_id: org.clone(),
                        order_id: c.id.clone(),
                        order_name: TEAM_LEDGER_ORDER_NAME.to_string(),
                        amount_krw: i64::from(c.amount),
                        method: "ledger".to_string(),
                        approved_at_ms: Some(c.at),
                    }));
                }
            }
            Ok(None)
        })
}

fn unavailable() -> ApiError {
    database_unavailable_503(Subscriptions::NAME)
}

fn authorize(state: &CoreState, actor: &str, org: &str, writing: bool) -> Result<(), ApiError> {
    if !valid_org(org) {
        return Err(ApiError::bad_request("조직 ID를 확인해 주세요."));
    }
    let role: Option<String> = if let Some(pg) = &state.pg_read {
        pg.query_opt("SELECT role::text FROM production_organization_member WHERE organization_id::text=$1 AND user_id::text=$2 LIMIT 1",&[&org,&actor]).map_err(|_|unavailable())?.map(|r|r.try_get(0).map_err(|_|unavailable())).transpose()?
    } else {
        let members: BTreeMap<String, BTreeMap<String, String>> = state
            .journal
            .projection(state, "production_organization_member")?;
        members.get(org).and_then(|m| m.get(actor)).cloned()
    };
    match role.as_deref() {
        Some("admin" | "owner") => Ok(()),
        Some("manager" | "member" | "guest") if !writing => Ok(()),
        Some("manager" | "member" | "guest") => Err(ApiError::forbidden(
            "팀 구독 변경은 조직 소유자나 관리자만 할 수 있어요.",
        )),
        _ => Err(ApiError::not_found("접근 가능한 조직이 없습니다.")),
    }
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    use HttpMethod::*;
    let parts = req
        .path
        .trim_end_matches('/')
        .split('/')
        .skip(3)
        .collect::<Vec<_>>();
    let read = req.method.is_read_only();
    if read && parts == ["tiers"] {
        return Ok(no_store_json(200, &json!({"tiers":TIERS})));
    }
    let missing = || ApiError::not_found("팀 구독 경로를 찾을 수 없어요.");
    let org = parts.first().ok_or_else(missing)?.trim();
    if !state.storage.is_ready() {
        return Err(unavailable());
    }
    let body = || {
        if req.body.is_empty() {
            Ok(Value::Null)
        } else {
            parse_json(req)
        }
    };
    let result = run_ledger(state, &state.subscriptions, read, |ledger| {
        let actor = state
            .domain_actor(ctx)?
            .ok_or_else(|| ApiError::forbidden("로그인이 필요합니다."))?;
        authorize(state, &actor.id, org, !read)?;
        let mode = if let Some(pg) = &state.pg_read {
            let cfg = crate::pg_read_queries::fetch_app_config(pg).map_err(|_| unavailable())?;
            cfg["billingMode"]
                .as_str()
                .ok_or_else(unavailable)?
                .to_owned()
        } else {
            state.storage.get_app_config().billing_mode
        };
        match (&req.method, parts.as_slice()) {
            (Get | Head, [_]) => {}
            (Get | Head, [_, "charges"]) => {
                let limit = req
                    .query_first("limit")
                    .map(str::trim)
                    .and_then(|s| {
                        if s.is_empty() {
                            Some(1.)
                        } else {
                            s.parse::<f64>().ok()
                        }
                    })
                    .filter(|n| n.fract() == 0.)
                    .map_or(50, |n| n.clamp(1., 50.) as usize);
                let charges = ledger
                    .0
                    .get(org)
                    .into_iter()
                    .flat_map(|r| r.charges.iter().rev())
                    .take(limit)
                    .map(Charge::view)
                    .collect::<Vec<_>>();
                return Ok(json!({"charges":charges}));
            }
            (Post, [_, "tier"]) => ledger.assign(org, body()?)?,
            (Post, [_, "status"]) => ledger.change(org, body()?)?,
            (Post, [_, "cancel"]) => ledger.cancel(org)?,
            (Post, [_, "ledger-charge"]) => return ledger.charge(org, &mode),
            _ => return Err(missing()),
        }
        Ok(view(org, ledger.0.get(org), &mode))
    })?;
    Ok(no_store_json(if read { 200 } else { 201 }, &result))
}
