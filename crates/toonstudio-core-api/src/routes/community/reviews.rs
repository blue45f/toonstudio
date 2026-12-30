#![forbid(unsafe_code)]
//! 공개 리뷰 피드 및 리뷰 답글 핸들러(`/api/reviews`, `/api/reviews/:id/replies(/:replyId)` — 4개 라우트).

use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::post_validation::{
    author_json, build_reply_tree_values, check_reply_depth, validate_reply_payload, FlatReplyRow,
};
use super::types::{
    CommunityAttachmentRuntime, CommunityLedger, CommunityReviewRecord, CommunityReviewReplyRecord,
};
use super::{
    enforce_community_rate_limit, parse_body_object_lenient, private_vary_json,
    record_reward_event, require_user_401, snapshot_blocked_users, viewer_id_from_ctx,
    RateLimitRule, RewardEventInput,
};
use crate::catalog_store::CatalogTitle;
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const REVIEWS_DEFAULT_LIMIT: usize = 30;
const REVIEWS_MAX_LIMIT: usize = 100;
const REVIEW_REPLY_LIMIT: usize = 20;
const REVIEW_REPLY_WINDOW_MS: u64 = 10 * 60_000;

pub(super) fn parse_reviews_limit(raw: Option<&str>) -> usize {
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return REVIEWS_DEFAULT_LIMIT;
    };
    let Ok(parsed) = s.parse::<f64>() else {
        return REVIEWS_DEFAULT_LIMIT;
    };
    if !parsed.is_finite() || parsed < 1.0 {
        return REVIEWS_DEFAULT_LIMIT;
    }
    (parsed.floor() as usize).min(REVIEWS_MAX_LIMIT)
}

pub(super) fn parse_reviews_offset(raw: Option<&str>) -> usize {
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return 0;
    };
    let Ok(parsed) = s.parse::<f64>() else {
        return 0;
    };
    if !parsed.is_finite() || parsed < 0.0 {
        return 0;
    }
    parsed.floor() as usize
}

fn normalize_review_sort(raw: Option<&str>) -> &'static str {
    match raw {
        Some("likes") => "likes",
        Some("high") => "high",
        Some("low") => "low",
        _ => "recent",
    }
}

struct JoinedReview {
    id: String,
    title_id: String,
    user_id: String,
    author: String,
    avatar: String,
    rating_x10: i32,
    text: String,
    tags: Vec<String>,
    spoiler: bool,
    likes: usize,
    created_at_ms: u64,
    title: CatalogTitle,
}

impl JoinedReview {
    fn rating_f64(&self) -> f64 {
        f64::from(self.rating_x10) / 10.0
    }

    fn to_json(&self) -> Value {
        let rating_val = if self.rating_x10 % 10 == 0 {
            json!(self.rating_x10 / 10)
        } else {
            json!(self.rating_f64())
        };
        json!({
            "id": self.id,
            "titleId": self.title_id,
            "userId": self.user_id,
            "author": self.author,
            "avatar": self.avatar,
            "rating": rating_val,
            "text": self.text,
            "tags": self.tags,
            "spoiler": self.spoiler,
            "likes": self.likes,
            "createdAt": format_iso8601_utc(self.created_at_ms),
            "progress": "정주행중",
            "title": self.title,
        })
    }
}

fn require_visible_review<'a>(
    data: &'a CommunityLedger,
    review_id: &str,
    blocked: &HashSet<String>,
) -> Result<&'a CommunityReviewRecord, ApiError> {
    data.reviews
        .iter()
        .find(|r| {
            r.id == review_id
                && !r.hidden
                && !blocked.contains(&r.user_id)
                && !crate::routes::creator_marketplace::is_market_social_reserved_id(&r.title_id)
        })
        .ok_or_else(|| ApiError::not_found("리뷰를 찾을 수 없어요."))
}

