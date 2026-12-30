#![forbid(unsafe_code)]
//! `CreditSpendController` · `MarketplaceCreditPaymentController` · `StudioDecorationCreditPurchaseController` (4개 라우트).

use std::sync::Mutex;

use serde_json::{Value, json};

use super::catalog_and_pricing::{
    credits_for_krw, decoration_catalog_json, estimate_credits, find_decoration_credit_item,
    is_credit_feature_key, marketplace_fee_credits, marketplace_seller_credits,
};
use super::credit_refund::settle_seller_credit_payout;
use super::wallet_and_admin::user_created_at_ms;
use super::{
    MarketplaceEntitlementRecord, MembershipWalletLedger, PAID_OPERATIONS_DISABLED, bounded_text,
    catalog_cache_json, coded_error, no_store_json, parse_body_object, parse_safe_i64,
    require_user_actor, require_user_actor_coded,
};
use crate::crypto::random_uuid_v4;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::routes::domain_store::run_ledger;
use crate::security_middleware::{ApiError, RequestContext, database_unavailable_503};

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
    now_ms: u64,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, lower) {
        (HttpMethod::Post, ["api", "membership", "wallet", "spend"]) => {
            handle_credit_spend(state, ledger, req, ctx, now_ms).map(Some)
        }
        (HttpMethod::Post, ["api", "membership", "marketplace", "credit-payment"]) => {
            handle_marketplace_credit_payment(state, ledger, req, ctx, now_ms).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "decorations", "catalog"]) => {
            Ok(Some(catalog_cache_json(
                req,
                ctx,
                &decoration_catalog_json(),
            )))
        }
        (HttpMethod::Post, ["api", "membership", "decorations", "credit-purchase"]) => {
            handle_decoration_credit_purchase(state, ledger, req, ctx, now_ms).map(Some)
        }
        _ => Ok(None),
    }
}

fn check_entry_paid_operations_gate(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    denied_message: &str,
) -> Result<(), ApiError> {
    let enabled = run_ledger(state, ledger, true, |d| {
        Ok(json!(d.paid_operations_enabled))
    })?
    .as_bool()
    .unwrap_or(false);
    if !enabled {
        return Err(coded_error(
            403,
            PAID_OPERATIONS_DISABLED,
            denied_message,
            None,
        ));
    }
    Ok(())
}

fn handle_credit_spend(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    // 1차 진입 게이트 (인증·본문 해석 전, fail-closed)
    check_entry_paid_operations_gate(
        state,
        ledger,
        "유료 운영이 비활성화되어 있어 크레딧 지출을 실행할 수 없어요.",
    )?;

    let actor = require_user_actor_coded(state, ctx, "spend_login_required")?;
    let body = parse_body_object(req)?;
    let resource_id = bounded_text(body.get("resourceId"), 200);
    if resource_id.is_empty() {
        return Err(coded_error(
            400,
            "spend_invalid_input",
            "지출 대상 식별자가 필요해요.",
            None,
        ));
    }
    let point_price = parse_safe_i64(body.get("pointPrice"))
        .filter(|&n| (1..=1_000_000_000).contains(&n))
        .ok_or_else(|| {
            coded_error(
                400,
                "spend_invalid_input",
                "지출 가격 값이 올바르지 않아요.",
                None,
            )
        })? as u64;
    let request_id = bounded_text(body.get("requestId"), 200);
    if request_id.is_empty() {
        return Err(coded_error(
            400,
            "spend_invalid_input",
            "지출 요청 식별자가 필요해요.",
            None,
        ));
    }

    let created_ms = user_created_at_ms(state, &actor.id);
    let val = run_ledger(state, ledger, false, |d| {
        // 2차 서비스 내부 게이트 (이중 fail-closed)
        if !d.paid_operations_enabled {
            return Err(coded_error(
                403,
                PAID_OPERATIONS_DISABLED,
                "유료 운영이 비활성화되어 있어 크레딧 지출을 실행할 수 없어요.",
                None,
            ));
        }
        if !is_credit_feature_key(&resource_id) || resource_id == "market.purchase" {
            return Err(coded_error(
                400,
                "spend_resource_not_priced",
                "아직 크레딧 단가가 정해지지 않은 지출 대상이에요.",
                None,
            ));
        }
        let Some((expected_credits, _)) = estimate_credits(&resource_id, 1, &d.policy_overrides)
        else {
            return Err(coded_error(
                400,
                "spend_resource_not_priced",
                "아직 크레딧 단가가 정해지지 않은 지출 대상이에요.",
                None,
            ));
        };
        if expected_credits != point_price {
            return Err(coded_error(
                400,
                "spend_price_mismatch",
                "지출 가격이 서버 단가와 일치하지 않아요.",
                None,
            ));
        }

        let reservation = d.reserve_studio_credits(
            &actor.id,
            created_ms,
            &resource_id,
            1,
            &request_id,
            json!({ "resourceId": resource_id, "spendRequestId": request_id }),
            now_ms,
        )?;
        let settled = match reservation.status.as_str() {
            "captured" => reservation,
            "reserved" => {
                let s = d.settle_reservation(&reservation.id, None, "captured", now_ms)?;
                if s.status != "captured" {
                    return Err(coded_error(
                        409,
                        "spend_settlement_failed",
                        "크레딧 지출 확정에 실패했어요.",
                        None,
                    ));
                }
                s
            }
            _ => {
                return Err(coded_error(
                    409,
                    "spend_request_reused_after_release",
                    "이미 종료된 지출 요청 식별자예요. 새 요청 식별자로 다시 요청하세요.",
                    None,
                ));
            }
        };
        let balance = d.balance_json(&actor.id, "studio_credit", now_ms);
        Ok(json!({
            "spendEventId": settled.id,
            "balance": balance,
        }))
    })?;
    Ok(no_store_json(201, &val))
}

