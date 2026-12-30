//! 월별 정산·주문별 원본·관리자 감사 기록은 한 번에 커밋한다. 지급 기록은 송금이 아니다.
mod pg17;
mod sales;
use super::{
    creator_studio_store::parse_json,
    domain_store::{run_ledger, Ledger},
    CoreState,
};
use crate::{
    crypto::{format_iso8601_utc as iso, random_uuid_v4, unix_timestamp_ms, utc_month_key},
    http_types::{HttpMethod, HttpRequest, HttpResponse},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use sales::{Line, Totals};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
#[derive(Default, Serialize, Deserialize)]
pub(super) struct Settlements {
    records: Vec<Record>,
    audit: Vec<Value>,
}

#[derive(Serialize, Deserialize)]
struct Record {
    header: Header,
    previous: Option<String>,
    #[serde(default)]
    previous_reviewed_by: Option<String>,
    items: Vec<Line>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    id: String,
    seller_id: String,
    period: String,
    status: String,
    #[serde(flatten)]
    totals: Totals,
    fee_rate_numerator: u8,
    fee_rate_denominator: u8,
    currency: String,
    requested_at: Option<String>,
    approved_at: Option<String>,
    paid_at: Option<String>,
    held_at: Option<String>,
    hold_reason: String,
    payout_reference: String,
    admin_note: String,
    reviewed_by: Option<String>,
    created_at: String,
    updated_at: String,
}

const STATES: [&str; 5] = ["pending", "requested", "approved", "paid", "on_hold"];
fn label(status: &str) -> &'static str {
    match status {
        "pending" => "대기",
        "requested" => "정산 요청됨",
        "approved" => "승인됨",
        "paid" => "지급 완료",
        "on_hold" => "보류",
        _ => "",
    }
}

fn kst(t: u64) -> String {
    utc_month_key(t + 32400000)
}

fn unavailable() -> ApiError {
    database_unavailable_503(Settlements::NAME)
}

fn missing() -> ApiError {
    ApiError::not_found("정산을 찾을 수 없어요.")
}

fn bad(code: &str, msg: &str) -> ApiError {
    ApiError::new(
        400,
        json!({"code":format!("marketplace_settlement_{code}"),"message":msg}),
    )
}

fn text(v: Option<&str>, max: usize) -> String {
    let mut n = 0;
    v.unwrap_or_default()
        .trim()
        .chars()
        .take_while(|c| {
            n += c.len_utf16();
            n <= max
        })
        .collect()
}

fn period(raw: &str) -> Result<String, ApiError> {
    let s = text(Some(raw), 7);
    if s.len() == 7
        && s.is_ascii()
        && s[..4].bytes().all(|c| c.is_ascii_digit())
        && s.as_bytes()[4] == b'-'
        && s[5..].bytes().all(|c| c.is_ascii_digit())
        && ("01"..="12").contains(&&s[5..])
    {
        Ok(s)
    } else {
        Err(bad(
            "period_invalid",
            "정산 기간 형식이 올바르지 않아요. YYYY-MM 형식이어야 해요.",
        ))
    }
}

impl Ledger for Settlements {
    const NAME: &'static str = "marketplace_settlement";
    fn valid(&self) -> bool {
        let mut ids = HashSet::new();
        let mut months = HashSet::new();
        self.records.iter().all(|r| {
            let h = &r.header;
            ids.insert(&h.id)
                && months.insert((&h.period, &h.seller_id))
                && period(&h.period).is_ok_and(|p| p == h.period)
                && STATES.contains(&h.status.as_str())
                && (h.status == "on_hold") == r.previous.is_some()
                && h.currency == "KRW"
                && !r.items.is_empty()
                && r.items.iter().all(|item| item.valid(&h.seller_id))
                && h.totals == Totals::new(&r.items)
        })
    }
}

impl Header {
    fn view(&self) -> Value {
        let mut v = json!(self);
        v["statusLabel"] = json!(label(&self.status));
        v["inProgress"] = json!(matches!(self.status.as_str(), "requested" | "approved"));
        v
    }

