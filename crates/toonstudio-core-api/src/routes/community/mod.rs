#![forbid(unsafe_code)]
//! 커뮤니티 도메인 통합 라우터(`/api/community/*` 34개 + `/api/reviews*` 4개 = 38개 라우트).
//! `/api/community/participation*`는 기존 `community_participation` 모듈이 소유하며 이 라우터가 매칭하지 않는다.

pub(in crate::routes) mod admin_bridge;
mod attachment_policy;
mod attachment_validators;
mod attachments;
mod cafe_access;
mod cafes_governance;
mod governance_members;
mod governance_moderation;
mod pg17;
mod pg17_attachments;
mod post_replies;
mod post_validation;
mod posts_and_replies;
mod reviews;
pub mod types;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_attachments;
#[cfg(test)]
mod tests_posts_reviews;
#[cfg(test)]
mod tests_security;

use std::collections::HashSet;
use std::net::IpAddr;
use std::sync::Mutex;

use serde_json::{json, Map, Value};

#[allow(unused_imports)]
pub(in crate::routes) use admin_bridge::{
    admin_clear_post_attachments, admin_delete_post, admin_list_moderation_comments,
    admin_list_moderation_reviews, admin_list_posts, admin_list_reports, admin_resolve_report,
    admin_set_content_visibility,
};
pub use types::{CommunityAttachmentRuntime, CommunityLedger};

use super::domain_store::Ledger;
use super::messaging::MessagingLedger;
use super::shared_rate_limit::resolve_rate_limit_client_ip;
use super::CoreState;
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use types::CommunityRewardEventRecord;

pub(super) const PUBLIC_BOARDS_CACHE_CONTROL: &str =
    "public, max-age=120, s-maxage=600, stale-while-revalidate=1800, stale-if-error=86400";
pub(super) const PRIVATE_NO_STORE_CACHE_CONTROL: &str = "private, no-store, max-age=0";
pub(super) const NO_STORE_CACHE_CONTROL: &str = "no-store, max-age=0";
pub(super) const PUBLIC_BOARDS_VARY: &str = "Authorization, Cookie, X-User-Id";
pub(super) const VARY_COOKIE_USER: &str = "Cookie, X-User-Id";

pub fn matches_path(path: &str) -> bool {
    let mut segs = path.split('/').filter(|s| !s.is_empty());
    let Some(api) = segs.next() else {
        return false;
    };
    if !api.eq_ignore_ascii_case("api") {
        return false;
    }
    let Some(second) = segs.next() else {
        return false;
    };
    if second.eq_ignore_ascii_case("community") {
        return !segs
            .next()
            .is_some_and(|third| third.eq_ignore_ascii_case("participation"));
    }
    second.eq_ignore_ascii_case("reviews")
}

pub fn has_auth_headers(req: &HttpRequest) -> bool {
    crate::routes::native_dispatch::has_sensitive_auth_headers(req)
}

pub fn handle_public_boards_cacheable(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    req: &HttpRequest,
) -> Result<Option<HttpResponse>, ApiError> {
    if state.config.is_pg17_domain_enabled("community") {
        return pg17::handle_public_boards_cacheable(state, req);
    }
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        return Ok(None);
    }
    let lower = req.normalized_lower_path.trim_end_matches('/');
    if lower != "/api/community/boards" || has_auth_headers(req) {
        return Ok(None);
    }
    cafes_governance::handle_list_boards(state, ledger, req, None, true).map(Some)
}

