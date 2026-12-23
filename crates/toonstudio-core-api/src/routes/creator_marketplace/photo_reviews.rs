#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 포토 후기 목록(`GET /resources/:id/photo-reviews`) 및 커서(버전 1/2) 핸들러.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use super::commerce_and_projection::load_verified_purchasers;
use super::resources_catalog::find_public_visible_resource;
use super::review_attachments::{public_attachment_dto, require_photos_enabled};
use super::social_projection::{
    collect_membership_evidence, negotiate_representation, project_review_json, set_vary_accept,
};
use super::types::{
    bad_request_code, package_thread_id, placement_priority, MarketReviewRecord,
    ReviewAttachmentMetaRecord, MAX_CURSOR_CHARS,
};
use super::{private_no_store_json, CreatorMarketplaceAttachmentRuntime, CreatorMarketplaceLedger};
use crate::crypto::{
    base64url_decode, base64url_encode, format_iso8601_utc, parse_iso8601_ms, sha256_hex,
    unix_timestamp_ms,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

fn photo_cursor_scope(thread_id: &str) -> String {
    sha256_hex(thread_id.as_bytes())[..16].to_string()
}

struct DecodedPhotoCursor {
    anchor_att_id: String,
    created_at_ms: u64,
    priority: Option<u8>,
}

fn invalid_photo_cursor() -> ApiError {
    bad_request_code(
        "review_photo_cursor_invalid",
        "포토 후기 커서가 올바르지 않아요.",
    )
}

fn parse_photo_cursor(
    raw: Option<&str>,
    thread_id: &str,
    curated: bool,
) -> Result<Option<DecodedPhotoCursor>, ApiError> {
    let Some(token) = raw else {
        return Ok(None);
    };
    if token.len() > MAX_CURSOR_CHARS
        || !token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
    {
        return Err(invalid_photo_cursor());
    }
    let bytes = base64url_decode(token).ok_or_else(invalid_photo_cursor)?;
    let val: Value = serde_json::from_slice(&bytes).map_err(|_| invalid_photo_cursor())?;
    let obj = val.as_object().ok_or_else(invalid_photo_cursor)?;
    let expected_ver = if curated { 2u64 } else { 1u64 };
    let expected_len = if curated { 5 } else { 4 };
    if obj.len() != expected_len
        || obj.get("v").and_then(Value::as_u64) != Some(expected_ver)
        || obj.get("scope").and_then(Value::as_str) != Some(photo_cursor_scope(thread_id).as_str())
    {
        return Err(invalid_photo_cursor());
    }
    let anchor = obj
        .get("anchor")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(invalid_photo_cursor)?
        .to_string();
    let created_str = obj
        .get("createdAt")
        .and_then(Value::as_str)
        .ok_or_else(invalid_photo_cursor)?;
    let created_ms = parse_iso8601_ms(created_str)
        .and_then(|v| u64::try_from(v).ok())
        .ok_or_else(invalid_photo_cursor)?;
    if format_iso8601_utc(created_ms) != created_str {
        return Err(invalid_photo_cursor());
    }
    let priority = if curated {
        let p = obj
            .get("priority")
            .and_then(Value::as_u64)
            .filter(|&v| v <= 2)
            .map(|v| v as u8)
            .ok_or_else(invalid_photo_cursor)?;
        Some(p)
    } else {
        None
    };
    Ok(Some(DecodedPhotoCursor {
        anchor_att_id: anchor,
        created_at_ms: created_ms,
        priority,
    }))
}

fn encode_photo_cursor(
    thread_id: &str,
    anchor_att_id: &str,
    created_at_ms: u64,
    priority: Option<u8>,
) -> String {
    let scope = photo_cursor_scope(thread_id);
    let created_iso = format_iso8601_utc(created_at_ms);
    let val = match priority {
        Some(p) => json!({
            "v": 2,
            "scope": scope,
            "anchor": anchor_att_id,
            "createdAt": created_iso,
            "priority": p,
        }),
        None => json!({
            "v": 1,
            "scope": scope,
            "anchor": anchor_att_id,
            "createdAt": created_iso,
        }),
    };
    base64url_encode(val.to_string().as_bytes())
}

pub fn handle_list_photo_reviews(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    resource_id: &str,
) -> Result<HttpResponse, ApiError> {
    let rep = negotiate_representation(req);
    require_photos_enabled(runtime)?;
    for key in req.query.keys() {
        if !matches!(key.as_str(), "limit" | "cursor") {
            return Err(ApiError::bad_request("허용되지 않은 포토 후기 파라미터예요."));
        }
    }
    let limit = match req.query_first("limit") {
        None => 12usize,
        Some(raw) => {
            let n: usize = raw
                .trim()
                .parse()
                .map_err(|_| ApiError::bad_request("limit은 1~20 정수여야 해요."))?;
            if !(1..=20).contains(&n) {
                return Err(ApiError::bad_request("limit은 1~20 정수여야 해요."));
            }
            n
        }
    };
    let cursor_raw = req
        .query_first("cursor")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let viewer = state.domain_actor(ctx).ok().flatten();
    let viewer_id = viewer.as_ref().map(|a| a.id.as_str());

    let val = run_ledger(state, ledger, true, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let pub_profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &pub_profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
        let tid = package_thread_id(&res.publisher_id, &res.package_id);
        let curated = rep.include_review_curation;
        let decoded = parse_photo_cursor(cursor_raw, &tid, curated)?;

        let anchor_review_id = match decoded {
            Some(ref cur) => {
                let rk = d
                    .review_attachments
                    .get(&cur.anchor_att_id)
                    .filter(|a| a.thread_id == tid)
                    .and_then(|a| a.review_key.clone())
                    .ok_or_else(invalid_photo_cursor)?;
                Some(rk)
            }
            None => None,
        };

        let all_photo_reviews: Vec<(&MarketReviewRecord, Vec<&ReviewAttachmentMetaRecord>, u8)> = d
            .reviews
            .values()
            .filter(|r| r.thread_id == tid && !r.hidden)
            .filter_map(|r| {
                let mut atts: Vec<&ReviewAttachmentMetaRecord> = d
                    .review_attachments
                    .values()
                    .filter(|a| {
                        a.review_id.as_deref() == Some(r.id.as_str())
                            && a.owner_id == r.user_id
                            && a.thread_id == tid
                            && a.state == "ready"
                    })
                    .collect();
                if atts.is_empty() {
                    return None;
                }
                atts.sort_by(|a, b| {
                    a.position
                        .unwrap_or(usize::MAX)
                        .cmp(&b.position.unwrap_or(usize::MAX))
                        .then_with(|| a.id.cmp(&b.id))
                });
                let prio = if curated {
                    d.review_curations
                        .get(&r.id)
                        .map_or(1, |c| placement_priority(&c.placement))
                } else {
                    1
                };
                Some((r, atts, prio))
            })
            .collect();
        let total_count = all_photo_reviews.len();

        let mut filtered: Vec<(&MarketReviewRecord, Vec<&ReviewAttachmentMetaRecord>, u8)> =
            all_photo_reviews
                .into_iter()
                .filter(|(r, _, prio)| match (&decoded, &anchor_review_id) {
                    (Some(cur), Some(arid)) => {
                        let chrono_after = r.created_at_ms < cur.created_at_ms
                            || (r.created_at_ms == cur.created_at_ms
                                && r.id.as_str() < arid.as_str());
                        if let Some(cp) = cur.priority {
                            *prio > cp || (*prio == cp && chrono_after)
                        } else {
                            chrono_after
                        }
                    }
                    _ => true,
                })
                .collect();

        filtered.sort_by(|(a, _, pa), (b, _, pb)| {
            let prio_ord = if curated {
                pa.cmp(pb)
            } else {
                std::cmp::Ordering::Equal
            };
            prio_ord
                .then_with(|| b.created_at_ms.cmp(&a.created_at_ms))
                .then_with(|| b.id.cmp(&a.id))
        });

        let has_more = filtered.len() > limit;
        let page: Vec<_> = filtered.into_iter().take(limit).collect();
        let next_cursor = if has_more {
            page.last().map(|(r, atts, prio)| {
                encode_photo_cursor(
                    &tid,
                    atts[0].id.as_str(),
                    r.created_at_ms,
                    curated.then_some(*prio),
                )
            })
        } else {
            None
        };

        let author_ids: HashSet<String> = page.iter().map(|(r, _, _)| r.user_id.clone()).collect();
        let profiles = state.domain_profiles(author_ids.iter().map(String::as_str), false)?;
        let evidence = collect_membership_evidence(d, res, &author_ids);
        let reviewer_ids: Vec<String> = page.iter().map(|(r, _, _)| r.user_id.clone()).collect();
        let verified_purchasers = if rep.include_purchase_verification {
            load_verified_purchasers(
                state,
                &res.publisher_id,
                &res.package_id,
                resource_id,
                &reviewer_ids,
            )
        } else {
            HashSet::new()
        };

        let items: Vec<Value> = page
            .into_iter()
            .map(|(r, atts, _)| {
                let att_dtos: Vec<Value> = atts
                    .into_iter()
                    .map(|a| public_attachment_dto(a, resource_id))
                    .collect();
                let review_json = project_review_json(
                    r,
                    resource_id,
                    res,
                    &profiles,
                    &evidence,
                    d,
                    viewer_id,
                    rep,
                    &verified_purchasers,
                    None,
                );
                json!({ "review": review_json, "attachments": att_dtos })
            })
            .collect();

        Ok(json!({
            "resourceId": resource_id,
            "items": items,
            "nextCursor": next_cursor,
            "totalCount": total_count,
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        }))
    })?;
    let mut res = private_no_store_json(200, &val);
    set_vary_accept(&mut res);
    Ok(res)
}
