#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 라이브러리 커서·유료 권한 게이트·항목 투영 헬퍼.

use std::collections::HashMap;

use serde_json::{json, Value};

use super::commerce_and_projection::{
    authoritative_market_access, checked_commerce_entitlement, has_legacy_library_entitlement,
    requires_explicit_free_rule, resolve_catalog_price_policy,
};
use super::resources_catalog::{is_package_active, is_publisher_active};
use super::types::{
    bad_request_code, is_hex64_lower, package_key, payment_required_error, LibraryItemRecord,
    ResourceReleaseRecord, MAX_CURSOR_CHARS,
};
use super::CreatorMarketplaceLedger;
use crate::crypto::{
    base64url_decode, base64url_encode, format_iso8601_utc, parse_iso8601_ms, sha256_hex,
};
use crate::routes::domain_users::Profiles;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

pub fn is_valid_logical_pack_id(raw: &str) -> bool {
    raw.strip_prefix("community:").is_some_and(is_hex64_lower)
}

pub fn library_cursor_query_hash(
    user_id: &str,
    view: &str,
    logical_pack_id: Option<&str>,
) -> String {
    let user_hash = sha256_hex(user_id.as_bytes());
    let lpid_json = logical_pack_id
        .map(|s| serde_json::to_string(s).unwrap_or_default())
        .unwrap_or_else(|| "null".into());
    let payload = format!(
        r#"{{"version":1,"scope":"account","userHash":"{user_hash}","view":"{view}","logicalPackId":{lpid_json}}}"#
    );
    sha256_hex(payload.as_bytes())
}

fn invalid_library_cursor() -> ApiError {
    bad_request_code(
        "creator_marketplace_library_cursor_invalid",
        "라이브러리 목록 커서가 현재 계정과 필터에 맞지 않아요.",
    )
}

pub fn parse_library_cursor(
    raw: Option<&str>,
    expected_qhash: &str,
) -> Result<Option<(u64, String)>, ApiError> {
    let Some(token) = raw else {
        return Ok(None);
    };
    if token.len() > MAX_CURSOR_CHARS {
        return Err(invalid_library_cursor());
    }
    let bytes = base64url_decode(token).ok_or_else(invalid_library_cursor)?;
    if bytes.is_empty() || bytes.len() > MAX_CURSOR_CHARS {
        return Err(invalid_library_cursor());
    }
    let val: Value = serde_json::from_slice(&bytes).map_err(|_| invalid_library_cursor())?;
    let obj = val.as_object().ok_or_else(invalid_library_cursor)?;
    if obj.len() != 4
        || obj.get("version").and_then(Value::as_u64) != Some(1)
        || obj.get("queryHash").and_then(Value::as_str) != Some(expected_qhash)
    {
        return Err(invalid_library_cursor());
    }
    let added_str = obj
        .get("addedAt")
        .and_then(Value::as_str)
        .ok_or_else(invalid_library_cursor)?;
    let added_ms = parse_iso8601_ms(added_str)
        .and_then(|v| u64::try_from(v).ok())
        .ok_or_else(invalid_library_cursor)?;
    if format_iso8601_utc(added_ms) != added_str {
        return Err(invalid_library_cursor());
    }
    let id = obj
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(invalid_library_cursor)?
        .to_string();
    Ok(Some((added_ms, id)))
}

pub fn encode_library_cursor(row: &LibraryItemRecord, qhash: &str) -> String {
    let val = json!({
        "version": 1,
        "queryHash": qhash,
        "addedAt": format_iso8601_utc(row.added_at_ms),
        "id": row.id,
    });
    base64url_encode(val.to_string().as_bytes())
}

pub fn membership_str(row: &LibraryItemRecord) -> &'static str {
    if row.archived_at_ms.is_none() {
        "active"
    } else {
        "archived"
    }
}

pub fn check_paid_acquisition_gate(
    state: &CoreState,
    ledger: &CreatorMarketplaceLedger,
    user_id: &str,
    release: &ResourceReleaseRecord,
) -> Result<(), ApiError> {
    let policy = resolve_catalog_price_policy(state);
    if policy.operation_mode == "free" && !requires_explicit_free_rule(state) {
        return Ok(());
    }
    if user_id == release.publisher_id {
        return Ok(());
    }
    let access = authoritative_market_access(
        state,
        &policy,
        &release.publisher_id,
        &release.package_id,
        &release.id,
        Some(user_id),
    )?;
    if has_legacy_library_entitlement(&access, ledger, user_id, release)
        || checked_commerce_entitlement(
            state,
            &access,
            user_id,
            &release.publisher_id,
            &release.package_id,
            &release.id,
        )?
    {
        return Ok(());
    }
    if access.unknown_free_price {
        return Err(crate::security_middleware::database_unavailable_503(
            "marketplace.price-policy",
        ));
    }
    if !access.purchasable {
        return Err(ApiError::forbidden("현재 획득할 수 없는 마켓 리소스예요."));
    }
    let price = access.price_krw;
    if price == 0 {
        return Ok(());
    }
    Err(payment_required_error(price, &release.id))
}

