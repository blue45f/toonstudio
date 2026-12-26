#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 카탈로그 목록·소유 헤드·릴리스 이력·식별자·상세 조회 핸들러.

use std::cmp::Ordering;
use std::collections::HashMap;
use std::sync::Mutex;

use serde_json::{json, Value};

use super::catalog_cursor::{
    ascii_lower_name_key, cursor_query_hash, decode_list_cursor, encode_list_cursor,
    parse_list_query, CatalogListQuery, DecodedListCursor,
};
use super::catalog_search::{compute_relevance_score, matches_facets};
use super::commerce_and_projection::{
    catalog_summary_with_paid_price, project_owned_release, project_resource_record,
    AuthoritativeCatalogPricing,
};
pub use super::resource_history::{
    handle_get_by_id, handle_get_identity, handle_list_owned_history, handle_public_history,
};
use super::starter_catalog::{
    effective_resource, is_starter_system_account, load_marketplace_profiles,
    starter_catalog_enabled, starter_records,
};
use super::types::{
    bad_request_code, is_catalog_sort, is_name_sort, is_price_sort, package_key,
    package_thread_id, ResourceReleaseRecord,
};
use super::{private_no_store_json, require_active_actor, CreatorMarketplaceLedger};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::domain_users::Profiles;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub fn absolute_heads_map(ledger: &CreatorMarketplaceLedger) -> HashMap<String, &ResourceReleaseRecord> {
    let mut heads: HashMap<String, &ResourceReleaseRecord> = HashMap::new();
    for rec in ledger.resources.values() {
        let key = package_key(&rec.publisher_id, &rec.package_id);
        match heads.get(&key) {
            Some(existing) if existing.release_ordinal >= rec.release_ordinal => {}
            _ => {
                heads.insert(key, rec);
            }
        }
    }
    if starter_catalog_enabled(ledger) {
        for rec in starter_records().values() {
            let key = package_key(&rec.publisher_id, &rec.package_id);
            heads.entry(key).or_insert(rec);
        }
    }
    heads
}

pub fn package_head_for<'a>(
    ledger: &'a CreatorMarketplaceLedger,
    publisher_id: &str,
    package_id: &str,
) -> Option<&'a ResourceReleaseRecord> {
    let mut best: Option<&'a ResourceReleaseRecord> = None;
    for rec in ledger.resources.values() {
        if rec.publisher_id == publisher_id && rec.package_id == package_id {
            match best {
                Some(existing) if existing.release_ordinal >= rec.release_ordinal => {}
                _ => best = Some(rec),
            }
        }
    }
    if best.is_some() {
        return best;
    }
    if starter_catalog_enabled(ledger) {
        return starter_records()
            .values()
            .find(|rec| rec.publisher_id == publisher_id && rec.package_id == package_id);
    }
    None
}

pub fn is_package_active(ledger: &CreatorMarketplaceLedger, publisher_id: &str, package_id: &str) -> bool {
    ledger
        .package_moderation
        .get(&package_key(publisher_id, package_id))
        .is_none_or(|m| m.state == "active")
}

pub fn is_publisher_active(profiles: &Profiles, publisher_id: &str) -> bool {
    profiles.get(publisher_id).is_some_and(|p| p.active)
        || (profiles.get(publisher_id).is_none() && is_starter_system_account(publisher_id))
}

pub fn find_public_visible_resource<'a>(
    ledger: &'a CreatorMarketplaceLedger,
    profiles: &Profiles,
    id: &str,
) -> Option<&'a ResourceReleaseRecord> {
    let rec = effective_resource(ledger, id)?;
    if rec.delisted_at_ms.is_some()
        || !is_package_active(ledger, &rec.publisher_id, &rec.package_id)
        || !is_publisher_active(profiles, &rec.publisher_id)
    {
        return None;
    }
    let head = package_head_for(ledger, &rec.publisher_id, &rec.package_id)?;
    if head.delisted_at_ms.is_some() {
        return None;
    }
    Some(rec)
}

