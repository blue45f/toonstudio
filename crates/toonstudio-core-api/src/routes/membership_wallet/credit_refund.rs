#![forbid(unsafe_code)]
//! 마켓플레이스 `studio_credit` 주문 환불 · 판매자 크레딧 회수/상계 부채 · 교차 원장 이용권 회수.

use serde_json::{json, Value};
use std::collections::HashMap;

use super::catalog_and_pricing::{marketplace_seller_credits, KRW_PER_CREDIT};
use super::wallet_ledger::GrantLotInput;
use super::{
    account_map_key, bounded_str, coded_error, MarketplaceCreditRefundRecord,
    MembershipWalletLedger, WalletLedgerEntryRecord, WalletReservationRecord,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::routes::commerce::CommerceOrderRecord;
use crate::routes::creator_marketplace::resolve_marketplace_order_metadata;
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError};

pub(crate) struct CreditRefundRequest<'a> {
    pub reservation_id: &'a str,
    pub actor_id: &'a str,
    pub actor_kind: &'a str,
    pub reason: &'a str,
    pub expected_buyer_id: Option<&'a str>,
}

#[derive(Debug, Clone)]
pub(crate) struct CreditRefundOutcome {
    pub record: MarketplaceCreditRefundRecord,
    pub release_id: String,
    pub product_id: String,
    pub product_name: String,
    pub created_at_ms: u64,
    pub approved_at_ms: u64,
    pub idempotency_key: String,
}

fn is_market_credit_res(r: &WalletReservationRecord) -> bool {
    r.feature_key.as_deref() == Some("market.purchase")
        && r.metadata.get("purchaseKind").and_then(Value::as_str) != Some("studio-decoration")
}