pub(in crate::routes) fn handle(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.path) {
        return Ok(None);
    }
    if state.config.is_pg17_domain_enabled("community") {
        if let Some(res) = pg17_attachments::handle(state, runtime, req, ctx)? {
            return Ok(Some(res));
        }
        return pg17::handle(state, runtime, req, ctx, peer);
    }
    let lower: Vec<&str> = req
        .normalized_lower_path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let orig: Vec<&str> = req
        .path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();

    match (&req.method, lower.as_slice()) {
        // ── A. 게시판 & 카페 거버넌스 (20개) ─────────────────────────────────
        (HttpMethod::Get | HttpMethod::Head, ["api", "community", "boards"]) => {
            let public_cache = ctx.auth_user.is_none() && !has_auth_headers(req);
            let viewer_id = if public_cache {
                None
            } else {
                viewer_id_from_ctx(ctx)
            };
            cafes_governance::handle_list_boards(state, ledger, req, viewer_id, public_cache)
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "community", "cafes"]) => {
            cafes_governance::handle_list_cafes(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "community", "cafes"]) => {
            cafes_governance::handle_create_cafe(state, ledger, runtime, req, ctx, peer).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "community", "cafes", _]) => {
            let slug = seg(&orig, &lower, 3);
            cafes_governance::handle_get_cafe(state, ledger, ctx, slug).map(Some)
        }
        (HttpMethod::Patch, ["api", "community", "cafes", _]) => {
            let slug = seg(&orig, &lower, 3);
            cafes_governance::handle_update_cafe(state, ledger, req, ctx, slug).map(Some)
        }
        (HttpMethod::Delete, ["api", "community", "cafes", _]) => {
            let slug = seg(&orig, &lower, 3);
            cafes_governance::handle_archive_cafe(state, ledger, ctx, slug).map(Some)
        }
        (HttpMethod::Post, ["api", "community", "cafes", _, "membership"]) => {
            let slug = seg(&orig, &lower, 3);
            governance_members::handle_join_cafe(state, ledger, runtime, req, ctx, peer, slug)
                .map(Some)
        }
        (HttpMethod::Delete, ["api", "community", "cafes", _, "membership"]) => {
            let slug = seg(&orig, &lower, 3);
            governance_members::handle_leave_cafe(state, ledger, ctx, slug).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "community", "cafes", _, "members"]) => {
            let slug = seg(&orig, &lower, 3);
            governance_members::handle_list_members(state, ledger, ctx, slug).map(Some)
        }
        (HttpMethod::Patch, ["api", "community", "cafes", _, "members", _]) => {
            let slug = seg(&orig, &lower, 3);
            let target = seg(&orig, &lower, 5);
            governance_members::handle_update_member_role(state, ledger, req, ctx, slug, target)
                .map(Some)
        }
        (HttpMethod::Post, ["api", "community", "cafes", _, "ownership"]) => {
            let slug = seg(&orig, &lower, 3);
            governance_members::handle_transfer_ownership(state, ledger, req, ctx, slug).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "community", "cafes", _, "join-requests"]) => {
            let slug = seg(&orig, &lower, 3);
            governance_members::handle_list_join_requests(state, ledger, ctx, slug).map(Some)
        }
        (HttpMethod::Patch, ["api", "community", "cafes", _, "join-requests", _]) => {
            let slug = seg(&orig, &lower, 3);
            let req_id = seg(&orig, &lower, 5);
            governance_members::handle_review_join_request(state, ledger, req, ctx, slug, req_id)
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "community", "cafes", _, "invites"]) => {
            let slug = seg(&orig, &lower, 3);
            governance_moderation::handle_list_invites(state, ledger, ctx, slug).map(Some)
        }
        (HttpMethod::Post, ["api", "community", "cafes", _, "invites"]) => {
            let slug = seg(&orig, &lower, 3);
            governance_moderation::handle_create_invite(
                state, ledger, runtime, req, ctx, peer, slug,
            )
            .map(Some)
        }
        (HttpMethod::Delete, ["api", "community", "cafes", _, "invites", _]) => {
            let slug = seg(&orig, &lower, 3);
            let invite_id = seg(&orig, &lower, 5);
            governance_moderation::handle_revoke_invite(state, ledger, ctx, slug, invite_id)
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "community", "cafes", _, "bans"]) => {
            let slug = seg(&orig, &lower, 3);
            governance_moderation::handle_list_bans(state, ledger, ctx, slug).map(Some)
        }
        (HttpMethod::Post, ["api", "community", "cafes", _, "bans"]) => {
            let slug = seg(&orig, &lower, 3);
            governance_moderation::handle_ban_member(state, ledger, req, ctx, slug).map(Some)
        }
        (HttpMethod::Delete, ["api", "community", "cafes", _, "bans", _]) => {
            let slug = seg(&orig, &lower, 3);
            let banned_user = seg(&orig, &lower, 5);
            governance_moderation::handle_unban_member(state, ledger, ctx, slug, banned_user)
                .map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "community", "cafes", _, "moderation-logs"],
        ) => {
            let slug = seg(&orig, &lower, 3);
            governance_moderation::handle_list_moderation_logs(state, ledger, req, ctx, slug)
                .map(Some)
        }

        // ── D. 그룹 보드 첨부파일 (5개) ──────────────────────────────────────
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "community", "cafes", _, "attachment-policy"],
        ) => {
            let slug = seg(&orig, &lower, 3);
            attachments::handle_attachment_policy(state, ledger, ctx, slug).map(Some)
        }
        (HttpMethod::Post, ["api", "community", "cafes", _, "attachments", "intents"]) => {
            let slug = seg(&orig, &lower, 3);
            attachments::handle_create_attachment_intent(state, ledger, runtime, req, ctx, slug)
                .map(Some)
        }
        (HttpMethod::Put, ["api", "community", "cafes", _, "attachments", _, "content"]) => {
            let slug = seg(&orig, &lower, 3);
            let attachment_id = seg(&orig, &lower, 5);
            attachments::handle_upload_attachment_content(
                state,
                ledger,
                runtime,
                req,
                ctx,
                slug,
                attachment_id,
            )
            .map(Some)
        }
        (HttpMethod::Delete, ["api", "community", "cafes", _, "attachments", _]) => {
            let slug = seg(&orig, &lower, 3);
            let attachment_id = seg(&orig, &lower, 5);
            attachments::handle_cancel_attachment(state, ledger, runtime, ctx, slug, attachment_id)
                .map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "community", "posts", _, "attachments", _, "content"],
        ) => {
            let post_id = seg(&orig, &lower, 3);
            let attachment_id = seg(&orig, &lower, 5);
            attachments::handle_get_attachment_content(
                state,
                ledger,
                runtime,
                ctx,
                post_id,
                attachment_id,
            )
            .map(Some)
        }

        // ── B. 게시글 · 반응 · 댓글 (9개) ────────────────────────────────────
        (HttpMethod::Get | HttpMethod::Head, ["api", "community", "posts"]) => {
            posts_and_replies::handle_list_posts(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "community", "posts"]) => {
            posts_and_replies::handle_create_post(state, ledger, runtime, req, ctx, peer).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "community", "posts", _]) => {
            let post_id = seg(&orig, &lower, 3);
            posts_and_replies::handle_get_post(state, ledger, ctx, post_id).map(Some)
        }
        (HttpMethod::Delete, ["api", "community", "posts", _]) => {
            let post_id = seg(&orig, &lower, 3);
            posts_and_replies::handle_delete_post(state, ledger, runtime, ctx, post_id).map(Some)
        }
        (HttpMethod::Post, ["api", "community", "posts", _, "like"]) => {
            let post_id = seg(&orig, &lower, 3);
            posts_and_replies::handle_toggle_post_like(state, ledger, runtime, req, ctx, peer, post_id)
                .map(Some)
        }
        (HttpMethod::Post, ["api", "community", "posts", _, "reports"]) => {
            let post_id = seg(&orig, &lower, 3);
            posts_and_replies::handle_report_post(state, ledger, runtime, req, ctx, peer, post_id)
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "community", "posts", _, "replies"]) => {
            let post_id = seg(&orig, &lower, 3);
            post_replies::handle_list_post_replies(state, ledger, ctx, post_id).map(Some)
        }
        (HttpMethod::Post, ["api", "community", "posts", _, "replies"]) => {
            let post_id = seg(&orig, &lower, 3);
            post_replies::handle_create_post_reply(state, ledger, runtime, req, ctx, peer, post_id)
                .map(Some)
        }
        (HttpMethod::Delete, ["api", "community", "posts", _, "replies", _]) => {
            let post_id = seg(&orig, &lower, 3);
            let reply_id = seg(&orig, &lower, 5);
            post_replies::handle_delete_post_reply(state, ledger, ctx, post_id, reply_id).map(Some)
        }

        // ── C. 리뷰 피드 & 리뷰 답글 (4개) ───────────────────────────────────
        (HttpMethod::Get | HttpMethod::Head, ["api", "reviews"]) => {
            reviews::handle_get_reviews(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "reviews", _, "replies"]) => {
            let review_id = seg(&orig, &lower, 2);
            reviews::handle_list_review_replies(state, ledger, ctx, review_id).map(Some)
        }
        (HttpMethod::Post, ["api", "reviews", _, "replies"]) => {
            let review_id = seg(&orig, &lower, 2);
            reviews::handle_create_review_reply(
                state, ledger, runtime, req, ctx, peer, review_id,
            )
            .map(Some)
        }
        (HttpMethod::Delete, ["api", "reviews", _, "replies", _]) => {
            let review_id = seg(&orig, &lower, 2);
            let reply_id = seg(&orig, &lower, 4);
            reviews::handle_delete_review_reply(state, ledger, ctx, review_id, reply_id).map(Some)
        }
        _ => Ok(None),
    }
}

