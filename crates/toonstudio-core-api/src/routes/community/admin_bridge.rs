#![forbid(unsafe_code)]
//! `admin_console` 통합 연동용 커뮤니티 모더레이션 브리지(`pub(in crate::routes)`).

use std::sync::Mutex;

use serde_json::{json, Value};

use super::attachment_policy::detach_post_attachments_on_delete;
use super::types::{
    CommunityAttachmentRuntime, CommunityLedger, CommunityPostRecord, CommunityPostReplyRecord,
    CommunityPostReportRecord, CommunityReviewRecord,
};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

fn clamp_admin_limit(limit: Option<usize>) -> usize {
    limit.unwrap_or(50).clamp(1, 200)
}

#[allow(dead_code)]
pub(in crate::routes) fn admin_list_posts(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    scope: Option<&str>,
    q: Option<&str>,
    visibility: Option<&str>,
    limit: Option<usize>,
) -> Result<Value, ApiError> {
    let lim = clamp_admin_limit(limit);
    let scope_filter = scope.map(str::trim).filter(|s| !s.is_empty());
    let search = q.map(|s| s.trim().to_lowercase()).unwrap_or_default();
    let vis = match visibility {
        Some("hidden") => "hidden",
        Some("visible") => "visible",
        _ => "all",
    };
    let now_ms = unix_timestamp_ms();

    run_ledger(state, ledger, true, |data| {
        let author_ids: Vec<&str> = data.posts.iter().map(|p| p.user_id.as_str()).collect();
        let profiles = state.domain_profiles(author_ids, true)?;
        let mut matched: Vec<&CommunityPostRecord> = data
            .posts
            .iter()
            .filter(|p| scope_filter.is_none_or(|sc| p.scope == sc))
            .filter(|p| match vis {
                "hidden" => p.hidden,
                "visible" => !p.hidden,
                _ => true,
            })
            .filter(|p| {
                if search.is_empty() {
                    return true;
                }
                let author_name = profiles
                    .get(&p.user_id)
                    .and_then(|pr| pr.name.as_deref())
                    .unwrap_or("");
                p.title.to_lowercase().contains(&search)
                    || p.text.to_lowercase().contains(&search)
                    || p.target_label.to_lowercase().contains(&search)
                    || author_name.to_lowercase().contains(&search)
            })
            .collect();
        matched.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        matched.truncate(lim);

        let items: Vec<Value> = matched
            .into_iter()
            .map(|p| {
                let prof = profiles.get(&p.user_id);
                let reply_count = data
                    .post_replies
                    .iter()
                    .filter(|r| r.post_id == p.id)
                    .count();
                let excerpt: String = p.text.chars().take(160).collect();
                json!({
                    "id": p.id,
                    "scope": p.scope,
                    "targetId": p.target_id,
                    "targetLabel": p.target_label,
                    "kind": p.kind,
                    "title": p.title,
                    "excerpt": excerpt,
                    "imageCount": p.images.len(),
                    "hidden": p.hidden,
                    "createdAt": format_iso8601_utc(p.created_at_ms),
                    "author": {
                        "id": p.user_id,
                        "name": prof.and_then(|pr| pr.name.as_deref()),
                        "email": prof.and_then(|pr| pr.email.as_deref()),
                    },
                    "replyCount": reply_count,
                })
            })
            .collect();

        Ok(json!({
            "items": items,
            "meta": {
                "limit": lim,
                "visibility": vis,
                "scope": scope_filter.unwrap_or("all"),
                "generatedAt": format_iso8601_utc(now_ms),
            }
        }))
    })
}

#[allow(dead_code)]
pub(in crate::routes) fn admin_delete_post(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    post_id: &str,
) -> Result<Value, ApiError> {
    if post_id.trim().is_empty() {
        return Err(ApiError::new(400, json!({ "error": "postId가 필요해요." })));
    }
    let now_ms = unix_timestamp_ms();
    run_ledger(state, ledger, false, |data| {
        let before = data.posts.len();
        data.posts.retain(|p| p.id != post_id);
        if data.posts.len() == before {
            return Err(ApiError::new(
                400,
                json!({ "error": "대상 게시물을 찾을 수 없어요." }),
            ));
        }
        data.post_replies.retain(|r| r.post_id != post_id);
        data.post_likes.retain(|l| l.post_id != post_id);
        data.post_reports.retain(|rep| rep.post_id != post_id);
        detach_post_attachments_on_delete(data, runtime, post_id, now_ms);
        Ok(json!({ "ok": true, "id": post_id }))
    })
}