fn res_release_id(r: &WalletReservationRecord) -> Option<String> {
    r.metadata
        .get("releaseId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn res_product_id(
    d: &MembershipWalletLedger,
    r: &WalletReservationRecord,
    meta: &HashMap<String, (String, String)>,
) -> Option<String> {
    if let Some(pid) = r
        .metadata
        .get("productId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(pid.to_string());
    }
    let rel = res_release_id(r)?;
    meta.get(&rel)
        .map(|(p, _)| p.clone())
        .or_else(|| d.market_releases.get(&rel).map(|m| m.product_id.clone()))
        .or(Some(rel))
}

fn matches_product(val: &str, product_id: &str, release_id: &str) -> bool {
    let colon = product_id.replacen('/', ":", 1);
    val.eq_ignore_ascii_case(product_id)
        || val.eq_ignore_ascii_case(release_id)
        || (colon != product_id && val.eq_ignore_ascii_case(&colon))
}

fn is_active_commerce_order(
    o: &CommerceOrderRecord,
    buyer: &str,
    product: &str,
    release: &str,
) -> bool {
    o.user_id == buyer
        && matches!(o.status.as_str(), "DONE" | "PARTIAL_CANCELED")
        && o.balance_amount.unwrap_or(o.amount) > 0
        && (matches_product(&o.title_id, product, release)
            || o.resource_id
                .as_deref()
                .is_some_and(|r| matches_product(r, product, release))
            || o.product_id
                .as_deref()
                .is_some_and(|p| matches_product(p, product, release)))
}

/// 기존 판매자 회수 미수금(`seller_credit_debts`)을 먼저 상계하고 순수 잔액만 반환한다.
pub(crate) fn apply_seller_debt_offset(
    d: &mut MembershipWalletLedger,
    seller_id: &str,
    gross: u64,
) -> (u64, u64) {
    let debt = d.seller_credit_debts.get(seller_id).copied().unwrap_or(0);
    let offset = debt.min(gross);
    if offset > 0 {
        let rem = debt.saturating_sub(offset);
        if rem == 0 {
            d.seller_credit_debts.remove(seller_id);
        } else {
            d.seller_credit_debts.insert(seller_id.to_string(), rem);
        }
    }
    (gross.saturating_sub(offset), offset)
}

/// 마켓 크레딧 결제 확정 시 판매자 미수금을 우선 상계한 뒤 순 정산 크레딧을 적립한다.
#[allow(clippy::too_many_arguments)]
pub(crate) fn settle_seller_credit_payout(
    d: &mut MembershipWalletLedger,
    seller_id: &str,
    buyer_payment_id: &str,
    release_id: &str,
    buyer_id: &str,
    request_id: &str,
    price_credits: u64,
    seller_credits: u64,
    platform_fee_credits: u64,
    now_ms: u64,
) -> Result<u64, ApiError> {
    let key = format!("marketplace-credit-sale:{buyer_payment_id}");
    let offset_idem = format!("debt-offset:{key}");
    let account_id = d.ensure_account(seller_id, "studio_credit", now_ms);
    let dup = || {
        coded_error(
            409,
            "marketplace_seller_credit_failed",
            "판매자 크레딧 적립에 실패했어요. 관리자 대조가 필요해요.",
            None,
        )
    };
    if d.lots
        .iter()
        .any(|l| l.account_id == account_id && l.source_key == key)
        || d.ledger_entries
            .iter()
            .any(|e| e.account_id == account_id && e.idempotency_key == offset_idem)
    {
        return Err(dup());
    }
    let (net, offset) = apply_seller_debt_offset(d, seller_id, seller_credits);
    let meta = json!({
        "releaseId": release_id, "buyerId": buyer_id, "priceCredits": price_credits,
        "sellerCredits": seller_credits, "netSellerCredits": net, "debtOffsetCredits": offset,
        "platformFeeCredits": platform_fee_credits, "marketplaceRequestId": request_id, "buyerPaymentId": buyer_payment_id,
    });
    if net > 0 {
        let g = d.grant_lot(
            GrantLotInput {
                user_id: seller_id,
                asset: "studio_credit",
                amount: net,
                source: "marketplace",
                source_key: &key,
                source_ref: Some(key.clone()),
                expires_at_ms: None,
                reason: "마켓 크레딧 판매자 정산",
                metadata: meta.clone(),
                entry_type: None,
            },
            now_ms,
        );
        if !g.granted {
            return Err(dup());
        }
    }
    if offset > 0
        && !d
            .ledger_entries
            .iter()
            .any(|e| e.account_id == account_id && e.idempotency_key == offset_idem)
    {
        d.ledger_entries.push(WalletLedgerEntryRecord {
            id: random_uuid_v4(),
            account_id,
            user_id: seller_id.to_string(),
            asset: "studio_credit".into(),
            lot_id: None,
            reservation_id: Some(buyer_payment_id.to_string()),
            entry_type: "debt_offset".into(),
            amount: offset,
            delta_available: 0,
            delta_reserved: 0,
            reason: "마켓 크레딧 환불 미수금 자동 상계".into(),
            reference_key: Some(buyer_payment_id.to_string()),
            idempotency_key: offset_idem,
            metadata: meta,
            created_at_ms: now_ms,
        });
    }
    Ok(net)
}

#[allow(clippy::too_many_arguments)]
fn clawback_seller_credits(
    d: &mut MembershipWalletLedger,
    seller_id: &str,
    rid: &str,
    buyer_id: &str,
    product_id: &str,
    sale_key: &str,
    target: u64,
    reason: &str,
    now_ms: u64,
) -> (u64, u64) {
    if seller_id.is_empty() || target == 0 {
        return (0, 0);
    }
    d.expire_available_lots(seller_id, now_ms);
    let acc_key = account_map_key(seller_id, "studio_credit");
    let account_id = d.ensure_account(seller_id, "studio_credit", now_ms);
    let cap = d.accounts.get(&acc_key).map_or(0, |a| a.available_amount);
    let mut cands: Vec<usize> = d
        .lots
        .iter()
        .enumerate()
        .filter(|(_, l)| {
            l.user_id == seller_id
                && l.asset == "studio_credit"
                && l.remaining_amount > 0
                && l.expires_at_ms.is_none_or(|e| e > now_ms)
        })
        .map(|(i, _)| i)
        .collect();
    cands.sort_by_key(|&i| {
        let l = &d.lots[i];
        let tier = if l.source_key == sale_key {
            0u8
        } else if l.source == "marketplace" {
            1
        } else {
            2
        };
        (
            tier,
            l.spend_priority,
            l.expires_at_ms.unwrap_or(u64::MAX),
            l.created_at_ms,
            i,
        )
    });
    let (mut rem, mut rec, mut touched) = (target.min(cap), 0u64, Vec::new());
    for idx in cands {
        if rem == 0 {
            break;
        }
        let take = rem.min(d.lots[idx].remaining_amount);
        if take == 0 {
            continue;
        }
        d.lots[idx].remaining_amount -= take;
        rem -= take;
        rec = rec.saturating_add(take);
        touched.push(d.lots[idx].id.clone());
    }
    let shortfall = target.saturating_sub(rec);
    if rec > 0 {
        if let Some(acc) = d.accounts.get_mut(&acc_key) {
            acc.available_amount = acc.available_amount.saturating_sub(rec);
            acc.updated_at_ms = now_ms;
        }
        let idem = format!("clawback:market-credit:{rid}");
        if !d
            .ledger_entries
            .iter()
            .any(|e| e.account_id == account_id && e.idempotency_key == idem)
        {
            d.ledger_entries.push(WalletLedgerEntryRecord {
                id: random_uuid_v4(), account_id, user_id: seller_id.to_string(), asset: "studio_credit".into(),
                lot_id: (touched.len() == 1).then(|| touched[0].clone()), reservation_id: Some(rid.to_string()),
                entry_type: "clawback".into(), amount: rec, delta_available: -(rec as i64), delta_reserved: 0,
                reason: bounded_str(&format!("마켓 크레딧 환불 정산 회수: {reason}"), 240),
                reference_key: Some(rid.to_string()), idempotency_key: idem,
                metadata: json!({
                    "referenceType": "marketplace_credit_clawback", "reservationId": rid, "buyerUserId": buyer_id,
                    "productId": product_id, "targetClawbackCredits": target, "recoveredCredits": rec, "shortfallCredits": shortfall,
                }),
                created_at_ms: now_ms,
            });
        }
    }
    if shortfall > 0 {
        *d.seller_credit_debts
            .entry(seller_id.to_string())
            .or_default() += shortfall;
    }
    (rec, shortfall)
}

struct PreRefund {
    existing: Option<MarketplaceCreditRefundRecord>,
    buyer_id: String,
    release_id: String,
    fb_product_id: Option<String>,
    fb_product_name: Option<String>,
    fb_seller_id: Option<String>,
    created_at_ms: u64,
    updated_at_ms: u64,
    idem_key: String,
    other_rel_ids: Vec<String>,
}

impl PreRefund {
    fn to_outcome(
        &self,
        record: MarketplaceCreditRefundRecord,
        product_id: String,
        product_name: String,
    ) -> CreditRefundOutcome {
        CreditRefundOutcome {
            record,
            release_id: self.release_id.clone(),
            product_id,
            product_name,
            created_at_ms: self.created_at_ms,
            approved_at_ms: self.updated_at_ms,
            idempotency_key: self.idem_key.clone(),
        }
    }
}

fn read_pre_refund(
    state: &CoreState,
    rid: &str,
    expected_buyer: Option<&str>,
) -> Result<PreRefund, ApiError> {
    let mut pre: Option<PreRefund> = None;
    let _ = run_ledger(state, &state.membership_wallet, true, |d| {
        let res = d.reservations.iter().find(|r| r.id == rid);
        if let Some(rec) = d.marketplace_credit_refunds.get(rid).cloned() {
            if expected_buyer.is_some_and(|u| rec.buyer_user_id != u) {
                return Err(ApiError::forbidden("본인의 주문만 취소할 수 있어요."));
            }
            let rel = res
                .and_then(res_release_id)
                .unwrap_or_else(|| rec.product_id.clone());
            let fb = d.market_releases.get(&rel);
            pre = Some(PreRefund {
                buyer_id: rec.buyer_user_id.clone(),
                fb_product_id: Some(rec.product_id.clone()),
                fb_product_name: fb.map(|m| m.product_name.clone()),
                fb_seller_id: Some(rec.seller_user_id.clone()),
                created_at_ms: res.map_or(rec.refunded_at_ms, |r| r.created_at_ms),
                updated_at_ms: res.map_or(rec.refunded_at_ms, |r| r.updated_at_ms),
                idem_key: res.map(|r| r.idempotency_key.clone()).unwrap_or_default(),
                existing: Some(rec),
                release_id: rel,
                other_rel_ids: Vec::new(),
            });
            return Ok(Value::Null);
        }
        let res = res
            .filter(|r| is_market_credit_res(r))
            .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
        if expected_buyer.is_some_and(|u| res.user_id != u) {
            return Err(ApiError::forbidden("본인의 주문만 취소할 수 있어요."));
        }
        if res.status != "captured" {
            return Err(ApiError::conflict(
                "commerce_order_not_cancelable",
                "승인 완료된 주문만 취소할 수 있어요.",
                None,
            ));
        }
        let rel =
            res_release_id(res).ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
        let fb = d.market_releases.get(&rel);
        let other_rel_ids = d
            .reservations
            .iter()
            .filter(|r| {
                r.id != rid
                    && r.user_id == res.user_id
                    && r.status == "captured"
                    && is_market_credit_res(r)
                    && !d.marketplace_credit_refunds.contains_key(&r.id)
            })
            .filter_map(res_release_id)
            .collect();
        pre = Some(PreRefund {
            existing: None,
            buyer_id: res.user_id.clone(),
            release_id: rel,
            fb_product_id: res
                .metadata
                .get("productId")
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| fb.map(|m| m.product_id.clone())),
            fb_product_name: fb.map(|m| m.product_name.clone()),
            fb_seller_id: fb.map(|m| m.publisher_id.clone()),
            created_at_ms: res.created_at_ms,
            updated_at_ms: res.updated_at_ms,
            idem_key: res.idempotency_key.clone(),
            other_rel_ids,
        });
        Ok(Value::Null)
    })?;
    pre.ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))
}