pub fn resolve_public_visible_resource<'a>(
    state: &CoreState,
    ledger: &'a CreatorMarketplaceLedger,
    id: &str,
) -> Result<Option<(&'a ResourceReleaseRecord, Profiles)>, ApiError> {
    let pub_ids: Vec<&str> = effective_resource(ledger, id)
        .map(|r| vec![r.publisher_id.as_str()])
        .unwrap_or_default();
    let profiles = load_marketplace_profiles(state, pub_ids, false)?;
    Ok(find_public_visible_resource(ledger, &profiles, id).map(|rec| (rec, profiles)))
}

struct RankedCandidate<'a> {
    rec: &'a ResourceReleaseRecord,
    relevance: i64,
    sort_value: Option<u64>,
    name_key: String,
    id_lower: String,
}

fn build_review_metrics_map<'a>(
    ledger: &'a CreatorMarketplaceLedger,
    sort: &str,
) -> Option<HashMap<&'a str, (u64, u64)>> {
    if sort != "reviewCount" && sort != "helpfulCount" {
        return None;
    }
    let need_helpful = sort == "helpfulCount";
    let mut metrics: HashMap<&'a str, (u64, u64)> = HashMap::new();
    for review in ledger.reviews.values() {
        if review.hidden {
            continue;
        }
        let entry = metrics.entry(review.thread_id.as_str()).or_insert((0, 0));
        entry.0 += 1;
        if need_helpful {
            entry.1 += ledger
                .review_helpful
                .get(&review.id)
                .map_or(0, |v| v.len() as u64);
        }
    }
    Some(metrics)
}

fn catalog_metric_for_record(
    pricing: &AuthoritativeCatalogPricing,
    review_metrics: Option<&HashMap<&str, (u64, u64)>>,
    rec: &ResourceReleaseRecord,
    sort: &str,
) -> Option<u64> {
    if !is_catalog_sort(sort) {
        return None;
    }
    if is_price_sort(sort) {
        return Some(pricing.price_krw(&rec.publisher_id, &rec.package_id, &rec.id));
    }
    let tid = package_thread_id(&rec.publisher_id, &rec.package_id);
    let (visible_count, helpful_sum) = review_metrics
        .and_then(|m| m.get(tid.as_str()).copied())
        .unwrap_or((0, 0));
    if sort == "reviewCount" {
        Some(visible_count)
    } else {
        Some(helpful_sum)
    }
}

fn is_after_cursor(cand: &RankedCandidate<'_>, cursor: &DecodedListCursor) -> bool {
    let newest_after = |c_ms: u64, c_id: &str| {
        cand.rec.created_at_ms < c_ms
            || (cand.rec.created_at_ms == c_ms && cand.id_lower.as_str() < c_id)
    };
    match cursor {
        DecodedListCursor::Newest { created_at_ms, id } => {
            newest_after(*created_at_ms, &id.to_ascii_lowercase())
        }
        DecodedListCursor::Relevance {
            relevance_score,
            created_at_ms,
            id,
        } => {
            cand.relevance < *relevance_score
                || (cand.relevance == *relevance_score
                    && newest_after(*created_at_ms, &id.to_ascii_lowercase()))
        }
        DecodedListCursor::Name {
            asc,
            name_key,
            created_at_ms,
            id,
        } => {
            let ord = cand.name_key.as_bytes().cmp(name_key.as_bytes());
            if ord != Ordering::Equal {
                if *asc {
                    ord == Ordering::Greater
                } else {
                    ord == Ordering::Less
                }
            } else {
                newest_after(*created_at_ms, &id.to_ascii_lowercase())
            }
        }
        DecodedListCursor::CatalogNumeric {
            sort,
            sort_value,
            created_at_ms,
            id,
        } => {
            let v = cand.sort_value.unwrap_or(0);
            if v != *sort_value {
                if sort == "priceAsc" {
                    v > *sort_value
                } else {
                    v < *sort_value
                }
            } else {
                newest_after(*created_at_ms, &id.to_ascii_lowercase())
            }
        }
    }
}

