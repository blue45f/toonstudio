#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 커머스 권한·가격 조회 및 공개/소유 리소스 투영 헬퍼.

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use super::resources_catalog::{absolute_heads_map, is_package_active, is_publisher_active};
use super::starter_catalog::{effective_resource, load_marketplace_profiles};
use super::types::{
    DEFAULT_PAID_MARKET_PRICE_KRW, MAX_CATALOG_PRICE_KRW, PackageModerationRecord,
    ResourceReleaseRecord, catalog_product_id, package_key,
};
use crate::crypto::format_iso8601_utc;
use crate::routes::CoreState;
use crate::routes::domain_store::run_ledger;
use crate::routes::domain_users::Profiles;
use crate::security_middleware::ApiError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CatalogPricePolicy {
    pub operation_mode: &'static str,
    pub default_market_price_krw: u64,
}

impl CatalogPricePolicy {
    pub fn policy_key_json(&self) -> String {
        format!(
            r#"{{"operationMode":"{}","defaultMarketPriceKrw":{}}}"#,
            self.operation_mode, self.default_market_price_krw
        )
    }
}

pub fn resolve_catalog_price_policy(state: &CoreState) -> CatalogPricePolicy {
    let cfg = state.storage.get_app_config();
    if cfg.monetization_enabled && cfg.billing_mode != "free" {
        CatalogPricePolicy {
            operation_mode: "paid",
            default_market_price_krw: DEFAULT_PAID_MARKET_PRICE_KRW,
        }
    } else {
        CatalogPricePolicy {
            operation_mode: "free",
            default_market_price_krw: 0,
        }
    }
}

fn build_commerce_candidate_keys(
    publisher_id: &str,
    package_id: &str,
    resource_id: &str,
) -> (String, String, String) {
    let product_id = catalog_product_id(publisher_id, package_id);
    let colon_key = format!(
        "{}:{}",
        publisher_id.to_ascii_lowercase(),
        package_id.to_ascii_lowercase()
    );
    let resource_id_lower = resource_id.to_ascii_lowercase();
    (product_id, colon_key, resource_id_lower)
}

pub fn resolve_resource_price_krw(
    state: &CoreState,
    policy: &CatalogPricePolicy,
    publisher_id: &str,
    package_id: &str,
    resource_id: &str,
) -> u64 {
    if policy.operation_mode == "free" {
        return 0;
    }
    let (product_id, colon_key, resource_id_lower) =
        build_commerce_candidate_keys(publisher_id, package_id, resource_id);
    let candidate_keys = [
        product_id.as_str(),
        colon_key.as_str(),
        resource_id_lower.as_str(),
        resource_id,
    ];
    if let Some((purchasable, price)) = state.commerce.lookup_market_price(&candidate_keys) {
        return if purchasable {
            price.min(MAX_CATALOG_PRICE_KRW)
        } else {
            0
        };
    }
    policy.default_market_price_krw
}

fn has_membership_marketplace_entitlement(
    state: &CoreState,
    user_id: &str,
    candidate_keys: &[&str],
) -> Result<bool, ApiError> {
    let val = run_ledger(state, &state.membership_wallet, true, |d| {
        let hit = d.entitlements.iter().any(|e| {
            e.user_id == user_id
                && e.product_type == "market-resource"
                && e.revoked_at_ms.is_none()
                && candidate_keys
                    .iter()
                    .any(|&key| e.product_id.eq_ignore_ascii_case(key))
        });
        Ok(json!(hit))
    })?;
    Ok(val.as_bool().unwrap_or(false))
}

pub fn has_commerce_entitlement(
    state: &CoreState,
    user_id: &str,
    publisher_id: &str,
    package_id: &str,
    resource_id: &str,
) -> bool {
    checked_commerce_entitlement(state, user_id, publisher_id, package_id, resource_id)
        .unwrap_or(false)
}

fn checked_commerce_entitlement(
    state: &CoreState,
    user_id: &str,
    publisher_id: &str,
    package_id: &str,
    resource_id: &str,
) -> Result<bool, ApiError> {
    let (product_id, colon_key, resource_id_lower) =
        build_commerce_candidate_keys(publisher_id, package_id, resource_id);
    let candidate_keys = [
        product_id.as_str(),
        colon_key.as_str(),
        resource_id_lower.as_str(),
        resource_id,
    ];
    if state.commerce.has_entitlement_any(user_id, &candidate_keys) {
        return Ok(true);
    }
    has_membership_marketplace_entitlement(state, user_id, &candidate_keys)
}