    fn audit(&self, actor: &str, action: &str) -> Value {
        json!({
            "actorId": actor,
            "action": format!("MARKETPLACE_SETTLEMENT_{}",action.to_ascii_uppercase()),
            "targetId": self.id,
            "sellerId": self.seller_id,
            "period": self.period,
            "netAmountKrw": self.totals.net_amount_krw,
            "orderCount": self.totals.order_count,
            "note": self.admin_note,
            "reason": self.hold_reason,
            "payoutReference": self.payout_reference,
            "status": self.status,
            "occurredAt": self.updated_at,
        })
    }
}

impl Record {
    fn transition(&mut self, actor: &str, action: &str, b: Value) -> Result<Value, ApiError> {
        let h = &mut self.header;
        let from = h.status.as_str();
        let next = match action {
            "request" => "requested",
            "cancel-request" | "return" => "pending",
            "approve" => "approved",
            "pay" => "paid",
            "hold" => "on_hold",
            "release" if from == "on_hold" => self.previous.as_deref().unwrap_or("pending"),
            "release" => {
                return Err(bad(
                    "invalid_transition",
                    "보류 상태인 정산만 해제할 수 있어요.",
                ))
            }
            _ => return Err(missing()),
        };
        if action != "release"
            && !matches!(
                (from, next),
                ("pending", "requested" | "on_hold")
                    | ("requested", "pending" | "approved" | "on_hold")
                    | ("approved", "pending" | "paid" | "on_hold")
            )
        {
            return Err(bad(
                "invalid_transition",
                &format!(
                    "{} 상태는 {}(으)로 바꿀 수 없어요.",
                    label(from),
                    label(next)
                ),
            ));
        }
        let next = next.to_owned();
        let now = iso(unix_timestamp_ms());
        match action {
            "request" => {
                if h.totals.net_amount_krw == 0 {
                    return Err(bad(
                        "zero_amount",
                        "정산 금액이 0원 이하인 건은 요청할 수 없어요.",
                    ));
                }
                h.requested_at = Some(now.clone())
            }
            "cancel-request" => h.requested_at = None,
            "approve" => h.approved_at = Some(now.clone()),
            "return" => {
                h.requested_at = None;
                h.approved_at = None;
            }
            "pay" => {
                h.paid_at = Some(now.clone());
                h.payout_reference = text(b["payoutReference"].as_str(), 200)
            }
            "hold" => {
                let reason = text(b["reason"].as_str(), 500);
                if reason.is_empty() {
                    return Err(bad("hold_reason_required", "보류 사유를 입력해 주세요."));
                }
                h.hold_reason = reason;
                h.held_at = Some(now.clone());
                self.previous = Some(h.status.clone());
                self.previous_reviewed_by = h.reviewed_by.clone();
            }
            "release" => {
                let restored_reviewer = self.previous_reviewed_by.take();
                self.previous = None;
                h.hold_reason.clear();
                h.held_at = None;
                let note = text(b["note"].as_str(), 500);
                if !note.is_empty() {
                    h.admin_note = note;
                }
                if next != "approved" || restored_reviewer.is_some() {
                    h.reviewed_by = restored_reviewer;
                }
            }
            _ => return Err(missing()),
        }
        if matches!(action, "approve" | "return" | "pay") {
            h.admin_note = text(b["note"].as_str(), 500)
        }
        if !matches!(action, "request" | "cancel-request" | "release") {
            h.reviewed_by = Some(actor.into())
        }
        h.status = next;
        h.updated_at = now;
        let mut result = json!({"settlement":h.view()});
        if action == "pay" {
            result["paymentNote"] = json!(
                "실결제가 아니라 장부 지급 기록입니다. 실제 송금은 별도 절차로 진행해 주세요."
            )
        }
        Ok(result)
    }

