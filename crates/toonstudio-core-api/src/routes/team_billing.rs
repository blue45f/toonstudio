//! 팀 구독은 수동 장부 기록이다. Toss 결제와 자동 반복 청구는 하지 않는다.
use super::{
    creator_studio_store::parse_json,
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

const PG17_DOMAIN: &str = "team-subscription-billing";
const TEAM_LEDGER_ORDER_NAME: &str = "ToonStudio 팀 요금제 월 이용료(장부)";
const CACHE_CONTROL_PRIVATE: &str = "private, no-store, max-age=0";

pub(super) fn list_done_charges_in_range(
    state: &CoreState,
    org: &str,
    from_ms: u64,
    to_ms: u64,
) -> Result<Vec<DoneTeamCharge>, ApiError> {
    if state.config.is_pg17_domain_enabled(PG17_DOMAIN) {
        let pool = state
            .pg_rw
            .as_deref()
            .ok_or_else(|| no_store_err(unavailable()))?;
        let items = crate::pg_rw::team_billing::list_done_charges_in_range(pool, org, from_ms, to_ms)
            .map_err(map_pg_rw_error)?;
        return Ok(items
            .into_iter()
            .map(|c| DoneTeamCharge {
                organization_id: c.organization_id,
                order_id: c.order_id,
                order_name: c.order_name,
                amount_krw: c.amount_krw,
                method: c.method,
                approved_at_ms: c.approved_at_ms,
            })
            .collect());
    }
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
    if state.config.is_pg17_domain_enabled(PG17_DOMAIN) {
        let pool = state
            .pg_rw
            .as_deref()
            .ok_or_else(|| no_store_err(unavailable()))?;
        let item = crate::pg_rw::team_billing::find_done_charge_by_order_id(pool, order_id)
            .map_err(map_pg_rw_error)?;
        return Ok(item.map(|c| DoneTeamCharge {
            organization_id: c.organization_id,
            order_id: c.order_id,
            order_name: c.order_name,
            amount_krw: c.amount_krw,
            method: c.method,
            approved_at_ms: c.approved_at_ms,
        }));
    }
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
    no_store_err(database_unavailable_503(Subscriptions::NAME))
}

fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_CONTROL_PRIVATE);
    res
}

fn no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_CONTROL_PRIVATE.into()));
    err
}

fn log_pg_rw_error(kind: &str, message: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(message, "");
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_team_billing_error",
            "kind": kind,
            "message": redacted,
        })
    );
}

fn map_pg_rw_error(err: crate::pg_rw::PgRwError) -> ApiError {
    use crate::pg_rw::PgRwError;
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => match code {
            Some(c) => ApiError::conflict(&c, &message, details),
            None => {
                let mut body = json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": message,
                });
                if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                    for (k, v) in extra {
                        map.insert(k, v);
                    }
                }
                ApiError::new(409, body)
            }
        },
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(msg) => {
            log_pg_rw_error("unavailable", &msg);
            unavailable()
        }
        PgRwError::InvalidConfig(msg) => {
            log_pg_rw_error("invalid_config", &msg);
            unavailable()
        }
    };
    no_store_err(mapped)
}

fn require_pg17_actor(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
        .ok_or_else(|| no_store_err(ApiError::forbidden("로그인이 필요합니다.")))
}