/// 무료 시절 라이브러리에 추가한 리소스는 보존하되 취소된 유료 주문의 권한을 되살리지 않는다.
pub fn has_legacy_library_entitlement(
    state: &CoreState,
    ledger: &super::CreatorMarketplaceLedger,
    user_id: &str,
    release: &ResourceReleaseRecord,
) -> bool {
    let (product, colon, lower) =
        build_commerce_candidate_keys(&release.publisher_id, &release.package_id, &release.id);
    !state
        .commerce
        .has_canceled_order_any(user_id, &[&product, &colon, &lower, &release.id])
        && ledger.library_items.values().any(|item| {
            item.user_id == user_id
                && item.publisher_id.as_deref() == Some(release.publisher_id.as_str())
                && item.package_id == release.package_id
        })
}

#[derive(Debug, Clone)]
pub struct MarketplaceCheckoutInfo {
    pub resource_id: String,
    pub publisher_id: String,
    pub product_id: String,
    pub product_name: String,
    pub price_krw: u64,
    pub operation_mode: &'static str,
    pub already_entitled: bool,
}

#[derive(Debug, Clone)]
pub enum MarketplaceCheckoutTarget {
    Available(MarketplaceCheckoutInfo),
    NonHead { current_head_id: Option<String> },
    Unavailable,
    NotFound,
}

pub fn resolve_marketplace_checkout_target(
    state: &CoreState,
    id_or_key: &str,
    viewer_id: Option<&str>,
) -> Result<MarketplaceCheckoutTarget, ApiError> {
    let val = run_ledger(state, &state.creator_marketplace, true, |d| {
        let Some(anchor) = effective_resource(d, id_or_key) else {
            return Ok(json!({ "kind": "not_found" }));
        };
        let profiles = load_marketplace_profiles(state, [anchor.publisher_id.as_str()], false)?;
        if anchor.delisted_at_ms.is_some()
            || !is_package_active(d, &anchor.publisher_id, &anchor.package_id)
            || !is_publisher_active(&profiles, &anchor.publisher_id)
        {
            return Ok(json!({ "kind": "unavailable" }));
        }
        let heads = absolute_heads_map(d);
        let Some(head) = heads
            .get(&package_key(&anchor.publisher_id, &anchor.package_id))
            .copied()
        else {
            return Ok(json!({ "kind": "unavailable" }));
        };
        if head.delisted_at_ms.is_some() {
            return Ok(json!({ "kind": "unavailable" }));
        }
        if head.id != anchor.id {
            return Ok(json!({
                "kind": "non_head",
                "currentHeadId": head.id,
            }));
        }
        let policy = resolve_catalog_price_policy(state);
        let price_krw = resolve_resource_price_krw(
            state,
            &policy,
            &head.publisher_id,
            &head.package_id,
            &head.id,
        );
        let product_id = catalog_product_id(&head.publisher_id, &head.package_id);
        let already_entitled = if let Some(uid) = viewer_id {
            uid == head.publisher_id
                || has_legacy_library_entitlement(state, d, uid, head)
                || checked_commerce_entitlement(
                    state,
                    uid,
                    &head.publisher_id,
                    &head.package_id,
                    &head.id,
                )?
        } else {
            false
        };
        Ok(json!({
            "kind": "available",
            "resourceId": head.id,
            "publisherId": head.publisher_id,
            "productId": product_id,
            "productName": head.name,
            "priceKrw": price_krw,
            "operationMode": policy.operation_mode,
            "alreadyEntitled": already_entitled,
        }))
    })?;
    match val.get("kind").and_then(Value::as_str) {
        Some("available") => Ok(MarketplaceCheckoutTarget::Available(
            MarketplaceCheckoutInfo {
                resource_id: val["resourceId"].as_str().unwrap_or_default().to_string(),
                publisher_id: val["publisherId"].as_str().unwrap_or_default().to_string(),
                product_id: val["productId"].as_str().unwrap_or_default().to_string(),
                product_name: val["productName"].as_str().unwrap_or_default().to_string(),
                price_krw: val["priceKrw"].as_u64().unwrap_or(0),
                operation_mode: if val["operationMode"].as_str() == Some("paid") {
                    "paid"
                } else {
                    "free"
                },
                already_entitled: val["alreadyEntitled"].as_bool().unwrap_or(false),
            },
        )),
        Some("non_head") => Ok(MarketplaceCheckoutTarget::NonHead {
            current_head_id: val["currentHeadId"].as_str().map(str::to_string),
        }),
        Some("unavailable") => Ok(MarketplaceCheckoutTarget::Unavailable),
        _ => Ok(MarketplaceCheckoutTarget::NotFound),
    }
}