pub(super) fn handle_get_reviews(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let viewer_id = viewer_id_from_ctx(ctx);
    let sort = normalize_review_sort(req.query_first("sort"));
    let spoiler_filter = req.query_first("spoiler");
    let rating_filter = req.query_first("rating");
    let user_filter = req
        .query_first("userId")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let limit = parse_reviews_limit(req.query_first("limit"));
    let offset = parse_reviews_offset(req.query_first("offset"));
    let now_ms = unix_timestamp_ms();
    let blocked = snapshot_blocked_users(state, viewer_id)?;

    let body = run_ledger(state, ledger, true, |data| {
        let filtered_rows: Vec<&CommunityReviewRecord> = data
            .reviews
            .iter()
            .filter(|r| {
                !r.hidden
                    && !crate::routes::creator_marketplace::is_market_social_reserved_id(&r.title_id)
            })
            .filter(|r| !blocked.contains(&r.user_id))
            .filter(|r| user_filter.is_none_or(|uid| r.user_id == uid))
            .filter(|r| spoiler_filter != Some("hide") || !r.spoiler)
            .filter(|r| match rating_filter {
                Some("high") => r.rating_x10 >= 40,
                Some("low") => r.rating_x10 <= 30,
                _ => true,
            })
            .collect();

        let catalog_file = state.config.catalog_file.as_deref();

        let mut like_counts: HashMap<&str, usize> = HashMap::new();
        for lk in &data.review_likes {
            if !blocked.contains(&lk.user_id) {
                *like_counts.entry(lk.review_id.as_str()).or_insert(0) += 1;
            }
        }

        let (total, avg, spoiler_pct, distinct_titles_count, top_reviewed, page_rows) =
            state.catalog.snapshot_read(catalog_file, |snap| {
                let mut matched: Vec<(&CommunityReviewRecord, usize, usize)> =
                    Vec::with_capacity(filtered_rows.len());
                let mut rating_sum = 0.0_f64;
                let mut spoiler_count = 0_usize;
                let mut by_title: HashMap<usize, usize> = HashMap::new();

                for row in filtered_rows {
                    let Some(&title_idx) = snap.by_id.get(row.title_id.as_str()) else {
                        continue;
                    };
                    if snap.titles.get(title_idx).is_none() {
                        continue;
                    }
                    let likes = like_counts.get(row.id.as_str()).copied().unwrap_or(0);
                    rating_sum += f64::from(row.rating_x10) / 10.0;
                    if row.spoiler {
                        spoiler_count += 1;
                    }
                    *by_title.entry(title_idx).or_insert(0) += 1;
                    matched.push((row, title_idx, likes));
                }

                // 통계는 전체 필터링 집합 기준으로 계산한다.
                let total = matched.len();
                let avg = if total > 0 {
                    rating_sum / (total as f64)
                } else {
                    0.0
                };
                let spoiler_pct = if total > 0 {
                    (((spoiler_count as f64) / (total as f64)) * 100.0).round() as u64
                } else {
                    0
                };
                let distinct_titles_count = by_title.len();
                let mut top_entries: Vec<(&CatalogTitle, usize)> = by_title
                    .into_iter()
                    .filter_map(|(idx, c)| snap.titles.get(idx).map(|t| (t, c)))
                    .collect();
                top_entries.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.id.cmp(&b.0.id)));
                top_entries.truncate(5);
                let top_reviewed: Vec<Value> = top_entries
                    .into_iter()
                    .map(|(title, count)| json!({ "title": title, "count": count }))
                    .collect();

                // 동률은 created_at_ms DESC, id DESC로 결정적으로 고정한다.
                matched.sort_by(|a, b| {
                    let by_recent = || {
                        b.0.created_at_ms
                            .cmp(&a.0.created_at_ms)
                            .then_with(|| b.0.id.cmp(&a.0.id))
                    };
                    match sort {
                        "likes" => b.2.cmp(&a.2).then_with(by_recent),
                        "high" => b.0.rating_x10.cmp(&a.0.rating_x10).then_with(by_recent),
                        "low" => a.0.rating_x10.cmp(&b.0.rating_x10).then_with(by_recent),
                        _ => by_recent(),
                    }
                });

                let start = offset.min(matched.len());
                let end = start.saturating_add(limit).min(matched.len());
                let page_rows: Vec<(&CommunityReviewRecord, CatalogTitle, usize)> = matched
                    [start..end]
                    .iter()
                    .filter_map(|&(row, title_idx, likes)| {
                        snap.titles
                            .get(title_idx)
                            .cloned()
                            .map(|title| (row, title, likes))
                    })
                    .collect();
                (
                    total,
                    avg,
                    spoiler_pct,
                    distinct_titles_count,
                    top_reviewed,
                    page_rows,
                )
            });

        let ids: Vec<&str> = page_rows.iter().map(|(r, _, _)| r.user_id.as_str()).collect();
        let profiles = state.domain_profiles(ids, false)?;
        let start = offset.min(total);
        let page: Vec<Value> = page_rows
            .into_iter()
            .map(|(row, title, likes)| {
                let prof = profiles.get(&row.user_id);
                JoinedReview {
                    id: row.id.clone(),
                    title_id: row.title_id.clone(),
                    user_id: row.user_id.clone(),
                    author: prof
                        .and_then(|p| p.name.as_deref())
                        .unwrap_or("익명")
                        .to_string(),
                    avatar: prof
                        .and_then(|p| p.avatar.as_deref())
                        .unwrap_or("#7c5cfc")
                        .to_string(),
                    rating_x10: row.rating_x10,
                    text: row.text.clone(),
                    tags: row.tags.clone(),
                    spoiler: row.spoiler,
                    likes,
                    created_at_ms: row.created_at_ms,
                    title,
                }
                .to_json()
            })
            .collect();
        let has_more = start + page.len() < total;
        let next_offset = has_more.then_some(start + page.len());

        Ok(json!({
            "sort": sort,
            "feed": page,
            "nextOffset": next_offset,
            "hasMore": has_more,
            "topReviewed": top_reviewed,
            "stats": {
                "total": total,
                "avg": avg,
                "spoilerPct": spoiler_pct,
                "distinctTitles": distinct_titles_count,
            },
            "generatedAt": format_iso8601_utc(now_ms),
            "source": "database",
        }))
    })?;
    Ok(private_vary_json(200, &body))
}