fn seg<'a>(orig: &[&'a str], lower: &[&'a str], idx: usize) -> &'a str {
    orig.get(idx).copied().unwrap_or_else(|| lower[idx])
}

pub(super) fn viewer_id_from_ctx(ctx: &RequestContext) -> Option<&str> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|id| !id.trim().is_empty())
}

pub(super) fn require_user_401(ctx: &RequestContext) -> Result<String, ApiError> {
    viewer_id_from_ctx(ctx)
        .map(str::to_string)
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

pub(super) fn require_attachment_user_403(ctx: &RequestContext) -> Result<String, ApiError> {
    viewer_id_from_ctx(ctx)
        .map(str::to_string)
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))
}

/// 락 순서 안전 규칙: `community` 원장 락을 잡기 전에 반드시 `messaging` 차단 집합을 먼저 복사한다.
pub(super) fn snapshot_blocked_users(
    state: &CoreState,
    viewer_id: Option<&str>,
) -> Result<HashSet<String>, ApiError> {
    let Some(viewer) = viewer_id else {
        return Ok(HashSet::new());
    };
    state.journal.run(state, &state.messaging, true, || {
        let guard = state
            .messaging
            .lock()
            .map_err(|_| database_unavailable_503(MessagingLedger::NAME))?;
        let mut blocked = HashSet::new();
        for blk in &guard.blocks {
            if blk.blocker_id == viewer {
                blocked.insert(blk.blocked_user_id.clone());
            } else if blk.blocked_user_id == viewer {
                blocked.insert(blk.blocker_id.clone());
            }
        }
        Ok(blocked)
    })
}

