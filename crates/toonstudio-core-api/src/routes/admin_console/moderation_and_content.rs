#![forbid(unsafe_code)]
//! 관리자 콘텐츠 가시성(1)·커뮤니티 게시글(3)·모더레이션 댓글/리뷰/금칙어(6) 핸들러.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::guard_and_audit::{
    append_audit, bad_request_with_error, json_no_store, parse_positive_usize,
    require_admin_actor, require_body_object, require_command_bool, resolve_effective_user,
    AdminAccessTier,
};
use super::types::{
    AdminConsoleLedger, BannedWordRecord, CommunityPostRecord, ModerationCommentRecord,
    ModerationReviewRecord,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

pub(super) fn handle_set_content_visibility(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    content_type: &str,
    content_id: &str,
) -> Result<HttpResponse, ApiError> {
    run_ledger(state, ledger, true, |data| {
        require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(Value::Null)
    })?;

    if !matches!(
        content_type,
        "review" | "fan_post" | "feedback_post" | "creator_work" | "creator_work_comment"
    ) {
        return Err(bad_request_with_error("지원하지 않는 콘텐츠 타입이에요."));
    }
    if content_id.trim().is_empty() {
        return Err(bad_request_with_error("대상 게시물을 찾을 수 없어요."));
    }
    let map = require_body_object(req)?;
    let hidden = require_command_bool(map.get("hidden"), "hidden")?;

    let community_prev = if matches!(content_type, "fan_post" | "review") {
        state.journal.run(state, &state.community, true, || {
            let guard = state
                .community
                .lock()
                .map_err(|_| database_unavailable_503("community"))?;
            let prev = match content_type {
                "fan_post" => guard
                    .posts
                    .iter()
                    .find(|p| p.id == content_id)
                    .map(|p| p.hidden),
                "review" => guard
                    .reviews
                    .iter()
                    .find(|r| r.id == content_id)
                    .map(|r| r.hidden),
                _ => None,
            };
            Ok(prev)
        })?
    } else {
        None
    };

    let updated_in_community = if community_prev.is_some() {
        crate::routes::community::admin_set_content_visibility(
            state,
            &state.community,
            content_type,
            content_id,
            hidden,
        )?;
        true
    } else {
        false
    };

    let commit_res = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let exists = updated_in_community
            || match content_type {
                "review" => data.moderation_reviews.contains_key(content_id),
                "fan_post" => data.community_posts.contains_key(content_id),
                "feedback_post" => state.storage.get_feedback_post(content_id, None).is_ok(),
                "creator_work" => state
                    .creator_studio
                    .inner
                    .read()
                    .is_ok_and(|g| g.works.contains_key(content_id)),
                "creator_work_comment" => state.creator_studio.inner.read().is_ok_and(|g| {
                    g.comments
                        .values()
                        .any(|list| list.iter().any(|c| c.id == content_id))
                }),
                _ => false,
            };
        if !exists {
            return Err(bad_request_with_error("대상 게시물을 찾을 수 없어요."));
        }

        if content_type == "fan_post" {
            if let Some(post) = data.community_posts.get_mut(content_id) {
                post.hidden = hidden;
            }
        } else if content_type == "review" {
            if let Some(rev) = data.moderation_reviews.get_mut(content_id) {
                rev.hidden = hidden;
            }
        }
        data.content_visibility_overrides
            .insert(format!("{content_type}:{content_id}"), hidden);
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "CONTENT_VISIBILITY_CHANGE",
            content_type,
            Some(content_id),
            json!({ "hidden": hidden }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": content_id, "hidden": hidden }))
    });
    let body = match commit_res {
        Ok(b) => b,
        Err(err) => {
            if let Some(prev) = community_prev {
                let _ = crate::routes::community::admin_set_content_visibility(
                    state,
                    &state.community,
                    content_type,
                    content_id,
                    prev,
                );
            }
            return Err(err);
        }
    };
    Ok(json_no_store(201, &body))
}

