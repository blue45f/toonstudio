#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 커머스 권한·가격 조회 및 공개/소유 리소스 투영 헬퍼.

use std::collections::HashMap;

use serde_json::{json, Value};

pub(super) use super::resource_projection::{
    catalog_summary_with_paid_price, load_verified_purchasers, project_owned_release,
    project_resource_record,
};
use super::resources_catalog::{is_package_active, is_publisher_active, package_head_for};
use super::starter_catalog::{effective_resource, load_marketplace_profiles};
use super::types::{
    catalog_product_id, ResourceReleaseRecord, DEFAULT_PAID_MARKET_PRICE_KRW,
    MAX_CATALOG_PRICE_KRW,
};
use crate::routes::commerce::{CommerceInner, MarketPriceRule};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError};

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

fn default_market_price_from_inner(authority: &CommerceInner, fallback: u64) -> u64 {
    authority
        .settings
        .as_ref()
        .and_then(|s| s.default_market_price_krw)
        .map(|price| price.min(MAX_CATALOG_PRICE_KRW))
        .unwrap_or(fallback)
}

fn lookup_market_price_in_map(
    market_prices: &HashMap<String, MarketPriceRule>,
    candidate_keys: &[&str],
) -> Option<(bool, u64)> {
    candidate_keys.iter().find_map(|key| {
        market_prices
            .get(*key)
            .or_else(|| market_prices.get(&key.to_ascii_lowercase()))
            .map(|rule| (rule.purchasable, rule.price_krw))
    })
}

pub(super) struct AuthoritativeCatalogPricing {
    pub(super) policy: CatalogPricePolicy,
    market_prices: HashMap<String, MarketPriceRule>,
}

impl AuthoritativeCatalogPricing {
    pub(super) fn load(state: &CoreState) -> Result<Self, ApiError> {
        let cfg = state.storage.get_app_config();
        if !(cfg.monetization_enabled && cfg.billing_mode != "free") {
            return Ok(Self {
                policy: CatalogPricePolicy {
                    operation_mode: "free",
                    default_market_price_krw: 0,
                },
                market_prices: HashMap::new(),
            });
        }
        with_commerce_authority(state, |authority| Self {
            policy: CatalogPricePolicy {
                operation_mode: "paid",
                default_market_price_krw: default_market_price_from_inner(
                    authority,
                    DEFAULT_PAID_MARKET_PRICE_KRW,
                ),
            },
            market_prices: authority.market_prices.clone(),
        })
    }

    pub(super) fn is_paid(&self) -> bool {
        self.policy.operation_mode == "paid"
    }

    pub(super) fn price_krw(
        &self,
        publisher_id: &str,
        package_id: &str,
        resource_id: &str,
    ) -> u64 {
        if !self.is_paid() {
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
        if let Some((purchasable, price)) =
            lookup_market_price_in_map(&self.market_prices, &candidate_keys)
        {
            return if purchasable {
                price.min(MAX_CATALOG_PRICE_KRW)
            } else {
                0
            };
        }
        self.policy.default_market_price_krw
    }

    pub(super) fn paid_catalog_summary(
        &self,
        publisher_id: &str,
        package_id: &str,
        resource_id: &str,
    ) -> Option<Value> {
        self.is_paid()
            .then(|| json!({ "priceKrw": self.price_krw(publisher_id, package_id, resource_id) }))
    }
}

pub fn resolve_catalog_price_policy(state: &CoreState) -> CatalogPricePolicy {
    let cfg = state.storage.get_app_config();
    if cfg.monetization_enabled && cfg.billing_mode != "free" {
        let default_price = with_commerce_authority(state, |authority| {
            default_market_price_from_inner(authority, DEFAULT_PAID_MARKET_PRICE_KRW)
        })
        .unwrap_or(DEFAULT_PAID_MARKET_PRICE_KRW);
        CatalogPricePolicy {
            operation_mode: "paid",
            default_market_price_krw: default_price,
        }
    } else {
        CatalogPricePolicy {
            operation_mode: "free",
            default_market_price_krw: 0,
        }
    }
}

pub(super) fn build_commerce_candidate_keys(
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

#[cfg(test)]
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
    with_commerce_authority(state, |authority| {
        if let Some((purchasable, price)) =
            lookup_market_price_in_map(&authority.market_prices, &candidate_keys)
        {
            if purchasable {
                price.min(MAX_CATALOG_PRICE_KRW)
            } else {
                0
            }
        } else {
            default_market_price_from_inner(authority, policy.default_market_price_krw)
        }
    })
    .unwrap_or(policy.default_market_price_krw)
}

pub(super) fn credit_reservation_matches_keys(
    ledger: &crate::routes::membership_wallet::MembershipWalletLedger,
    res: &crate::routes::membership_wallet::WalletReservationRecord,
    keys: &[&str],
) -> bool {
    if let Some(pid) = res
        .metadata
        .get("productId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if keys.iter().any(|&k| pid.eq_ignore_ascii_case(k)) {
            return true;
        }
    }
    if let Some(rel) = res
        .metadata
        .get("releaseId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if keys.iter().any(|&k| rel.eq_ignore_ascii_case(k)) {
            return true;
        }
        if let Some(mr) = ledger.market_releases.get(rel) {
            if keys.iter().any(|&k| mr.product_id.eq_ignore_ascii_case(k)) {
                return true;
            }
        }
    }
    false
}