#[allow(dead_code)]
pub(in crate::routes) fn admin_clear_post_attachments(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    post_id: &str,
) -> Result<Value, ApiError> {
    if post_id.trim().is_empty() {
        return Err(ApiError::new(400, json!({ "error": "postId가 필요해요." })));
    }
    let now_ms = unix_timestamp_ms();
    run_ledger(state, ledger, false, |data| {
        let Some(post) = data.posts.iter_mut().find(|p| p.id == post_id) else {
            return Err(ApiError::new(
                400,
                json!({ "error": "대상 게시물을 찾을 수 없어요." }),
            ));
        };
        post.images.clear();
        detach_post_attachments_on_delete(data, runtime, post_id, now_ms);
        Ok(json!({ "ok": true, "id": post_id, "imageCount": 0 }))
    })
}

#[allow(dead_code)]
pub(in crate::routes) fn admin_list_reports(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    status: Option<&str>,
    limit: Option<usize>,
) -> Result<Value, ApiError> {
    let lim = clamp_admin_limit(limit);
    let status_filter = status
        .map(str::trim)
        .filter(|s| matches!(*s, "pending" | "resolved" | "dismissed" | "all"))
        .unwrap_or("pending");
    run_ledger(state, ledger, true, |data| {
        let mut matched: Vec<&CommunityPostReportRecord> = data
            .post_reports
            .iter()
            .filter(|r| status_filter == "all" || r.status == status_filter)
            .collect();
        matched.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        matched.truncate(lim);
        let ids: Vec<&str> = matched.iter().map(|r| r.user_id.as_str()).collect();
        let profiles = state.domain_profiles(ids, true)?;

        let items: Vec<Value> = matched
            .into_iter()
            .map(|r| {
                let prof = profiles.get(&r.user_id);
                let post = data.posts.iter().find(|p| p.id == r.post_id);
                let details = post.and_then(|p| {
                    let parts: Vec<&str> = [p.title.as_str(), p.target_label.as_str()]
                        .into_iter()
                        .filter(|s| !s.is_empty())
                        .collect();
                    (!parts.is_empty()).then(|| parts.join(" · "))
                });
                json!({
                    "id": format!("fanpost:{}:{}", r.post_id, r.user_id),
                    "reporterId": r.user_id,
                    "reporterName": prof.and_then(|pr| pr.name.as_deref()),
                    "reporterEmail": prof.and_then(|pr| pr.email.as_deref()),
                    "targetType": "fan_post",
                    "targetId": r.post_id,
                    "reason": r.reason,
                    "details": details,
                    "status": r.status,
                    "resolutionNote": r.resolution_note,
                    "createdAt": format_iso8601_utc(r.created_at_ms),
                })
            })
            .collect();
        Ok(json!({ "items": items }))
    })
}

#[allow(dead_code)]
pub(in crate::routes) fn admin_resolve_report(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    actor_id: &str,
    report_id: &str,
    action: &str,
    note: Option<&str>,
) -> Result<Value, ApiError> {
    let next_status = match action {
        "resolve" => "resolved",
        "dismiss" => "dismissed",
        _ => {
            return Err(ApiError::new(
                400,
                json!({ "error": "신고 처리 동작은 resolve 또는 dismiss여야 해요." }),
            ));
        }
    };
    let rest = report_id.strip_prefix("fanpost:").unwrap_or(report_id);
    let Some((post_id, reporter_id)) = rest.rsplit_once(':') else {
        return Err(ApiError::new(
            400,
            json!({ "error": "신고 식별자가 올바르지 않아요." }),
        ));
    };
    if post_id.is_empty() || reporter_id.is_empty() {
        return Err(ApiError::new(
            400,
            json!({ "error": "신고 식별자가 올바르지 않아요." }),
        ));
    }
    let normalized_note: String = note.unwrap_or("").trim().chars().take(500).collect();
    let now_ms = unix_timestamp_ms();

    run_ledger(state, ledger, false, |data| {
        let Some(rep) = data
            .post_reports
            .iter_mut()
            .find(|r| r.post_id == post_id && r.user_id == reporter_id)
        else {
            return Err(ApiError::new(
                400,
                json!({ "error": "게시글 신고를 찾을 수 없어요." }),
            ));
        };
        if rep.status != "pending" {
            return Err(ApiError::conflict(
                "report_already_processed",
                "신고가 이미 처리되었습니다. 최신 목록을 확인해 주세요.",
                None,
            ));
        }
        rep.status = next_status.to_string();
        rep.resolved_by = Some(actor_id.to_string());
        rep.resolved_at_ms = Some(now_ms);
        rep.resolution_note = Some(normalized_note);
        Ok(json!({
            "ok": true,
            "reportId": report_id,
            "status": next_status,
        }))
    })
}