pub(super) fn list_community_posts_value(
    state: &CoreState,
    ledger: &AdminConsoleLedger,
    req: Option<&HttpRequest>,
) -> Value {
    let limit = parse_positive_usize(req.and_then(|r| r.query_first("limit")), 50, 1, 200);
    let search = req
        .and_then(|r| r.query_first("q"))
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let scope = req
        .and_then(|r| r.query_first("scope"))
        .unwrap_or("")
        .trim();
    let visibility = match req.and_then(|r| r.query_first("visibility")) {
        Some("hidden") => "hidden",
        Some("visible") => "visible",
        _ => "all",
    };

    let mut rows: Vec<&CommunityPostRecord> = ledger
        .community_posts
        .values()
        .filter(|post| {
            if !scope.is_empty() && scope != "all" && post.scope != scope {
                return false;
            }
            if visibility == "hidden" && !post.hidden {
                return false;
            }
            if visibility == "visible" && post.hidden {
                return false;
            }
            if !search.is_empty() {
                let author_name = resolve_effective_user(state, ledger, &post.user_id)
                    .and_then(|u| u.name)
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if !post.title.to_ascii_lowercase().contains(&search)
                    && !post.text.to_ascii_lowercase().contains(&search)
                    && !post.target_label.to_ascii_lowercase().contains(&search)
                    && !author_name.contains(&search)
                {
                    return false;
                }
            }
            true
        })
        .collect();
    rows.sort_by(|a, b| {
        let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
        let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
        tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
    });
    rows.truncate(limit);

    let items: Vec<Value> = rows
        .into_iter()
        .map(|post| {
            let author = resolve_effective_user(state, ledger, &post.user_id);
            let excerpt: String = post.text.chars().take(160).collect();
            let comment_replies = ledger
                .moderation_comments
                .values()
                .filter(|c| c.post_id == post.id)
                .count() as u64;
            json!({
                "id": post.id,
                "scope": post.scope,
                "targetId": post.target_id,
                "targetLabel": post.target_label,
                "kind": post.kind,
                "title": post.title,
                "excerpt": excerpt,
                "imageCount": post.images.len(),
                "hidden": post.hidden,
                "createdAt": post.created_at,
                "author": {
                    "id": post.user_id,
                    "name": author.as_ref().and_then(|u| u.name.clone()),
                    "email": author.map(|u| u.email),
                },
                "replyCount": post.reply_count.max(comment_replies),
            })
        })
        .collect();

    json!({
        "items": items,
        "meta": {
            "limit": limit,
            "visibility": visibility,
            "scope": if scope.is_empty() { "all" } else { scope },
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        },
    })
}

fn merge_items_by_id(primary: Vec<Value>, secondary: Vec<Value>, limit: usize) -> Vec<Value> {
    let mut seen = std::collections::HashSet::new();
    let mut combined: Vec<(i64, String, Value)> = Vec::new();
    for item in primary.into_iter().chain(secondary) {
        let id = item
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        if !id.is_empty() && !seen.insert(id.clone()) {
            continue;
        }
        let ts = item
            .get("createdAt")
            .and_then(Value::as_str)
            .and_then(parse_iso8601_ms)
            .unwrap_or(0);
        combined.push((ts, id, item));
    }
    combined.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    combined.into_iter().take(limit).map(|(_, _, v)| v).collect()
}

pub(super) fn handle_list_community_posts(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let limit = parse_positive_usize(req.query_first("limit"), 50, 1, 200);
    let scope = req
        .query_first("scope")
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all");
    let q = req.query_first("q");
    let vis = req.query_first("visibility");

    let mut body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(list_community_posts_value(state, data, Some(req)))
    })?;
    if let Ok(live) =
        crate::routes::community::admin_list_posts(state, &state.community, scope, q, vis, Some(limit))
    {
        let live_items = live
            .get("items")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if !live_items.is_empty() {
            let existing = body
                .get("items")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            if let Some(obj) = body.as_object_mut() {
                obj.insert(
                    "items".into(),
                    Value::Array(merge_items_by_id(live_items, existing, limit)),
                );
            }
        }
    }
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_delete_community_post(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
    post_id: &str,
) -> Result<HttpResponse, ApiError> {
    run_ledger(state, ledger, true, |data| {
        require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(Value::Null)
    })?;
    if post_id.trim().is_empty() {
        return Err(bad_request_with_error("postId가 필요해요."));
    }
    let removed_live = match crate::routes::community::admin_delete_post(
        state,
        &state.community,
        &state.community_attachments,
        post_id,
    ) {
        Ok(_) => true,
        Err(err) if err.status >= 500 => return Err(err),
        Err(_) => false,
    };
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let removed_mirror = data.community_posts.remove(post_id).is_some();
        if !removed_live && !removed_mirror {
            return Err(bad_request_with_error("대상 게시물을 찾을 수 없어요."));
        }
        data.moderation_comments.retain(|_, c| c.post_id != post_id);
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "COMMUNITY_POST_DELETE",
            "fan_post",
            Some(post_id),
            crate::http_types::json_empty_object(),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": post_id }))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_clear_community_post_attachments(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
    post_id: &str,
) -> Result<HttpResponse, ApiError> {
    run_ledger(state, ledger, true, |data| {
        require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(Value::Null)
    })?;
    if post_id.trim().is_empty() {
        return Err(bad_request_with_error("postId가 필요해요."));
    }
    let cleared_live = match crate::routes::community::admin_clear_post_attachments(
        state,
        &state.community,
        &state.community_attachments,
        post_id,
    ) {
        Ok(_) => true,
        Err(err) if err.status >= 500 => return Err(err),
        Err(_) => false,
    };
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let cleared_mirror = if let Some(post) = data.community_posts.get_mut(post_id) {
            post.images.clear();
            true
        } else {
            false
        };
        if !cleared_live && !cleared_mirror {
            return Err(bad_request_with_error("대상 게시물을 찾을 수 없어요."));
        }
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "COMMUNITY_POST_ATTACHMENTS_CLEAR",
            "fan_post",
            Some(post_id),
            crate::http_types::json_empty_object(),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": post_id, "imageCount": 0 }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_list_moderation_comments(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let limit = parse_positive_usize(req.query_first("limit"), 50, 1, 200);
    let q = req.query_first("q");
    let mut body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let search = q.unwrap_or("").trim().to_ascii_lowercase();
        let mut rows: Vec<&ModerationCommentRecord> = data
            .moderation_comments
            .values()
            .filter(|c| search.is_empty() || c.text.to_ascii_lowercase().contains(&search))
            .collect();
        rows.sort_by(|a, b| {
            let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
            let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
            tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
        });
        rows.truncate(limit);
        let items: Vec<Value> = rows
            .into_iter()
            .map(|c| {
                let author = resolve_effective_user(state, data, &c.user_id);
                json!({
                    "id": c.id,
                    "postId": c.post_id,
                    "userId": c.user_id,
                    "text": c.text,
                    "createdAt": c.created_at,
                    "authorName": author.as_ref().and_then(|u| u.name.clone()),
                    "authorEmail": author.map(|u| u.email),
                })
            })
            .collect();
        Ok(json!({ "items": items }))
    })?;
    if let Ok(live) =
        crate::routes::community::admin_list_moderation_comments(state, &state.community, q, Some(limit))
    {
        let live_items = live
            .get("items")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if !live_items.is_empty() {
            let existing = body
                .get("items")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            if let Some(obj) = body.as_object_mut() {
                obj.insert(
                    "items".into(),
                    Value::Array(merge_items_by_id(live_items, existing, limit)),
                );
            }
        }
    }
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_list_moderation_reviews(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let limit = parse_positive_usize(req.query_first("limit"), 50, 1, 200);
    let q = req.query_first("q");
    let mut body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let search = q.unwrap_or("").trim().to_ascii_lowercase();
        let mut rows: Vec<&ModerationReviewRecord> = data
            .moderation_reviews
            .values()
            .filter(|r| search.is_empty() || r.text.to_ascii_lowercase().contains(&search))
            .collect();
        rows.sort_by(|a, b| {
            let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
            let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
            tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
        });
        rows.truncate(limit);
        let items: Vec<Value> = rows
            .into_iter()
            .map(|r| {
                let author = resolve_effective_user(state, data, &r.user_id);
                json!({
                    "id": r.id,
                    "titleId": r.title_id,
                    "userId": r.user_id,
                    "text": r.text,
                    "hidden": r.hidden,
                    "createdAt": r.created_at,
                    "authorName": author.as_ref().and_then(|u| u.name.clone()),
                    "authorEmail": author.map(|u| u.email),
                })
            })
            .collect();
        Ok(json!({ "items": items }))
    })?;
    if let Ok(live) =
        crate::routes::community::admin_list_moderation_reviews(state, &state.community, q, Some(limit))
    {
        let live_items = live
            .get("items")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if !live_items.is_empty() {
            let existing = body
                .get("items")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            if let Some(obj) = body.as_object_mut() {
                obj.insert(
                    "items".into(),
                    Value::Array(merge_items_by_id(live_items, existing, limit)),
                );
            }
        }
    }
    Ok(json_no_store(200, &body))
}

