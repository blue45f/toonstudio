#![forbid(unsafe_code)]
//! `studio_credit` 주문 투영 · 전자 영수증 조회 · 구매자/관리자 취소 공유 헬퍼 및 소비 판정.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};

use super::commerce::{
    apply_verified_payment, cancel_order_and_reconcile_entitlement, no_store_json, parse_json_body,
    require_active_user, require_user, CommerceEntitlementRecord, CommerceInner,
    CommerceOrderRecord, CommerceState,
};
use super::commerce_market_contract::project_order_public_entry_with_extras;
use super::commerce_payment_provider::{unavailable, verify_payment, Action};
use super::creator_marketplace::{
    resolve_marketplace_order_metadata,
    types::{catalog_product_id, LibraryItemRecord},
};
use super::domain_store::run_ledger;
use super::membership_wallet::credit_refund::{
    find_active_credit_entitlement, refund_marketplace_credit_order,
    revoke_wallet_market_entitlement_without_remaining_purchase, CreditRefundOutcome,
    CreditRefundRequest,
};
use super::CoreState;
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

const FALLBACK_KRW_PER_CREDIT: u64 = 10;

#[derive(Debug, Clone, Default)]
pub(super) struct OrderProjectionExtras {
    pub credit_amount: Option<u64>,
    pub refunded_credits: Option<u64>,
    pub cancel_reason: Option<String>,
    pub cancelable: Option<bool>,
}

#[derive(Debug, Clone)]
pub(super) struct ProjectedOrder {
    pub record: CommerceOrderRecord,
    pub extras: OrderProjectionExtras,
}

pub(super) fn project_credit_orders(
    core: Option<&CoreState>,
    user_id: Option<&str>,
) -> Result<Vec<ProjectedOrder>, ApiError> {
    project_credit_orders_filtered(core, user_id, None)
}

pub(super) fn find_credit_order_by_id(
    core: &CoreState,
    order_id: &str,
) -> Result<Option<ProjectedOrder>, ApiError> {
    Ok(
        project_credit_orders_filtered(Some(core), None, Some(order_id))?
            .into_iter()
            .next(),
    )
}