#[allow(dead_code)]
pub(in crate::routes) fn admin_list_moderation_comments(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    q: Option<&str>,
    limit: Option<usize>,
) -> Result<Value, ApiError> {
    let lim = clamp_admin_limit(limit);
    let search = q.map(|s| s.trim().to_lowercase()).unwrap_or_default();
    run_ledger(state, ledger, true, |data| {
        let mut matched: Vec<&CommunityPostReplyRecord> = data
            .post_replies
            .iter()
            .filter(|r| search.is_empty() || r.text.to_lowercase().contains(&search))
            .collect();
        matched.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        matched.truncate(lim);
        let ids: Vec<&str> = matched.iter().map(|r| r.user_id.as_str()).collect();
        let profiles = state.domain_profiles(ids, true)?;
        let items: Vec<Value> = matched
            .into_iter()
            .map(|r| {
                let prof = profiles.get(&r.user_id);
                json!({
                    "id": r.id,
                    "postId": r.post_id,
                    "userId": r.user_id,
                    "text": r.text,
                    "createdAt": format_iso8601_utc(r.created_at_ms),
                    "authorName": prof.and_then(|pr| pr.name.as_deref()),
                    "authorEmail": prof.and_then(|pr| pr.email.as_deref()),
                })
            })
            .collect();
        Ok(json!({ "items": items }))
    })
}

#[allow(dead_code)]
pub(in crate::routes) fn admin_list_moderation_reviews(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    q: Option<&str>,
    limit: Option<usize>,
) -> Result<Value, ApiError> {
    let lim = clamp_admin_limit(limit);
    let search = q.map(|s| s.trim().to_lowercase()).unwrap_or_default();
    run_ledger(state, ledger, true, |data| {
        let mut matched: Vec<&CommunityReviewRecord> = data
            .reviews
            .iter()
            .filter(|r| search.is_empty() || r.text.to_lowercase().contains(&search))
            .collect();
        matched.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        matched.truncate(lim);
        let ids: Vec<&str> = matched.iter().map(|r| r.user_id.as_str()).collect();
        let profiles = state.domain_profiles(ids, true)?;
        let items: Vec<Value> = matched
            .into_iter()
            .map(|r| {
                let prof = profiles.get(&r.user_id);
                json!({
                    "id": r.id,
                    "titleId": r.title_id,
                    "userId": r.user_id,
                    "text": r.text,
                    "hidden": r.hidden,
                    "createdAt": format_iso8601_utc(r.created_at_ms),
                    "authorName": prof.and_then(|pr| pr.name.as_deref()),
                    "authorEmail": prof.and_then(|pr| pr.email.as_deref()),
                })
            })
            .collect();
        Ok(json!({ "items": items }))
    })
}

#[allow(dead_code)]
pub(in crate::routes) fn admin_set_content_visibility(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    target_type: &str,
    target_id: &str,
    hidden: bool,
) -> Result<Value, ApiError> {
    run_ledger(state, ledger, false, |data| match target_type {
        "fan_post" => {
            let Some(post) = data.posts.iter_mut().find(|p| p.id == target_id) else {
                return Err(ApiError::new(
                    400,
                    json!({ "error": "대상 게시물을 찾을 수 없어요." }),
                ));
            };
            post.hidden = hidden;
            Ok(json!({ "ok": true, "id": target_id, "hidden": hidden }))
        }
        "review" => {
            let Some(rv) = data.reviews.iter_mut().find(|r| r.id == target_id) else {
                return Err(ApiError::new(
                    400,
                    json!({ "error": "대상 게시물을 찾을 수 없어요." }),
                ));
            };
            rv.hidden = hidden;
            Ok(json!({ "ok": true, "id": target_id, "hidden": hidden }))
        }
        _ => Err(ApiError::new(
            400,
            json!({ "error": "지원하지 않는 콘텐츠 타입이에요." }),
        )),
    })
}
