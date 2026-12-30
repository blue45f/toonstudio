#![forbid(unsafe_code)]
//! 게시글·좋아요·신고·댓글 트리 핸들러(`/api/community/posts*` 9개 라우트).

use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::attachment_policy::{
    detach_post_attachments_on_delete, project_post_attachments,
    validate_and_bind_attachments_in_ledger,
};
use super::cafe_access::{
    accessible_cafe_slugs, assert_cafe_content_access, assert_cafe_post_access,
    assert_cafe_posting_access, effective_viewer_role, find_visible_cafe_by_slug,
    push_moderation_log, ModLogInput,
};
use super::post_replies::build_post_replies_tree;
use super::post_validation::{
    author_json, count_reply_tree, encode_post_cursor, normalize_tag_filter, parse_post_cursor,
    validate_fan_post_report, validate_post_input,
};
use super::types::{
    can_moderate_cafe, CommunityAttachmentRuntime, CommunityLedger, CommunityPostLikeRecord,
    CommunityPostRecord, CommunityPostReportRecord, POST_KINDS,
};
use super::{
    enforce_community_rate_limit, has_auth_headers, parse_body_object_lenient, parse_body_value,
    parse_bool_query, parse_limit_default, private_vary_json, record_reward_event,
    require_user_401, snapshot_blocked_users, viewer_id_from_ctx, RateLimitRule, RewardEventInput,
    PRIVATE_NO_STORE_CACHE_CONTROL, PUBLIC_BOARDS_VARY,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::domain_users::Profiles;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const POST_CREATE_LIMIT: usize = 12;
const POST_LIKE_LIMIT: usize = 120;
const POST_REPORT_LIMIT: usize = 10;
const TEN_MIN_MS: u64 = 10 * 60_000;

fn project_post_summary(
    ledger: &CommunityLedger,
    post: &CommunityPostRecord,
    reply_count: usize,
    profiles: &Profiles,
) -> Value {
    let mut obj = Map::new();
    obj.insert("id".into(), json!(post.id));
    obj.insert("scope".into(), json!(post.scope));
    obj.insert("targetId".into(), json!(post.target_id));
    obj.insert("targetLabel".into(), json!(post.target_label));
    obj.insert("kind".into(), json!(post.kind));
    obj.insert("title".into(), json!(post.title));
    obj.insert("text".into(), json!(post.text));
    obj.insert("tags".into(), json!(post.tags));
    obj.insert("images".into(), json!(post.images));
    obj.insert("author".into(), author_json(&post.user_id, profiles));
    obj.insert("createdAt".into(), json!(format_iso8601_utc(post.created_at_ms)));
    obj.insert("replyCount".into(), json!(reply_count));
    if post.scope == "cafe" {
        obj.insert(
            "attachments".into(),
            Value::Array(project_post_attachments(ledger, post)),
        );
        obj.insert("attachmentsAvailable".into(), json!(true));
    }
    Value::Object(obj)
}

pub(super) fn handle_list_posts(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let viewer_id = viewer_id_from_ctx(ctx);
    let mine_only = parse_bool_query(req.query_first("mine"));
    if mine_only && viewer_id.is_none() {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    let scope = req
        .query_first("scope")
        .filter(|s| matches!(*s, "title" | "author" | "pencafe" | "cafe" | "all"))
        .unwrap_or("all");
    let target_id = req
        .query_first("targetId")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if scope != "all" && target_id.is_none() {
        return Err(ApiError::bad_request(
            "scope가 all이 아니면 targetId가 필요해요.",
        ));
    }
    let kind = req.query_first("kind").filter(|k| POST_KINDS.contains(k));
    let sort = match req.query_first("sort") {
        Some("popular") => "popular",
        _ => "recent",
    };
    let search = req
        .query_first("q")
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_default();
    let tag_filter = normalize_tag_filter(req.query_first("tag").unwrap_or(""));
    let cursor = parse_post_cursor(req.query_first("cursor"));
    let limit = parse_limit_default(req.query_first("limit"), 20);
    let now_ms = unix_timestamp_ms();
    let blocked = snapshot_blocked_users(state, viewer_id)?;

    let body = run_ledger(state, ledger, true, |data| {
        if scope == "cafe" {
            if let Some(slug) = target_id {
                assert_cafe_content_access(data, slug, viewer_id, now_ms)?;
            }
        }
        let accessible_cafes = matches!(scope, "all" | "cafe")
            .then(|| accessible_cafe_slugs(data, viewer_id, now_ms));
        let mut reply_counts: HashMap<&str, usize> = HashMap::new();
        for r in &data.post_replies {
            if !blocked.contains(&r.user_id) {
                *reply_counts.entry(r.post_id.as_str()).or_insert(0) += 1;
            }
        }
        let mut matched: Vec<(&CommunityPostRecord, usize)> = data
            .posts
            .iter()
            .filter(|p| !p.hidden && !blocked.contains(&p.user_id))
            .filter(|p| {
                scope == "all" || (p.scope == scope && target_id == Some(p.target_id.as_str()))
            })
            .filter(|p| !mine_only || viewer_id == Some(p.user_id.as_str()))
            .filter(|p| kind.is_none_or(|k| p.kind == k))
            .filter(|p| {
                p.scope != "cafe"
                    || accessible_cafes
                        .as_ref()
                        .is_some_and(|set| set.contains(&p.target_id))
            })
            .filter(|p| {
                tag_filter.is_empty()
                    || p.tags.iter().any(|t| {
                        let tl = t.to_lowercase();
                        tl == tag_filter
                            || tl.trim_start_matches('#') == tag_filter
                            || tl.contains(&format!("#{tag_filter}"))
                    })
            })
            .filter(|p| {
                search.is_empty()
                    || p.title.to_lowercase().contains(&search)
                    || p.text.to_lowercase().contains(&search)
                    || p.target_label.to_lowercase().contains(&search)
            })
            .map(|p| {
                let rc = reply_counts.get(p.id.as_str()).copied().unwrap_or(0);
                (p, rc)
            })
            .filter(|(p, rc)| match &cursor {
                None => true,
                Some(cur) if sort == "popular" && cur.reply_count.is_some() => {
                    let crc = cur.reply_count.unwrap_or(0);
                    *rc < crc
                        || (*rc == crc
                            && (p.created_at_ms < cur.created_at_ms
                                || (p.created_at_ms == cur.created_at_ms && p.id < cur.id)))
                }
                Some(cur) => {
                    p.created_at_ms < cur.created_at_ms
                        || (p.created_at_ms == cur.created_at_ms && p.id < cur.id)
                }
            })
            .collect();

        if sort == "popular" {
            matched.sort_by(|a, b| {
                b.1.cmp(&a.1)
                    .then_with(|| b.0.created_at_ms.cmp(&a.0.created_at_ms))
                    .then_with(|| b.0.id.cmp(&a.0.id))
            });
        } else {
            matched.sort_by(|a, b| {
                b.0.created_at_ms
                    .cmp(&a.0.created_at_ms)
                    .then_with(|| b.0.id.cmp(&a.0.id))
            });
        }
        let has_more = matched.len() > limit;
        matched.truncate(limit);
        let ids: Vec<&str> = matched.iter().map(|(p, _)| p.user_id.as_str()).collect();
        let profiles = state.domain_profiles(ids, false)?;
        let next_cursor = if has_more {
            matched.last().map(|(p, rc)| {
                encode_post_cursor((sort == "popular").then_some(*rc), p.created_at_ms, &p.id)
            })
        } else {
            None
        };
        let items: Vec<Value> = matched
            .into_iter()
            .map(|(p, rc)| project_post_summary(data, p, rc, &profiles))
            .collect();
        Ok(json!({
            "items": items,
            "hasMore": has_more,
            "nextCursor": next_cursor,
        }))
    })?;
    let mine_param_truthy = mine_only
        || req.query.iter().any(|(k, vals)| {
            k.eq_ignore_ascii_case("mine")
                && vals.iter().any(|v| {
                    let lower = v.trim().to_ascii_lowercase();
                    !lower.is_empty() && lower != "0" && lower != "false"
                })
        });
    let mut res = HttpResponse::json(200, &body);
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && ctx.auth_user.is_none()
        && !has_auth_headers(req)
        && !mine_param_truthy
    {
        res.set_header(
            "Cache-Control",
            "public, max-age=30, s-maxage=120, stale-while-revalidate=300, stale-if-error=86400",
        );
    } else {
        res.set_header("Cache-Control", PRIVATE_NO_STORE_CACHE_CONTROL);
    }
    res.set_header("Vary", PUBLIC_BOARDS_VARY);
    Ok(res)
}

pub(super) fn handle_create_post(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_401(ctx)?;
    enforce_community_rate_limit(
        runtime,
        state,
        req,
        peer,
        &user_id,
        RateLimitRule {
            bucket: "fan-post",
            limit: POST_CREATE_LIMIT,
            window_ms: TEN_MIN_MS,
        },
    )?;
    let body_map = parse_body_object_lenient(req);
    let mut input = validate_post_input(&body_map)?;
    let now_ms = unix_timestamp_ms();

    let out = run_ledger(state, ledger, false, |data| {
        let cafe_scope = if input.scope == "cafe" {
            let scope = assert_cafe_posting_access(data, &input.target_id, &user_id, now_ms)?;
            input.target_label = scope.name.clone();
            Some(scope)
        } else {
            None
        };
        let post_id = random_uuid_v4();
        if !input.attachment_ids.is_empty() {
            let scope = cafe_scope
                .as_ref()
                .ok_or_else(|| ApiError::bad_request("파일은 그룹 보드에 첨부할 수 있어요."))?;
            validate_and_bind_attachments_in_ledger(
                data,
                scope,
                &user_id,
                &post_id,
                &input.attachment_ids,
                now_ms,
            )?;
        }
        let post = CommunityPostRecord {
            id: post_id.clone(),
            user_id: user_id.clone(),
            scope: input.scope.clone(),
            target_id: input.target_id.clone(),
            target_label: input.target_label.clone(),
            kind: input.kind.clone(),
            title: input.title.clone(),
            text: input.text.clone(),
            tags: input.tags.clone(),
            images: input.images.clone(),
            hidden: false,
            created_at_ms: now_ms,
        };
        data.posts.push(post.clone());
        record_reward_event(
            data,
            RewardEventInput {
                direction: "award",
                activity: "community.post.created",
                user_id: &user_id,
                source_ref: &post_id,
                reason: "게시글 작성 활동 포인트 적립",
                metadata: json!({ "scope": input.scope, "kind": input.kind }),
            },
            now_ms,
        );
        let profiles = state.domain_profiles([user_id.as_str()], false)?;
        Ok(project_post_summary(data, &post, 0, &profiles))
    })?;
    for att_id in &input.attachment_ids {
        runtime.mark_attached(att_id);
    }
    Ok(private_vary_json(201, &out))
}

pub(super) fn handle_get_post(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    post_id: &str,
) -> Result<HttpResponse, ApiError> {
    if post_id.trim().is_empty() {
        return Err(ApiError::bad_request("postId 필요"));
    }
    let viewer_id = viewer_id_from_ctx(ctx);
    let now_ms = unix_timestamp_ms();
    let blocked = snapshot_blocked_users(state, viewer_id)?;

    let out = run_ledger(state, ledger, true, |data| {
        assert_cafe_post_access(data, post_id, viewer_id, now_ms)?;
        let post = data
            .posts
            .iter()
            .find(|p| p.id == post_id && !p.hidden && !blocked.contains(&p.user_id))
            .ok_or_else(|| ApiError::not_found("토론 글을 찾을 수 없어요."))?;
        let replies = build_post_replies_tree(data, post_id, &blocked, state)?;
        let reply_count = count_reply_tree(&replies);
        let like_count = data
            .post_likes
            .iter()
            .filter(|l| l.post_id == post_id && !blocked.contains(&l.user_id))
            .count();
        let viewer_liked = viewer_id.is_some_and(|uid| {
            data.post_likes
                .iter()
                .any(|l| l.post_id == post_id && l.user_id == uid)
        });
        let profiles = state.domain_profiles([post.user_id.as_str()], false)?;
        let mut val = project_post_summary(data, post, reply_count, &profiles);
        if let Some(obj) = val.as_object_mut() {
            obj.insert("replies".into(), Value::Array(replies));
            obj.insert("likeCount".into(), json!(like_count));
            obj.insert("viewerLiked".into(), json!(viewer_liked));
        }
        Ok(val)
    })?;
    Ok(private_vary_json(200, &out))
}

pub(super) fn handle_delete_post(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    ctx: &RequestContext,
    post_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_401(ctx)?;
    if post_id.trim().is_empty() {
        return Err(ApiError::bad_request("postId 필요"));
    }
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |data| {
        let Some(post) = data.posts.iter().find(|p| p.id == post_id).cloned() else {
            return Ok(crate::http_types::json_deleted(false));
        };
        let (cafe_id_opt, viewer_role) = if post.scope == "cafe" {
            let cafe = find_visible_cafe_by_slug(data, &post.target_id);
            let role =
                cafe.and_then(|c| effective_viewer_role(data, &c.id, Some(&user_id), now_ms));
            if cafe.is_none_or(|c| c.visibility != "public" && role.is_none()) {
                return Ok(crate::http_types::json_deleted(false));
            }
            (cafe.map(|c| c.id.clone()), role)
        } else {
            (None, None)
        };
        let mut staff_cafe_id: Option<String> = None;
        if post.user_id != user_id {
            if post.scope != "cafe" {
                return Err(ApiError::forbidden("작성자만 삭제할 수 있어요."));
            }
            if !can_moderate_cafe(viewer_role.as_deref()) {
                return Err(ApiError::forbidden(
                    "작성자 또는 커뮤니티 운영진만 삭제할 수 있어요.",
                ));
            }
            staff_cafe_id = cafe_id_opt;
        }
        let reply_authors: Vec<(String, String)> = data
            .post_replies
            .iter()
            .filter(|r| r.post_id == post_id && r.deleted_at_ms.is_none())
            .map(|r| (r.id.clone(), r.user_id.clone()))
            .collect();
        data.posts.retain(|p| p.id != post_id);
        data.post_replies.retain(|r| r.post_id != post_id);
        data.post_likes.retain(|l| l.post_id != post_id);
        data.post_reports.retain(|rep| rep.post_id != post_id);
        detach_post_attachments_on_delete(data, runtime, post_id, now_ms);
        if let Some(cafe_id) = staff_cafe_id {
            push_moderation_log(
                data,
                ModLogInput {
                    cafe_id: &cafe_id,
                    actor_id: Some(&user_id),
                    action: "post-removed",
                    target_user_id: Some(&post.user_id),
                    target_post_id: Some(post_id),
                    metadata: crate::http_types::json_empty_object(),
                },
                now_ms,
            );
        }
        record_reward_event(
            data,
            RewardEventInput {
                direction: "reverse",
                activity: "community.post.created",
                user_id: &post.user_id,
                source_ref: post_id,
                reason: "게시글 삭제 또는 운영 조치에 따른 활동 포인트 회수",
                metadata: crate::http_types::json_empty_object(),
            },
            now_ms,
        );
        for (rid, reply_author) in reply_authors {
            record_reward_event(
                data,
                RewardEventInput {
                    direction: "reverse",
                    activity: "community.comment.created",
                    user_id: &reply_author,
                    source_ref: &rid,
                    reason: "게시글 삭제로 함께 제거된 댓글 활동 포인트 회수",
                    metadata: crate::http_types::json_empty_object(),
                },
                now_ms,
            );
        }
        Ok(crate::http_types::json_deleted(true))
    })?;
    Ok(private_vary_json(200, &out))
}

pub(super) fn handle_toggle_post_like(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
    post_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_401(ctx)?;
    enforce_community_rate_limit(
        runtime,
        state,
        req,
        peer,
        &user_id,
        RateLimitRule {
            bucket: "fan-like",
            limit: POST_LIKE_LIMIT,
            window_ms: TEN_MIN_MS,
        },
    )?;
    if post_id.trim().is_empty() {
        return Err(ApiError::bad_request("postId 필요"));
    }
    let now_ms = unix_timestamp_ms();
    let blocked = snapshot_blocked_users(state, Some(&user_id))?;

    let out = run_ledger(state, ledger, false, |data| {
        assert_cafe_post_access(data, post_id, Some(&user_id), now_ms)?;
        let visible = data
            .posts
            .iter()
            .any(|p| p.id == post_id && !p.hidden && !blocked.contains(&p.user_id));
        if !visible {
            return Err(ApiError::not_found("토론 글을 찾을 수 없어요."));
        }
        let existing_idx = data
            .post_likes
            .iter()
            .position(|l| l.post_id == post_id && l.user_id == user_id);
        let liked = if let Some(idx) = existing_idx {
            data.post_likes.remove(idx);
            false
        } else {
            data.post_likes.push(CommunityPostLikeRecord {
                post_id: post_id.to_string(),
                user_id: user_id.clone(),
                created_at_ms: now_ms,
            });
            true
        };
        let like_count = data
            .post_likes
            .iter()
            .filter(|l| l.post_id == post_id && !blocked.contains(&l.user_id))
            .count();
        Ok(json!({ "liked": liked, "likeCount": like_count }))
    })?;
    Ok(private_vary_json(201, &out))
}

pub(super) fn handle_report_post(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
    post_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_401(ctx)?;
    enforce_community_rate_limit(
        runtime,
        state,
        req,
        peer,
        &user_id,
        RateLimitRule {
            bucket: "fan-report",
            limit: POST_REPORT_LIMIT,
            window_ms: TEN_MIN_MS,
        },
    )?;
    if post_id.trim().is_empty() {
        return Err(ApiError::bad_request("postId 필요"));
    }
    let raw_body = parse_body_value(req);
    let reason = validate_fan_post_report(&raw_body)?;
    let now_ms = unix_timestamp_ms();
    let blocked = snapshot_blocked_users(state, Some(&user_id))?;

    let out = run_ledger(state, ledger, false, |data| {
        assert_cafe_post_access(data, post_id, Some(&user_id), now_ms)?;
        let visible = data
            .posts
            .iter()
            .any(|p| p.id == post_id && !p.hidden && !blocked.contains(&p.user_id));
        if !visible {
            return Err(ApiError::not_found("토론 글을 찾을 수 없어요."));
        }
        let already = data
            .post_reports
            .iter()
            .any(|r| r.post_id == post_id && r.user_id == user_id);
        if !already {
            data.post_reports.push(CommunityPostReportRecord {
                post_id: post_id.to_string(),
                user_id: user_id.clone(),
                reason,
                status: "pending".to_string(),
                resolved_by: None,
                resolved_at_ms: None,
                resolution_note: None,
                created_at_ms: now_ms,
            });
        }
        Ok(json!({ "reported": true }))
    })?;
    Ok(private_vary_json(201, &out))
}