struct MarketCheckoutDecision {
    publisher_id: String,
    product_id: String,
    price_krw: u64,
    operation_mode: String,
    already_entitled: bool,
    legacy_only: bool,
}

fn resolve_market_decision_pg(
    pg: &crate::pg_read::PgReadPool,
    release_id: &str,
    buyer_id: &str,
) -> Result<Option<MarketCheckoutDecision>, ApiError> {
    let unavail = || database_unavailable_503("marketplace.credit-payment");
    let row = pg
        .query_opt(
            r#"SELECT id::text, "publisherId"::text, "packageId"::text, hidden, "delistedAt" IS NOT NULL
               FROM creator_marketplace_resource WHERE id::text = $1 LIMIT 1"#,
            &[&release_id],
        )
        .map_err(|_| unavail())?;
    let Some(row) = row else {
        return Ok(None);
    };
    let publisher_id: String = row.try_get(1).map_err(|_| unavail())?;
    let package_id: String = row.try_get(2).map_err(|_| unavail())?;
    let hidden: bool = row.try_get(3).map_err(|_| unavail())?;
    let delisted: bool = row.try_get(4).map_err(|_| unavail())?;
    if hidden || delisted {
        return Err(coded_error(
            404,
            "commerce_market_resource_unavailable",
            "구매할 수 있는 마켓 리소스를 찾을 수 없어요.",
            None,
        ));
    }

    if pg
        .query_opt(
            r#"SELECT id::text FROM "user" WHERE id::text = $1 AND status = 'active' LIMIT 1"#,
            &[&publisher_id],
        )
        .map_err(|_| unavail())?
        .is_none()
    {
        return Err(coded_error(
            404,
            "commerce_market_resource_unavailable",
            "구매할 수 있는 마켓 리소스를 찾을 수 없어요.",
            None,
        ));
    }
    let head = pg
        .query_opt(
            r#"SELECT id::text FROM creator_marketplace_resource
               WHERE "publisherId"::text = $1 AND "packageId"::text = $2
               ORDER BY "releaseOrdinal" DESC LIMIT 1"#,
            &[&publisher_id, &package_id],
        )
        .map_err(|_| unavail())?;
    let head_id: Option<String> = head
        .map(|r| r.try_get(0).map_err(|_| unavail()))
        .transpose()?;
    if head_id.as_deref() != Some(release_id) {
        return Err(ApiError::conflict(
            "commerce_market_current_release_required",
            "현재 공개된 최신 버전에서 결제를 시작해 주세요.",
            Some(json!({ "currentReleaseId": head_id })),
        ));
    }

    let product_id = format!("{publisher_id}/{package_id}");
    let cfg_row = pg
        .query_opt(
            r#"SELECT value FROM app_setting WHERE key = 'commerce_config' LIMIT 1"#,
            &[],
        )
        .map_err(|_| unavail())?;
    let cfg_val: Value = cfg_row
        .and_then(|r| r.try_get(0).ok())
        .unwrap_or_else(crate::http_types::json_empty_object);
    let operation_mode = cfg_val
        .get("operationMode")
        .and_then(Value::as_str)
        .unwrap_or("free")
        .to_string();
    let default_price = cfg_val
        .get("defaultMarketPriceKrw")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    if operation_mode == "free" {
        return Ok(Some(MarketCheckoutDecision {
            publisher_id,
            product_id,
            price_krw: 0,
            operation_mode,
            already_entitled: false,
            legacy_only: false,
        }));
    }

    let price_row = pg
        .query_opt(
            r#"SELECT amount::bigint FROM commerce_product_price
               WHERE "productType" = 'market-resource' AND "productId" = $1 AND active = true LIMIT 1"#,
            &[&product_id],
        )
        .map_err(|_| unavail())?;
    let price_krw = price_row
        .and_then(|r| r.try_get::<_, i64>(0).ok())
        .filter(|&v| v >= 0)
        .map_or(default_price, |v| v as u64);

    let has_entitlement = pg
        .query_opt(
            r#"SELECT id::text FROM commerce_entitlement
               WHERE "userId"::text = $1 AND "productType" = 'market-resource'
                 AND "productId" = $2 AND "revokedAt" IS NULL LIMIT 1"#,
            &[&buyer_id, &product_id],
        )
        .map_err(|_| unavail())?
        .is_some();
    let has_legacy = if has_entitlement {
        false
    } else {
        let has_library_row = pg
            .query_opt(
                r#"SELECT id::text FROM creator_marketplace_library_item
                   WHERE "userId"::text = $1 AND "publisherId"::text = $2 AND "packageId"::text = $3 LIMIT 1"#,
                &[&buyer_id, &publisher_id, &package_id],
            )
            .map_err(|_| unavail())?
            .is_some();
        if has_library_row {
            // 환불·회수된 유료 이력이 남아 있는 레거시 라이브러리 행은 재구매를 막지 않는다.
            let has_prior_revocation = pg
                .query_opt(
                    r#"SELECT 1 FROM commerce_order
                       WHERE "userId"::text = $1 AND "productType" = 'market-resource'
                         AND "productId" = $2 AND "providerStatus" = 'CANCELED'
                       UNION ALL
                       SELECT 1 FROM commerce_entitlement
                       WHERE "userId"::text = $1 AND "productType" = 'market-resource'
                         AND "productId" = $2 AND "revokedAt" IS NOT NULL
                       LIMIT 1"#,
                    &[&buyer_id, &product_id],
                )
                .map_err(|_| unavail())?
                .is_some();
            !has_prior_revocation
        } else {
            false
        }
    };

    Ok(Some(MarketCheckoutDecision {
        publisher_id,
        product_id,
        price_krw,
        operation_mode,
        already_entitled: has_legacy || has_entitlement,
        legacy_only: has_legacy && !has_entitlement,
    }))
}

