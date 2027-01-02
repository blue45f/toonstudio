#![forbid(unsafe_code)]
//! 상거래 결제 승인, 검증된 정산 반영, Toss 웹훅 동기화, 주문 취소 및 권한 조정.

use serde_json::{json, Value};

use super::super::commerce_market_contract::confirm_payment_json;
use super::super::commerce_payment_provider;
use super::super::CoreState;
use super::{
    no_store_json, paid_replay, parse_json_body, require_active_user, CommerceEntitlementRecord,
    CommerceInner, CommerceOrderRecord, CommerceState,
};
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

pub(super) fn confirm_payment(
    core: Option<&CoreState>,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let uid = require_active_user(ctx, storage)?;
    let body = parse_json_body(req)?;
    let order_id = body
        .get("orderId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("orderId가 필요해요."))?;
    let payment_key = body
        .get("paymentKey")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("paymentKey가 필요해요."))?;
    let amount = body
        .get("amount")
        .and_then(Value::as_u64)
        .ok_or_else(|| ApiError::bad_request("결제 금액이 필요해요."))?;

    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::state_poisoned("Commerce state poisoned"))?;
    let existing = guard
        .orders
        .get(order_id)
        .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?
        .clone();
    if existing.user_id != uid {
        return Err(ApiError::forbidden("본인의 주문만 결제 승인할 수 있어요."));
    }
    if existing.status == "CANCELED" {
        return Err(ApiError::conflict(
            "ORDER_CANCELED",
            "이미 취소된 주문이에요.",
            None,
        ));
    }
    if existing.amount != amount {
        return Err(ApiError::new(
            400,
            json!({
                "code": "AMOUNT_MISMATCH",
                "error": "결제 금액이 주문 금액과 일치하지 않아요.",
            }),
        ));
    }
    let ent_key = existing
        .product_id
        .clone()
        .unwrap_or_else(|| existing.title_id.clone());
    if existing
        .payment_key
        .as_deref()
        .is_some_and(|key| key != payment_key)
    {
        return Err(ApiError::bad_request(
            "주문의 결제 식별자가 일치하지 않아요.",
        ));
    }
    let replay = paid_replay::classify(
        &existing.status,
        &existing.provider,
        existing.payment_key.as_deref(),
        payment_key,
        existing.provider_verified,
    );
    if existing.provider == "mock" {
        config
            .commerce_payment
            .require_mock(config.is_production())?;
        if payment_key != format!("mock_pay_{}", existing.id) {
            return Err(ApiError::forbidden(
                "개발용 모의 결제 식별자가 일치하지 않아요.",
            ));
        }
    }
    if replay == paid_replay::PaidReplay::RejectUnboundMock {
        return Err(ApiError::bad_request(
            "주문의 결제 식별자가 일치하지 않아요.",
        ));
    }
    if replay == paid_replay::PaidReplay::Cached {
        let ent = guard.entitlements.get(&(uid.to_string(), ent_key)).cloned();
        return Ok(no_store_json(
            200,
            &confirm_payment_json(&existing, ent.as_ref(), true),
        ));
    }
    let payment = if existing.provider == "mock" {
        commerce_payment_provider::VerifiedPayment {
            payment_key: payment_key.to_string(),
            status: "DONE".to_string(),
            balance: existing.amount,
            method: Some("mock".to_string()),
            approved_at: Some(format_iso8601_utc(unix_timestamp_ms())),
            provider_mode: Some("mock".to_string()),
        }
    } else {
        let core = core.ok_or_else(commerce_payment_provider::unavailable)?;
        let action = if config.is_production()
            || replay != paid_replay::PaidReplay::NotPaid
            || existing.provider_mode.is_none()
        {
            commerce_payment_provider::Action::Query
        } else {
            commerce_payment_provider::Action::Confirm
        };
        commerce_payment_provider::verify_payment(
            &config.commerce_payment,
            core.outbound.as_ref(),
            config.is_production(),
            &existing,
            payment_key,
            action,
        )?
    };
    let updated = apply_verified_payment(&mut guard, &existing, payment)?;
    let ent = guard.entitlements.get(&(uid.to_string(), ent_key)).cloned();
    Ok(no_store_json(
        200,
        &confirm_payment_json(&updated, ent.as_ref(), false),
    ))
}

