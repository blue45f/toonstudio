#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 소셜(7개) 및 스태프 후기 큐레이션(2개) 요청 핸들러.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::Value;

pub use super::review_curation::{handle_get_review_curation, handle_set_review_curation};
use super::resources_catalog::find_public_visible_resource;
use super::review_attachments::{bind_attachments_in_ledger, retire_review_attachments};
use super::social_projection::{
    assert_review_eligible, build_social_page_json, negotiate_representation, set_vary_accept,
    SocialRepresentation,
};
use super::types::{
    package_thread_id, service_unavailable_code, MarketCommentRecord, MarketReviewRecord,
    ATTACHMENT_MAX_COUNT, COMMENT_MAX_CHARS, REVIEW_CONTENT_MAX_CHARS, REVIEW_MAX_TAGS,
    REVIEW_ROLE_MAX_CHARS, REVIEW_TAG_MAX_CHARS, REVIEW_TITLE_MAX_CHARS,
};
use super::{
    parse_strict_json_object, private_no_store_json, require_active_actor,
    CreatorMarketplaceAttachmentRuntime, CreatorMarketplaceLedger,
};
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub fn handle_get_social(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    resource_id: &str,
) -> Result<HttpResponse, ApiError> {
    let viewer = state.domain_actor(ctx).ok().flatten();
    let rep = negotiate_representation(req);
    let val = run_ledger(state, ledger, true, |d| {
        build_social_page_json(
            state,
            d,
            runtime,
            resource_id,
            viewer.as_ref().map(|a| a.id.as_str()),
            viewer.as_ref().is_some_and(|a| a.staff()),
            rep,
        )
    })?;
    let mut res = private_no_store_json(200, &val);
    set_vary_accept(&mut res);
    Ok(res)
}

pub fn handle_create_comment(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    resource_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let body = parse_strict_json_object(req)?;
    if body
        .keys()
        .any(|k| !matches!(k.as_str(), "parentId" | "content"))
    {
        return Err(ApiError::bad_request("댓글 요청 형식이 올바르지 않아요."));
    }
    let parent_id = match body.get("parentId") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if !s.trim().is_empty() && s.trim().chars().count() <= 180 => {
            Some(s.trim().to_string())
        }
        _ => return Err(ApiError::bad_request("parentId 형식이 올바르지 않아요.")),
    };
    let content = body
        .get("content")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= COMMENT_MAX_CHARS)
        .ok_or_else(|| ApiError::bad_request("댓글 내용은 1~700자여야 해요."))?
        .to_string();
    let now_ms = unix_timestamp_ms();

    let val = run_ledger(state, ledger, false, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?
            .clone();
        let tid = package_thread_id(&res.publisher_id, &res.package_id);
        if let Some(ref pid) = parent_id {
            let parent = d
                .comments
                .get(pid)
                .filter(|c| c.thread_id == tid)
                .ok_or_else(|| ApiError::not_found("답글 대상 댓글을 찾을 수 없어요."))?;
            if parent.parent_id.is_some() {
                return Err(ApiError::bad_request("답글은 한 단계까지만 작성할 수 있어요."));
            }
            if parent.deleted_at_ms.is_some() {
                return Err(ApiError::bad_request("삭제된 댓글에는 답글을 작성할 수 없어요."));
            }
        }
        let cid = random_uuid_v4();
        d.comments.insert(
            cid.clone(),
            MarketCommentRecord {
                id: cid,
                thread_id: tid,
                parent_id,
                user_id: actor.id.clone(),
                content,
                deleted_at_ms: None,
                created_at_ms: now_ms,
            },
        );
        build_social_page_json(
            state,
            d,
            runtime,
            resource_id,
            Some(&actor.id),
            actor.staff(),
            SocialRepresentation::default(),
        )
    })?;
    Ok(private_no_store_json(201, &val))
}