/// 마켓 `studio_credit` 주문을 원자적으로 환불·판매자 회수·교차 원장 이용권 회수한다.
pub(crate) fn refund_marketplace_credit_order(
    state: &CoreState,
    req: CreditRefundRequest<'_>,
    now_ms: u64,
) -> Result<CreditRefundOutcome, ApiError> {
    let rid = req.reservation_id.trim();
    if rid.is_empty() {
        return Err(ApiError::not_found("주문을 찾을 수 없어요."));
    }
    let pre = read_pre_refund(state, rid, req.expected_buyer_id)?;

    let mut lookup_ids = pre.other_rel_ids.clone();
    lookup_ids.push(pre.release_id.clone());
    let meta = resolve_marketplace_order_metadata(state, &lookup_ids)?;
    let (product_id, product_name) = meta.get(&pre.release_id).cloned().unwrap_or_else(|| {
        (
            pre.fb_product_id
                .clone()
                .unwrap_or_else(|| pre.release_id.clone()),
            pre.fb_product_name
                .clone()
                .unwrap_or_else(|| pre.release_id.clone()),
        )
    });
    if let Some(rec) = pre.existing.clone() {
        return Ok(pre.to_outcome(rec, product_id, product_name));
    }

    // 잠금 순서 준수: membership_wallet 쓰기 잠금 전에 CommerceState 스냅샷을 읽는다.
    let has_active_card = {
        let g = state
            .commerce
            .inner
            .read()
            .map_err(|_| database_unavailable_503("commerce"))?;
        g.orders
            .values()
            .any(|o| is_active_commerce_order(o, &pre.buyer_id, &product_id, &pre.release_id))
    };

    let mut out_slot: Option<(CreditRefundOutcome, bool)> = None;
    let _ = run_ledger(state, &state.membership_wallet, false, |d| {
        if let Some(rec) = d.marketplace_credit_refunds.get(rid).cloned() {
            if req
                .expected_buyer_id
                .is_some_and(|u| rec.buyer_user_id != u)
            {
                return Err(ApiError::forbidden("본인의 주문만 취소할 수 있어요."));
            }
            out_slot = Some((
                pre.to_outcome(rec, product_id.clone(), product_name.clone()),
                false,
            ));
            return Ok(Value::Null);
        }
        let res = d
            .reservations
            .iter()
            .find(|r| r.id == rid && is_market_credit_res(r))
            .cloned()
            .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
        if req.expected_buyer_id.is_some_and(|u| res.user_id != u) {
            return Err(ApiError::forbidden("본인의 주문만 취소할 수 있어요."));
        }
        let credits = if res.captured_amount > 0 {
            res.captured_amount
        } else {
            res.requested_amount
        };
        if res.status != "captured" || credits == 0 {
            return Err(ApiError::conflict(
                "commerce_order_not_cancelable",
                "승인 완료된 주문만 취소할 수 있어요.",
                None,
            ));
        }
        let krw = res
            .metadata
            .get("krwAmount")
            .and_then(Value::as_u64)
            .filter(|&v| v > 0)
            .unwrap_or_else(|| credits.saturating_mul(KRW_PER_CREDIT));
        let before = (!state.journal.has_store(state)).then(|| d.clone());
        let tx = (|| -> Result<(CreditRefundOutcome, bool), ApiError> {
            let reason_clean = if req.reason.trim().is_empty() {
                "마켓 크레딧 주문 환불".into()
            } else {
                bounded_str(req.reason, 240)
            };
            let refund_key = format!("refund:market-credit:{rid}");
            let buyer_grant = d.grant_lot(GrantLotInput {
                user_id: &res.user_id, asset: "studio_credit", amount: credits, source: "refund",
                source_key: &refund_key, source_ref: Some(rid.to_string()), expires_at_ms: None,
                reason: &reason_clean, entry_type: Some("refund"),
                metadata: json!({
                    "referenceType": "marketplace_credit_refund", "referenceKey": rid, "reservationId": rid,
                    "releaseId": pre.release_id, "productId": product_id, "actorId": req.actor_id, "actorKind": req.actor_kind,
                }),
            }, now_ms);
            if !buyer_grant.granted {
                return Err(ApiError::conflict(
                    "commerce_credit_refund_failed",
                    "구매자 크레딧 환불 적립을 완료할 수 없어요.",
                    None,
                ));
            }
            let sale_key = format!("marketplace-credit-sale:{rid}");
            let offset_idem = format!("debt-offset:{sale_key}");
            let sale_lot = d
                .lots
                .iter()
                .find(|l| l.asset == "studio_credit" && l.source_key == sale_key)
                .cloned();
            let offset_entry = d
                .ledger_entries
                .iter()
                .find(|e| e.asset == "studio_credit" && e.idempotency_key == offset_idem)
                .cloned();
            let seller_id = sale_lot
                .as_ref()
                .map(|l| l.user_id.clone())
                .or_else(|| offset_entry.as_ref().map(|e| e.user_id.clone()))
                .or_else(|| pre.fb_seller_id.clone())
                .or_else(|| product_id.split_once('/').map(|(o, _)| o.to_string()))
                .unwrap_or_default();
            let target = sale_lot
                .as_ref()
                .and_then(|l| l.metadata.get("sellerCredits").and_then(Value::as_u64))
                .or_else(|| {
                    offset_entry
                        .as_ref()
                        .and_then(|e| e.metadata.get("sellerCredits").and_then(Value::as_u64))
                })
                .or_else(|| sale_lot.as_ref().map(|l| l.granted_amount))
                .or_else(|| offset_entry.as_ref().map(|e| e.amount))
                .unwrap_or_else(|| marketplace_seller_credits(credits));
            let (recovered, shortfall) = clawback_seller_credits(
                d,
                &seller_id,
                rid,
                &res.user_id,
                &product_id,
                &sale_key,
                target,
                &reason_clean,
                now_ms,
            );
            let record = MarketplaceCreditRefundRecord {
                reservation_id: rid.to_string(),
                buyer_user_id: res.user_id.clone(),
                seller_user_id: seller_id,
                product_id: product_id.clone(),
                refunded_credits: credits,
                refunded_krw_amount: krw,
                seller_clawback_credits: recovered,
                seller_shortfall_credits: shortfall,
                reason: reason_clean,
                actor_id: req.actor_id.to_string(),
                actor_kind: req.actor_kind.to_string(),
                refunded_at_ms: now_ms,
            };
            d.marketplace_credit_refunds
                .insert(rid.to_string(), record.clone());
            let has_other_credit = d.reservations.iter().any(|o| {
                o.id != rid
                    && o.user_id == res.user_id
                    && o.status == "captured"
                    && is_market_credit_res(o)
                    && !d.marketplace_credit_refunds.contains_key(&o.id)
                    && res_product_id(d, o, &meta)
                        .is_some_and(|p| matches_product(&p, &product_id, &pre.release_id))
            });
            let revoke = !has_other_credit && !has_active_card;
            if revoke {
                for ent in &mut d.entitlements {
                    if ent.user_id == res.user_id
                        && ent.product_type == "market-resource"
                        && ent.revoked_at_ms.is_none()
                        && matches_product(&ent.product_id, &product_id, &pre.release_id)
                    {
                        ent.revoked_at_ms = Some(now_ms);
                    }
                }
            }
            Ok((
                pre.to_outcome(record, product_id.clone(), product_name.clone()),
                revoke,
            ))
        })();
        match tx {
            Ok(pair) => {
                out_slot = Some(pair);
                Ok(Value::Null)
            }
            Err(err) => {
                if let Some(prev) = before {
                    *d = prev;
                }
                Err(err)
            }
        }
    })?;
    let (outcome, revoke_commerce) =
        out_slot.ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;

    if revoke_commerce {
        let mut g = state
            .commerce
            .inner
            .write()
            .map_err(|_| database_unavailable_503("commerce"))?;
        if !g.orders.values().any(|o| {
            is_active_commerce_order(
                o,
                &outcome.record.buyer_user_id,
                &outcome.product_id,
                &outcome.release_id,
            )
        }) {
            g.entitlements.retain(|(owner, key), _| {
                !(owner == &outcome.record.buyer_user_id
                    && matches_product(key, &outcome.product_id, &outcome.release_id))
            });
        }
    }
    Ok(outcome)
}

