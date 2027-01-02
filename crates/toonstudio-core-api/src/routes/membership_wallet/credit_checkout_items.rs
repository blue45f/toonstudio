#![forbid(unsafe_code)]
//! 개별 크레딧 지출(`CreditSpendController`) · 꾸미기 아이템 크레딧 구매(`StudioDecorationCreditPurchaseController`) 핸들러.

use std::sync::Mutex;

use serde_json::json;

use super::check_entry_paid_operations_gate;
use super::super::catalog_and_pricing::{
    estimate_credits, find_decoration_credit_item, is_credit_feature_key,
};
use super::super::wallet_and_admin::user_created_at_ms;
use super::super::{
    MembershipWalletLedger, PAID_OPERATIONS_DISABLED, bounded_text, coded_error, no_store_json,
    parse_body_object, parse_safe_i64, require_user_actor_coded,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::routes::domain_store::run_ledger;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn handle_credit_spend(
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

pub(super) fn handle_decoration_credit_purchase(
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
