#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 클라우드 라이브러리(`/api/creator/marketplace/library`, 5개 라우트) 핸들러.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use super::library_projection::{
    check_paid_acquisition_gate, confirm_receipt_json, encode_library_cursor,
    is_valid_logical_pack_id, library_cursor_query_hash, membership_str, parse_library_cursor,
    project_library_item,
};
use super::resources_catalog::{absolute_heads_map, is_package_active, is_publisher_active};
use super::starter_catalog::{find_starter_by_id, materialize_starter_into_ledger};
use super::types::{
    bad_request_code, is_hex64_lower, logical_pack_id, not_found_code, package_key,
    package_key_hash_hex, studio_confirmable_kind, LibraryItemRecord, MAX_LIBRARY_PAGE_SIZE,
};
use super::{
    parse_strict_json_object, private_no_store_json, require_active_actor,
    CreatorMarketplaceLedger,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub fn handle_list_library(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    for key in req.query.keys() {
        if !matches!(key.as_str(), "limit" | "cursor" | "view" | "logicalPackId") {
            return Err(ApiError::bad_request("허용되지 않은 라이브러리 파라미터예요."));
        }
    }
    let limit = match req.query_first("limit") {
        None => MAX_LIBRARY_PAGE_SIZE,
        Some(raw) => {
            let n: usize = raw
                .trim()
                .parse()
                .map_err(|_| ApiError::bad_request("limit은 1~50 정수여야 해요."))?;
            if !(1..=MAX_LIBRARY_PAGE_SIZE).contains(&n) {
                return Err(ApiError::bad_request("limit은 1~50 정수여야 해요."));
            }
            n
        }
    };
    let view = match req.query_first("view") {
        None => "active",
        Some(v) if matches!(v, "active" | "archived" | "all") => v,
        Some(_) => return Err(ApiError::bad_request("지원하지 않는 view 값이에요.")),
    };
    let logical_pack_filter = match req.query_first("logicalPackId") {
        None => None,
        Some(raw) if is_valid_logical_pack_id(raw) => Some(raw.to_string()),
        Some(_) => return Err(ApiError::bad_request("logicalPackId 형식이 올바르지 않아요.")),
    };
    let cursor_raw = req
        .query_first("cursor")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let qhash = library_cursor_query_hash(&actor.id, view, logical_pack_filter.as_deref());
    let cursor = parse_library_cursor(cursor_raw, &qhash)?;

    let val = run_ledger(state, ledger, true, |d| {
        let mut rows: Vec<&LibraryItemRecord> = d
            .library_items
            .values()
            .filter(|item| {
                if item.user_id != actor.id {
                    return false;
                }
                match view {
                    "active" if item.archived_at_ms.is_some() => return false,
                    "archived" if item.archived_at_ms.is_none() => return false,
                    _ => {}
                }
                if let Some(ref lpid) = logical_pack_filter {
                    let expected_hash = lpid.strip_prefix("community:").unwrap_or("");
                    if item.package_key_hash != expected_hash {
                        return false;
                    }
                }
                if let Some((c_ms, ref c_id)) = cursor {
                    let after = item.added_at_ms < c_ms
                        || (item.added_at_ms == c_ms
                            && item.id.to_ascii_lowercase() < c_id.to_ascii_lowercase());
                    if !after {
                        return false;
                    }
                }
                true
            })
            .collect();
        rows.sort_by(|a, b| {
            b.added_at_ms
                .cmp(&a.added_at_ms)
                .then_with(|| b.id.to_ascii_lowercase().cmp(&a.id.to_ascii_lowercase()))
        });
        let has_more = rows.len() > limit;
        let visible: Vec<&LibraryItemRecord> = rows.into_iter().take(limit).collect();

        let pub_ids: HashSet<&str> = visible
            .iter()
            .filter_map(|r| r.publisher_id.as_deref())
            .collect();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let heads = absolute_heads_map(d);
        let items: Vec<Value> = visible
            .iter()
            .map(|row| project_library_item(row, d, &heads, &profiles))
            .collect();
        let next_cursor = has_more
            .then(|| visible.last().map(|r| encode_library_cursor(r, &qhash)))
            .flatten();
        Ok(json!({
            "items": items,
            "limit": limit,
            "hasMore": has_more,
            "nextCursor": next_cursor,
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_resolve_acquisition_target(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    ctx: &RequestContext,
    release_id: &str,
) -> Result<HttpResponse, ApiError> {
    let _actor = require_active_actor(state, ctx)?;
    let release_id_norm = release_id.to_ascii_lowercase();
    let val = run_ledger(state, ledger, true, |d| {
        let anchor = d
            .resources
            .get(release_id)
            .or_else(|| d.resources.get(&release_id_norm))
            .or_else(|| find_starter_by_id(&release_id_norm))
            .ok_or_else(|| {
                not_found_code(
                    "creator_marketplace_library_acquisition_not-found",
                    "획득할 마켓 릴리스를 찾을 수 없어요.",
                )
            })?;
        let heads = absolute_heads_map(d);
        let head = heads
            .get(&package_key(&anchor.publisher_id, &anchor.package_id))
            .copied()
            .unwrap_or(anchor);
        let profiles = state.domain_profiles([anchor.publisher_id.as_str()], false)?;
        let lpid = logical_pack_id(&anchor.publisher_id, &anchor.package_id);
        let mut out = json!({
            "requestReleaseId": release_id,
            "publisherId": anchor.publisher_id,
            "packageId": anchor.package_id,
            "kind": anchor.kind,
            "logicalPackId": lpid,
        });
        if let Value::Object(ref mut map) = out {
            if !is_package_active(d, &anchor.publisher_id, &anchor.package_id) {
                map.insert("state".into(), json!("unavailable"));
                map.insert("reason".into(), json!("moderated"));
            } else if !is_publisher_active(&profiles, &anchor.publisher_id) {
                map.insert("state".into(), json!("unavailable"));
                map.insert("reason".into(), json!("publisher-unavailable"));
            } else if anchor.delisted_at_ms.is_some() || head.delisted_at_ms.is_some() {
                map.insert("state".into(), json!("unavailable"));
                map.insert("reason".into(), json!("owner-delisted"));
            } else {
                map.insert("state".into(), json!("available"));
                map.insert(
                    "currentHead".into(),
                    json!({ "id": head.id, "resourceVersion": head.resource_version }),
                );
            }
        }
        Ok(out)
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_acquire(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    ctx: &RequestContext,
    release_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let release_id_norm = release_id.to_ascii_lowercase();
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |d| {
        let anchor = d
            .resources
            .get(release_id)
            .or_else(|| d.resources.get(&release_id_norm))
            .or_else(|| find_starter_by_id(&release_id_norm))
            .cloned()
            .ok_or_else(|| {
                not_found_code(
                    "creator_marketplace_library_acquisition_not-found",
                    "획득할 마켓 릴리스를 찾을 수 없어요.",
                )
            })?;
        let is_unmaterialized_starter = !d.resources.contains_key(&anchor.id);
        if !is_package_active(d, &anchor.publisher_id, &anchor.package_id) {
            return Err(not_found_code(
                "creator_marketplace_library_acquisition_moderated",
                "이 마켓 릴리스는 현재 획득할 수 없어요.",
            ));
        }
        let profiles = state.domain_profiles([anchor.publisher_id.as_str()], false)?;
        if !is_publisher_active(&profiles, &anchor.publisher_id) {
            return Err(not_found_code(
                "creator_marketplace_library_acquisition_publisher-unavailable",
                "현재 활동 중인 배급자의 릴리스만 획득할 수 있어요.",
            ));
        }
        let head = d
            .resources
            .values()
            .filter(|r| r.publisher_id == anchor.publisher_id && r.package_id == anchor.package_id)
            .max_by_key(|r| r.release_ordinal)
            .cloned()
            .unwrap_or_else(|| anchor.clone());
        if !head.id.eq_ignore_ascii_case(&release_id_norm) {
            return Err(not_found_code(
                "creator_marketplace_library_acquisition_superseded",
                "이전 릴리스 대신 현재 패키지 버전을 라이브러리에 추가해 주세요.",
            ));
        }
        if head.delisted_at_ms.is_some() {
            return Err(not_found_code(
                "creator_marketplace_library_acquisition_owner-delisted",
                "배급자가 내린 마켓 릴리스는 새로 획득할 수 없어요.",
            ));
        }

        check_paid_acquisition_gate(state, d, &actor.id, &head)?;

        if is_unmaterialized_starter {
            materialize_starter_into_ledger(state, d, &head.id)?;
        }

        let hash_hex = package_key_hash_hex(&head.publisher_id, &head.package_id);
        let existing_id = d
            .library_items
            .values()
            .find(|item| item.user_id == actor.id && item.package_key_hash == hash_hex)
            .map(|item| item.id.clone());

        let (row, changed) = if let Some(eid) = existing_id {
            let item = d
                .library_items
                .get_mut(&eid)
                .ok_or_else(|| ApiError::new(500, json!({ "error": "library item vanished" })))?;
            if item.archived_at_ms.is_some() {
                item.archived_at_ms = None;
                item.updated_at_ms = now_ms.max(item.updated_at_ms.saturating_add(1));
                (item.clone(), true)
            } else {
                (item.clone(), false)
            }
        } else {
            let item_id = random_uuid_v4();
            let rec = LibraryItemRecord {
                id: item_id.clone(),
                user_id: actor.id.clone(),
                package_key_hash: hash_hex,
                publisher_id: Some(head.publisher_id.clone()),
                package_id: head.package_id.clone(),
                kind: head.kind.clone(),
                name_snapshot: head.name.clone(),
                added_from_release_id: Some(head.id.clone()),
                added_from_resource_version: head.resource_version.clone(),
                added_from_release_ordinal: head.release_ordinal,
                added_from_manifest_hash: head.manifest_hash.clone(),
                added_at_ms: now_ms,
                archived_at_ms: None,
                last_confirmed_release_id: None,
                last_confirmed_resource_version: None,
                last_confirmed_release_ordinal: None,
                last_confirmed_manifest_hash: None,
                first_confirmed_at_ms: None,
                last_confirmed_at_ms: None,
                updated_at_ms: now_ms,
            };
            d.library_items.insert(item_id, rec.clone());
            (rec, true)
        };
        Ok(json!({
            "operation": "acquire",
            "changed": changed,
            "membership": membership_str(&row),
            "libraryScope": "account",
            "libraryItemId": row.id,
            "logicalPackId": format!("community:{}", row.package_key_hash),
            "updatedAt": format_iso8601_utc(row.updated_at_ms),
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_confirm_studio_install(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    release_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let body = parse_strict_json_object(req)?;
    if body.len() != 3 || body.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
        return Err(ApiError::bad_request("설치 확인 요청 형식이 올바르지 않아요."));
    }
    let input_lpid = body
        .get("logicalPackId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_logical_pack_id(s))
        .ok_or_else(|| ApiError::bad_request("logicalPackId 형식이 올바르지 않아요."))?
        .to_string();
    let fingerprint = body
        .get("packageFingerprint")
        .and_then(Value::as_str)
        .filter(|s| is_hex64_lower(s))
        .ok_or_else(|| ApiError::bad_request("packageFingerprint 형식이 올바르지 않아요."))?
        .to_string();
    let now_ms = unix_timestamp_ms();
    let release_id_norm = release_id.to_ascii_lowercase();

    let val = run_ledger(state, ledger, false, |d| {
        let release = d
            .resources
            .get(release_id)
            .or_else(|| d.resources.get(&release_id_norm))
            .or_else(|| find_starter_by_id(&release_id_norm))
            .cloned()
            .ok_or_else(|| {
                not_found_code(
                    "creator_marketplace_library_confirmation_release_not_found",
                    "설치 확인 대상 마켓 릴리스를 찾을 수 없어요.",
                )
            })?;
        let is_unmaterialized_starter = !d.resources.contains_key(&release.id);
        if !studio_confirmable_kind(&release.kind) {
            return Err(bad_request_code(
                "creator_marketplace_library_studio_kind_unsupported",
                "Studio 설치 확인은 브러시, 필터, 팔레트에만 지원돼요.",
            ));
        }
        if input_lpid != logical_pack_id(&release.publisher_id, &release.package_id) {
            return Err(ApiError::conflict(
                "creator_marketplace_library_logical_pack_id_mismatch",
                "설치된 Studio 팩 식별자가 마켓 패키지와 일치하지 않아요.",
                None,
            ));
        }
        if fingerprint != release.manifest_hash {
            return Err(ApiError::conflict(
                "creator_marketplace_library_manifest_hash_mismatch",
                "설치된 패키지 지문이 마켓 릴리스와 일치하지 않아요.",
                None,
            ));
        }
        check_paid_acquisition_gate(state, d, &actor.id, &release)?;

        let profiles = state.domain_profiles([release.publisher_id.as_str()], false)?;
        let head_delisted = d
            .resources
            .values()
            .filter(|r| {
                r.publisher_id == release.publisher_id && r.package_id == release.package_id
            })
            .max_by_key(|r| r.release_ordinal)
            .is_some_and(|h| h.delisted_at_ms.is_some());

        let unavailable = if !is_package_active(d, &release.publisher_id, &release.package_id) {
            Some(("creator_marketplace_library_acquisition_moderated", "이 마켓 릴리스는 현재 획득할 수 없어요."))
        } else if !is_publisher_active(&profiles, &release.publisher_id) {
            Some(("creator_marketplace_library_acquisition_publisher-unavailable", "현재 활동 중인 배급자의 릴리스만 획득할 수 있어요."))
        } else if release.delisted_at_ms.is_some() || head_delisted {
            Some(("creator_marketplace_library_acquisition_owner-delisted", "배급자가 내린 마켓 릴리스는 새로 획득할 수 없어요."))
        } else {
            None
        };

        let hash_hex = package_key_hash_hex(&release.publisher_id, &release.package_id);
        let existing_id = d
            .library_items
            .values()
            .find(|item| item.user_id == actor.id && item.package_key_hash == hash_hex)
            .map(|item| item.id.clone());

        if let Some((err_code, err_msg)) = unavailable {
            if let Some(existing) = existing_id.as_deref().and_then(|id| d.library_items.get(id)) {
                if existing.last_confirmed_release_ordinal == Some(release.release_ordinal)
                    && existing.last_confirmed_release_id.as_deref() == Some(release.id.as_str())
                    && existing.last_confirmed_resource_version.as_deref()
                        == Some(release.resource_version.as_str())
                    && existing.last_confirmed_manifest_hash.as_deref()
                        == Some(release.manifest_hash.as_str())
                {
                    return Ok(confirm_receipt_json(existing, release_id, &fingerprint, false));
                }
            }
            return Err(not_found_code(err_code, err_msg));
        }

        if is_unmaterialized_starter {
            materialize_starter_into_ledger(state, d, &release.id)?;
        }

        let (row, changed) = if let Some(eid) = existing_id {
            let item = d
                .library_items
                .get_mut(&eid)
                .ok_or_else(|| ApiError::new(500, json!({ "error": "library item vanished" })))?;
            if item
                .last_confirmed_release_ordinal
                .is_some_and(|prev| release.release_ordinal <= prev)
            {
                (item.clone(), false)
            } else {
                let next_ts = now_ms.max(item.updated_at_ms.saturating_add(1));
                item.last_confirmed_release_id = Some(release.id.clone());
                item.last_confirmed_resource_version = Some(release.resource_version.clone());
                item.last_confirmed_release_ordinal = Some(release.release_ordinal);
                item.last_confirmed_manifest_hash = Some(release.manifest_hash.clone());
                if item.first_confirmed_at_ms.is_none() {
                    item.first_confirmed_at_ms = Some(next_ts);
                }
                item.last_confirmed_at_ms = Some(next_ts);
                item.updated_at_ms = next_ts;
                (item.clone(), true)
            }
        } else {
            let item_id = random_uuid_v4();
            let rec = LibraryItemRecord {
                id: item_id.clone(),
                user_id: actor.id.clone(),
                package_key_hash: hash_hex,
                publisher_id: Some(release.publisher_id.clone()),
                package_id: release.package_id.clone(),
                kind: release.kind.clone(),
                name_snapshot: release.name.clone(),
                added_from_release_id: Some(release.id.clone()),
                added_from_resource_version: release.resource_version.clone(),
                added_from_release_ordinal: release.release_ordinal,
                added_from_manifest_hash: release.manifest_hash.clone(),
                added_at_ms: now_ms,
                archived_at_ms: None,
                last_confirmed_release_id: Some(release.id.clone()),
                last_confirmed_resource_version: Some(release.resource_version.clone()),
                last_confirmed_release_ordinal: Some(release.release_ordinal),
                last_confirmed_manifest_hash: Some(release.manifest_hash.clone()),
                first_confirmed_at_ms: Some(now_ms),
                last_confirmed_at_ms: Some(now_ms),
                updated_at_ms: now_ms,
            };
            d.library_items.insert(item_id, rec.clone());
            (rec, true)
        };
        Ok(confirm_receipt_json(&row, release_id, &fingerprint, changed))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_set_archived(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    library_item_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let body = parse_strict_json_object(req)?;
    if body.len() != 1 {
        return Err(ApiError::bad_request("보관 요청 형식이 올바르지 않아요."));
    }
    let archived = body
        .get("archived")
        .and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("archived 불리언 값이 필요해요."))?;
    let now_ms = unix_timestamp_ms();

    let val = run_ledger(state, ledger, false, |d| {
        let item = d
            .library_items
            .get_mut(library_item_id)
            .filter(|item| item.user_id == actor.id)
            .ok_or_else(|| {
                not_found_code(
                    "creator_marketplace_library_item_not_found",
                    "내 라이브러리 항목을 찾을 수 없어요.",
                )
            })?;
        let changed = if archived != item.archived_at_ms.is_some() {
            let next_ts = now_ms.max(item.updated_at_ms.saturating_add(1));
            item.archived_at_ms = archived.then_some(next_ts);
            item.updated_at_ms = next_ts;
            true
        } else {
            false
        };
        Ok(json!({
            "operation": "set-archive",
            "changed": changed,
            "membership": membership_str(item),
            "libraryScope": "account",
            "libraryItemId": item.id,
            "logicalPackId": format!("community:{}", item.package_key_hash),
            "updatedAt": format_iso8601_utc(item.updated_at_ms),
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}
