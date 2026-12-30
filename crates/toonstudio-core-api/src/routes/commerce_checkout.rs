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
    let (quote, overrides) = {
        let guard = state
            .inner
            .read()
            .map_err(|_| ApiError::state_poisoned("Commerce state poisoned"))?;
        let quote = if let Some(ref info) = market_info {
            if info.operation_mode == "free" {
                (false, 0, info.already_entitled, Some("FREE_MODE"))
            } else if info.price_krw == 0 {
                (false, 0, info.already_entitled, Some("NOT_FOR_SALE"))
            } else {
                (true, info.price_krw, info.already_entitled, None)
            }
        } else {
            resolve_quote_locked(title_id, uid, storage, config, &guard)
        };
        (quote, guard.settings.clone())
    };
    let payload = market_quote_json(
        title_id,
        market_info.as_ref(),
        quote,
        storage,
        config,
        overrides.as_ref(),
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
        crate::http_types::json_empty_object()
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
        .map_err(|_| ApiError::state_poisoned("Commerce state poisoned"))?;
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
                let replay = market_order_created_json(
                    existing,
                    storage,
                    true,
                    config,
                    guard.settings.as_ref(),
                );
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
        resolve_quote_locked(title_id, Some(uid), storage, config, &guard)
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
    let pol = resolve_runtime_policy_with_overrides(storage, config, guard.settings.as_ref());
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
    let created =
        market_order_created_json(&order, storage, false, config, guard.settings.as_ref());
    Ok(no_store_json(201, &created))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::http_types::ResponseBody;
    use crate::routes::commerce_market_contract::{
        COMMERCE_PRIVATE_NO_STORE, COMMERCE_PUBLIC_CACHE_CONTROL, COMMERCE_VARY_AUTH,
    };
    use crate::storage::InMemoryStorage;
    use crate::storage_types::UserRecord;
    use std::collections::{BTreeSet, HashMap};

    fn make_req(
        method: HttpMethod,
        path: &str,
        headers: Vec<(&str, &str)>,
        body: Option<Value>,
    ) -> HttpRequest {
        HttpRequest {
            method,
            raw_target: path.into(),
            path: path.into(),
            normalized_lower_path: path.to_ascii_lowercase(),
            raw_query: String::new(),
            query: HashMap::new(),
            headers: headers
                .into_iter()
                .map(|(k, v)| (k.into(), v.into()))
                .collect(),
            body: body
                .map(|v| serde_json::to_vec(&v).unwrap().into())
                .unwrap_or_default(),
        }
    }

    fn hdr<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
        res.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_ref())
    }

    fn body_json(res: &HttpResponse) -> Value {
        let ResponseBody::Bytes(ref b) = res.body else {
            panic!("bytes");
        };
        serde_json::from_slice(b).unwrap()
    }

    fn seed_user(storage: &InMemoryStorage, id: &str, role: &str) {
        storage
            .create_user(UserRecord {
                id: id.into(),
                email: format!("{id}@test.local"),
                name: Some(id.into()),
                image: None,
                avatar: "a".into(),
                role: role.into(),
                password_hash: None,
                email_verified_at: None,
                status: "active".into(),
                session_version: 1,
                linked_providers: BTreeSet::new(),
                created_at: "2026-01-01T00:00:00Z".into(),
                bio: None,
                creator_role_profile: None,
                region_settings: None,
                deleted_at: None,
            })
            .unwrap();
    }

    fn ctx_for(uid: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-m3".into(),
            auth_user: uid.map(|id| VerifiedSession {
                user_id: id.into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        }
    }

    #[test]
    fn commerce_admin_overrides_propagate_to_config_quote_order_and_admin_orders_shape() {
        let cfg = ServerConfig::from_env_map(|k| match k {
            "COMMERCE_MOCK_PAYMENTS_ENABLED" => Some("true".into()),
            _ => None,
        })
        .expect("config");
        let storage = InMemoryStorage::new();
        let state = CommerceState::new();
        seed_user(&storage, "adm-1", "admin");
        seed_user(&storage, "buyer-1", "user");
        let anon = ctx_for(None);
        let admin = ctx_for(Some("adm-1"));
        let buyer = ctx_for(Some("buyer-1"));

        let pub_cfg = handle(
            &make_req(HttpMethod::Get, "/api/commerce/config", vec![], None),
            &anon,
            &cfg,
            &storage,
            &state,
        )
        .unwrap()
        .unwrap();
        assert_eq!(hdr(&pub_cfg, "Cache-Control"), Some(COMMERCE_PUBLIC_CACHE_CONTROL));
        assert_eq!(hdr(&pub_cfg, "Vary"), Some(COMMERCE_VARY_AUTH));
        let auth_cfg = handle(
            &make_req(
                HttpMethod::Get,
                "/api/commerce/config",
                vec![("cookie", "sid=1")],
                None,
            ),
            &anon,
            &cfg,
            &storage,
            &state,
        )
        .unwrap()
        .unwrap();
        assert_eq!(hdr(&auth_cfg, "Cache-Control"), Some(COMMERCE_PRIVATE_NO_STORE));

        let post_set = handle(
            &make_req(
                HttpMethod::Post,
                "/api/admin/commerce/settings",
                vec![],
                Some(json!({
                    "operationMode": "paid",
                    "provider": "mock",
                    "defaultMarketPriceKrw": 4900,
                    "paymentMethods": ["card", "toss_pay"],
                    "freePolicyNotice": "free notice",
                    "paidPolicyNotice": "paid notice custom",
                    "termsVersion": "commerce-2026-12-23"
                })),
            ),
            &admin,
            &cfg,
            &storage,
            &state,
        )
        .unwrap()
        .unwrap();
        let sj = body_json(&post_set);
        assert_eq!(sj["operationMode"], json!("paid"));
        assert_eq!(sj["defaultMarketPriceKrw"], json!(4900));
        assert_eq!(sj["paymentMethods"], json!(["card", "toss_pay"]));
        assert_eq!(sj["paidPolicyNotice"], json!("paid notice custom"));

        let cfg_after = body_json(
            &handle(
                &make_req(HttpMethod::Get, "/api/commerce/config", vec![], None),
                &anon,
                &cfg,
                &storage,
                &state,
            )
            .unwrap()
            .unwrap(),
        );
        assert_eq!(cfg_after["defaultMarketPriceKrw"], json!(4900));
        assert_eq!(cfg_after["paymentMethods"], json!(["card", "toss_pay"]));
        assert_eq!(cfg_after["policyNotice"], json!("paid notice custom"));
        assert_eq!(cfg_after["termsVersion"], json!("commerce-2026-12-23"));

        // Quote must use effective default_market_price_krw (4900), NOT hardcoded 300.
        let quote = body_json(
            &handle(
                &make_req(HttpMethod::Get, "/api/commerce/market/res-default/quote", vec![], None),
                &buyer,
                &cfg,
                &storage,
                &state,
            )
            .unwrap()
            .unwrap(),
        );
        assert_eq!(quote["priceKrw"], json!(4900));
        assert_eq!(quote["amount"], json!(4900));
        assert_eq!(quote["paymentMethods"], json!(["card", "toss_pay"]));
        assert_eq!(quote["policyNotice"], json!("paid notice custom"));

        // Order creation must inherit effective default_market_price_krw & overrides.
        let created_res = handle(
            &make_req(
                HttpMethod::Post,
                "/api/commerce/market/res-default/orders",
                vec![("idempotency-key", "idem-m3-1")],
                Some(json!({})),
            ),
            &buyer,
            &cfg,
            &storage,
            &state,
        )
        .unwrap()
        .unwrap();
        assert_eq!(created_res.status, 201);
        let cj = body_json(&created_res);
        assert_eq!(cj["amount"], json!(4900));
        assert_eq!(cj["paymentMethods"], json!(["card", "toss_pay"]));
        assert_eq!(cj["policyNotice"], json!("paid notice custom"));
        let order_id = cj["orderId"].as_str().unwrap().to_string();

        // admin_list_orders must return projected items AND raw CommerceOrderRecord orders.
        let orders = body_json(
            &handle(
                &make_req(HttpMethod::Get, "/api/admin/commerce/orders", vec![], None),
                &admin,
                &cfg,
                &storage,
                &state,
            )
            .unwrap()
            .unwrap(),
        );
        assert_eq!(orders["items"][0]["orderId"], json!(order_id));
        assert_eq!(orders["orders"][0]["id"], json!(order_id));
        assert_eq!(orders["orders"][0]["userId"], json!("buyer-1"));
        assert_eq!(orders["orders"][0]["titleId"], json!("res-default"));
        assert!(orders["orders"][0]["createdAt"].is_string());
        assert!(orders["orders"][0].get("paymentKey").is_some());

        // admin_set_market_price accepts { "priceKrw": null, "amount": 2500 }.
        let post_price = handle(
            &make_req(
                HttpMethod::Post,
                "/api/admin/commerce/market/res-1/price",
                vec![],
                Some(json!({ "priceKrw": null, "amount": 2500 })),
            ),
            &admin,
            &cfg,
            &storage,
            &state,
        )
        .unwrap()
        .unwrap();
        let pj = body_json(&post_price);
        assert_eq!(pj["ok"], json!(true));
        assert_eq!(pj["resourceId"], json!("res-1"));
        assert_eq!(pj["productId"], json!("res-1"));
        assert_eq!(pj["amount"], json!(2500));
        assert_eq!(pj["currency"], json!("KRW"));
        assert_eq!(pj["priceKrw"], json!(2500));
    }

    #[test]
    fn admin_patch_settings_rejects_empty_or_unknown_methods_and_prod_mock() {
        let dev_cfg = ServerConfig::from_env_map(|_| None).expect("dev cfg");
        let prod_cfg = ServerConfig::from_env_map(|k| match k {
            "NODE_ENV" => Some("production".into()),
            "AUTH_SESSION_SECRET" => Some("0123456789abcdef0123456789abcdef".into()),
            _ => None,
        })
        .expect("prod cfg");
        let storage = InMemoryStorage::new();
        let state = CommerceState::new();
        seed_user(&storage, "adm-1", "admin");
        let admin = ctx_for(Some("adm-1"));

        for bad_methods in [json!([]), json!(["card", "crypto"]), json!(["bogus"]), json!([123])] {
            let err = handle(
                &make_req(
                    HttpMethod::Patch,
                    "/api/admin/commerce/settings",
                    vec![],
                    Some(json!({ "paymentMethods": bad_methods })),
                ),
                &admin,
                &dev_cfg,
                &storage,
                &state,
            )
            .err()
            .expect("invalid paymentMethods must fail");
            assert_eq!(err.status, 400);
        }

        let prod_mock_err = handle(
            &make_req(
                HttpMethod::Patch,
                "/api/admin/commerce/settings",
                vec![],
                Some(json!({ "provider": "mock" })),
            ),
            &admin,
            &prod_cfg,
            &storage,
            &state,
        )
        .err()
        .expect("production mock provider must fail");
        assert_eq!(prod_mock_err.status, 400);
    }
}