fn cmp_candidates(a: &RankedCandidate<'_>, b: &RankedCandidate<'_>, sort: &str) -> Ordering {
    if is_catalog_sort(sort) {
        let av = a.sort_value.unwrap_or(0);
        let bv = b.sort_value.unwrap_or(0);
        if av != bv {
            return if sort == "priceAsc" {
                av.cmp(&bv)
            } else {
                bv.cmp(&av)
            };
        }
    }
    if is_name_sort(sort) {
        let ord = a.name_key.as_bytes().cmp(b.name_key.as_bytes());
        if ord != Ordering::Equal {
            return if sort == "nameAsc" { ord } else { ord.reverse() };
        }
    }
    if sort == "relevance" && a.relevance != b.relevance {
        return b.relevance.cmp(&a.relevance);
    }
    b.rec
        .created_at_ms
        .cmp(&a.rec.created_at_ms)
        .then_with(|| b.id_lower.cmp(&a.id_lower))
}

pub fn query_public_records(
    state: &CoreState,
    ledger: &CreatorMarketplaceLedger,
    query: &CatalogListQuery,
    forced_publisher: Option<&str>,
    viewer_id: Option<&str>,
) -> Result<(Vec<ResourceReleaseRecord>, Value), ApiError> {
    let publisher_id = forced_publisher.or(query.publisher.as_deref());
    let sort = query
        .sort
        .as_deref()
        .unwrap_or(if query.search.is_some() {
            "relevance"
        } else {
            "newest"
        });
    if sort == "relevance" && query.search.is_none() {
        return Err(bad_request_code(
            "creator_marketplace_relevance_requires_search",
            "관련도순 정렬에는 검색어가 필요해요.",
        ));
    }
    let pricing = AuthoritativeCatalogPricing::load(state)?;
    let policy_key = is_price_sort(sort).then(|| pricing.policy.policy_key_json());
    let qhash = cursor_query_hash(
        "public-heads",
        sort,
        publisher_id,
        query,
        policy_key.as_deref(),
    );
    let decoded = decode_list_cursor(query.cursor.as_deref(), sort, &qhash)?;

    let heads = absolute_heads_map(ledger);
    let review_metrics = build_review_metrics_map(ledger, sort);
    let pub_ids: Vec<&str> = heads.values().map(|r| r.publisher_id.as_str()).collect();
    let profiles = load_marketplace_profiles(state, pub_ids, false)?;

    let mut ranked = Vec::new();
    for rec in heads.values() {
        if rec.delisted_at_ms.is_some()
            || !is_package_active(ledger, &rec.publisher_id, &rec.package_id)
            || !is_publisher_active(&profiles, &rec.publisher_id)
        {
            continue;
        }
        if publisher_id.is_some_and(|pid| rec.publisher_id != pid) {
            continue;
        }
        let pname = profiles
            .get(&rec.publisher_id)
            .and_then(|p| p.name.as_deref())
            .unwrap_or("창작자");
        if !matches_facets(rec, query, pname) {
            continue;
        }
        let relevance = query
            .search
            .as_deref()
            .filter(|_| sort == "relevance")
            .map(|s| compute_relevance_score(rec, s))
            .unwrap_or(0);
        let sort_value =
            catalog_metric_for_record(&pricing, review_metrics.as_ref(), rec, sort);
        let cand = RankedCandidate {
            rec,
            relevance,
            sort_value,
            name_key: ascii_lower_name_key(&rec.name),
            id_lower: rec.id.to_ascii_lowercase(),
        };
        if decoded.as_ref().is_some_and(|cur| !is_after_cursor(&cand, cur)) {
            continue;
        }
        ranked.push(cand);
    }
    ranked.sort_by(|a, b| cmp_candidates(a, b, sort));
    let has_more = ranked.len() > query.limit;
    let page: Vec<_> = ranked.into_iter().take(query.limit).collect();
    let next_cursor = if has_more {
        page.last().map(|c| {
            encode_list_cursor(
                &c.rec.name,
                c.rec.created_at_ms,
                &c.rec.id,
                c.relevance,
                c.sort_value,
                sort,
                &qhash,
            )
        })
    } else {
        None
    };
    let recs: Vec<ResourceReleaseRecord> = page.iter().map(|c| (*c.rec).clone()).collect();
    let items: Vec<Value> = page
        .iter()
        .map(|c| {
            let paid_price = pricing.is_paid().then(|| {
                pricing.price_krw(&c.rec.publisher_id, &c.rec.package_id, &c.rec.id)
            });
            let summary = catalog_summary_with_paid_price(sort, c.sort_value, paid_price);
            project_resource_record(c.rec, &profiles, viewer_id, summary)
        })
        .collect();
    Ok((
        recs,
        json!({
            "items": items,
            "limit": query.limit,
            "hasMore": has_more,
            "nextCursor": next_cursor,
        }),
    ))
}