fn sorted_banned_words(data: &AdminConsoleLedger) -> Vec<&BannedWordRecord> {
    let mut rows: Vec<&BannedWordRecord> = data.banned_words.values().collect();
    rows.sort_by(|a, b| {
        let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
        let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
        tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
    });
    rows
}

pub(super) fn handle_get_banned_words(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(json!({ "items": sorted_banned_words(data) }))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_add_banned_word(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let map = require_body_object(req)?;
        let trimmed = map
            .get("word")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("");
        if trimmed.is_empty() {
            return Err(ApiError::bad_request("금칙어를 입력해 주세요."));
        }
        let category: String = map
            .get("category")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(40).collect())
            .unwrap_or_else(|| "general".to_string());

        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        let (saved_id, saved_category) =
            if let Some(existing) = data.banned_words.values().find(|w| w.word == trimmed) {
                (existing.id.clone(), existing.category.clone())
            } else {
                let id = random_uuid_v4();
                data.banned_words.insert(
                    id.clone(),
                    BannedWordRecord {
                        id: id.clone(),
                        word: trimmed.to_string(),
                        category: category.clone(),
                        created_by: actor.id.clone(),
                        created_at: now_iso.clone(),
                    },
                );
                (id, category)
            };
        append_audit(
            data,
            &actor,
            "BANNED_WORD_ADD",
            "moderation",
            Some(&saved_id),
            json!({ "word": trimmed, "category": saved_category }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": saved_id, "word": trimmed }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_delete_banned_word(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
    word_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        data.banned_words.remove(word_id);
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "BANNED_WORD_DELETE",
            "moderation",
            Some(word_id),
            crate::http_types::json_empty_object(),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": word_id }))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_test_banned_words(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let map = require_body_object(req)?;
        let text = map.get("text").and_then(Value::as_str).unwrap_or("");
        let matched: Vec<String> = sorted_banned_words(data)
            .into_iter()
            .filter(|w| !w.word.is_empty() && text.contains(w.word.as_str()))
            .map(|w| w.word.clone())
            .collect();
        Ok(json!({
            "containsBannedWords": !matched.is_empty(),
            "matchedWords": matched,
        }))
    })?;
    Ok(json_no_store(201, &body))
}