fn project_credit_orders_filtered(
    core: Option<&CoreState>,
    user_id: Option<&str>,
    only_id: Option<&str>,
) -> Result<Vec<ProjectedOrder>, ApiError> {
    let Some(core) = core else {
        return Ok(Vec::new());
    };
    type RawTuple = (
        String,
        String,
        String,
        u64,
        u64,
        String,
        u64,
        u64,
        Option<(String, String)>,
        Option<String>,
        Option<(u64, u64, String)>,
    );
    let mut raw: Vec<RawTuple> = Vec::new();
    let _ = run_ledger(core, &core.membership_wallet, true, |d| {
        for r in &d.reservations {
            if r.status != "captured"
                || r.feature_key.as_deref() != Some("market.purchase")
                || user_id.is_some_and(|uid| r.user_id != uid)
                || only_id.is_some_and(|oid| r.id != oid)
                || r.metadata.get("purchaseKind").and_then(Value::as_str)
                    == Some("studio-decoration")
            {
                continue;
            }
            let Some(rel) = r
                .metadata
                .get("releaseId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let credits = if r.captured_amount > 0 {
                r.captured_amount
            } else {
                r.requested_amount
            };
            let krw = r
                .metadata
                .get("krwAmount")
                .and_then(Value::as_u64)
                .filter(|&v| v > 0)
                .unwrap_or_else(|| credits.saturating_mul(FALLBACK_KRW_PER_CREDIT));
            let fb = d
                .market_releases
                .get(rel)
                .map(|m| (m.product_id.clone(), m.product_name.clone()));
            let meta_pid = r
                .metadata
                .get("productId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let refund = d
                .marketplace_credit_refunds
                .get(&r.id)
                .map(|x| (x.refunded_credits, x.refunded_at_ms, x.reason.clone()));
            raw.push((
                r.id.clone(),
                r.user_id.clone(),
                rel.into(),
                krw,
                credits,
                r.idempotency_key.clone(),
                r.created_at_ms,
                r.updated_at_ms,
                fb,
                meta_pid,
                refund,
            ));
        }
        Ok(Value::Null)
    })?;
    if raw.is_empty() {
        return Ok(Vec::new());
    }
    let rel_ids: Vec<String> = raw.iter().map(|e| e.2.clone()).collect();
    let meta = resolve_marketplace_order_metadata(core, &rel_ids)?;
    Ok(raw
        .into_iter()
        .map(
            |(id, uid, rel, krw, credits, idem, created_ms, updated_ms, fb, meta_pid, refund)| {
                let (product_id, product_name) = meta
                    .get(&rel)
                    .cloned()
                    .or(fb)
                    .unwrap_or_else(|| (meta_pid.unwrap_or_else(|| rel.clone()), rel.clone()));
                let approved_at = format_iso8601_utc(updated_ms);
                let (status, balance, canceled_at, updated_at, refunded_credits, cancel_reason) =
                    match refund {
                        Some((rc, r_ms, reason)) => (
                            "CANCELED".into(),
                            0,
                            Some(format_iso8601_utc(r_ms)),
                            format_iso8601_utc(r_ms.max(updated_ms)),
                            rc,
                            Some(reason),
                        ),
                        None => ("DONE".into(), krw, None, approved_at.clone(), 0, None),
                    };
                ProjectedOrder {
                    record: CommerceOrderRecord {
                        id,
                        user_id: uid,
                        title_id: rel.clone(),
                        amount: krw,
                        currency: "KRW".into(),
                        provider: "studio_credit".into(),
                        status,
                        payment_key: None,
                        idempotency_key: Some(idem),
                        created_at: format_iso8601_utc(created_ms),
                        updated_at,
                        product_id: Some(product_id),
                        resource_id: Some(rel),
                        product_name: Some(product_name),
                        method: Some("studio_credit".into()),
                        approved_at: Some(approved_at),
                        canceled_at,
                        provider_mode: Some("live".into()),
                        balance_amount: Some(balance),
                        provider_verified: false,
                    },
                    extras: OrderProjectionExtras {
                        credit_amount: Some(credits),
                        refunded_credits: Some(refunded_credits),
                        cancel_reason,
                        cancelable: None,
                    },
                }
            },
        )
        .collect())
}

pub(super) fn credit_outcome_to_projected(outcome: &CreditRefundOutcome) -> ProjectedOrder {
    let approved_at = format_iso8601_utc(outcome.approved_at_ms);
    let canceled_at = format_iso8601_utc(outcome.record.refunded_at_ms);
    ProjectedOrder {
        record: CommerceOrderRecord {
            id: outcome.record.reservation_id.clone(),
            user_id: outcome.record.buyer_user_id.clone(),
            title_id: outcome.release_id.clone(),
            amount: outcome.record.refunded_krw_amount,
            currency: "KRW".into(),
            provider: "studio_credit".into(),
            status: "CANCELED".into(),
            payment_key: None,
            idempotency_key: (!outcome.idempotency_key.is_empty())
                .then(|| outcome.idempotency_key.clone()),
            created_at: format_iso8601_utc(outcome.created_at_ms),
            updated_at: format_iso8601_utc(
                outcome.record.refunded_at_ms.max(outcome.approved_at_ms),
            ),
            product_id: Some(outcome.product_id.clone()),
            resource_id: Some(outcome.release_id.clone()),
            product_name: Some(outcome.product_name.clone()),
            method: Some("studio_credit".into()),
            approved_at: Some(approved_at),
            canceled_at: Some(canceled_at),
            provider_mode: Some("live".into()),
            balance_amount: Some(0),
            provider_verified: false,
        },
        extras: OrderProjectionExtras {
            credit_amount: Some(outcome.record.refunded_credits),
            refunded_credits: Some(outcome.record.refunded_credits),
            cancel_reason: Some(outcome.record.reason.clone()),
            cancelable: Some(false),
        },
    }
}

fn library_item_matches_order(item: &LibraryItemRecord, order: &CommerceOrderRecord) -> bool {
    if item.user_id != order.user_id {
        return false;
    }
    let prod_id = order.product_id.as_deref().unwrap_or(&order.title_id);
    let res_id = order.resource_id.as_deref().unwrap_or(&order.title_id);
    if let Some(ref pub_id) = item.publisher_id {
        let slash = catalog_product_id(pub_id, &item.package_id);
        let colon = format!("{pub_id}:{}", item.package_id);
        if slash.eq_ignore_ascii_case(prod_id)
            || colon.eq_ignore_ascii_case(prod_id)
            || slash.eq_ignore_ascii_case(&order.title_id)
            || colon.eq_ignore_ascii_case(&order.title_id)
        {
            return true;
        }
    }
    let matches_rel =
        |r: &str| r.eq_ignore_ascii_case(res_id) || r.eq_ignore_ascii_case(&order.title_id);
    item.added_from_release_id
        .as_deref()
        .is_some_and(matches_rel)
        || item
            .last_confirmed_release_id
            .as_deref()
            .is_some_and(matches_rel)
}

fn is_consumed_in_items(items: &[LibraryItemRecord], order: &CommerceOrderRecord) -> bool {
    let purchase_ms = order
        .approved_at
        .as_deref()
        .or(Some(order.created_at.as_str()))
        .and_then(parse_iso8601_ms)
        .and_then(|v| u64::try_from(v).ok())
        .unwrap_or(0);
    items.iter().any(|item| {
        library_item_matches_order(item, order)
            && (item.added_at_ms >= purchase_ms
                || item.last_confirmed_at_ms.is_some_and(|t| t >= purchase_ms)
                || (item.archived_at_ms.is_none() && item.updated_at_ms >= purchase_ms))
    })
}

pub(super) fn populate_orders_cancelable(
    core: Option<&CoreState>,
    orders: &mut [ProjectedOrder],
) -> Result<(), ApiError> {
    let Some(core) = core else { return Ok(()) };
    let user_ids: HashSet<&str> = orders.iter().map(|o| o.record.user_id.as_str()).collect();
    if user_ids.is_empty() {
        return Ok(());
    }
    let mut by_user: HashMap<String, Vec<LibraryItemRecord>> = HashMap::new();
    let _ = run_ledger(core, &core.creator_marketplace, true, |d| {
        for item in d.library_items.values() {
            if user_ids.contains(item.user_id.as_str()) {
                by_user
                    .entry(item.user_id.clone())
                    .or_default()
                    .push(item.clone());
            }
        }
        Ok(Value::Null)
    })?;
    for entry in orders.iter_mut() {
        entry.extras.cancelable = Some(if entry.record.status != "DONE" {
            false
        } else {
            let items = by_user
                .get(&entry.record.user_id)
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            !is_consumed_in_items(items, &entry.record)
        });
    }
    Ok(())
}

fn is_order_consumed(core: &CoreState, order: &CommerceOrderRecord) -> Result<bool, ApiError> {
    let mut items = Vec::new();
    let _ = run_ledger(core, &core.creator_marketplace, true, |d| {
        items.extend(
            d.library_items
                .values()
                .filter(|i| i.user_id == order.user_id)
                .cloned(),
        );
        Ok(Value::Null)
    })?;
    Ok(is_consumed_in_items(&items, order))
}

pub(super) fn parse_optional_cancel_reason(
    req: &HttpRequest,
    default_reason: &str,
) -> Result<String, ApiError> {
    if req.body.is_empty() {
        return Ok(default_reason.to_string());
    }
    let body = parse_json_body(req)?;
    Ok(body
        .get("reason")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(200).collect::<String>())
        .unwrap_or_else(|| default_reason.to_string()))
}

