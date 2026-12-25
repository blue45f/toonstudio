#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 릴리스 이력·식별자·단건 상세 조회 핸들러.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::commerce_and_projection::{
    project_owned_release, project_resource_record, AuthoritativeCatalogPricing,
};
use super::resources_catalog::{
    absolute_heads_map, is_package_active, is_publisher_active, resolve_public_visible_resource,
};
use super::semver_and_canon::is_valid_resource_key;
use super::starter_catalog::{
    effective_package_releases, effective_resource, load_marketplace_profiles,
};
use super::types::{
    not_found_code, package_key, ResourceReleaseRecord, MAX_PAGE_SIZE, MAX_RELEASE_ORDINAL,
};
use super::{private_no_store_json, require_active_actor, CreatorMarketplaceLedger};
use crate::crypto::format_iso8601_utc;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::native_dispatch::has_sensitive_auth_headers;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

fn public_resource_read_json(
    req: &HttpRequest,
    ctx: &RequestContext,
    value: &Value,
    cacheable: bool,
) -> HttpResponse {
    let mut res = HttpResponse::json(200, value);
    if cacheable
        && matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && ctx.auth_user.is_none()
        && !has_sensitive_auth_headers(req)
    {
        res.set_header(
            "Cache-Control",
            "public, max-age=30, s-maxage=180, stale-while-revalidate=600, stale-if-error=86400",
        );
    } else {
        res.set_header("Cache-Control", "private, no-store, max-age=0");
    }
    res.set_header("Vary", "Authorization, Cookie, X-User-Id");
    res
}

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
    ctx: &RequestContext,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let (limit, cursor, _) = parse_history_paging(req, false)?;
    let mut is_public_active = false;
    let val = run_ledger(state, ledger, true, |d| {
        let anchor = effective_resource(d, id).ok_or_else(|| {
            not_found_code(
                "creator_marketplace_history_anchor_not_found",
                "릴리스 이력을 확인할 마켓 리소스를 찾지 못했어요.",
            )
        })?;
        let profiles = load_marketplace_profiles(state, [anchor.publisher_id.as_str()], false)?;
        let heads = absolute_heads_map(d);
        let Some(head) = heads
            .get(&package_key(&anchor.publisher_id, &anchor.package_id))
            .copied()
        else {
            return Err(not_found_code(
                "creator_marketplace_history_anchor_not_found",
                "릴리스 이력을 확인할 마켓 리소스를 찾지 못했어요.",
            ));
        };
        let head_listed = head.delisted_at_ms.is_none();
        if !is_package_active(d, &anchor.publisher_id, &anchor.package_id)
            || !is_publisher_active(&profiles, &anchor.publisher_id)
            || !head_listed
        {
            return Err(not_found_code(
                "creator_marketplace_history_anchor_not_found",
                "릴리스 이력을 확인할 마켓 리소스를 찾지 못했어요.",
            ));
        }
        is_public_active = anchor.delisted_at_ms.is_none() && head.delisted_at_ms.is_none();
        let mut rows: Vec<&ResourceReleaseRecord> =
            effective_package_releases(d, &anchor.publisher_id, &anchor.package_id)
                .into_iter()
                .filter(|r| {
                    r.delisted_at_ms.is_none()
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
    Ok(public_resource_read_json(req, ctx, &val, is_public_active))
}

pub fn handle_get_identity(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let val = run_ledger(state, ledger, true, |d| {
        let rec = effective_resource(d, id).ok_or_else(|| {
            not_found_code(
                "creator_marketplace_identity_not_found",
                "확인할 마켓 릴리스 식별자를 찾지 못했어요.",
            )
        })?;
        let profiles = load_marketplace_profiles(state, [rec.publisher_id.as_str()], false)?;
        let heads = absolute_heads_map(d);
        let head = heads.get(&package_key(&rec.publisher_id, &rec.package_id));
        let availability = if !is_package_active(d, &rec.publisher_id, &rec.package_id) {
            "moderator-hidden"
        } else if !is_publisher_active(&profiles, &rec.publisher_id) {
            "publisher-unavailable"
        } else if rec.delisted_at_ms.is_none()
            && head.is_some_and(|h| h.delisted_at_ms.is_none())
        {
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
    let is_public_active = val.get("availability").and_then(Value::as_str) == Some("listed");
    Ok(public_resource_read_json(req, ctx, &val, is_public_active))
}

pub fn handle_get_by_id(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let viewer_id = ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
    let val = run_ledger(state, ledger, true, |d| {
        let (rec, profiles) = resolve_public_visible_resource(state, d, id)?
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
        let pricing = AuthoritativeCatalogPricing::load(state)?;
        let summary = pricing.paid_catalog_summary(&rec.publisher_id, &rec.package_id, &rec.id);
        Ok(project_resource_record(rec, &profiles, viewer_id, summary))
    })?;
    Ok(public_resource_read_json(req, ctx, &val, true))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::creator_marketplace::handle;
    use crate::routes::creator_marketplace::tests::{
        anon_ctx, body_json, brush_manifest, header_val, make_req, setup_env, user_ctx,
    };

    #[test]
    fn l2_public_history_never_publicly_caches_delisted_anchor() {
        let (state, ledger, rt) = setup_env();
        let owner = user_ctx("11111111-1111-4111-8111-111111111111");

        let r1 = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Post,
                "/api/creator/marketplace/resources",
                vec![],
                Some(brush_manifest("hist-pkg", "히스토리 브러시", "1.0.0")),
            ),
            &owner,
        )
        .unwrap()
        .unwrap();
        assert_eq!(r1.status, 201);
        let id_v1 = body_json(&r1)["id"].as_str().unwrap().to_string();

        // Delist v1 while it is head, then publish listed head v2 so v1 is a delisted anchor.
        let del = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Delete,
                &format!("/api/creator/marketplace/resources/{id_v1}"),
                vec![],
                None,
            ),
            &owner,
        )
        .unwrap()
        .unwrap();
        assert_eq!(del.status, 200);

        let r2 = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Post,
                "/api/creator/marketplace/resources",
                vec![],
                Some(brush_manifest("hist-pkg", "히스토리 브러시", "1.1.0")),
            ),
            &owner,
        )
        .unwrap()
        .unwrap();
        assert_eq!(r2.status, 201);
        let id_v2 = body_json(&r2)["id"].as_str().unwrap().to_string();

        let listed_hist = handle_public_history(
            &state,
            &ledger,
            &make_req(
                HttpMethod::Get,
                &format!("/api/creator/marketplace/resources/history/{id_v2}"),
                vec![],
                None,
            ),
            &anon_ctx(),
            &id_v2,
        )
        .unwrap();
        assert_eq!(body_json(&listed_hist)["anchor"]["listed"], json!(true));
        assert!(header_val(&listed_hist, "Cache-Control")
            .unwrap_or("")
            .starts_with("public,"));

        let delisted_hist = handle_public_history(
            &state,
            &ledger,
            &make_req(
                HttpMethod::Get,
                &format!("/api/creator/marketplace/resources/history/{id_v1}"),
                vec![],
                None,
            ),
            &anon_ctx(),
            &id_v1,
        )
        .unwrap();
        assert_eq!(body_json(&delisted_hist)["anchor"]["listed"], json!(false));
        assert_eq!(
            header_val(&delisted_hist, "Cache-Control"),
            Some("private, no-store, max-age=0")
        );
    }

    #[test]
    fn get_by_id_sets_is_owner_for_viewer_and_disables_public_cache_when_authenticated() {
        let (state, ledger, rt) = setup_env();
        let owner_id = "11111111-1111-4111-8111-111111111111";
        let other_id = "22222222-2222-4222-8222-222222222222";

        let published = handle(
            &state,
            &ledger,
            &rt,
            &make_req(
                HttpMethod::Post,
                "/api/creator/marketplace/resources",
                vec![],
                Some(brush_manifest("owner-detail-pkg", "소유자 확인 브러시", "1.0.0")),
            ),
            &user_ctx(owner_id),
        )
        .unwrap()
        .unwrap();
        assert_eq!(published.status, 201);
        let rid = body_json(&published)["id"].as_str().unwrap().to_string();
        let req = make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{rid}"),
            vec![],
            None,
        );

        let owner_res = handle_get_by_id(&state, &ledger, &req, &user_ctx(owner_id), &rid).unwrap();
        assert_eq!(body_json(&owner_res)["isOwner"], json!(true));
        assert_eq!(
            header_val(&owner_res, "Cache-Control"),
            Some("private, no-store, max-age=0")
        );

        let other_res = handle_get_by_id(&state, &ledger, &req, &user_ctx(other_id), &rid).unwrap();
        assert_eq!(body_json(&other_res)["isOwner"], json!(false));
        assert_eq!(
            header_val(&other_res, "Cache-Control"),
            Some("private, no-store, max-age=0")
        );

        let guest_res = handle_get_by_id(&state, &ledger, &req, &anon_ctx(), &rid).unwrap();
        assert_eq!(body_json(&guest_res)["isOwner"], json!(false));
        assert!(header_val(&guest_res, "Cache-Control")
            .unwrap_or("")
            .starts_with("public,"));
    }
}