/// 카드 주문을 취소한 뒤 같은 상품의 활성 카드·크레딧 구매가 없으면 월렛 이용권을 회수한다.
pub(crate) fn revoke_wallet_market_entitlement_without_remaining_purchase(
    state: &CoreState,
    user_id: &str,
    product_id: &str,
    release_id: &str,
    canceled_order_id: &str,
    now_ms: u64,
) -> Result<(), ApiError> {
    let has_other_card = {
        let g = state
            .commerce
            .inner
            .read()
            .map_err(|_| database_unavailable_503("commerce"))?;
        g.orders.values().any(|o| {
            o.id != canceled_order_id
                && is_active_commerce_order(o, user_id, product_id, release_id)
        })
    };
    if has_other_card {
        return Ok(());
    }
    if find_active_credit_entitlement(state, user_id, product_id, release_id)?.is_some() {
        return Ok(());
    }
    let _ = run_ledger(state, &state.membership_wallet, false, |d| {
        for ent in &mut d.entitlements {
            if ent.user_id == user_id
                && ent.product_type == "market-resource"
                && ent.revoked_at_ms.is_none()
                && matches_product(&ent.product_id, product_id, release_id)
            {
                ent.revoked_at_ms = Some(now_ms);
            }
        }
        Ok(Value::Null)
    })?;
    Ok(())
}

