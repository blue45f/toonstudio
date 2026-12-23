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
    catalog_summary_json, project_owned_release, project_resource_record,
    resolve_catalog_price_policy, resolve_resource_price_krw, CatalogPricePolicy,
};
pub use super::resource_history::{
    handle_get_by_id, handle_get_identity, handle_list_owned_history, handle_public_history,
};
use super::starter_catalog::{
    all_starters, find_starter_by_id, starter_publisher_ids, starter_publisher_profile,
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

const PUBLIC_CATALOG_CACHE_CONTROL: &str =
    "public, max-age=30, s-maxage=180, stale-while-revalidate=600, stale-if-error=86400";
const PUBLIC_CATALOG_VARY: &str = "Authorization, Cookie, X-User-Id";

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
    heads
}

pub fn is_package_active(ledger: &CreatorMarketplaceLedger, publisher_id: &str, package_id: &str) -> bool {
    ledger
        .package_moderation
        .get(&package_key(publisher_id, package_id))
        .is_none_or(|m| m.state == "active")
}

pub fn is_publisher_active(profiles: &Profiles, publisher_id: &str) -> bool {
    match profiles.get(publisher_id) {
        Some(p) => p.active,
        None => starter_publisher_profile(publisher_id).is_some(),
    }
}

pub fn publisher_ids_for_resource<'a>(
    ledger: &'a CreatorMarketplaceLedger,
    id: &str,
) -> Vec<&'a str> {
    ledger
        .resources
        .get(id)
        .or_else(|| find_starter_by_id(id))
        .map(|r| vec![r.publisher_id.as_str()])
        .unwrap_or_default()
}

pub fn find_public_visible_resource<'a>(
    ledger: &'a CreatorMarketplaceLedger,
    profiles: &Profiles,
    id: &str,
) -> Option<&'a ResourceReleaseRecord> {
    if let Some(rec) = ledger.resources.get(id) {
        if rec.delisted_at_ms.is_some()
            || !is_package_active(ledger, &rec.publisher_id, &rec.package_id)
            || !is_publisher_active(profiles, &rec.publisher_id)
        {
            return None;
        }
        let heads = absolute_heads_map(ledger);
        let head = heads.get(&package_key(&rec.publisher_id, &rec.package_id))?;
        if head.delisted_at_ms.is_some() {
            return None;
        }
        return Some(rec);
    }
    let starter = find_starter_by_id(id)?;
    if !is_package_active(ledger, &starter.publisher_id, &starter.package_id)
        || !is_publisher_active(profiles, &starter.publisher_id)
    {
        return None;
    }
    let heads = absolute_heads_map(ledger);
    if heads
        .get(&package_key(&starter.publisher_id, &starter.package_id))
        .is_some_and(|head| head.delisted_at_ms.is_some())
    {
        return None;
    }
    Some(starter)
}

struct RankedCandidate<'a> {
    rec: &'a ResourceReleaseRecord,
    relevance: i64,
    sort_value: Option<u64>,
    name_key: String,
    id_lower: String,
}

fn catalog_metric_for_record(
    state: &CoreState,
    ledger: &CreatorMarketplaceLedger,
    policy: &CatalogPricePolicy,
    rec: &ResourceReleaseRecord,
    sort: &str,
) -> Option<u64> {
    if !is_catalog_sort(sort) {
        return None;
    }
    if is_price_sort(sort) {
        return Some(resolve_resource_price_krw(
            state,
            policy,
            &rec.publisher_id,
            &rec.package_id,
            &rec.id,
        ));
    }
    let tid = package_thread_id(&rec.publisher_id, &rec.package_id);
    if sort == "reviewCount" {
        return Some(
            ledger
                .reviews
                .values()
                .filter(|r| r.thread_id == tid && !r.hidden)
                .count() as u64,
        );
    }
    let helpful: u64 = ledger
        .reviews
        .values()
        .filter(|r| r.thread_id == tid && !r.hidden)
        .map(|r| ledger.review_helpful.get(&r.id).map_or(0, |v| v.len() as u64))
        .sum();
    Some(helpful)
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
    let policy = resolve_catalog_price_policy(state);
    let policy_key = is_price_sort(sort).then(|| policy.policy_key_json());
    let qhash = cursor_query_hash(
        "public-heads",
        sort,
        publisher_id,
        query,
        policy_key.as_deref(),
    );
    let decoded = decode_list_cursor(query.cursor.as_deref(), sort, &qhash)?;

    let mut pub_ids: Vec<&str> = ledger
        .resources
        .values()
        .map(|r| r.publisher_id.as_str())
        .collect();
    for pid in starter_publisher_ids() {
        pub_ids.push(pid);
    }
    let profiles = state.domain_profiles(pub_ids, false)?;
    let heads = absolute_heads_map(ledger);

    let mut ranked = Vec::new();
    let combined = heads.values().copied().chain(all_starters().iter().filter(|s| {
        !ledger.resources.contains_key(&s.id)
            && !heads.contains_key(&package_key(&s.publisher_id, &s.package_id))
    }));
    for rec in combined {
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
            .or_else(|| starter_publisher_profile(&rec.publisher_id).map(|p| p.name.as_str()))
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
        let sort_value = catalog_metric_for_record(state, ledger, &policy, rec, sort);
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
            let summary = c.sort_value.map(|v| catalog_summary_json(sort, v));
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
) -> Result<HttpResponse, ApiError> {
    let query = parse_list_query(req)?;
    let val = run_ledger(state, ledger, true, |d| {
        let (_, page) = query_public_records(state, d, &query, None, None)?;
        Ok(page)
    })?;
    if !crate::routes::native_dispatch::has_sensitive_auth_headers(req) {
        let mut res = HttpResponse::json(200, &val);
        res.set_header("Cache-Control", PUBLIC_CATALOG_CACHE_CONTROL);
        res.set_header("Vary", PUBLIC_CATALOG_VARY);
        return Ok(res);
    }
    let mut res = private_no_store_json(200, &val);
    res.set_header("Vary", PUBLIC_CATALOG_VARY);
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
    let policy = resolve_catalog_price_policy(state);
    let policy_key = is_price_sort(sort).then(|| policy.policy_key_json());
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
            let sort_value = catalog_metric_for_record(state, d, &policy, rec, sort);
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
                let summary = c.sort_value.map(|v| catalog_summary_json(sort, v));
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
