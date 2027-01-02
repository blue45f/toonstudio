#![forbid(unsafe_code)]
//! 마켓 크레딧 결제 대상 상품·가격·보유 권한 판별(PG17 및 단독 메모리 원장).

use serde_json::{Value, json};

use super::super::{MembershipWalletLedger, coded_error};
use crate::security_middleware::{ApiError, database_unavailable_503};

pub(super) struct MarketCheckoutDecision {
    pub(super) publisher_id: String,
    pub(super) product_id: String,
    pub(super) price_krw: u64,
    pub(super) operation_mode: String,
    pub(super) already_entitled: bool,
    pub(super) legacy_only: bool,
}

pub(super) fn resolve_market_decision_pg(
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

pub(super) fn resolve_market_decision_standalone(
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