    fn detail(&self, state: &CoreState, admin: bool) -> Result<Value, ApiError> {
        if !admin {
            return Ok(json!({"settlement":self.header.view(),"items":self.items}));
        }
        let balances = sales::balances(state, &self.items)?;
        let mut refund = false;
        let items = self
            .items
            .iter()
            .map(|line| {
                let mut v = json!(line);
                let current = balances.get(&line.order_id);
                let detected = current.is_some_and(|n| u64::from(*n) < line.gross_amount_krw);
                refund |= detected;
                v["refundDetected"] = json!(detected);
                v["currentBalanceAmountKrw"] = json!(current);
                v
            })
            .collect::<Vec<_>>();
        Ok(json!({"settlement":self.header.view(),"items":items,"refundDetected":refund}))
    }
}

impl Settlements {
    fn find(&self, seller: &str, month: &str) -> Option<&Header> {
        self.records
            .iter()
            .map(|r| &r.header)
            .find(|h| h.seller_id == seller && h.period == month)
    }

    fn generate(
        &mut self,
        state: &CoreState,
        admin: &str,
        month: String,
    ) -> Result<Value, ApiError> {
        let now = unix_timestamp_ms();
        if month >= kst(now) {
            return Err(bad(
                "period_not_closed",
                "아직 끝나지 않은 달은 정산할 수 없어요. 지난 달 정산만 생성해요.",
            ));
        }
        let mut created = vec![];
        let mut skipped = vec![];
        for (seller, mut items) in sales::groups(state, None, Some(&month))? {
            if let Some(row) = self.find(&seller, &month) {
                skipped.push(json!({"sellerId":seller,"settlementId":row.id}));
                continue;
            }
            for line in &mut items {
                line.id = random_uuid_v4()
            }
            let header = Header {
                id: random_uuid_v4(),
                seller_id: seller,
                period: month.clone(),
                status: "pending".into(),
                totals: Totals::new(&items),
                fee_rate_numerator: 20,
                fee_rate_denominator: 100,
                currency: "KRW".into(),
                requested_at: None,
                approved_at: None,
                paid_at: None,
                held_at: None,
                hold_reason: String::new(),
                payout_reference: String::new(),
                admin_note: String::new(),
                reviewed_by: None,
                created_at: iso(now),
                updated_at: iso(now),
            };
            self.audit.push(header.audit(admin, "generate"));
            created.push(header.view());
            self.records.push(Record {
                header,
                items,
                previous: None,
                previous_reviewed_by: None,
            });
        }
        Ok(json!({"period":month,"created":created,"skipped":skipped,"generatedAt":iso(now)}))
    }

    fn summary(&self, state: &CoreState, seller: &str) -> Result<Value, ApiError> {
        let now = unix_timestamp_ms();
        let month = kst(now);
        let rows = self
            .records
            .iter()
            .rev()
            .map(|r| &r.header)
            .filter(|h| h.seller_id == seller)
            .take(200)
            .collect::<Vec<_>>();
        let totals = STATES.map(|status| {
            let mut count = 0;
            let mut net = 0;
            for h in rows.iter().filter(|h| h.status == status) {
                count += 1;
                net += h.totals.net_amount_krw;
            }
            json!({"status":status,"statusLabel":label(status),"count":count,"netAmountKrw":net})
        });
        let mut groups = sales::groups(state, Some(seller), None)?;
        let current = Totals::new(&groups.remove(&month).unwrap_or_default()).month(&month);
        let awaiting = groups
            .into_iter()
            .filter(|(p, _)| p < &month && !rows.iter().any(|h| h.period == *p))
            .map(|(p, items)| Totals::new(&items).month(&p))
            .collect::<Vec<_>>();
        Ok(json!({
            "sellerId": seller,
            "currency": "KRW",
            "totalsByStatus": totals,
            "awaitingSettlement": awaiting,
            "currentMonth": current,
            "generatedAt": iso(now),
        }))
    }

