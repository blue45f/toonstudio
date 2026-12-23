#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 릴리스 이력·식별자·단건 상세 조회 핸들러.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::commerce_and_projection::{project_owned_release, project_resource_record};
use super::resources_catalog::{
    absolute_heads_map, find_public_visible_resource, is_package_active, is_publisher_active,
    publisher_ids_for_resource,
};
use super::semver_and_canon::is_valid_resource_key;
use super::starter_catalog::find_starter_by_id;
use super::types::{
    not_found_code, package_key, ResourceReleaseRecord, MAX_PAGE_SIZE, MAX_RELEASE_ORDINAL,
};
use super::{no_store_json, private_no_store_json, require_active_actor, CreatorMarketplaceLedger};
use crate::crypto::format_iso8601_utc;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

fn parse_history_paging(
    req: &HttpRequest,
    require_pkg: bool,
) -> Result<(usize, Option<u32>, Option<String>), ApiError> {
    for key in req.query.keys() {
        let allowed = if require_pkg {
            matches!(key.as_str(), "limit" | "cursor" | "packageId")
        } else {
            matches!(key.as_str(), "limit" | "cursor")
        };
        if !allowed {
            return Err(ApiError::bad_request("허용되지 않은 이력 조회 파라미터예요."));
        }
    }
    let limit = match req.query_first("limit") {
        None => MAX_PAGE_SIZE,
        Some(raw) => {
            let n: usize = raw
                .trim()
                .parse()
                .map_err(|_| ApiError::bad_request("limit은 1~20 정수여야 해요."))?;
            if !(1..=MAX_PAGE_SIZE).contains(&n) {
                return Err(ApiError::bad_request("limit은 1~20 정수여야 해요."));
            }
            n
        }
    };
    let cursor = match req.query_first("cursor") {
        None => None,
        Some(raw) => {
            let n: u32 = raw
                .trim()
                .parse()
                .map_err(|_| ApiError::bad_request("cursor는 양의 정수여야 해요."))?;
            if !(1..=MAX_RELEASE_ORDINAL).contains(&n) {
                return Err(ApiError::bad_request("cursor 범위를 벗어났어요."));
            }
            Some(n)
        }
    };
    let pkg = if require_pkg {
        let p = req
            .query_first("packageId")
            .map(str::trim)
            .filter(|s| is_valid_resource_key(s))
            .ok_or_else(|| ApiError::bad_request("packageId가 올바르지 않아요."))?;
        Some(p.to_string())
    } else {
        None
    };
    Ok((limit, cursor, pkg))
}

