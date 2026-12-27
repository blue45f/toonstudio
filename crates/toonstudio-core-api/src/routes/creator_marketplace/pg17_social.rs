#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 소셜(7) 및 스태프 후기 큐레이션(2) PG17 직접 읽기/쓰기 핸들러.

use std::collections::HashSet;

use serde_json::Value;

use super::pg17::{
    map_pg_rw_err, optional_viewer_id, require_pg17_active_actor, require_pg17_staff_actor,
    MarketRoute,
};
use super::review_attachments::require_photos_enabled;
use super::social_projection::{negotiate_representation, set_vary_accept};
use super::types::{
    ATTACHMENT_MAX_COUNT, COMMENT_MAX_CHARS, REVIEW_CONTENT_MAX_CHARS, REVIEW_MAX_TAGS,
    REVIEW_ROLE_MAX_CHARS, REVIEW_TAG_MAX_CHARS, REVIEW_TITLE_MAX_CHARS,
};
use super::{
    parse_strict_json_object, private_no_store_json, require_uuid_param,
    CreatorMarketplaceAttachmentRuntime,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::creator_marketplace::{
    self as pg_market, review_attachments as pg_att, review_curation as pg_cur, social as pg_soc,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::routes::me_validation::is_valid_uuid;
use crate::security_middleware::{ApiError, RequestContext};

fn pg_rep_from_req(
    req: &HttpRequest,
    runtime: &CreatorMarketplaceAttachmentRuntime,
) -> pg_soc::SocialRepresentation {
    let rep = negotiate_representation(req);
    pg_soc::SocialRepresentation {
        include_purchase_verification: rep.include_purchase_verification,
        include_review_photos: rep.include_review_photos && runtime.photos_enabled(),
        include_review_curation: rep.include_review_curation,
    }
}

fn social_resp(status: u16, val: &Value) -> HttpResponse {
    let mut res = private_no_store_json(status, val);
    set_vary_accept(&mut res);
    res
}

fn parse_review_body(
    req: &HttpRequest,
) -> Result<(pg_soc::UpsertMarketReviewInput, Option<Vec<String>>), ApiError> {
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
        .map(|r| r as i32)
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
                let norm = id.to_ascii_lowercase();
                if !seen.insert(norm.clone()) {
                    return Err(ApiError::bad_request("같은 사진은 한 번만 첨부할 수 있어요."));
                }
                ids.push(norm);
            }
            Some(ids)
        }
        _ => return Err(ApiError::bad_request("attachmentIds는 배열이어야 해요.")),
    };
    Ok((
        pg_soc::UpsertMarketReviewInput {
            rating,
            title,
            content,
            role_tag,
            tags,
        },
        attachment_ids,
    ))
}