    fn list(&self, req: &HttpRequest, seller: Option<&str>) -> Result<Value, ApiError> {
        let month = req.query_first("period").map(period).transpose()?;
        let status = req.query_first("status").filter(|s| STATES.contains(s));
        let limit = req
            .query_first("limit")
            .and_then(|s| s.trim().parse::<f64>().ok())
            .filter(|n| *n >= 1. && n.fract() == 0.)
            .map_or(100, |n| n.min(200.) as usize);
        let items = self
            .records
            .iter()
            .rev()
            .map(|r| &r.header)
            .filter(|h| {
                seller.is_none_or(|s| s == h.seller_id)
                    && status.is_none_or(|s| s == h.status)
                    && month.as_ref().is_none_or(|p| p == &h.period)
            })
            .take(limit)
            .map(Header::view)
            .collect::<Vec<_>>();
        Ok(json!({"items":items}))
    }

    fn sales(&self, state: &CoreState, seller: &str, period: String) -> Result<Value, ApiError> {
        let lines = sales::groups(state, Some(seller), Some(&period))?
            .remove(&period)
            .unwrap_or_default();
        Ok(json!({
            "sellerId": seller,
            "period": period,
            "settlement": self.find(seller,&period).map(Header::view),
            "totals": Totals::new(&lines),
            "items": lines.iter().map(Line::live).collect::<Vec<_>>(),
        }))
    }
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    if state.config.is_pg17_domain_enabled("marketplace-settlement") {
        return pg17::handle(req, ctx, state);
    }
    use HttpMethod::*;
    let admin = req.normalized_lower_path.starts_with("/api/admin/");
    let parts = req
        .path
        .trim_end_matches('/')
        .split('/')
        .skip(if admin { 5 } else { 4 })
        .collect::<Vec<_>>();
    let actor = state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))?;
    if admin && !actor.staff() {
        return Err(ApiError::forbidden("관리자 권한이 필요해요."));
    }
    if admin && req.method == Post && actor.role != "admin" {
        return Err(ApiError::error_message(403, "이 고위험 변경은 관리자만 실행할 수 있어요."));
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
    let owner = |r: &Record| admin || r.header.seller_id == actor.id;
    let result = run_ledger(
        state,
        &state.settlements,
        req.method.is_read_only(),
        |s| match (admin, &req.method, parts.as_slice()) {
            (false, Get | Head, ["me", "summary"]) => s.summary(state, &actor.id),
            (false, Get | Head, ["me", "sales"]) => s.sales(
                state,
                &actor.id,
                period(req.query_first("period").unwrap_or_default())?,
            ),
            (false, Get | Head, ["me"]) => s.list(req, Some(&actor.id)),
            (true, Get | Head, []) => {
                let seller = text(req.query_first("sellerId"), 160);
                s.list(req, (!seller.is_empty()).then_some(seller.as_str()))
            }
            (true, Post, ["generate"]) => s.generate(
                state,
                &actor.id,
                period(body()?["period"].as_str().unwrap_or_default())?,
            ),
            (false, Get | Head, ["me", id]) | (true, Get | Head, [id]) => s
                .records
                .iter()
                .find(|r| owner(r) && r.header.id == *id)
                .ok_or_else(missing)?
                .detail(state, admin),
            (false, Post, [id, action @ ("request" | "cancel-request")])
            | (true, Post, [id, action @ ("approve" | "return" | "pay" | "hold" | "release")]) => {
                let r = s
                    .records
                    .iter_mut()
                    .find(|r| owner(r) && r.header.id == *id)
                    .ok_or_else(missing)?;
                let res = r.transition(&actor.id, action, body()?)?;
                if admin {
                    s.audit.push(r.header.audit(&actor.id, action))
                }
                Ok(res)
            }
            _ => Err(missing()),
        },
    )?;
    let mut res = HttpResponse::json(
        if admin && req.method == Post {
            201
        } else {
            200
        },
        &result,
    );
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    Ok(res)
}

#[cfg(test)]
mod release_tests {
    use super::*;