fn resolve_market_decision_standalone(
    d: &MembershipWalletLedger,
    release_id: &str,
    buyer_id: &str,
) -> Result<MarketCheckoutDecision, ApiError> {
    let Some(rel) = d.market_releases.get(release_id) else {
        return Err(coded_error(
            404,
            "commerce_market_resource_unavailable",
            "구매할 수 있는 마켓 리소스를 찾을 수 없어요.",
            None,
        ));
    };
    if rel.hidden_or_delisted {
        return Err(coded_error(
            404,
            "commerce_market_resource_unavailable",
            "구매할 수 있는 마켓 리소스를 찾을 수 없어요.",
            None,
        ));
    }
    if !rel.active_head {
        return Err(ApiError::conflict(
            "commerce_market_current_release_required",
            "현재 공개된 최신 버전에서 결제를 시작해 주세요.",
            Some(json!({ "currentReleaseId": Value::Null })),
        ));
    }
    let already_entitled = d.entitlements.iter().any(|e| {
        e.user_id == buyer_id
            && e.product_type == "market-resource"
            && e.product_id == rel.product_id
            && e.revoked_at_ms.is_none()
    });
    Ok(MarketCheckoutDecision {
        publisher_id: rel.publisher_id.clone(),
        product_id: rel.product_id.clone(),
        price_krw: if rel.operation_mode == "free" {
            0
        } else {
            rel.price_krw
        },
        operation_mode: rel.operation_mode.clone(),
        already_entitled,
        legacy_only: false,
    })
}