pub(super) fn dispatch(
    pool: &PgRwPool,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    route: MarketRoute<'_>,
) -> Result<HttpResponse, ApiError> {
    match route {
        MarketRoute::GetSocial(raw_id) => {
            let id = require_uuid_param(raw_id, "id")?;
            let rep = pg_rep_from_req(req, runtime);
            let val = pg_soc::get_social_page(pool, &id, optional_viewer_id(ctx), rep)
                .map_err(map_pg_rw_err)?;
            Ok(social_resp(200, &val))
        }
        MarketRoute::CreateComment(raw_id) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let body = parse_strict_json_object(req)?;
            if body.keys().any(|k| !matches!(k.as_str(), "parentId" | "content")) {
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
            let rep = pg_rep_from_req(req, runtime);
            let val = pg_soc::create_comment(pool, &id, &uid, parent_id.as_deref(), &content, rep)
                .map_err(map_pg_rw_err)?;
            Ok(social_resp(201, &val))
        }
        MarketRoute::DeleteComment(raw_id, raw_cid) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let cid = require_uuid_param(raw_cid, "commentId")?;
            let rep = pg_rep_from_req(req, runtime);
            let val = pg_soc::delete_comment(pool, &id, &cid, &uid, rep).map_err(map_pg_rw_err)?;
            Ok(social_resp(200, &val))
        }
        MarketRoute::ToggleCommentLike(raw_id, raw_cid) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let cid = require_uuid_param(raw_cid, "commentId")?;
            let rep = pg_rep_from_req(req, runtime);
            let val = pg_soc::toggle_comment_like(pool, &id, &cid, &uid, rep)
                .map_err(map_pg_rw_err)?;
            Ok(social_resp(201, &val))
        }
        MarketRoute::UpsertReview(raw_id) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let (input, attachment_ids) = parse_review_body(req)?;
            let rep = pg_rep_from_req(req, runtime);
            let val = if let Some(att_ids) = attachment_ids {
                require_photos_enabled(runtime)?;
                pool.with_rw_tx(move |tx| {
                    Box::pin(async move {
                        pg_market::require_active_actor_tx(tx, &uid).await?;
                        let client = PgRwClient::Tx(tx);
                        let res_row = client
                            .query_opt(pg_soc::SELECT_PUBLIC_VISIBLE_RESOURCE_SQL, &[&id])
                            .await
                            .map_err(pg_market::map_market_pg_error)?
                            .ok_or_else(|| PgRwError::NotFound("공유 리소스를 찾을 수 없어요.".into()))?;
                        let pub_id: String = res_row.try_get(1).map_err(pg_market::decode_err)?;
                        let pkg_id: String = res_row.try_get(2).map_err(pg_market::decode_err)?;
                        let scope = pg_att::ReviewAttachmentScope {
                            title_id: pg_soc::social_thread_id(&pub_id, &pkg_id),
                            resource_id: id.clone(),
                        };
                        let review_id =
                            pg_soc::upsert_review_in_client(&client, &id, &uid, &input).await?;
                        pg_att::bind_attachments_in_client(&client, &scope, &uid, &review_id, &att_ids)
                            .await?;
                        pg_soc::build_social_page_in_client(&client, &id, Some(&uid), rep).await
                    })
                })
                .map_err(map_pg_rw_err)?
            } else {
                let (_rid, page) = pg_soc::upsert_review(pool, &id, &uid, &input, rep)
                    .map_err(map_pg_rw_err)?;
                page
            };
            Ok(social_resp(200, &val))
        }
        MarketRoute::DeleteReview(raw_id) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let rep = pg_rep_from_req(req, runtime);
            let val = pg_soc::delete_review(pool, &id, &uid, rep).map_err(map_pg_rw_err)?;
            Ok(social_resp(200, &val))
        }
        MarketRoute::ToggleReviewHelpful(raw_id, raw_rid) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let rid = require_uuid_param(raw_rid, "reviewId")?;
            let rep = pg_rep_from_req(req, runtime);
            let val = pg_soc::toggle_review_helpful(pool, &id, &rid, &uid, rep)
                .map_err(map_pg_rw_err)?;
            Ok(social_resp(201, &val))
        }
        MarketRoute::GetReviewCuration(raw_review_id) => {
            let uid = require_pg17_staff_actor(
                pool,
                ctx,
                Some(pg_cur::ERR_CURATION_FORBIDDEN),
                "관리자만 마켓 후기 노출을 조정할 수 있어요.",
            )?;
            let rid = pg_cur::validate_review_id(raw_review_id).map_err(map_pg_rw_err)?;
            let state = pg_cur::get_review_curation(pool, Some(&uid), &rid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &state.to_admin_json()))
        }
        MarketRoute::SetReviewCuration(raw_review_id) => {
            let uid = require_pg17_staff_actor(
                pool,
                ctx,
                Some(pg_cur::ERR_CURATION_FORBIDDEN),
                "관리자만 마켓 후기 노출을 조정할 수 있어요.",
            )?;
            let rid = pg_cur::validate_review_id(raw_review_id).map_err(map_pg_rw_err)?;
            let body = parse_strict_json_object(req)?;
            if body.len() != 3
                || body
                    .keys()
                    .any(|k| !matches!(k.as_str(), "placement" | "expectedRevision" | "reason"))
            {
                return Err(ApiError::new(
                    400,
                    serde_json::json!({
                        "statusCode": 400,
                        "error": "Bad Request",
                        "code": pg_cur::ERR_CURATION_INVALID_INPUT,
                        "message": "후기 큐레이션 입력이 올바르지 않아요.",
                    }),
                ));
            }
            let placement = body
                .get("placement")
                .and_then(Value::as_str)
                .filter(|p| pg_cur::CURATION_PLACEMENTS.contains(p))
                .ok_or_else(|| {
                    ApiError::new(
                        400,
                        serde_json::json!({
                            "statusCode": 400,
                            "error": "Bad Request",
                            "code": pg_cur::ERR_CURATION_INVALID_INPUT,
                            "message": "placement는 featured, normal, deprioritized 중 하나여야 해요.",
                        }),
                    )
                })?
                .to_string();
            let expected_revision = body
                .get("expectedRevision")
                .and_then(Value::as_u64)
                .and_then(|v| i32::try_from(v).ok())
                .filter(|&v| (0..=pg_cur::CURATION_MAX_REVISION).contains(&v))
                .ok_or_else(|| {
                    ApiError::new(
                        400,
                        serde_json::json!({
                            "statusCode": 400,
                            "error": "Bad Request",
                            "code": pg_cur::ERR_CURATION_INVALID_INPUT,
                            "message": "expectedRevision 값이 올바르지 않아요.",
                        }),
                    )
                })?;
            let reason = body
                .get("reason")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= pg_cur::CURATION_REASON_MAX_CHARS)
                .ok_or_else(|| {
                    ApiError::new(
                        400,
                        serde_json::json!({
                            "statusCode": 400,
                            "error": "Bad Request",
                            "code": pg_cur::ERR_CURATION_INVALID_INPUT,
                            "message": "사유는 1~1000자여야 해요.",
                        }),
                    )
                })?
                .to_string();
            let input = pg_cur::SetReviewCurationInput {
                placement,
                expected_revision,
                reason,
            };
            let state = pg_cur::set_review_curation(pool, Some(&uid), &rid, &input)
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &state.to_admin_json()))
        }
        _ => Err(ApiError::not_found("지원하지 않는 마켓 경로예요.")),
    }
}
