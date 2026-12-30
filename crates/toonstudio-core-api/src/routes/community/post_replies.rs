#![forbid(unsafe_code)]
//! 게시글 댓글 조회·작성·삭제 핸들러(`/api/community/posts/:id/replies(/:replyId)` — 3개 라우트).

use std::collections::HashSet;
use std::net::IpAddr;
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::cafe_access::{
    assert_cafe_post_access, assert_cafe_posting_access, effective_viewer_role,
    find_visible_cafe_by_slug, push_moderation_log, ModLogInput,
};
use super::post_validation::{
    author_json, build_reply_tree_values, check_reply_depth, validate_reply_payload, FlatReplyRow,
};
use super::types::{
    can_moderate_cafe, CommunityAttachmentRuntime, CommunityLedger, CommunityPostReplyRecord,
};
use super::{
    enforce_community_rate_limit, parse_body_object_lenient, private_vary_json,
    record_reward_event, require_user_401, snapshot_blocked_users, viewer_id_from_ctx,
    RateLimitRule, RewardEventInput,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const POST_REPLY_LIMIT: usize = 30;
const TEN_MIN_MS: u64 = 10 * 60_000;

pub(super) fn build_post_replies_tree(
    data: &CommunityLedger,
    post_id: &str,
    blocked: &HashSet<String>,
    state: &CoreState,
) -> Result<Vec<Value>, ApiError> {
    let mut rows: Vec<&CommunityPostReplyRecord> = data
        .post_replies
        .iter()
        .filter(|r| r.post_id == post_id && !blocked.contains(&r.user_id))
        .collect();
    rows.sort_by_key(|r| r.created_at_ms);
    let ids: Vec<&str> = rows.iter().map(|r| r.user_id.as_str()).collect();
    let profiles = state.domain_profiles(ids, false)?;
    let flat: Vec<FlatReplyRow> = rows
        .into_iter()
        .map(|r| {
            let mut m = Map::new();
            m.insert("id".into(), json!(r.id));
            m.insert("postId".into(), json!(r.post_id));
            m.insert("parentId".into(), json!(r.parent_id));
            m.insert("author".into(), author_json(&r.user_id, &profiles));
            m.insert("text".into(), json!(r.text));
            m.insert("createdAt".into(), json!(format_iso8601_utc(r.created_at_ms)));
            FlatReplyRow {
                id: r.id.clone(),
                parent_id: r.parent_id.clone(),
                base_json: m,
                deleted: r.deleted_at_ms.is_some(),
            }
        })
        .collect();
    Ok(build_reply_tree_values(flat))
}

pub(super) fn handle_list_post_replies(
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
        let visible = data
            .posts
            .iter()
            .any(|p| p.id == post_id && !p.hidden && !blocked.contains(&p.user_id));
        if !visible {
            return Err(ApiError::not_found("토론 글을 찾을 수 없어요."));
        }
        let tree = build_post_replies_tree(data, post_id, &blocked, state)?;
        Ok(Value::Array(tree))
    })?;
    Ok(private_vary_json(200, &out))
}

pub(super) fn handle_create_post_reply(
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
            bucket: "fan-reply",
            limit: POST_REPLY_LIMIT,
            window_ms: TEN_MIN_MS,
        },
    )?;
    let body_map = parse_body_object_lenient(req);
    let parsed = validate_reply_payload(&body_map)?;
    let now_ms = unix_timestamp_ms();
    let blocked = snapshot_blocked_users(state, Some(&user_id))?;

    let out = run_ledger(state, ledger, false, |data| {
        let (scope, target_id) = assert_cafe_post_access(data, post_id, Some(&user_id), now_ms)?;
        if scope == "cafe" {
            assert_cafe_posting_access(data, &target_id, &user_id, now_ms)?;
        }
        let visible = data
            .posts
            .iter()
            .any(|p| p.id == post_id && !p.hidden && !blocked.contains(&p.user_id));
        if !visible {
            return Err(ApiError::not_found("토론 글을 찾을 수 없어요."));
        }
        check_reply_depth(parsed.parent_id.as_deref(), &blocked, |rid| {
            data.post_replies
                .iter()
                .find(|r| r.id == rid && r.post_id == post_id)
                .map(|r| (r.user_id.as_str(), r.parent_id.as_deref()))
        })?;
        let id = random_uuid_v4();
        data.post_replies.push(CommunityPostReplyRecord {
            id: id.clone(),
            post_id: post_id.to_string(),
            parent_id: parsed.parent_id.clone(),
            user_id: user_id.clone(),
            text: parsed.text.clone(),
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
                reason: "댓글 작성 활동 포인트 적립",
                metadata: json!({ "postId": post_id }),
            },
            now_ms,
        );
        let profiles = state.domain_profiles([user_id.as_str()], false)?;
        Ok(json!({
            "id": id,
            "postId": post_id,
            "parentId": parsed.parent_id,
            "author": author_json(&user_id, &profiles),
            "text": parsed.text,
            "createdAt": format_iso8601_utc(now_ms),
        }))
    })?;
    Ok(private_vary_json(201, &out))
}

pub(super) fn handle_delete_post_reply(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    post_id: &str,
    reply_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_401(ctx)?;
    if post_id.trim().is_empty() || reply_id.trim().is_empty() {
        return Err(ApiError::bad_request("postId/replyId 필요"));
    }
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |data| {
        let Some(reply_idx) = data
            .post_replies
            .iter()
            .position(|r| r.id == reply_id && r.post_id == post_id)
        else {
            return Ok(crate::http_types::json_deleted_soft_false());
        };
        let reply_owner = data.post_replies[reply_idx].user_id.clone();
        let Some(post) = data.posts.iter().find(|p| p.id == post_id).cloned() else {
            return Ok(crate::http_types::json_deleted_soft_false());
        };
        let (cafe_id_opt, viewer_role) = if post.scope == "cafe" {
            let cafe = find_visible_cafe_by_slug(data, &post.target_id);
            let role =
                cafe.and_then(|c| effective_viewer_role(data, &c.id, Some(&user_id), now_ms));
            if cafe.is_none_or(|c| c.visibility != "public" && role.is_none()) {
                return Ok(crate::http_types::json_deleted_soft_false());
            }
            (cafe.map(|c| c.id.clone()), role)
        } else {
            (None, None)
        };
        let mut staff_cafe_id: Option<String> = None;
        if reply_owner != user_id {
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
        let has_child = data
            .post_replies
            .iter()
            .any(|r| r.parent_id.as_deref() == Some(reply_id));
        if has_child {
            let reply = &mut data.post_replies[reply_idx];
            reply.deleted_at_ms = Some(now_ms);
            reply.text.clear();
        } else {
            data.post_replies.remove(reply_idx);
        }
        if let Some(cafe_id) = staff_cafe_id {
            push_moderation_log(
                data,
                ModLogInput {
                    cafe_id: &cafe_id,
                    actor_id: Some(&user_id),
                    action: "reply-removed",
                    target_user_id: Some(&reply_owner),
                    target_post_id: Some(post_id),
                    metadata: json!({ "replyId": reply_id }),
                },
                now_ms,
            );
        }
        record_reward_event(
            data,
            RewardEventInput {
                direction: "reverse",
                activity: "community.comment.created",
                user_id: &reply_owner,
                source_ref: reply_id,
                reason: "댓글 삭제 또는 운영 조치에 따른 활동 포인트 회수",
                metadata: crate::http_types::json_empty_object(),
            },
            now_ms,
        );
        Ok(json!({ "deleted": true, "soft": has_child }))
    })?;
    Ok(private_vary_json(200, &out))
}