pub fn handle_delete_comment(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    ctx: &RequestContext,
    resource_id: &str,
    comment_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?
            .clone();
        let tid = package_thread_id(&res.publisher_id, &res.package_id);
        let target = d
            .comments
            .get(comment_id)
            .filter(|c| c.thread_id == tid)
            .cloned()
            .ok_or_else(|| ApiError::not_found("댓글을 찾을 수 없어요."))?;
        if target.deleted_at_ms.is_none() {
            if target.user_id != actor.id && !actor.staff() {
                return Err(ApiError::forbidden("작성자만 댓글을 삭제할 수 있어요."));
            }
            d.comment_likes.remove(comment_id);
            let has_replies = d
                .comments
                .values()
                .any(|c| c.thread_id == tid && c.parent_id.as_deref() == Some(comment_id));
            if has_replies {
                if let Some(c) = d.comments.get_mut(comment_id) {
                    c.content.clear();
                    c.deleted_at_ms = Some(now_ms);
                }
            } else {
                d.comments.remove(comment_id);
            }
        }
        build_social_page_json(
            state,
            d,
            runtime,
            resource_id,
            Some(&actor.id),
            actor.staff(),
            SocialRepresentation::default(),
        )
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_toggle_comment_like(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    ctx: &RequestContext,
    resource_id: &str,
    comment_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let val = run_ledger(state, ledger, false, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?
            .clone();
        let tid = package_thread_id(&res.publisher_id, &res.package_id);
        let valid = d
            .comments
            .get(comment_id)
            .is_some_and(|c| c.thread_id == tid && c.deleted_at_ms.is_none());
        if !valid {
            return Err(ApiError::not_found("댓글을 찾을 수 없어요."));
        }
        let likes = d.comment_likes.entry(comment_id.to_string()).or_default();
        if let Some(pos) = likes.iter().position(|u| u == &actor.id) {
            likes.remove(pos);
        } else {
            likes.push(actor.id.clone());
            likes.sort();
        }
        build_social_page_json(
            state,
            d,
            runtime,
            resource_id,
            Some(&actor.id),
            actor.staff(),
            SocialRepresentation::default(),
        )
    })?;
    Ok(private_no_store_json(201, &val))
}

pub fn handle_upsert_review(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    resource_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let body = parse_strict_json_object(req)?;
    if body.keys().any(|k| {
        !matches!(
            k.as_str(),
            "rating" | "title" | "content" | "roleTag" | "tags" | "attachmentIds"
        )
    }) {
        return Err(ApiError::bad_request("리뷰 요청 형식이 올바르지 않아요."));
    }
    let rating = body
        .get("rating")
        .and_then(Value::as_u64)
        .filter(|&r| (1..=5).contains(&r))
        .map(|r| r as u8)
        .ok_or_else(|| ApiError::bad_request("평점은 1~5 정수여야 해요."))?;
    let title = body
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= REVIEW_TITLE_MAX_CHARS)
        .ok_or_else(|| ApiError::bad_request("리뷰 제목은 1~80자여야 해요."))?
        .to_string();
    let content = body
        .get("content")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= REVIEW_CONTENT_MAX_CHARS)
        .ok_or_else(|| ApiError::bad_request("리뷰 본문은 1~1000자여야 해요."))?
        .to_string();
    let role_tag = match body.get("roleTag") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if s.trim().chars().count() <= REVIEW_ROLE_MAX_CHARS => {
            (!s.trim().is_empty()).then(|| s.trim().to_string())
        }
        _ => return Err(ApiError::bad_request("역할 태그는 40자 이하여야 해요.")),
    };
    let mut tags = Vec::new();
    if let Some(tval) = body.get("tags") {
        let Some(arr) = tval.as_array() else {
            return Err(ApiError::bad_request("태그는 배열이어야 해요."));
        };
        if arr.len() > REVIEW_MAX_TAGS {
            return Err(ApiError::bad_request("태그는 최대 5개까지 지정할 수 있어요."));
        }
        let mut seen = HashSet::new();
        for item in arr {
            let t = item
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= REVIEW_TAG_MAX_CHARS)
                .ok_or_else(|| ApiError::bad_request("태그 형식이 올바르지 않아요."))?;
            if seen.insert(t.to_string()) {
                tags.push(t.to_string());
            }
        }
    }
    let attachment_ids = match body.get("attachmentIds") {
        None => None,
        Some(Value::Array(arr)) => {
            if arr.len() > ATTACHMENT_MAX_COUNT {
                return Err(ApiError::bad_request("사진은 최대 5장까지 첨부할 수 있어요."));
            }
            let mut ids = Vec::with_capacity(arr.len());
            let mut seen = HashSet::new();
            for item in arr {
                let id = item
                    .as_str()
                    .filter(|s| is_valid_uuid(s))
                    .ok_or_else(|| ApiError::bad_request("첨부 식별자는 UUID여야 해요."))?;
                if !seen.insert(id.to_ascii_lowercase()) {
                    return Err(ApiError::bad_request("같은 사진은 한 번만 첨부할 수 있어요."));
                }
                ids.push(id.to_string());
            }
            Some(ids)
        }
        _ => return Err(ApiError::bad_request("attachmentIds는 배열이어야 해요.")),
    };
    let now_ms = unix_timestamp_ms();
    let mut attached_runtime_ids = Vec::new();
    let mut detached_runtime_ids = Vec::new();

    let val = run_ledger(state, ledger, false, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?
            .clone();
        let (qualification, installed_ver) = assert_review_eligible(d, &res, &actor.id)?;
        if attachment_ids.is_some() && !runtime.photos_enabled() {
            return Err(service_unavailable_code(
                "review_photos_unavailable",
                "후기 사진 기능을 현재 사용할 수 없어요.",
            ));
        }
        let tid = package_thread_id(&res.publisher_id, &res.package_id);

        let existing_id = d
            .reviews
            .values()
            .find(|r| r.thread_id == tid && r.user_id == actor.id)
            .map(|r| r.id.clone());
        let review_id = existing_id.unwrap_or_else(random_uuid_v4);

        if let Some(ref att_ids) = attachment_ids {
            let (bound, detached) =
                bind_attachments_in_ledger(d, &tid, &actor.id, &review_id, att_ids, now_ms)?;
            attached_runtime_ids = bound;
            detached_runtime_ids = detached;
        }

        if let Some(existing) = d.reviews.get_mut(&review_id) {
            existing.rating = rating;
            existing.title = title;
            existing.content = content;
            existing.role_tag = role_tag;
            existing.tags = tags;
            existing.qualification = qualification.to_string();
            existing.source_resource_version = res.resource_version.clone();
            existing.installed_resource_version = installed_ver;
            existing.hidden = false;
            existing.updated_at_ms = now_ms;
        } else {
            d.reviews.insert(
                review_id.clone(),
                MarketReviewRecord {
                    id: review_id,
                    thread_id: tid,
                    user_id: actor.id.clone(),
                    rating,
                    title,
                    content,
                    role_tag,
                    tags,
                    qualification: qualification.to_string(),
                    source_resource_version: res.resource_version.clone(),
                    installed_resource_version: installed_ver,
                    hidden: false,
                    created_at_ms: now_ms,
                    updated_at_ms: now_ms,
                },
            );
        }
        build_social_page_json(
            state,
            d,
            runtime,
            resource_id,
            Some(&actor.id),
            actor.staff(),
            SocialRepresentation::default(),
        )
    })?;
    for id in attached_runtime_ids {
        runtime.mark_attached(&id);
    }
    for old_id in detached_runtime_ids {
        runtime.remove_bytes(&old_id);
    }
    Ok(private_no_store_json(200, &val))
}