pub(in crate::routes) fn apply_verified_payment(
    guard: &mut CommerceInner,
    existing: &CommerceOrderRecord,
    payment: commerce_payment_provider::VerifiedPayment,
) -> Result<CommerceOrderRecord, ApiError> {
    if guard.orders.values().any(|order| {
        order.id != existing.id
            && order.payment_key.as_deref() == Some(payment.payment_key.as_str())
    }) {
        return Err(ApiError::conflict(
            "PAYMENT_KEY_REUSED",
            "다른 주문에 연결된 결제 식별자예요.",
            None,
        ));
    }
    if existing.status == "CANCELED" && payment.status != "CANCELED" {
        // 오래된 알림이 취소된 주문이나 권한을 되살릴 수 없다.
        return Err(ApiError::conflict(
            "ORDER_CANCELED",
            "이미 취소된 주문이에요.",
            None,
        ));
    }
    // Even authenticated provider responses can arrive stale. Once verified,
    // payment balance and terminal settlement must not move backwards.
    let regresses = existing.provider_verified
        && match existing.status.as_str() {
            "DONE" => !matches!(
                payment.status.as_str(),
                "DONE" | "PARTIAL_CANCELED" | "CANCELED"
            ),
            "PARTIAL_CANCELED" => {
                !matches!(payment.status.as_str(), "PARTIAL_CANCELED" | "CANCELED")
                    || payment.balance > existing.balance_amount.unwrap_or(existing.amount)
            }
            "ABORTED" | "EXPIRED" => {
                payment.status != existing.status && payment.status != "CANCELED"
            }
            _ => false,
        };
    if regresses {
        return Err(ApiError::conflict(
            "ORDER_STATE_REGRESSION",
            "이전 결제 상태는 현재 정산 상태를 되돌릴 수 없어요.",
            None,
        ));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let order = guard
        .orders
        .get_mut(&existing.id)
        .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."))?;
    order.status = payment.status;
    order.payment_key = Some(payment.payment_key);
    order.method = payment.method;
    if payment.approved_at.is_some() {
        order.approved_at = payment.approved_at;
    }
    order.balance_amount = Some(payment.balance);
    order.provider_verified = order.provider == "toss";
    order.provider_mode = payment.provider_mode;
    order.updated_at = now_iso.clone();
    let updated = order.clone();
    let ent_key = updated
        .product_id
        .clone()
        .unwrap_or_else(|| updated.title_id.clone());
    if updated.status == "DONE" || (updated.status == "PARTIAL_CANCELED" && payment.balance > 0) {
        guard.entitlements.insert(
            (updated.user_id.clone(), ent_key.clone()),
            CommerceEntitlementRecord {
                user_id: updated.user_id.clone(),
                title_id: ent_key,
                order_id: updated.id.clone(),
                granted_at: now_iso,
            },
        );
    } else if updated.status == "CANCELED" {
        return cancel_order_and_reconcile_entitlement(guard, &updated.id, &now_iso)
            .ok_or_else(|| ApiError::not_found("주문을 찾을 수 없어요."));
    }
    Ok(updated)
}

pub(super) fn handle_toss_webhook(
    core: Option<&CoreState>,
    config: &ServerConfig,
    req: &HttpRequest,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    config
        .commerce_payment
        .verify_webhook_signature(req.single_header("x-toss-signature").unwrap_or("").trim())?;
    let body = parse_json_body(req)?;
    let data = body.get("data").unwrap_or(&body);
    let order_id = data
        .get("orderId")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    let supplied_key = data
        .get("paymentKey")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|key| !key.is_empty());
    if order_id.is_empty() {
        return Err(ApiError::bad_request("웹훅 주문 식별자가 필요해요."));
    }
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::state_poisoned("Commerce state poisoned"))?;
    let Some(existing) = guard.orders.get(order_id).cloned() else {
        return Ok(no_store_json(200, &json!({ "ok": true, "ignored": true })));
    };
    if existing.provider != "toss" {
        return Err(ApiError::bad_request("Toss 결제 주문만 확인할 수 있어요."));
    }
    let key = supplied_key
        .or(existing.payment_key.as_deref())
        .ok_or_else(|| ApiError::bad_request("웹훅 결제 식별자가 필요해요."))?;
    let core = core.ok_or_else(commerce_payment_provider::unavailable)?;
    let payment = commerce_payment_provider::verify_payment(
        &config.commerce_payment,
        core.outbound.as_ref(),
        config.is_production(),
        &existing,
        key,
        commerce_payment_provider::Action::Query,
    )?;
    apply_verified_payment(&mut guard, &existing, payment)?;
    Ok(no_store_json(200, &crate::http_types::json_ok()))
}

pub(in crate::routes) fn cancel_order_and_reconcile_entitlement(
    guard: &mut CommerceInner,
    order_id: &str,
    now_iso: &str,
) -> Option<CommerceOrderRecord> {
    let order = guard.orders.get_mut(order_id)?;
    order.status = "CANCELED".to_string();
    order.balance_amount = Some(0);
    order.canceled_at = Some(now_iso.to_string());
    order.updated_at = now_iso.to_string();
    let updated = order.clone();
    let ent_key = updated
        .product_id
        .as_deref()
        .unwrap_or(updated.title_id.as_str());
    let other = guard
        .orders
        .values()
        .find(|o| {
            o.id != order_id
                && o.user_id == updated.user_id
                && (o.status == "DONE" || o.status == "PARTIAL_CANCELED")
                && (o.title_id == updated.title_id
                    || o.product_id.as_deref().unwrap_or(o.title_id.as_str()) == ent_key)
        })
        .cloned();
    guard.entitlements.retain(|(owner, key), rec| {
        !(owner == &updated.user_id
            && (rec.order_id == order_id || key == &updated.title_id || key == ent_key))
    });
    if let Some(other) = other {
        let key = other
            .product_id
            .clone()
            .unwrap_or_else(|| other.title_id.clone());
        guard.entitlements.insert(
            (other.user_id.clone(), key.clone()),
            CommerceEntitlementRecord {
                user_id: other.user_id,
                title_id: key,
                order_id: other.id,
                granted_at: other
                    .approved_at
                    .unwrap_or_else(|| other.updated_at.clone()),
            },
        );
    }
    Some(updated)
}