fn load_credit_market_access(
    state: &CoreState,
    user_id: &str,
    candidate_keys: &[&str],
) -> Result<(bool, bool), ApiError> {
    let val = run_ledger(state, &state.membership_wallet, true, |d| {
        let credit_entitled = d.entitlements.iter().any(|e| {
            e.user_id == user_id
                && e.product_type == "market-resource"
                && e.revoked_at_ms.is_none()
                && candidate_keys
                    .iter()
                    .any(|&key| e.product_id.eq_ignore_ascii_case(key))
        });
        let has_active_credit_purchase = d.reservations.iter().any(|r| {
            r.user_id == user_id
                && r.status == "captured"
                && r.feature_key.as_deref() == Some("market.purchase")
                && r.metadata.get("purchaseKind").and_then(Value::as_str)
                    != Some("studio-decoration")
                && !d.marketplace_credit_refunds.contains_key(&r.id)
                && credit_reservation_matches_keys(d, r, candidate_keys)
        });
        let has_refunded_credit_purchase = d.marketplace_credit_refunds.values().any(|ref_rec| {
            ref_rec.buyer_user_id == user_id
                && (candidate_keys
                    .iter()
                    .any(|&key| ref_rec.product_id.eq_ignore_ascii_case(key))
                    || d.reservations
                        .iter()
                        .find(|r| r.id == ref_rec.reservation_id)
                        .is_some_and(|r| credit_reservation_matches_keys(d, r, candidate_keys)))
        });
        let credit_canceled =
            has_refunded_credit_purchase && !has_active_credit_purchase && !credit_entitled;
        Ok(json!({
            "entitled": credit_entitled,
            "canceled": credit_canceled,
        }))
    })?;
    Ok((
        val["entitled"].as_bool().unwrap_or(false),
        val["canceled"].as_bool().unwrap_or(false),
    ))
}

/// Read the payment authority rather than a replica's previously hydrated cache.
/// A known PostgreSQL writer must not fall back to local state on read failure.
fn with_commerce_authority<T>(
    state: &CoreState,
    read: impl FnOnce(&CommerceInner) -> T,
) -> Result<T, ApiError> {
    if state.config.pg_write_settings.is_some() {
        let snapshot: CommerceInner = state.journal.projection(state, "commerce")?;
        return Ok(read(&snapshot));
    }
    let guard = state
        .commerce
        .inner
        .read()
        .map_err(|_| database_unavailable_503("commerce"))?;
    Ok(read(&guard))
}

/// The legacy authority still governs mixed production. A standalone native
/// writer must not treat a local default/global free flag as shared authority.
pub(super) fn requires_explicit_free_rule(state: &CoreState) -> bool {
    state.config.is_production() && state.rust_db_authoritative()
}

pub(super) struct MarketAccess {
    pub(super) price_krw: u64,
    pub(super) purchasable: bool,
    pub(super) unknown_free_price: bool,
    card_entitled: bool,
    credit_entitled: bool,
    canceled: bool,
}

