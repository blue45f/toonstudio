#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 리소스/소유 릴리스 투영 및 검증 구매자·주문 메타 조회 헬퍼.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Map, Value};

use super::commerce_and_projection::{
    build_commerce_candidate_keys, credit_reservation_matches_keys,
};
use super::starter_catalog::effective_resource;
use super::types::{catalog_product_id, PackageModerationRecord, ResourceReleaseRecord};
use crate::crypto::format_iso8601_utc;
use crate::routes::domain_store::run_ledger;
use crate::routes::domain_users::Profiles;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

pub fn resolve_marketplace_order_metadata(
    state: &CoreState,
    release_ids: &[String],
) -> Result<HashMap<String, (String, String)>, ApiError> {
    if release_ids.is_empty() {
        return Ok(HashMap::new());
    }
    let mut resolved = HashMap::new();
    let _ = run_ledger(state, &state.creator_marketplace, true, |d| {
        for rid in release_ids {
            if let Some(rec) = effective_resource(d, rid) {
                resolved.insert(
                    rid.clone(),
                    (
                        catalog_product_id(&rec.publisher_id, &rec.package_id),
                        rec.name.clone(),
                    ),
                );
            }
        }
        Ok(Value::Null)
    })?;
    Ok(resolved)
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
    let mut verified = state
        .commerce
        .filter_verified_purchasers(&candidate_keys, &targets);
    let _ = run_ledger(state, &state.membership_wallet, true, |w| {
        for r in &w.reservations {
            if !targets.contains(r.user_id.as_str())
                || verified.contains(&r.user_id)
                || r.status != "captured"
                || r.feature_key.as_deref() != Some("market.purchase")
                || r.metadata.get("purchaseKind").and_then(Value::as_str)
                    == Some("studio-decoration")
                || w.marketplace_credit_refunds.contains_key(&r.id)
            {
                continue;
            }
            let paid_credits = if r.captured_amount > 0 {
                r.captured_amount
            } else {
                r.requested_amount
            };
            if paid_credits == 0 {
                continue;
            }
            let matched = credit_reservation_matches_keys(w, r, &candidate_keys) || {
                let sale_key = format!("marketplace-credit-sale:{}", r.id);
                let has_seller_sale = w
                    .lots
                    .iter()
                    .any(|l| l.source_key == sale_key && l.user_id == publisher_id);
                has_seller_sale
                    && w.entitlements.iter().any(|e| {
                        e.user_id == r.user_id
                            && e.product_type == "market-resource"
                            && e.revoked_at_ms.is_none()
                            && candidate_keys
                                .iter()
                                .any(|&k| e.product_id.eq_ignore_ascii_case(k))
                    })
            };
            if matched {
                verified.insert(r.user_id.clone());
            }
        }
        Ok(Value::Null)
    });
    verified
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

pub(super) fn catalog_summary_with_paid_price(
    sort: &str,
    sort_value: Option<u64>,
    paid_price_krw: Option<u64>,
) -> Option<Value> {
    match (sort_value, paid_price_krw) {
        (Some(value), Some(price_krw)) => match sort {
            "helpfulCount" => Some(json!({ "helpfulCount": value, "priceKrw": price_krw })),
            "reviewCount" => Some(json!({ "reviewCount": value, "priceKrw": price_krw })),
            _ => Some(json!({ "priceKrw": value })),
        },
        (Some(value), None) => Some(catalog_summary_json(sort, value)),
        (None, Some(price_krw)) => Some(json!({ "priceKrw": price_krw })),
        (None, None) => None,
    }
}
