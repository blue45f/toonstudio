#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 커머스 권한·가격 조회 및 공개/소유 리소스 투영 헬퍼.

use std::collections::HashSet;

use serde_json::{json, Map, Value};

use super::types::{
    catalog_product_id, PackageModerationRecord, ResourceReleaseRecord,
    DEFAULT_PAID_MARKET_PRICE_KRW, MAX_CATALOG_PRICE_KRW,
};
use crate::crypto::format_iso8601_utc;
use crate::routes::domain_users::Profiles;
use crate::routes::CoreState;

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

pub fn has_commerce_entitlement(
    state: &CoreState,
    user_id: &str,
    publisher_id: &str,
    package_id: &str,
    resource_id: &str,
) -> bool {
    let (product_id, colon_key, resource_id_lower) =
        build_commerce_candidate_keys(publisher_id, package_id, resource_id);
    let candidate_keys = [
        product_id.as_str(),
        colon_key.as_str(),
        resource_id_lower.as_str(),
        resource_id,
    ];
    state.commerce.has_entitlement_any(user_id, &candidate_keys)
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
    let starter_prof = super::starter_catalog::starter_publisher_profile(&rec.publisher_id);
    let pub_name = prof
        .and_then(|p| p.name.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            starter_prof
                .map(|p| p.name.trim())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or("창작자");
    let pub_avatar = prof
        .and_then(|p| p.avatar.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            starter_prof
                .and_then(|p| p.avatar.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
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