fn handle_marketplace_credit_payment(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    // 1차 진입 게이트 (인증·본문 해석 전, fail-closed)
    check_entry_paid_operations_gate(
        state,
        ledger,
        "유료 운영이 비활성화되어 있어 마켓 크레딧 결제를 실행할 수 없어요.",
    )?;

    let actor = require_user_actor(state, ctx)?;
    let body = parse_body_object(req)?;
    // 본문에서는 오직 releaseId·requestId만 읽는다 (가격·판매자·구매자 스푸핑 원천 차단).
    let release_id = bounded_text(body.get("releaseId"), 200);
    let request_id = bounded_text(body.get("requestId"), 180);
    if release_id.is_empty() || request_id.is_empty() {
        return Err(coded_error(
            400,
            "marketplace_checkout_invalid_input",
            "구매자·상품·요청 식별자가 필요해요.",
            None,
        ));
    }

    let _checkout = state.commerce.lock_checkout()?;
    let pg_decision = if let Some(pg) = &state.pg_read {
        resolve_market_decision_pg(pg, &release_id, &actor.id)?
    } else {
        None
    };
    let rust_market_target = if pg_decision.is_none() {
        Some(
            crate::routes::creator_marketplace::resolve_marketplace_checkout_target(
                state,
                &release_id,
                Some(&actor.id),
            )?,
        )
    } else {
        None
    };
    let created_ms = user_created_at_ms(state, &actor.id);

    let val = run_ledger(state, ledger, false, |d| {
        // 2차 서비스 내부 게이트 (이중 fail-closed)
        if !d.paid_operations_enabled {
            return Err(coded_error(
                403,
                PAID_OPERATIONS_DISABLED,
                "유료 운영이 비활성화되어 있어 마켓 크레딧 결제를 실행할 수 없어요.",
                None,
            ));
        }

        let mut decision = match pg_decision {
            Some(dec) => dec,
            None => match rust_market_target {
                Some(crate::routes::creator_marketplace::MarketplaceCheckoutTarget::Available(
                    info,
                )) => MarketCheckoutDecision {
                    publisher_id: info.publisher_id,
                    product_id: info.product_id,
                    price_krw: info.price_krw,
                    operation_mode: info.operation_mode.to_string(),
                    already_entitled: info.already_entitled,
                    legacy_only: false,
                },
                Some(crate::routes::creator_marketplace::MarketplaceCheckoutTarget::NonHead {
                    current_head_id,
                }) => {
                    return Err(ApiError::conflict(
                        "commerce_market_current_release_required",
                        "현재 공개된 최신 버전에서 결제를 시작해 주세요.",
                        Some(json!({ "currentReleaseId": current_head_id })),
                    ));
                }
                Some(crate::routes::creator_marketplace::MarketplaceCheckoutTarget::NotFound)
                    if d.market_releases.contains_key(&release_id) && state.pg_read.is_none() =>
                {
                    resolve_market_decision_standalone(d, &release_id, &actor.id)?
                }
                _ => {
                    return Err(coded_error(
                        404,
                        "commerce_market_resource_unavailable",
                        "구매할 수 있는 마켓 리소스를 찾을 수 없어요.",
                        None,
                    ));
                }
            },
        };
        let has_active_credit = d.entitlements.iter().any(|e| {
            e.user_id == actor.id
                && e.product_type == "market-resource"
                && e.product_id == decision.product_id
                && e.revoked_at_ms.is_none()
        });
        if has_active_credit {
            decision.already_entitled = true;
        } else if decision.legacy_only {
            let revoked_credit = d.entitlements.iter().any(|e| {
                e.user_id == actor.id
                    && e.product_type == "market-resource"
                    && e.product_id == decision.product_id
                    && e.revoked_at_ms.is_some()
            }) || d.marketplace_credit_refunds.values().any(|r| {
                r.buyer_user_id == actor.id
                    && r.product_id.eq_ignore_ascii_case(&decision.product_id)
            });
            if revoked_credit {
                decision.already_entitled = false;
            }
        }

        if actor.id == decision.publisher_id {
            return Err(coded_error(
                400,
                "marketplace_self_purchase",
                "본인 상품은 크레딧 결제로 획득할 수 없어요.",
                None,
            ));
        }
        if decision.already_entitled {
            return Err(coded_error(
                409,
                "marketplace_already_entitled",
                "이미 이용권을 보유한 상품이에요. 다시 결제하지 않아요.",
                None,
            ));
        }
        if state
            .commerce
            .has_pending_market_order(&actor.id, &decision.product_id, &release_id)
        {
            return Err(coded_error(
                409,
                "marketplace_card_order_pending",
                "진행 중인 결제 주문을 확인하거나 취소해 주세요.",
                None,
            ));
        }
        if decision.operation_mode == "free" || decision.price_krw == 0 {
            return Err(coded_error(
                400,
                "marketplace_free_item",
                "이 상품은 무료 획득 경로를 이용하세요. 크레딧 결제가 필요하지 않아요.",
                None,
            ));
        }
        super::super::commerce_payment_provider::require_new_native_purchase(
            state.config.is_production(),
        )?;
        let price_credits = credits_for_krw(decision.price_krw);
        if price_credits == 0 || price_credits > 1_000_000 {
            return Err(coded_error(
                400,
                "marketplace_invalid_input",
                "마켓 가격 값이 올바르지 않아요.",
                None,
            ));
        }

        // 영속 원장에는 Journal rollback이 적용된다. 순수 메모리 원장에도 동일한 원자성을 보장한다.
        let before = (!state.journal.has_store(state)).then(|| d.clone());
        let result = (|| -> Result<Value, ApiError> {
            let platform_fee_credits = marketplace_fee_credits(price_credits);
            let seller_credits = marketplace_seller_credits(price_credits);
            let idem_key = format!("marketplace-credit:{request_id}");

            let reservation = d.reserve_studio_credits(
                &actor.id,
                created_ms,
                "market.purchase",
                price_credits,
                &idem_key,
                json!({
                    "releaseId": release_id,
                    "productId": decision.product_id,
                    "marketplaceRequestId": request_id,
                    "krwAmount": decision.price_krw,
                }),
                now_ms,
            )?;
            if reservation.status == "captured" {
                return Err(coded_error(
                    409,
                    "marketplace_settlement_ambiguous",
                    "이미 확정된 결제 요청 식별자예요. 대조 후 새 요청 식별자로 다시 요청하세요.",
                    None,
                ));
            }
            if reservation.status != "reserved" {
                return Err(coded_error(
                    409,
                    "marketplace_request_reused_after_release",
                    "이미 종료된 결제 요청 식별자예요. 새 요청 식별자로 다시 요청하세요.",
                    None,
                ));
            }

            if reservation.feature_key.as_deref() != Some("market.purchase")
                || reservation.requested_amount != price_credits
                || reservation.metadata["releaseId"] != release_id
                || reservation.metadata["marketplaceRequestId"] != request_id
                || reservation
                    .metadata
                    .get("krwAmount")
                    .is_some_and(|v| v.as_u64() != Some(decision.price_krw))
            {
                return Err(coded_error(
                    409,
                    "marketplace_request_mismatch",
                    "다른 상품이나 크레딧 작업의 요청 식별자는 재사용할 수 없어요.",
                    None,
                ));
            }
            let settled = d.settle_reservation(&reservation.id, None, "captured", now_ms)?;
            if settled.status != "captured" {
                return Err(coded_error(
                    409,
                    "marketplace_settlement_failed",
                    "마켓 크레딧 결제 확정에 실패했어요.",
                    None,
                ));
            }

            // 구매자별 요청 키는 판매자 계정에서 충돌할 수 있다. 실제 구매 예약 UUID로 정산 키를 구분하고 미수금을 우선 상계한다.
            let _net_seller_credits = settle_seller_credit_payout(
                d,
                &decision.publisher_id,
                &settled.id,
                &release_id,
                &actor.id,
                &request_id,
                price_credits,
                seller_credits,
                platform_fee_credits,
                now_ms,
            )?;

            if let Some(existing) = d.entitlements.iter_mut().find(|e| {
                e.user_id == actor.id
                    && e.product_type == "market-resource"
                    && e.product_id == decision.product_id
            }) {
                existing.granted_at_ms = now_ms;
                existing.revoked_at_ms = None;
            } else {
                d.entitlements.push(MarketplaceEntitlementRecord {
                    id: random_uuid_v4(),
                    user_id: actor.id.clone(),
                    product_type: "market-resource".to_string(),
                    product_id: decision.product_id.clone(),
                    granted_at_ms: now_ms,
                    revoked_at_ms: None,
                });
            }

            Ok(json!({
                "buyerPaymentId": settled.id,
                "buyerId": actor.id,
                "sellerId": decision.publisher_id,
                "releaseId": release_id,
                "priceCredits": price_credits,
                "sellerCredits": seller_credits,
                "platformFeeCredits": platform_fee_credits,
                "entitled": true,
                "productId": decision.product_id,
                "krwAmount": decision.price_krw,
            }))
        })();
        if result.is_err() {
            if let Some(before) = before {
                *d = before;
            }
        }
        result
    })?;
    Ok(no_store_json(201, &val))
}