pub fn project_library_item(
    row: &LibraryItemRecord,
    ledger: &CreatorMarketplaceLedger,
    heads: &HashMap<String, &ResourceReleaseRecord>,
    profiles: &Profiles,
) -> Value {
    let confirmation = match row.last_confirmed_release_ordinal {
        None => json!({ "state": "none" }),
        Some(ord) => json!({
            "state": "confirmed",
            "scope": "account-ever",
            "releaseId": row.last_confirmed_release_id,
            "resourceVersion": row.last_confirmed_resource_version,
            "releaseOrdinal": ord,
            "manifestHash": row.last_confirmed_manifest_hash,
            "firstConfirmedAt": row.first_confirmed_at_ms.map(format_iso8601_utc),
            "lastConfirmedAt": row.last_confirmed_at_ms.map(format_iso8601_utc),
        }),
    };
    let (catalog, available_head_ordinal) = match row.publisher_id.as_deref() {
        None => (
            json!({ "state": "unavailable", "reason": "publisher-unavailable" }),
            None,
        ),
        Some(pid) => match heads.get(&package_key(pid, &row.package_id)).copied() {
            None => (json!({ "state": "unavailable", "reason": "removed" }), None),
            Some(head) => {
                if !is_publisher_active(profiles, pid) {
                    (
                        json!({ "state": "unavailable", "reason": "publisher-unavailable" }),
                        None,
                    )
                } else if !is_package_active(ledger, pid, &row.package_id) {
                    (
                        json!({ "state": "unavailable", "reason": "moderated" }),
                        None,
                    )
                } else if head.delisted_at_ms.is_some() {
                    (
                        json!({ "state": "unavailable", "reason": "owner-delisted" }),
                        None,
                    )
                } else {
                    (
                        json!({
                            "state": "available",
                            "head": {
                                "id": head.id,
                                "name": head.name,
                                "kind": head.kind,
                                "resourceVersion": head.resource_version,
                                "minimumStudioVersion": head.minimum_studio_version,
                                "releaseOrdinal": head.release_ordinal,
                                "manifestHash": head.manifest_hash,
                            },
                        }),
                        Some(head.release_ordinal),
                    )
                }
            }
        },
    };
    let update_state = match (available_head_ordinal, row.last_confirmed_release_ordinal) {
        (None, _) => "catalog-unavailable",
        (Some(_), None) => "no-account-confirmation",
        (Some(head_ord), Some(conf_ord)) if conf_ord < head_ord => {
            "account-confirmed-update-available"
        }
        (Some(_), Some(_)) => "account-confirmed-current-head",
    };
    json!({
        "id": row.id,
        "logicalPackId": format!("community:{}", row.package_key_hash),
        "packageId": row.package_id,
        "name": row.name_snapshot,
        "kind": row.kind,
        "membership": membership_str(row),
        "addedFrom": {
            "releaseId": row.added_from_release_id,
            "resourceVersion": row.added_from_resource_version,
            "releaseOrdinal": row.added_from_release_ordinal,
            "manifestHash": row.added_from_manifest_hash,
        },
        "addedAt": format_iso8601_utc(row.added_at_ms),
        "archivedAt": row.archived_at_ms.map(format_iso8601_utc),
        "confirmation": confirmation,
        "catalog": catalog,
        "updateState": update_state,
    })
}

pub fn confirm_receipt_json(
    row: &LibraryItemRecord,
    release_id: &str,
    fingerprint: &str,
    changed: bool,
) -> Value {
    json!({
        "operation": "confirm-studio-install",
        "changed": changed,
        "membership": membership_str(row),
        "libraryScope": "account",
        "libraryItemId": row.id,
        "logicalPackId": format!("community:{}", row.package_key_hash),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
        "acknowledgement": {
            "releaseId": release_id,
            "manifestHash": fingerprint,
        },
        "confirmation": {
            "scope": "account-ever",
            "releaseId": row.last_confirmed_release_id,
            "resourceVersion": row.last_confirmed_resource_version,
            "releaseOrdinal": row.last_confirmed_release_ordinal,
            "manifestHash": row.last_confirmed_manifest_hash,
            "confirmedAt": row.last_confirmed_at_ms.map(format_iso8601_utc),
        },
    })
}