pub fn load_verified_purchasers(
    state: &CoreState,
    publisher_id: &str,
    package_id: &str,
    resource_id: &str,
    reviewer_ids: &[String],
) -> HashSet<String> {
    let targets: HashSet<&str> = reviewer_ids
        .iter()
        .map(String::as_str)
        .filter(|id| !id.is_empty() && *id != publisher_id)
        .collect();
    if targets.is_empty() {
        return HashSet::new();
    }
    let (product_id, colon_key, resource_id_lower) =
        build_commerce_candidate_keys(publisher_id, package_id, resource_id);
    let candidate_keys = [
        product_id.as_str(),
        colon_key.as_str(),
        resource_id_lower.as_str(),
        resource_id,
    ];
    state
        .commerce
        .filter_verified_purchasers(&candidate_keys, &targets)
}

pub fn project_resource_record(
    rec: &ResourceReleaseRecord,
    profiles: &Profiles,
    viewer_id: Option<&str>,
    catalog_summary: Option<Value>,
) -> Value {
    let mut map = match rec.manifest.clone() {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    map.remove("rightsConfirmed");
    let prof = profiles.get(&rec.publisher_id);
    let pub_name = prof
        .and_then(|p| p.name.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("창작자");
    let pub_avatar = prof
        .and_then(|p| p.avatar.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| json!(s))
        .unwrap_or(Value::Null);

    map.insert("id".into(), json!(rec.id));
    map.insert("manifestHash".into(), json!(rec.manifest_hash));
    map.insert("manifestByteSize".into(), json!(rec.manifest_byte_size));
    map.insert(
        "publisher".into(),
        json!({ "id": rec.publisher_id, "name": pub_name, "avatar": pub_avatar }),
    );
    map.insert(
        "createdAt".into(),
        json!(format_iso8601_utc(rec.created_at_ms)),
    );
    map.insert(
        "updatedAt".into(),
        json!(format_iso8601_utc(rec.updated_at_ms)),
    );
    map.insert(
        "isOwner".into(),
        json!(viewer_id.is_some_and(|v| v == rec.publisher_id)),
    );
    map.insert("access".into(), json!("free"));
    if let Some(summary) = catalog_summary {
        map.insert("catalog".into(), summary);
    }
    Value::Object(map)
}

pub fn project_owned_release(
    rec: &ResourceReleaseRecord,
    moderation: Option<&PackageModerationRecord>,
    profiles: &Profiles,
    catalog_summary: Option<Value>,
) -> Value {
    let state = moderation.map(|m| m.state.as_str()).unwrap_or("active");
    let revision = moderation.map(|m| m.revision).unwrap_or(0);
    let hidden_at = moderation
        .and_then(|m| m.hidden_at_ms)
        .map(format_iso8601_utc);
    json!({
        "resource": project_resource_record(rec, profiles, Some(&rec.publisher_id), catalog_summary),
        "releaseOrdinal": rec.release_ordinal,
        "hidden": state == "hidden",
        "delistedAt": rec.delisted_at_ms.map(format_iso8601_utc),
        "packageModeration": {
            "state": state,
            "revision": revision,
            "hiddenAt": hidden_at,
        },
    })
}

pub fn catalog_summary_json(sort: &str, value: u64) -> Value {
    match sort {
        "helpfulCount" => json!({ "helpfulCount": value }),
        "reviewCount" => json!({ "reviewCount": value }),
        _ => json!({ "priceKrw": value }),
    }
}