    fn sample_record() -> Record {
        let item: Line = serde_json::from_value(json!({
            "id": "line-1",
            "orderId": "ord-1",
            "orderPublicId": "TSM_1",
            "productId": "seller-1/pack-1",
            "productName": "샘플 팩",
            "resourceId": "res-1",
            "buyerId": "buyer-1",
            "grossAmountKrw": 10000,
            "platformFeeKrw": 2000,
            "netAmountKrw": 8000,
            "approvedAt": "2026-01-10T00:00:00.000Z",
        }))
        .expect("line");
        let items = vec![item];
        let totals = Totals::new(&items);
        Record {
            header: Header {
                id: "settle-1".into(),
                seller_id: "seller-1".into(),
                period: "2026-01".into(),
                status: "pending".into(),
                totals,
                fee_rate_numerator: 20,
                fee_rate_denominator: 100,
                currency: "KRW".into(),
                requested_at: None,
                approved_at: None,
                paid_at: None,
                held_at: None,
                hold_reason: String::new(),
                payout_reference: String::new(),
                admin_note: String::new(),
                reviewed_by: None,
                created_at: "2026-02-01T00:00:00.000Z".into(),
                updated_at: "2026-02-01T00:00:00.000Z".into(),
            },
            previous: None,
            previous_reviewed_by: None,
            items,
        }
    }

    #[test]
    fn release_persists_note_and_distinguishes_fresh_pending_from_returned() {
        // 1) Fresh pending -> hold -> release (no note): reviewed_by stays None (not misclassified as returned).
        let mut r1 = sample_record();
        r1.transition("admin-hold", "hold", json!({ "reason": "정산 검토" })).expect("hold");
        assert_eq!(r1.header.status, "on_hold");
        assert_eq!(r1.header.reviewed_by.as_deref(), Some("admin-hold"));
        r1.transition("admin-rel", "release", crate::http_types::json_empty_object()).expect("release");
        assert_eq!(r1.header.status, "pending");
        assert_eq!(r1.header.reviewed_by, None);
        assert_eq!(r1.header.admin_note, "");

        // 2) Requested -> return -> hold -> release (no note): preserves original returner & note.
        let mut r2 = sample_record();
        r2.transition("seller-1", "request", crate::http_types::json_empty_object()).expect("req");
        r2.transition("admin-ret", "return", json!({ "note": "계좌 보완 필요" })).expect("ret");
        r2.transition("admin-hold", "hold", json!({ "reason": "이슈 확인" })).expect("hold");
        r2.transition("admin-rel", "release", crate::http_types::json_empty_object()).expect("release");
        assert_eq!(r2.header.status, "pending");
        assert_eq!(r2.header.reviewed_by.as_deref(), Some("admin-ret"));
        assert_eq!(r2.header.admin_note, "계좌 보완 필요");

        // 3) Requested -> hold -> release (with non-empty note): persists note without setting reviewed_by.
        let mut r3 = sample_record();
        r3.transition("seller-1", "request", crate::http_types::json_empty_object()).expect("req");
        r3.transition("admin-hold", "hold", json!({ "reason": "세무 확인" })).expect("hold");
        r3.transition("admin-rel", "release", json!({ "note": "확인 완료, 진행 가능" })).expect("release");
        assert_eq!(r3.header.status, "requested");
        assert_eq!(r3.header.reviewed_by, None);
        assert_eq!(r3.header.admin_note, "확인 완료, 진행 가능");

        // 4) Approved -> hold -> release (with non-empty note): persists note and restores approver.
        let mut r4 = sample_record();
        r4.transition("seller-1", "request", crate::http_types::json_empty_object()).expect("req");
        r4.transition("admin-app", "approve", json!({ "note": "승인 메모" })).expect("approve");
        r4.transition("admin-hold", "hold", json!({ "reason": "은행 점검" })).expect("hold");
        r4.transition("admin-rel", "release", json!({ "note": "점검 종료 해제" })).expect("release");
        assert_eq!(r4.header.status, "approved");
        assert_eq!(r4.header.reviewed_by.as_deref(), Some("admin-app"));
        assert_eq!(r4.header.admin_note, "점검 종료 해제");
    }
}