/// 구매자가 특정 상품에 대해 환불되지 않은 활성 `studio_credit` 구매를 보유 중인지 확인한다.
pub(crate) fn find_active_credit_entitlement(
    state: &CoreState,
    user_id: &str,
    product_id: &str,
    release_id: &str,
) -> Result<Option<(String, String)>, ApiError> {
    let mut rel_ids = Vec::new();
    let _ = run_ledger(state, &state.membership_wallet, true, |d| {
        rel_ids.extend(
            d.reservations
                .iter()
                .filter(|r| {
                    r.user_id == user_id
                        && r.status == "captured"
                        && is_market_credit_res(r)
                        && !d.marketplace_credit_refunds.contains_key(&r.id)
                })
                .filter_map(res_release_id),
        );
        Ok(Value::Null)
    })?;
    if rel_ids.is_empty() {
        return Ok(None);
    }
    let meta = resolve_marketplace_order_metadata(state, &rel_ids)?;
    let mut found = None;
    let _ = run_ledger(state, &state.membership_wallet, true, |d| {
        for r in &d.reservations {
            if r.user_id != user_id
                || r.status != "captured"
                || !is_market_credit_res(r)
                || d.marketplace_credit_refunds.contains_key(&r.id)
            {
                continue;
            }
            if res_product_id(d, r, &meta)
                .is_some_and(|p| matches_product(&p, product_id, release_id))
                || res_release_id(r)
                    .is_some_and(|rel| matches_product(&rel, product_id, release_id))
            {
                found = Some((r.id.clone(), format_iso8601_utc(r.updated_at_ms)));
                break;
            }
        }
        Ok(Value::Null)
    })?;
    Ok(found)
}