/// Read price, card entitlement and cancellation from one authoritative snapshot.
/// The disabled price rule is distinct from an explicitly purchasable zero-price item.
pub(super) fn authoritative_market_access(
    state: &CoreState,
    policy: &CatalogPricePolicy,
    publisher_id: &str,
    package_id: &str,
    resource_id: &str,
    user_id: Option<&str>,
) -> Result<MarketAccess, ApiError> {
    let (product_id, colon_key, resource_id_lower) =
        build_commerce_candidate_keys(publisher_id, package_id, resource_id);
    let keys = [
        product_id.as_str(),
        colon_key.as_str(),
        resource_id_lower.as_str(),
        resource_id,
    ];
    let untrusted_free = policy.operation_mode == "free" && requires_explicit_free_rule(state);
    with_commerce_authority(state, |authority| {
        let rule = keys.iter().find_map(|key| {
            authority
                .market_prices
                .get(*key)
                .or_else(|| authority.market_prices.get(&key.to_ascii_lowercase()))
        });
        let (purchasable, price_krw) = if policy.operation_mode == "free" && !untrusted_free {
            (true, 0)
        } else if let Some(rule) = rule {
            (rule.purchasable, rule.price_krw.min(MAX_CATALOG_PRICE_KRW))
        } else {
            let authoritative_default_price = authority
                .settings
                .as_ref()
                .and_then(|s| s.default_market_price_krw)
                .map(|price| price.min(MAX_CATALOG_PRICE_KRW))
                .unwrap_or(policy.default_market_price_krw);
            (
                true,
                if untrusted_free {
                    DEFAULT_PAID_MARKET_PRICE_KRW
                } else {
                    authoritative_default_price
                },
            )
        };
        let card_entitled = user_id.is_some_and(|uid| {
            keys.iter().any(|key| {
                let ent = authority
                    .entitlements
                    .get(&(uid.to_string(), key.to_string()))
                    .or_else(|| {
                        authority
                            .entitlements
                            .get(&(uid.to_string(), key.to_ascii_lowercase()))
                    });
                ent.is_some_and(|ent| {
                    !authority
                        .orders
                        .get(&ent.order_id)
                        .is_some_and(|order| order.status == "CANCELED")
                })
            })
        });
        let canceled = user_id.is_some_and(|uid| {
            authority.orders.values().any(|order| {
                order.user_id == uid
                    && order.status == "CANCELED"
                    && keys.iter().any(|key| {
                        order.title_id.eq_ignore_ascii_case(key)
                            || order
                                .product_id
                                .as_deref()
                                .is_some_and(|product| product.eq_ignore_ascii_case(key))
                    })
            })
        });
        MarketAccess {
            price_krw,
            purchasable,
            unknown_free_price: untrusted_free && rule.is_none(),
            card_entitled,
            credit_entitled: false,
            canceled,
        }
    })
    .and_then(|mut access| {
        if let Some(uid) = user_id {
            let (credit_entitled, credit_canceled) =
                load_credit_market_access(state, uid, &keys)?;
            access.credit_entitled = credit_entitled;
            if credit_canceled && !access.card_entitled {
                access.canceled = true;
            }
        }
        Ok(access)
    })
}

#[cfg(test)]
pub(super) fn has_commerce_entitlement(
    state: &CoreState,
    user_id: &str,
    publisher_id: &str,
    package_id: &str,
    resource_id: &str,
) -> bool {
    let policy = resolve_catalog_price_policy(state);
    authoritative_market_access(
        state,
        &policy,
        publisher_id,
        package_id,
        resource_id,
        Some(user_id),
    )
    .and_then(|access| {
        checked_commerce_entitlement(
            state,
            &access,
            user_id,
            publisher_id,
            package_id,
            resource_id,
        )
    })
    .unwrap_or(false)
}

pub(super) fn checked_commerce_entitlement(
    _state: &CoreState,
    access: &MarketAccess,
    _user_id: &str,
    _publisher_id: &str,
    _package_id: &str,
    _resource_id: &str,
) -> Result<bool, ApiError> {
    Ok(access.card_entitled || access.credit_entitled)
}

/// 무료 시절 라이브러리에 추가한 리소스는 보존하되 취소된 유료 주문의 권한을 되살리지 않는다.
pub(super) fn has_legacy_library_entitlement(
    access: &MarketAccess,
    ledger: &super::CreatorMarketplaceLedger,
    user_id: &str,
    release: &ResourceReleaseRecord,
) -> bool {
    !access.canceled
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
        let Some(head) = package_head_for(d, &anchor.publisher_id, &anchor.package_id) else {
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
        let access = authoritative_market_access(
            state,
            &policy,
            &head.publisher_id,
            &head.package_id,
            &head.id,
            viewer_id,
        )?;
        let price_krw = access.price_krw;
        let product_id = catalog_product_id(&head.publisher_id, &head.package_id);
        let already_entitled = if let Some(uid) = viewer_id {
            uid == head.publisher_id
                || has_legacy_library_entitlement(&access, d, uid, head)
                || checked_commerce_entitlement(
                    state,
                    &access,
                    uid,
                    &head.publisher_id,
                    &head.package_id,
                    &head.id,
                )?
        } else {
            false
        };
        if !access.purchasable && !already_entitled {
            return Ok(json!({"kind":"unavailable"}));
        }
        if !already_entitled
            && (access.unknown_free_price
                || (policy.operation_mode == "free"
                    && requires_explicit_free_rule(state)
                    && access.price_krw > 0))
        {
            return Err(database_unavailable_503("marketplace.price-policy"));
        }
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