fn reject_reserved_market_review_id(id: &str) -> Result<(), ApiError> {
    if crate::routes::creator_marketplace::is_market_social_reserved_id(id) {
        return Err(ApiError::bad_request(
            crate::routes::creator_marketplace::MARKET_SOCIAL_BOUNDARY_MESSAGE,
        ));
    }
    Ok(())
}

pub(super) fn handle_list_review_replies(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    review_id: &str,
) -> Result<HttpResponse, ApiError> {
    if review_id.trim().is_empty() {
        return Err(ApiError::bad_request("reviewId 필요"));
    }
    reject_reserved_market_review_id(review_id)?;
    let viewer_id = viewer_id_from_ctx(ctx);
    let blocked = snapshot_blocked_users(state, viewer_id)?;

    let out = run_ledger(state, ledger, true, |data| {
        require_visible_review(data, review_id, &blocked)?;
        let mut rows: Vec<&CommunityReviewReplyRecord> = data
            .review_replies
            .iter()
            .filter(|r| r.review_id == review_id && !blocked.contains(&r.user_id))
            .collect();
        rows.sort_by_key(|r| r.created_at_ms);
        let ids: Vec<&str> = rows.iter().map(|r| r.user_id.as_str()).collect();
        let profiles = state.domain_profiles(ids, false)?;
        let flat: Vec<FlatReplyRow> = rows
            .into_iter()
            .map(|r| {
                let mut m = Map::new();
                m.insert("id".into(), json!(r.id));
                m.insert("reviewId".into(), json!(r.review_id));
                m.insert("parentId".into(), json!(r.parent_id));
                m.insert("author".into(), author_json(&r.user_id, &profiles));
                m.insert("text".into(), json!(r.text));
                m.insert("spoiler".into(), json!(r.spoiler));
                m.insert("createdAt".into(), json!(format_iso8601_utc(r.created_at_ms)));
                FlatReplyRow {
                    id: r.id.clone(),
                    parent_id: r.parent_id.clone(),
                    base_json: m,
                    deleted: r.deleted_at_ms.is_some(),
                }
            })
            .collect();
        Ok(Value::Array(build_reply_tree_values(flat)))
    })?;
    Ok(private_vary_json(200, &out))
}