pub(super) struct RateLimitRule {
    pub bucket: &'static str,
    pub limit: usize,
    pub window_ms: u64,
}

pub(super) fn enforce_community_rate_limit(
    runtime: &CommunityAttachmentRuntime,
    state: &CoreState,
    req: &HttpRequest,
    peer: Option<IpAddr>,
    user_id: &str,
    rule: RateLimitRule,
) -> Result<(), ApiError> {
    let ip = resolve_rate_limit_client_ip(req, peer, &state.config)
        .unwrap_or_else(|| "unknown".to_string());
    let key = format!("{}:{user_id}:{ip}", rule.bucket);
    if !runtime.check_rate_limit(&key, rule.limit, rule.window_ms, unix_timestamp_ms()) {
        return Err(ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "status": 429,
                "error": "요청이 너무 잦아요.",
                "message": "요청이 너무 잦아요.",
            }),
        ));
    }
    Ok(())
}

pub(super) fn private_vary_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", PRIVATE_NO_STORE_CACHE_CONTROL);
    res.set_header("Vary", VARY_COOKIE_USER);
    res
}

pub(super) fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", NO_STORE_CACHE_CONTROL);
    res
}

pub(super) fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", PRIVATE_NO_STORE_CACHE_CONTROL);
    res
}

pub(super) fn conflict_msg(message: &str) -> ApiError {
    ApiError::new(
        409,
        json!({
            "statusCode": 409,
            "error": "Conflict",
            "message": message,
        }),
    )
}