fn handle_decoration_credit_purchase(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    // 1차 진입 게이트 (인증·본문 해석 전, fail-closed)
    check_entry_paid_operations_gate(
        state,
        ledger,
        "유료 운영이 비활성화되어 있어 꾸미기 아이템 결제를 실행할 수 없어요.",
    )?;

    let actor = require_user_actor_coded(state, ctx, "decoration_login_required")?;
    let body = parse_body_object(req)?;
    let item_id = bounded_text(body.get("itemId"), 200);
    if item_id.is_empty() {
        return Err(coded_error(
            400,
            "decoration_invalid_input",
            "꾸미기 아이템 식별자가 필요해요.",
            None,
        ));
    }
    let request_id = bounded_text(body.get("requestId"), 200);
    if request_id.is_empty() {
        return Err(coded_error(
            400,
            "decoration_invalid_input",
            "구매 요청 식별자가 필요해요.",
            None,
        ));
    }
    let Some(item) = find_decoration_credit_item(&item_id) else {
        return Err(coded_error(
            400,
            "decoration_free_item",
            "이 아이템은 유료 카탈로그 상품이 아니에요. 무료 배치 경로를 이용하세요.",
            None,
        ));
    };

    let created_ms = user_created_at_ms(state, &actor.id);
    let val = run_ledger(state, ledger, false, |d| {
        // 2차 서비스 내부 게이트 (이중 fail-closed)
        if !d.paid_operations_enabled {
            return Err(coded_error(
                403,
                PAID_OPERATIONS_DISABLED,
                "유료 운영이 비활성화되어 있어 꾸미기 아이템 결제를 실행할 수 없어요.",
                None,
            ));
        }
        let idem_key = format!("decoration-credit:{request_id}");
        let reservation = d.reserve_studio_credits(
            &actor.id,
            created_ms,
            "market.purchase",
            item.price_credits,
            &idem_key,
            json!({
                "itemId": item.id,
                "decorationPurchaseRequestId": request_id,
                "purchaseKind": "studio-decoration",
                "decorationItemId": item.id,
                "decorationPriceCredits": item.price_credits,
            }),
            now_ms,
        )?;
        let settled = match reservation.status.as_str() {
            "captured" => reservation,
            "reserved" => {
                let s = d.settle_reservation(&reservation.id, None, "captured", now_ms)?;
                if s.status != "captured" {
                    return Err(coded_error(
                        409,
                        "decoration_settlement_failed",
                        "꾸미기 아이템 결제 확정에 실패했어요.",
                        None,
                    ));
                }
                s
            }
            _ => {
                return Err(coded_error(
                    409,
                    "decoration_request_reused_after_release",
                    "이미 종료된 구매 요청 식별자예요. 새 요청 식별자로 다시 요청하세요.",
                    None,
                ));
            }
        };
        Ok(json!({
            "purchaseId": settled.id,
            "itemId": item.id,
            "priceCredits": item.price_credits,
            "charged": true,
        }))
    })?;
    Ok(no_store_json(201, &val))
}