pub(super) fn canceled_order_response_json(projected: &ProjectedOrder) -> Value {
    let mut entry = project_order_public_entry_with_extras(&projected.record, &projected.extras);
    if let Value::Object(ref mut map) = entry {
        map.insert("ok".into(), json!(true));
        map.insert("order".into(), json!(projected.record));
    }
    entry
}

fn restore_credit_entitlement(
    guard: &mut CommerceInner,
    user_id: &str,
    ent_key: &str,
    active_credit: Option<(String, String)>,
) {
    if let Some((credit_res_id, granted_at)) = active_credit {
        guard
            .entitlements
            .entry((user_id.to_string(), ent_key.to_string()))
            .or_insert(CommerceEntitlementRecord {
                user_id: user_id.to_string(),
                title_id: ent_key.to_string(),
                order_id: credit_res_id,
                granted_at,
            });
    }
}

/// 카드(`toss`)·모의(`mock`) 주문을 공급자 검증 후 취소하고 교차 원장 크레딧 이용권을 보존한다.
pub(super) fn cancel_commerce_order_with_provider(
    core: Option<&CoreState>,
    config: &ServerConfig,
    existing: &CommerceOrderRecord,
    reason: String,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    // 외부 HTTP(Toss 조회·취소)는 state.inner 쓰기 잠금 바깥에서 수행해 전역 잠금 경합을 방지한다.
    let verified_payment = if existing.provider == "mock" {
        config
            .commerce_payment
            .require_mock(config.is_production())?;
        None
    } else if let Some(key) = existing.payment_key.as_deref() {
        let core_ref = core.ok_or_else(unavailable)?;
        let mut target = existing.clone();
        if target.provider_mode.is_none() {
            let queried = verify_payment(
                &config.commerce_payment,
                core_ref.outbound.as_ref(),
                config.is_production(),
                &target,
                key,
                Action::Query,
            )?;
            if queried.status == "CANCELED" {
                Some(queried)
            } else {
                target.provider_mode = queried.provider_mode;
                Some(verify_payment(
                    &config.commerce_payment,
                    core_ref.outbound.as_ref(),
                    config.is_production(),
                    &target,
                    key,
                    Action::Cancel,
                )?)
            }
        } else {
            Some(verify_payment(
                &config.commerce_payment,
                core_ref.outbound.as_ref(),
                config.is_production(),
                &target,
                key,
                Action::Cancel,
            )?)
        }
    } else {
        return Err(unavailable());
    };

    // 잠금 순서 준수: membership_wallet 읽기는 commerce 쓰기 잠금 진입 전에 수행한다.
    let ent_key_hint = existing
        .product_id
        .as_deref()
        .unwrap_or(existing.title_id.as_str());
    let active_credit = match core {
        Some(c) => {
            find_active_credit_entitlement(c, &existing.user_id, ent_key_hint, &existing.title_id)?
        }
        None => None,
    };

    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    // 쓰기 잠금 획득 후 최신 주문을 재조회해 TOCTOU 경쟁을 차단한다.
    let current = guard
        .orders
        .get(&existing.id)
        .cloned()
        .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
    let ent_key = current
        .product_id
        .as_deref()
        .unwrap_or(current.title_id.as_str())
        .to_string();
    if current.status == "CANCELED" {
        let cancel_reason = guard
            .cancel_reasons
            .get(&current.id)
            .cloned()
            .or(Some(reason));
        restore_credit_entitlement(
            &mut guard,
            &current.user_id,
            &ent_key,
            active_credit.clone(),
        );
        drop(guard);
        return finish_card_cancel_without_guard(core, current, cancel_reason, active_credit);
    }
    if let Some(payment) = verified_payment {
        let applied = apply_verified_payment(&mut guard, &current, payment)?;
        if applied.status == "CANCELED" {
            guard
                .cancel_reasons
                .insert(current.id.clone(), reason.clone());
            restore_credit_entitlement(
                &mut guard,
                &applied.user_id,
                &ent_key,
                active_credit.clone(),
            );
            drop(guard);
            return finish_card_cancel_without_guard(core, applied, Some(reason), active_credit);
        }
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let updated = cancel_order_and_reconcile_entitlement(&mut guard, &current.id, &now_iso)
        .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
    guard
        .cancel_reasons
        .insert(current.id.clone(), reason.clone());
    restore_credit_entitlement(
        &mut guard,
        &updated.user_id,
        &ent_key,
        active_credit.clone(),
    );
    drop(guard);
    finish_card_cancel_without_guard(core, updated, Some(reason), active_credit)
}

fn drop_commerce_guard_then_revoke(
    core: Option<&CoreState>,
    should_revoke: bool,
    user_id: &str,
    product_id: &str,
    release_id: &str,
    canceled_order_id: &str,
) -> Result<(), ApiError> {
    if !should_revoke {
        return Ok(());
    }
    let Some(core) = core else {
        return Ok(());
    };
    revoke_wallet_market_entitlement_without_remaining_purchase(
        core,
        user_id,
        product_id,
        release_id,
        canceled_order_id,
        unix_timestamp_ms(),
    )
}

fn finish_card_cancel_without_guard(
    core: Option<&CoreState>,
    record: CommerceOrderRecord,
    cancel_reason: Option<String>,
    active_credit: Option<(String, String)>,
) -> Result<HttpResponse, ApiError> {
    drop_commerce_guard_then_revoke(
        core,
        active_credit.is_none(),
        &record.user_id,
        record
            .product_id
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or(record.title_id.as_str()),
        &record.title_id,
        &record.id,
    )?;
    let proj = ProjectedOrder {
        record,
        extras: OrderProjectionExtras {
            cancel_reason,
            cancelable: Some(false),
            ..Default::default()
        },
    };
    Ok(no_store_json(200, &canceled_order_response_json(&proj)))
}

pub(super) fn get_order_receipt(
    core: Option<&CoreState>,
    order_id: &str,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let uid = require_user(ctx)?;
    let is_admin = storage
        .find_user_by_id(uid)
        .is_some_and(|u| u.status == "active" && u.role == "admin");
    let from_commerce = {
        let guard = state
            .inner
            .read()
            .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
        guard
            .orders
            .get(order_id)
            .cloned()
            .map(|rec| ProjectedOrder {
                extras: OrderProjectionExtras {
                    cancel_reason: guard.cancel_reasons.get(order_id).cloned(),
                    ..Default::default()
                },
                record: rec,
            })
    };
    let projected = match from_commerce {
        Some(p) => p,
        None => core
            .and_then(|c| find_credit_order_by_id(c, order_id).transpose())
            .transpose()?
            .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?,
    };
    if projected.record.user_id != uid && !is_admin {
        return Err(ApiError::forbidden(
            "본인의 주문 영수증만 조회할 수 있어요.",
        ));
    }
    let o = &projected.record;
    let product_id = o
        .product_id
        .as_deref()
        .filter(|s| !s.is_empty())
        .unwrap_or(&o.title_id);
    let title = o
        .product_name
        .as_deref()
        .filter(|s| !s.is_empty())
        .unwrap_or(&o.title_id);
    let provider_mode = o
        .provider_mode
        .as_deref()
        .unwrap_or(match o.provider.as_str() {
            "mock" => "mock",
            "studio_credit" => "live",
            _ => "test",
        });
    let method = o.method.as_deref().unwrap_or(match o.provider.as_str() {
        "mock" => "mock",
        "studio_credit" => "studio_credit",
        _ => "card",
    });
    let balance = if o.status == "CANCELED" {
        0
    } else {
        o.balance_amount.unwrap_or(o.amount)
    };
    let mut map = serde_json::Map::new();
    map.insert("orderId".into(), json!(o.id));
    map.insert("orderName".into(), json!(title));
    map.insert("productType".into(), json!("market-resource"));
    map.insert("productId".into(), json!(product_id));
    if let Some(res_id) = o.resource_id.as_deref().filter(|s| !s.is_empty()) {
        map.insert("resourceId".into(), json!(res_id));
    }
    map.insert("resourceTitle".into(), json!(title));
    map.insert("provider".into(), json!(o.provider));
    map.insert("providerMode".into(), json!(provider_mode));
    map.insert("status".into(), json!(o.status));
    map.insert("method".into(), json!(method));
    map.insert("currency".into(), json!("KRW"));
    map.insert("totalAmount".into(), json!(o.amount));
    map.insert("balanceAmount".into(), json!(balance));
    if let Some(c) = projected.extras.credit_amount {
        map.insert("creditAmount".into(), json!(c));
    }
    if let Some(rc) = projected.extras.refunded_credits {
        map.insert("refundedCredits".into(), json!(rc));
    }
    map.insert("approvedAt".into(), json!(o.approved_at));
    map.insert("canceledAt".into(), json!(o.canceled_at));
    map.insert("cancelReason".into(), json!(projected.extras.cancel_reason));
    map.insert(
        "issuedAt".into(),
        json!(format_iso8601_utc(unix_timestamp_ms())),
    );
    Ok(no_store_json(200, &Value::Object(map)))
}

pub(super) fn buyer_cancel_order(
    core: Option<&CoreState>,
    config: &ServerConfig,
    order_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let uid = require_active_user(ctx, storage)?;
    let reason = parse_optional_cancel_reason(req, "구매자 요청 취소")?;
    let existing = {
        let g = state
            .inner
            .read()
            .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
        g.orders
            .get(order_id)
            .cloned()
            .map(|o| (o, g.cancel_reasons.get(order_id).cloned()))
    };
    let Some((existing, prev_reason)) = existing else {
        let core = core.ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
        let mut credit = find_credit_order_by_id(core, order_id)?
            .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
        if credit.record.user_id != uid {
            return Err(ApiError::forbidden("본인의 주문만 취소할 수 있어요."));
        }
        if credit.record.status == "CANCELED" {
            credit.extras.cancelable = Some(false);
            return Ok(no_store_json(200, &canceled_order_response_json(&credit)));
        }
        if credit.record.status != "DONE" {
            return Err(ApiError::conflict(
                "commerce_order_not_cancelable",
                "승인 완료된 주문만 취소할 수 있어요.",
                None,
            ));
        }
        if is_order_consumed(core, &credit.record)? {
            return Err(ApiError::conflict(
                "commerce_order_already_consumed",
                "이미 내 라이브러리에 추가해 사용한 상품은 직접 취소할 수 없어요.",
                None,
            ));
        }
        let outcome = refund_marketplace_credit_order(
            core,
            CreditRefundRequest {
                reservation_id: order_id,
                actor_id: uid,
                actor_kind: "buyer",
                reason: &reason,
                expected_buyer_id: Some(uid),
            },
            unix_timestamp_ms(),
        )?;
        return Ok(no_store_json(
            200,
            &canceled_order_response_json(&credit_outcome_to_projected(&outcome)),
        ));
    };
    if existing.user_id != uid {
        return Err(ApiError::forbidden("본인의 주문만 취소할 수 있어요."));
    }
    if existing.status == "CANCELED" {
        let proj = ProjectedOrder {
            record: existing,
            extras: OrderProjectionExtras {
                cancel_reason: prev_reason,
                cancelable: Some(false),
                ..Default::default()
            },
        };
        return Ok(no_store_json(200, &canceled_order_response_json(&proj)));
    }
    if existing.status != "DONE" {
        return Err(ApiError::conflict(
            "commerce_order_not_cancelable",
            "승인 완료된 주문만 취소할 수 있어요.",
            None,
        ));
    }
    if let Some(c) = core {
        if is_order_consumed(c, &existing)? {
            return Err(ApiError::conflict(
                "commerce_order_already_consumed",
                "이미 내 라이브러리에 추가해 사용한 상품은 직접 취소할 수 없어요.",
                None,
            ));
        }
    }
    cancel_commerce_order_with_provider(core, config, &existing, reason, state)
}