pub(super) fn parse_body_object_lenient(req: &HttpRequest) -> Map<String, Value> {
    if req.body.is_empty() {
        return Map::new();
    }
    match serde_json::from_slice::<Value>(&req.body) {
        Ok(Value::Object(map)) => map,
        _ => Map::new(),
    }
}

pub(super) fn parse_body_value(req: &HttpRequest) -> Value {
    if req.body.is_empty() {
        return Value::Null;
    }
    serde_json::from_slice::<Value>(&req.body).unwrap_or(Value::Null)
}

pub(super) fn parse_bool_query(raw: Option<&str>) -> bool {
    raw.is_some_and(|v| {
        let lower = v.trim().to_ascii_lowercase();
        matches!(lower.as_str(), "1" | "true" | "on" | "yes")
    })
}

pub(super) fn parse_limit_default(raw: Option<&str>, default_val: usize) -> usize {
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return default_val;
    };
    let Ok(n) = s.parse::<f64>() else {
        return default_val;
    };
    if !n.is_finite() {
        return default_val;
    }
    (n.floor() as isize).clamp(1, 100) as usize
}

pub(super) fn clean_inline(raw: &str, max_chars: usize) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max_chars)
        .collect()
}

pub(super) fn normalize_multiline(raw: &str) -> String {
    let lf = raw.replace("\r\n", "\n");
    let trimmed = lf.trim();
    let mut out = String::with_capacity(trimmed.len());
    let mut newlines = 0_usize;
    for ch in trimmed.chars() {
        if ch == '\n' {
            newlines += 1;
            if newlines <= 2 {
                out.push('\n');
            }
        } else {
            newlines = 0;
            out.push(ch);
        }
    }
    out
}

pub(super) fn clean_multiline(raw: &str, max_chars: usize) -> String {
    normalize_multiline(raw).chars().take(max_chars).collect()
}

pub(super) fn value_as_string(val: Option<&Value>) -> String {
    match val {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(_) => String::new(),
    }
}

pub(super) fn slugify_cafe_name(raw: &str) -> String {
    let lower = raw.trim().to_lowercase();
    let mut mapped = String::with_capacity(lower.len());
    for ch in lower.chars() {
        if ch.is_whitespace() || ch == '_' || ch == '-' {
            mapped.push('-');
        } else if ch.is_alphabetic() || ch.is_numeric() {
            mapped.push(ch);
        }
    }
    let mut collapsed = String::with_capacity(mapped.len());
    let mut prev_dash = false;
    for ch in mapped.chars() {
        if ch == '-' {
            if !prev_dash {
                collapsed.push('-');
                prev_dash = true;
            }
        } else {
            collapsed.push(ch);
            prev_dash = false;
        }
    }
    collapsed
        .trim_matches('-')
        .chars()
        .take(60)
        .collect()
}

pub(super) struct RewardEventInput<'a> {
    pub direction: &'a str,
    pub activity: &'a str,
    pub user_id: &'a str,
    pub source_ref: &'a str,
    pub reason: &'a str,
    pub metadata: Value,
}

pub(super) fn record_reward_event(
    ledger: &mut CommunityLedger,
    input: RewardEventInput<'_>,
    now_ms: u64,
) {
    if ledger.reward_events.len() >= 10_000 {
        ledger.reward_events.drain(..1_000);
    }
    ledger.reward_events.push(CommunityRewardEventRecord {
        id: random_uuid_v4(),
        direction: input.direction.to_string(),
        activity: input.activity.to_string(),
        user_id: input.user_id.to_string(),
        source_ref: input.source_ref.to_string(),
        reason: input.reason.to_string(),
        metadata: input.metadata,
        created_at_ms: now_ms,
    });
}