fn handle_pg17(
    req: &HttpRequest,
    ctx: &RequestContext,
    pool: &crate::pg_rw::PgRwPool,
    org: &str,
    parts: &[&str],
    read: bool,
) -> Result<HttpResponse, ApiError> {
    use crate::pg_rw::team_billing as pg_tb;
    use HttpMethod::{Get, Head, Post};
    let parse_body = || {
        if req.body.is_empty() {
            Ok(Value::Null)
        } else {
            parse_json(req).map_err(no_store_err)
        }
    };
    let result = match (&req.method, parts) {
        (Get | Head, [_]) => {
            let actor = require_pg17_actor(ctx)?;
            pg_tb::get_status(pool, actor, org).map_err(map_pg_rw_error)?
        }
        (Get | Head, [_, "charges"]) => {
            let actor = require_pg17_actor(ctx)?;
            pg_tb::list_charges(pool, actor, org, req.query_first("limit"))
                .map_err(map_pg_rw_error)?
        }
        (Post, [_, "tier"]) => {
            let actor = require_pg17_actor(ctx)?;
            pg_tb::require_billing_manager_read(pool, actor, org).map_err(map_pg_rw_error)?;
            let body = parse_body()?;
            pg_tb::assign_tier(pool, actor, org, &body).map_err(map_pg_rw_error)?
        }
        (Post, [_, "status"]) => {
            let actor = require_pg17_actor(ctx)?;
            pg_tb::require_billing_manager_read(pool, actor, org).map_err(map_pg_rw_error)?;
            let body = parse_body()?;
            pg_tb::set_status(pool, actor, org, &body).map_err(map_pg_rw_error)?
        }
        (Post, [_, "cancel"]) => {
            let actor = require_pg17_actor(ctx)?;
            pg_tb::cancel_subscription(pool, actor, org).map_err(map_pg_rw_error)?
        }
        (Post, [_, "ledger-charge"]) => {
            let actor = require_pg17_actor(ctx)?;
            pg_tb::record_ledger_charge(pool, actor, org).map_err(map_pg_rw_error)?
        }
        _ => {
            return Err(no_store_err(ApiError::not_found(
                "팀 구독 경로를 찾을 수 없어요.",
            )))
        }
    };
    Ok(no_store_json(if read { 200 } else { 201 }, &result))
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

fn route_segments(req: &HttpRequest) -> (Vec<&str>, Vec<&str>) {
    let lower: Vec<&str> = req
        .normalized_lower_path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let orig: Vec<&str> = req
        .path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    (lower, orig)
}

fn extract_route_parts(req: &HttpRequest) -> Option<(Vec<&str>, Option<&str>)> {
    let (lower, orig) = route_segments(req);
    if lower.len() < 2 || lower[0] != "api" || lower[1] != "team-subscriptions" {
        return None;
    }
    let tail = lower[2..].to_vec();
    let org = (!tail.is_empty()).then(|| orig.get(2).copied().unwrap_or(tail[0]).trim());
    Some((tail, org))
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    use HttpMethod::*;
    let missing = || no_store_err(ApiError::not_found("팀 구독 경로를 찾을 수 없어요."));
    let Some((parts, maybe_org)) = extract_route_parts(req) else {
        return Err(missing());
    };
    let read = req.method.is_read_only();
    let pg17_enabled = state.config.is_pg17_domain_enabled(PG17_DOMAIN);
    if read && parts == ["tiers"] {
        let payload = if pg17_enabled {
            crate::pg_rw::team_billing::list_tiers()
        } else {
            json!({ "tiers": TIERS })
        };
        return Ok(no_store_json(200, &payload));
    }
    let org = maybe_org.ok_or_else(missing)?;
    if pg17_enabled {
        let pool = state
            .pg_rw
            .as_deref()
            .ok_or_else(|| no_store_err(unavailable()))?;
        return handle_pg17(req, ctx, pool, org, &parts, read);
    }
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
    })
    .map_err(no_store_err)?;
    Ok(no_store_json(if read { 200 } else { 201 }, &result))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::parse_request_target;
    use crate::pg_rw::PgRwError;
    use crate::storage::InMemoryStorage;
    use crate::storage_types::UserRecord;
    use bytes::Bytes;
    use std::sync::Arc;

    fn make_req(method: HttpMethod, target: &str, body: &[u8]) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![("content-type".into(), "application/json".into())],
            body: Bytes::copy_from_slice(body),
        }
    }

    fn has_private_no_store_hdr<K: AsRef<str>, V: AsRef<str>>(headers: &[(K, V)]) -> bool {
        headers.iter().any(|(k, v)| {
            k.as_ref().eq_ignore_ascii_case("cache-control") && v.as_ref() == CACHE_CONTROL_PRIVATE
        })
    }

    #[test]
    fn pg17_error_mapping_preserves_statuses_and_no_store_header() {
        let has_no_store = |err: &ApiError| has_private_no_store_hdr(&err.headers);
        let bad = map_pg_rw_error(PgRwError::BadRequest("요금제를 확인해 주세요.".into()));
        assert_eq!(bad.status, 400);
        assert!(has_no_store(&bad));
        let forbidden = map_pg_rw_error(PgRwError::Forbidden("로그인이 필요합니다.".into()));
        assert_eq!(forbidden.status, 403);
        assert!(has_no_store(&forbidden));
        let not_found = map_pg_rw_error(PgRwError::NotFound("팀 구독이 없어요.".into()));
        assert_eq!(not_found.status, 404);
        assert!(has_no_store(&not_found));
        let conflict = map_pg_rw_error(PgRwError::Conflict {
            code: Some("TEAM_CONFLICT".into()),
            message: "충돌했어요.".into(),
            details: Some(json!({ "reason": "dup" })),
        });
        assert_eq!(conflict.status, 409);
        assert_eq!(conflict.body["code"], json!("TEAM_CONFLICT"));
        assert_eq!(conflict.body["reason"], json!("dup"));
        assert!(has_no_store(&conflict));
        let unavail = map_pg_rw_error(PgRwError::Unavailable("postgres://secret".into()));
        assert_eq!(unavail.status, 503);
        assert_eq!(unavail.body["code"], json!("DATABASE_UNAVAILABLE"));
        assert!(!unavail.body.to_string().contains("secret"));
        assert!(has_no_store(&unavail));
    }

    #[test]
    fn route_collapses_slashes_matches_ascii_case_insensitively_and_preserves_org_case() {
        let tiers = make_req(HttpMethod::Get, "//API//Team-Subscriptions//TIERS//", b"");
        assert_eq!(extract_route_parts(&tiers), Some((vec!["tiers"], Some("TIERS"))));
        let tier_post = make_req(HttpMethod::Post, "//api//TEAM-SUBSCRIPTIONS//Org_MixedCase//TIER/", b"{}");
        assert_eq!(
            extract_route_parts(&tier_post),
            Some((vec!["org_mixedcase", "tier"], Some("Org_MixedCase")))
        );
        let charges = make_req(HttpMethod::Get, "/api/team-subscriptions//Studio_A//CHARGES/", b"");
        assert_eq!(
            extract_route_parts(&charges),
            Some((vec!["studio_a", "charges"], Some("Studio_A")))
        );
        assert_eq!(extract_route_parts(&make_req(HttpMethod::Get, "/api/other/x", b"")), None);
    }

    #[test]
    fn tiers_and_errors_set_private_no_store_and_rbac_runs_before_json_parse() {
        let state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            Arc::new(InMemoryStorage::new()),
            "in-memory",
        );
        let anon = RequestContext { request_id: "r1".into(), auth_user: None, auth_source: None };
        let tiers_res = handle(&make_req(HttpMethod::Get, "//API//team-subscriptions//TIERS/", b""), &anon, &state).unwrap();
        assert_eq!(tiers_res.status, 200);
        assert!(has_private_no_store_hdr(&tiers_res.headers));

        let missing_err = handle(&make_req(HttpMethod::Get, "/api/team-subscriptions/", b""), &anon, &state).err().unwrap();
        assert_eq!(missing_err.status, 404);
        assert!(has_private_no_store_hdr(&missing_err.headers));

        let unauth_bad_json = handle(
            &make_req(HttpMethod::Post, "/api/team-subscriptions//Org_1//TIER/", b"{not-json"),
            &anon,
            &state,
        )
        .err()
        .unwrap();
        assert_eq!(unauth_bad_json.status, 403);
        assert!(has_private_no_store_hdr(&unauth_bad_json.headers));

        let member_ctx = RequestContext {
            request_id: "r2".into(),
            auth_user: Some(VerifiedSession { user_id: "u-mem".into(), session_version: 1, expires_at_ms: u64::MAX }),
            auth_source: None,
        };
        let _ = state.storage.create_user(UserRecord {
            id: "u-mem".into(), email: "u-mem@example.test".into(), name: Some("u-mem".into()),
            image: None, avatar: String::new(), role: "user".into(), status: "active".into(),
            password_hash: None, email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
            session_version: 1, linked_providers: Default::default(),
            created_at: "2026-01-01T00:00:00.000Z".into(), bio: None,
            creator_role_profile: None, region_settings: None, deleted_at: None,
        });
        let non_member_err = handle(
            &make_req(HttpMethod::Post, "/api/team-subscriptions//Org_1//STATUS/", b"{not-json"),
            &member_ctx,
            &state,
        )
        .err()
        .unwrap();
        assert_eq!(non_member_err.status, 404);
        assert!(has_private_no_store_hdr(&non_member_err.headers));
    }
}