pub(super) fn handle_create_review_reply(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
    review_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_401(ctx)?;
    enforce_community_rate_limit(
        runtime,
        state,
        req,
        peer,
        &user_id,
        RateLimitRule {
            bucket: "review-reply",
            limit: REVIEW_REPLY_LIMIT,
            window_ms: REVIEW_REPLY_WINDOW_MS,
        },
    )?;
    if review_id.trim().is_empty() {
        return Err(ApiError::bad_request("reviewId 필요"));
    }
    reject_reserved_market_review_id(review_id)?;
    let body_map = parse_body_object_lenient(req);
    let parsed = validate_reply_payload(&body_map)?;
    let now_ms = unix_timestamp_ms();
    let blocked = snapshot_blocked_users(state, Some(&user_id))?;

    let out = run_ledger(state, ledger, false, |data| {
        require_visible_review(data, review_id, &blocked)?;
        check_reply_depth(parsed.parent_id.as_deref(), &blocked, |rid| {
            data.review_replies
                .iter()
                .find(|r| r.id == rid && r.review_id == review_id)
                .map(|r| (r.user_id.as_str(), r.parent_id.as_deref()))
        })?;
        let id = random_uuid_v4();
        data.review_replies.push(CommunityReviewReplyRecord {
            id: id.clone(),
            review_id: review_id.to_string(),
            parent_id: parsed.parent_id.clone(),
            user_id: user_id.clone(),
            text: parsed.text.clone(),
            spoiler: parsed.spoiler,
            deleted_at_ms: None,
            created_at_ms: now_ms,
        });
        record_reward_event(
            data,
            RewardEventInput {
                direction: "award",
                activity: "community.comment.created",
                user_id: &user_id,
                source_ref: &id,
                reason: "리뷰 답글 작성 활동 포인트 적립",
                metadata: json!({ "reviewId": review_id }),
            },
            now_ms,
        );
        let profiles = state.domain_profiles([user_id.as_str()], false)?;
        Ok(json!({
            "id": id,
            "reviewId": review_id,
            "parentId": parsed.parent_id,
            "author": author_json(&user_id, &profiles),
            "text": parsed.text,
            "spoiler": parsed.spoiler,
            "createdAt": format_iso8601_utc(now_ms),
        }))
    })?;
    Ok(private_vary_json(201, &out))
}

pub(super) fn handle_delete_review_reply(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    review_id: &str,
    reply_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_401(ctx)?;
    if review_id.trim().is_empty() || reply_id.trim().is_empty() {
        return Err(ApiError::bad_request("reviewId/replyId 필요"));
    }
    reject_reserved_market_review_id(review_id)?;
    reject_reserved_market_review_id(reply_id)?;
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |data| {
        if data.reviews.iter().any(|r| {
            r.id == review_id
                && crate::routes::creator_marketplace::is_market_social_reserved_id(&r.title_id)
        }) {
            return Err(ApiError::not_found("리뷰를 찾을 수 없어요."));
        }
        let Some(idx) = data
            .review_replies
            .iter()
            .position(|r| r.id == reply_id && r.review_id == review_id)
        else {
            return Ok(crate::http_types::json_deleted_soft_false());
        };
        if data.review_replies[idx].user_id != user_id {
            return Err(ApiError::forbidden("작성자만 삭제할 수 있어요."));
        }
        let has_child = data
            .review_replies
            .iter()
            .any(|r| r.parent_id.as_deref() == Some(reply_id));
        if has_child {
            let reply = &mut data.review_replies[idx];
            reply.deleted_at_ms = Some(now_ms);
            reply.text.clear();
        } else {
            data.review_replies.remove(idx);
        }
        record_reward_event(
            data,
            RewardEventInput {
                direction: "reverse",
                activity: "community.comment.created",
                user_id: &user_id,
                source_ref: reply_id,
                reason: "리뷰 답글 삭제에 따른 활동 포인트 회수",
                metadata: crate::http_types::json_empty_object(),
            },
            now_ms,
        );
        Ok(json!({ "deleted": true, "soft": has_child }))
    })?;
    Ok(private_vary_json(200, &out))
}