pub fn handle_delete_review(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    ctx: &RequestContext,
    resource_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let now_ms = unix_timestamp_ms();
    let mut retired_runtime_ids = Vec::new();
    let val = run_ledger(state, ledger, false, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?
            .clone();
        let tid = package_thread_id(&res.publisher_id, &res.package_id);
        let review_id = d
            .reviews
            .values()
            .find(|r| r.thread_id == tid && r.user_id == actor.id)
            .map(|r| r.id.clone())
            .ok_or_else(|| ApiError::not_found("내 리뷰를 찾을 수 없어요."))?;
        d.review_helpful.remove(&review_id);
        d.review_curations.remove(&review_id);
        d.reviews.remove(&review_id);
        retired_runtime_ids = retire_review_attachments(d, &review_id, now_ms);
        build_social_page_json(
            state,
            d,
            runtime,
            resource_id,
            Some(&actor.id),
            actor.staff(),
            SocialRepresentation::default(),
        )
    })?;
    for id in retired_runtime_ids {
        runtime.remove_bytes(&id);
    }
    Ok(private_no_store_json(200, &val))
}

pub fn handle_toggle_review_helpful(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    ctx: &RequestContext,
    resource_id: &str,
    review_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let val = run_ledger(state, ledger, false, |d| {
        let pub_ids: Vec<&str> = d
            .resources
            .get(resource_id)
            .map(|r| vec![r.publisher_id.as_str()])
            .unwrap_or_default();
        let profiles = state.domain_profiles(pub_ids, false)?;
        let res = find_public_visible_resource(d, &profiles, resource_id)
            .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?
            .clone();
        let tid = package_thread_id(&res.publisher_id, &res.package_id);
        let review = d
            .reviews
            .get(review_id)
            .filter(|r| r.thread_id == tid && !r.hidden)
            .cloned()
            .ok_or_else(|| ApiError::not_found("리뷰를 찾을 수 없어요."))?;
        if review.user_id == actor.id {
            return Err(ApiError::forbidden(
                "자신의 리뷰에는 도움 반응을 남길 수 없어요.",
            ));
        }
        let voters = d.review_helpful.entry(review_id.to_string()).or_default();
        if let Some(pos) = voters.iter().position(|u| u == &actor.id) {
            voters.remove(pos);
        } else {
            voters.push(actor.id.clone());
            voters.sort();
        }
        build_social_page_json(
            state,
            d,
            runtime,
            resource_id,
            Some(&actor.id),
            actor.staff(),
            SocialRepresentation::default(),
        )
    })?;
    Ok(private_no_store_json(201, &val))
}