pub fn handle_list_owned_history(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let (limit, cursor, pkg_opt) = parse_history_paging(req, true)?;
    let package_id = pkg_opt.unwrap_or_default();
    let val = run_ledger(state, ledger, true, |d| {
        let profiles = state.domain_profiles([actor.id.as_str()], false)?;
        let mut all: Vec<&ResourceReleaseRecord> = d
            .resources
            .values()
            .filter(|r| r.publisher_id == actor.id && r.package_id == package_id)
            .collect();
        if all.is_empty() {
            return Err(not_found_code(
                "creator_marketplace_owned_history_not_found",
                "내 마켓 패키지 이력을 찾지 못했어요.",
            ));
        }
        all.sort_by_key(|a| std::cmp::Reverse(a.release_ordinal));
        let filtered: Vec<&ResourceReleaseRecord> = all
            .into_iter()
            .filter(|r| cursor.is_none_or(|c| r.release_ordinal < c))
            .collect();
        let has_more = filtered.len() > limit;
        let page: Vec<_> = filtered.into_iter().take(limit).collect();
        let next_cursor = has_more
            .then(|| page.last().map(|r| r.release_ordinal))
            .flatten();
        let mod_rec = d.package_moderation.get(&package_key(&actor.id, &package_id));
        let items: Vec<Value> = page
            .into_iter()
            .map(|r| project_owned_release(r, mod_rec, &profiles, None))
            .collect();
        Ok(json!({
            "packageId": package_id,
            "items": items,
            "limit": limit,
            "hasMore": has_more,
            "nextCursor": next_cursor,
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_public_history(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let (limit, cursor, _) = parse_history_paging(req, false)?;
    let val = run_ledger(state, ledger, true, |d| {
        let Some(anchor) = d.resources.get(id) else {
            let Some(starter) = find_starter_by_id(id) else {
                return Err(not_found_code(
                    "creator_marketplace_history_anchor_not_found",
                    "릴리스 이력을 확인할 마켓 리소스를 찾지 못했어요.",
                ));
            };
            let profiles = state.domain_profiles([starter.publisher_id.as_str()], false)?;
            let heads = absolute_heads_map(d);
            let head_delisted = heads
                .get(&package_key(&starter.publisher_id, &starter.package_id))
                .is_some_and(|h| h.delisted_at_ms.is_some());
            if !is_package_active(d, &starter.publisher_id, &starter.package_id)
                || !is_publisher_active(&profiles, &starter.publisher_id)
                || head_delisted
            {
                return Err(not_found_code(
                    "creator_marketplace_history_anchor_not_found",
                    "릴리스 이력을 확인할 마켓 리소스를 찾지 못했어요.",
                ));
            }
            let items: Vec<Value> = if cursor.is_none_or(|c| starter.release_ordinal < c) {
                let mut item = json!({
                    "id": starter.id,
                    "releaseOrdinal": starter.release_ordinal,
                    "name": starter.name,
                    "resourceVersion": starter.resource_version,
                    "minimumStudioVersion": starter.minimum_studio_version,
                    "manifestHash": starter.manifest_hash,
                    "createdAt": format_iso8601_utc(starter.created_at_ms),
                    "selected": true,
                });
                if let Some(notes) = starter.manifest.get("releaseNotes").and_then(Value::as_str) {
                    if let Value::Object(ref mut m) = item {
                        m.insert("releaseNotes".into(), json!(notes));
                    }
                }
                vec![item]
            } else {
                Vec::new()
            };
            return Ok(json!({
                "packageId": starter.package_id,
                "anchor": {
                    "id": starter.id,
                    "resourceVersion": starter.resource_version,
                    "listed": true,
                },
                "items": items,
                "limit": limit,
                "hasMore": false,
                "nextCursor": null,
            }));
        };
        let profiles = state.domain_profiles([anchor.publisher_id.as_str()], false)?;
        let heads = absolute_heads_map(d);
        let head_listed = heads
            .get(&package_key(&anchor.publisher_id, &anchor.package_id))
            .is_some_and(|h| h.delisted_at_ms.is_none());
        if !is_package_active(d, &anchor.publisher_id, &anchor.package_id)
            || !is_publisher_active(&profiles, &anchor.publisher_id)
            || !head_listed
        {
            return Err(not_found_code(
                "creator_marketplace_history_anchor_not_found",
                "릴리스 이력을 확인할 마켓 리소스를 찾지 못했어요.",
            ));
        }
        let mut rows: Vec<&ResourceReleaseRecord> = d
            .resources
            .values()
            .filter(|r| {
                r.publisher_id == anchor.publisher_id
                    && r.package_id == anchor.package_id
                    && r.delisted_at_ms.is_none()
                    && cursor.is_none_or(|c| r.release_ordinal < c)
            })
            .collect();
        rows.sort_by_key(|a| std::cmp::Reverse(a.release_ordinal));
        let has_more = rows.len() > limit;
        let page: Vec<_> = rows.into_iter().take(limit).collect();
        let next_cursor = has_more
            .then(|| page.last().map(|r| r.release_ordinal))
            .flatten();
        let items: Vec<Value> = page
            .into_iter()
            .map(|r| {
                let mut item = json!({
                    "id": r.id,
                    "releaseOrdinal": r.release_ordinal,
                    "name": r.name,
                    "resourceVersion": r.resource_version,
                    "minimumStudioVersion": r.minimum_studio_version,
                    "manifestHash": r.manifest_hash,
                    "createdAt": format_iso8601_utc(r.created_at_ms),
                    "selected": r.id == anchor.id,
                });
                if let Some(notes) = r.manifest.get("releaseNotes").and_then(Value::as_str) {
                    if let Value::Object(ref mut m) = item {
                        m.insert("releaseNotes".into(), json!(notes));
                    }
                }
                item
            })
            .collect();
        Ok(json!({
            "packageId": anchor.package_id,
            "anchor": {
                "id": anchor.id,
                "resourceVersion": anchor.resource_version,
                "listed": anchor.delisted_at_ms.is_none(),
            },
            "items": items,
            "limit": limit,
            "hasMore": has_more,
            "nextCursor": next_cursor,
        }))
    })?;
    Ok(no_store_json(200, &val))
}

pub fn handle_get_identity(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let val = run_ledger(state, ledger, true, |d| {
        let rec = d
            .resources
            .get(id)
            .or_else(|| find_starter_by_id(id))
            .ok_or_else(|| {
                not_found_code(
                    "creator_marketplace_identity_not_found",
                    "확인할 마켓 릴리스 식별자를 찾지 못했어요.",
                )
            })?;
        let profiles = state.domain_profiles([rec.publisher_id.as_str()], false)?;
        let heads = absolute_heads_map(d);
        let head = heads
            .get(&package_key(&rec.publisher_id, &rec.package_id))
            .copied()
            .unwrap_or(rec);
        let availability = if !is_package_active(d, &rec.publisher_id, &rec.package_id) {
            "moderator-hidden"
        } else if !is_publisher_active(&profiles, &rec.publisher_id) {
            "publisher-unavailable"
        } else if rec.delisted_at_ms.is_none() && head.delisted_at_ms.is_none() {
            "listed"
        } else {
            "owner-delisted"
        };
        Ok(json!({
            "id": rec.id,
            "publisherId": rec.publisher_id,
            "packageId": rec.package_id,
            "kind": rec.kind,
            "availability": availability,
        }))
    })?;
    Ok(no_store_json(200, &val))
}

pub fn handle_get_by_id(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let val = run_ledger(state, ledger, true, |d| {
        let profiles = state.domain_profiles(publisher_ids_for_resource(d, id), false)?;
        let rec = find_public_visible_resource(d, &profiles, id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
        Ok(project_resource_record(rec, &profiles, None, None))
    })?;
    Ok(no_store_json(200, &val))
}