pub fn handle_list_public(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let query = parse_list_query(req)?;
    let viewer_id = ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
    let val = run_ledger(state, ledger, true, |d| {
        let (_, page) = query_public_records(state, d, &query, None, viewer_id)?;
        Ok(page)
    })?;
    if ctx.auth_user.is_none()
        && !crate::routes::native_dispatch::has_sensitive_auth_headers(req)
    {
        let mut res = HttpResponse::json(200, &val);
        res.set_header(
            "Cache-Control",
            "public, max-age=30, s-maxage=180, stale-while-revalidate=600, stale-if-error=86400",
        );
        res.set_header("Vary", "Authorization, Cookie, X-User-Id");
        return Ok(res);
    }
    let mut res = private_no_store_json(200, &val);
    res.set_header("Vary", "Authorization, Cookie, X-User-Id");
    Ok(res)
}

pub fn handle_list_mine(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let query = parse_list_query(req)?;
    let val = run_ledger(state, ledger, true, |d| {
        let (_, page) = query_public_records(state, d, &query, Some(&actor.id), Some(&actor.id))?;
        Ok(page)
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_list_owned_heads(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let query = parse_list_query(req)?;
    let sort = query
        .sort
        .as_deref()
        .unwrap_or(if query.search.is_some() {
            "relevance"
        } else {
            "newest"
        });
    let pricing = AuthoritativeCatalogPricing::load(state)?;
    let policy_key = is_price_sort(sort).then(|| pricing.policy.policy_key_json());
    let qhash = cursor_query_hash(
        "owned-heads",
        sort,
        Some(&actor.id),
        &query,
        policy_key.as_deref(),
    );
    let decoded = decode_list_cursor(query.cursor.as_deref(), sort, &qhash)?;

    let val = run_ledger(state, ledger, true, |d| {
        let profiles = state.domain_profiles([actor.id.as_str()], false)?;
        let pname = profiles
            .get(&actor.id)
            .and_then(|p| p.name.as_deref())
            .unwrap_or("창작자");
        let heads = absolute_heads_map(d);
        let review_metrics = build_review_metrics_map(d, sort);
        let mut ranked = Vec::new();
        for rec in heads.values() {
            if rec.publisher_id != actor.id || !matches_facets(rec, &query, pname) {
                continue;
            }
            let relevance = query
                .search
                .as_deref()
                .filter(|_| sort == "relevance")
                .map(|s| compute_relevance_score(rec, s))
                .unwrap_or(0);
            let sort_value =
                catalog_metric_for_record(&pricing, review_metrics.as_ref(), rec, sort);
            let cand = RankedCandidate {
                rec,
                relevance,
                sort_value,
                name_key: ascii_lower_name_key(&rec.name),
                id_lower: rec.id.to_ascii_lowercase(),
            };
            if decoded.as_ref().is_some_and(|cur| !is_after_cursor(&cand, cur)) {
                continue;
            }
            ranked.push(cand);
        }
        ranked.sort_by(|a, b| cmp_candidates(a, b, sort));
        let has_more = ranked.len() > query.limit;
        let page: Vec<_> = ranked.into_iter().take(query.limit).collect();
        let next_cursor = if has_more {
            page.last().map(|c| {
                encode_list_cursor(
                    &c.rec.name,
                    c.rec.created_at_ms,
                    &c.rec.id,
                    c.relevance,
                    c.sort_value,
                    sort,
                    &qhash,
                )
            })
        } else {
            None
        };
        let items: Vec<Value> = page
            .iter()
            .map(|c| {
                let mod_rec = d
                    .package_moderation
                    .get(&package_key(&c.rec.publisher_id, &c.rec.package_id));
                let paid_price = pricing.is_paid().then(|| {
                    pricing.price_krw(&c.rec.publisher_id, &c.rec.package_id, &c.rec.id)
                });
                let summary = catalog_summary_with_paid_price(sort, c.sort_value, paid_price);
                project_owned_release(c.rec, mod_rec, &profiles, summary)
            })
            .collect();
        Ok(json!({
            "items": items,
            "limit": query.limit,
            "hasMore": has_more,
            "nextCursor": next_cursor,
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::HttpMethod;
    use crate::routes::creator_marketplace::tests::{
        anon_ctx, body_json, brush_manifest, header_val, make_req, publish_one, setup_env,
        user_ctx,
    };

    #[test]
    fn l1_public_catalog_list_requires_no_auth_user_and_no_sensitive_headers() {
        let (state, ledger, _rt) = setup_env();
        let req_plain = make_req(HttpMethod::Get, "/api/creator/marketplace/resources", vec![], None);

        let anon_res = handle_list_public(&state, &ledger, &req_plain, &anon_ctx()).unwrap();
        assert!(header_val(&anon_res, "Cache-Control")
            .unwrap_or("")
            .starts_with("public,"));
        assert_eq!(
            header_val(&anon_res, "Vary"),
            Some("Authorization, Cookie, X-User-Id")
        );

        // Authenticated ctx.auth_user with NO auth headers must never be publicly cached.
        let authed_ctx_res = handle_list_public(
            &state,
            &ledger,
            &req_plain,
            &user_ctx("11111111-1111-4111-8111-111111111111"),
        )
        .unwrap();
        assert_eq!(
            header_val(&authed_ctx_res, "Cache-Control"),
            Some("private, no-store, max-age=0")
        );

        // Anonymous ctx with sensitive auth header must never be publicly cached.
        let req_hdr = make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources",
            vec![("Authorization", "Bearer tok")],
            None,
        );
        let hdr_res = handle_list_public(&state, &ledger, &req_hdr, &anon_ctx()).unwrap();
        assert_eq!(
            header_val(&hdr_res, "Cache-Control"),
            Some("private, no-store, max-age=0")
        );
    }

    #[test]
    fn list_public_sets_is_owner_per_viewer() {
        let (state, ledger, rt) = setup_env();
        let owner_id = "11111111-1111-4111-8111-111111111111";
        let other_id = "22222222-2222-4222-8222-222222222222";
        publish_one(
            &state,
            &ledger,
            &rt,
            owner_id,
            brush_manifest("owner-list-pkg", "목록 소유자 브러시", "1.0.0"),
        );

        let req = make_req(HttpMethod::Get, "/api/creator/marketplace/resources", vec![], None);

        let owner_res = handle_list_public(&state, &ledger, &req, &user_ctx(owner_id)).unwrap();
        assert_eq!(body_json(&owner_res)["items"][0]["isOwner"], json!(true));
        assert_eq!(
            header_val(&owner_res, "Cache-Control"),
            Some("private, no-store, max-age=0")
        );

        let other_res = handle_list_public(&state, &ledger, &req, &user_ctx(other_id)).unwrap();
        assert_eq!(body_json(&other_res)["items"][0]["isOwner"], json!(false));

        let guest_res = handle_list_public(&state, &ledger, &req, &anon_ctx()).unwrap();
        assert_eq!(body_json(&guest_res)["items"][0]["isOwner"], json!(false));
        assert!(header_val(&guest_res, "Cache-Control")
            .unwrap_or("")
            .starts_with("public,"));
    }
}
