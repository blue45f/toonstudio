#![forbid(unsafe_code)]
//! 상품 가격 및 구매 예약 진입점.

use super::*;

pub(super) fn get_market_quote(
    core: Option<&CoreState>,
    config: &ServerConfig,
    title_id: &str,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let uid = ctx.auth_user.as_ref().map(|p| p.user_id.as_str());
    let market_info = resolve_optional_market_info(core, title_id, uid, state)?;
    let (purchasable, price_krw, owned, reason) = if let Some(ref info) = market_info {
        if info.operation_mode == "free" {
            (false, 0, info.already_entitled, Some("FREE_MODE"))
        } else if info.price_krw == 0 {
            (false, 0, info.already_entitled, Some("NOT_FOR_SALE"))
        } else {
            (true, info.price_krw, info.already_entitled, None)
        }
    } else {
        let guard = state
            .inner
            .read()
            .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
        resolve_quote_locked(title_id, uid, storage, &guard)
    };
    let payload = market_quote_json(
        title_id,
        market_info.as_ref(),
        purchasable,
        price_krw,
        owned,
        reason,
        storage,
        config,
    );
    Ok(no_store_json(200, &payload))
}

pub(super) fn create_market_order(
    core: Option<&CoreState>,
    config: &ServerConfig,
    title_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CommerceState,
) -> Result<HttpResponse, ApiError> {
    let uid = require_active_user(ctx, storage)?;
    let body = if req.body.is_empty() {
        json!({})
    } else {
        parse_json_body(req)?
    };
    let idem_key = req
        .single_header("idempotency-key")
        .or_else(|| body.get("idempotencyKey").and_then(Value::as_str))
        .or_else(|| body.get("requestId").and_then(Value::as_str))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let _checkout = state.lock_checkout()?;
    let market_info = resolve_optional_market_info(core, title_id, Some(uid), state)?;
    if market_info.is_some() && body.get("acceptedTerms") != Some(&json!(true)) {
        return Err(ApiError::bad_request("결제 및 이용 정책 동의가 필요해요."));
    }

    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Commerce state poisoned" })))?;
    if let Some(key) = &idem_key {
        if let Some(existing_id) = guard
            .idempotency_orders
            .get(&(uid.to_string(), key.clone()))
        {
            if let Some(existing) = guard.orders.get(existing_id) {
                if existing.title_id != title_id {
                    return Err(ApiError::conflict(
                        "IDEMPOTENCY_KEY_REUSED",
                        "다른 작품에 동일한 멱등 키를 사용할 수 없어요.",
                        None,
                    ));
                }
                let replay = market_order_created_json(existing, storage, true, config);
                return Ok(no_store_json(201, &replay));
            }
        }
    }
    let (purchasable, price_krw, owned, reason) = if let Some(ref info) = market_info {
        if info.operation_mode == "free" {
            (false, 0, info.already_entitled, Some("FREE_MODE"))
        } else if info.price_krw == 0 {
            (false, 0, info.already_entitled, Some("NOT_FOR_SALE"))
        } else {
            (true, info.price_krw, info.already_entitled, None)
        }
    } else {
        resolve_quote_locked(title_id, Some(uid), storage, &guard)
    };
    if !purchasable || price_krw == 0 {
        return Err(ApiError::bad_request(
            reason.unwrap_or("현재 구매할 수 없는 작품이에요."),
        ));
    }
    if owned {
        return Err(ApiError::conflict(
            "ALREADY_OWNED",
            "이미 구매한 작품이에요.",
            None,
        ));
    }
    let key = market_info
        .as_ref()
        .map(|m| m.product_id.as_str())
        .unwrap_or(title_id);
    if let Some(order) = guard.orders.values().find(|order| {
        order.user_id == uid
            && (order.title_id == title_id || order.product_id.as_deref() == Some(key))
            && matches!(
                order.status.as_str(),
                "READY" | "IN_PROGRESS" | "WAITING_FOR_DEPOSIT"
            )
    }) {
        return Err(ApiError::conflict(
            "ORDER_ALREADY_PENDING",
            "결제 진행 중인 주문이 있어요. 기존 주문을 확인하거나 취소해 주세요.",
            Some(json!({ "orderId": order.id })),
        ));
    }
    crate::routes::commerce_payment_provider::require_new_native_purchase(config.is_production())?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let order_id = format!("ord_{}", random_uuid_v4());
    let pol = resolve_runtime_policy(storage, config);
    if !pol.checkout_enabled {
        return Err(crate::routes::commerce_payment_provider::unavailable());
    }
    let order = CommerceOrderRecord {
        id: order_id.clone(),
        user_id: uid.to_string(),
        title_id: title_id.to_string(),
        amount: price_krw,
        currency: "KRW".to_string(),
        provider: pol.provider.to_string(),
        status: "READY".to_string(),
        payment_key: None,
        idempotency_key: idem_key.clone(),
        created_at: now_iso.clone(),
        updated_at: now_iso,
        product_id: market_info.as_ref().map(|m| m.product_id.clone()),
        resource_id: market_info.as_ref().map(|m| m.resource_id.clone()),
        product_name: market_info.as_ref().map(|m| m.product_name.clone()),
        method: None,
        approved_at: None,
        canceled_at: None,
        provider_mode: Some(pol.provider_mode.to_string()),
        balance_amount: Some(price_krw),
        provider_verified: false,
    };
    guard.orders.insert(order_id.clone(), order.clone());
    if let Some(key) = idem_key {
        guard
            .idempotency_orders
            .insert((uid.to_string(), key), order_id);
    }
    let created = market_order_created_json(&order, storage, false, config);
    Ok(no_store_json(201, &created))
}
