#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 34개 라우트 PostgreSQL 17 직접 읽기/쓰기 디스패처 및 공통 오류/인증 어댑터.
//! - `state.pg_rw` 미연결 시 `503 DATABASE_UNAVAILABLE`(`private, no-store, max-age=0`)로 fail-closed 한다.
//! - 인메모리 원장 폴백을 절대 사용하지 않으며 원시 SQL·SQLSTATE·objectPath·bucket·paymentKey를 노출하지 않는다.

use serde_json::{json, Value};

use super::{
    pg17_attachments, pg17_catalog_publish, pg17_social, split_subpath,
    CreatorMarketplaceAttachmentRuntime, CACHE_PRIVATE_NO_STORE,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator_marketplace::{
    self as pg_market, recommendations as pg_rec, review_curation as pg_cur,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

pub(super) const DOMAIN: &str = "creator-marketplace";
pub(super) const PUBLIC_RESOURCE_CACHE_CONTROL: &str =
    "public, max-age=30, s-maxage=180, stale-while-revalidate=600, stale-if-error=86400";
pub(super) const VARY_AUTH_HEADERS: &str = "Authorization, Cookie, X-User-Id";

const SAFE_CODE_PREFIXES: &[&str] = &[
    "creator_marketplace_",
    "review_attachment_",
    "review_photo_",
    "market_review_",
    "MARKET_AI_",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum MarketRoute<'a> {
    // Group A & F: /resources (15)
    ListPublic,
    Publish,
    Recommendations,
    ListModeration,
    DismissOrphanReport(&'a str),
    ListMine,
    ListOwnedHeads,
    ListOwnedHistory,
    GetIdentity(&'a str),
    GetPublicHistory(&'a str),
    GetById(&'a str),
    DeleteOwned(&'a str),
    Report(&'a str),
    RelistOwned(&'a str),
    ModerateResource(&'a str),
    // Group C: /resources/:id/social, comments, reviews (7)
    GetSocial(&'a str),
    CreateComment(&'a str),
    DeleteComment(&'a str, &'a str),
    ToggleCommentLike(&'a str, &'a str),
    UpsertReview(&'a str),
    DeleteReview(&'a str),
    ToggleReviewHelpful(&'a str, &'a str),
    // Group E: /resources/:id/review-attachments, photo-reviews (5)
    CreateAttachmentIntent(&'a str),
    UploadAttachmentContent(&'a str, &'a str),
    DeleteAttachment(&'a str, &'a str),
    GetAttachmentContent(&'a str, &'a str),
    ListPhotoReviews(&'a str),
    // Group B: /library (5)
    ListLibrary,
    ResolveAcquisitionTarget(&'a str),
    Acquire(&'a str),
    ConfirmStudioInstall(&'a str),
    SetLibraryArchived(&'a str),
    // Group D: /reviews/:reviewId/curation (2)
    GetReviewCuration(&'a str),
    SetReviewCuration(&'a str),
}

pub(super) fn match_route<'a>(
    method: &HttpMethod,
    low: &[&str],
    orig: &[&'a str],
) -> Option<MarketRoute<'a>> {
    use HttpMethod::{Delete, Get, Head, Patch, Post, Put};
    use MarketRoute as R;
    match (method, low) {
        (Get | Head, ["resources"]) => Some(R::ListPublic),
        (Post, ["resources"]) => Some(R::Publish),
        (Post, ["resources", "recommendations"]) => Some(R::Recommendations),
        (Get | Head, ["resources", "moderation"]) => Some(R::ListModeration),
        (Patch, ["resources", "moderation", "reports", _]) => Some(R::DismissOrphanReport(orig[3])),
        (Get | Head, ["resources", "mine"]) => Some(R::ListMine),
        (Get | Head, ["resources", "mine", "heads"]) => Some(R::ListOwnedHeads),
        (Get | Head, ["resources", "mine", "history"]) => Some(R::ListOwnedHistory),
        (Get | Head, ["resources", "identity", _]) => Some(R::GetIdentity(orig[2])),
        (Get | Head, ["resources", "history", _]) => Some(R::GetPublicHistory(orig[2])),
        (Get | Head, ["resources", _]) => Some(R::GetById(orig[1])),
        (Delete, ["resources", _]) => Some(R::DeleteOwned(orig[1])),
        (Post, ["resources", _, "report"]) => Some(R::Report(orig[1])),
        (Post, ["resources", _, "relist"]) => Some(R::RelistOwned(orig[1])),
        (Patch, ["resources", _, "moderation"]) => Some(R::ModerateResource(orig[1])),

        (Get | Head, ["resources", _, "social"]) => Some(R::GetSocial(orig[1])),
        (Post, ["resources", _, "comments"]) => Some(R::CreateComment(orig[1])),
        (Delete, ["resources", _, "comments", _]) => Some(R::DeleteComment(orig[1], orig[3])),
        (Post, ["resources", _, "comments", _, "like"]) => {
            Some(R::ToggleCommentLike(orig[1], orig[3]))
        }
        (Put, ["resources", _, "review"]) => Some(R::UpsertReview(orig[1])),
        (Delete, ["resources", _, "review"]) => Some(R::DeleteReview(orig[1])),
        (Post, ["resources", _, "reviews", _, "helpful"]) => {
            Some(R::ToggleReviewHelpful(orig[1], orig[3]))
        }

        (Post, ["resources", _, "review-attachments", "intents"]) => {
            Some(R::CreateAttachmentIntent(orig[1]))
        }
        (Put, ["resources", _, "review-attachments", _, "content"]) => {
            Some(R::UploadAttachmentContent(orig[1], orig[3]))
        }
        (Delete, ["resources", _, "review-attachments", _]) => {
            Some(R::DeleteAttachment(orig[1], orig[3]))
        }
        (Get | Head, ["resources", _, "review-attachments", _, "content"]) => {
            Some(R::GetAttachmentContent(orig[1], orig[3]))
        }
        (Get | Head, ["resources", _, "photo-reviews"]) => Some(R::ListPhotoReviews(orig[1])),

        (Get | Head, ["library"]) => Some(R::ListLibrary),
        (Get | Head, ["library", "acquisition-target", _]) => {
            Some(R::ResolveAcquisitionTarget(orig[2]))
        }
        (Post, ["library", "acquisitions", _]) => Some(R::Acquire(orig[2])),
        (Post, ["library", "install-confirmations", _]) => Some(R::ConfirmStudioInstall(orig[2])),
        (Patch, ["library", _]) => Some(R::SetLibraryArchived(orig[1])),

        (Get | Head, ["reviews", _, "curation"]) => Some(R::GetReviewCuration(orig[1])),
        (Patch, ["reviews", _, "curation"]) => Some(R::SetReviewCuration(orig[1])),
        _ => None,
    }
}

pub(super) fn handle(
    state: &CoreState,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some((low, orig)) = split_subpath(req) else {
        return Ok(None);
    };
    let low_refs: Vec<&str> = low.iter().map(String::as_str).collect();
    let Some(route) = match_route(&req.method, &low_refs, &orig) else {
        return Ok(None);
    };
    let pool = require_pg_pool(state)?;
    dispatch(state, pool, runtime, req, ctx, route)
        .map(Some)
        .map_err(private_no_store_err)
}

fn dispatch(
    state: &CoreState,
    pool: &PgRwPool,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    route: MarketRoute<'_>,
) -> Result<HttpResponse, ApiError> {
    match route {
        MarketRoute::ListPublic
        | MarketRoute::Publish
        | MarketRoute::Recommendations
        | MarketRoute::ListModeration
        | MarketRoute::DismissOrphanReport(_)
        | MarketRoute::ListMine
        | MarketRoute::ListOwnedHeads
        | MarketRoute::ListOwnedHistory
        | MarketRoute::GetIdentity(_)
        | MarketRoute::GetPublicHistory(_)
        | MarketRoute::GetById(_)
        | MarketRoute::DeleteOwned(_)
        | MarketRoute::Report(_)
        | MarketRoute::RelistOwned(_)
        | MarketRoute::ModerateResource(_)
        | MarketRoute::ListLibrary
        | MarketRoute::ResolveAcquisitionTarget(_)
        | MarketRoute::Acquire(_)
        | MarketRoute::ConfirmStudioInstall(_)
        | MarketRoute::SetLibraryArchived(_) => {
            pg17_catalog_publish::dispatch(pool, req, ctx, route)
        }
        MarketRoute::GetSocial(_)
        | MarketRoute::CreateComment(_)
        | MarketRoute::DeleteComment(_, _)
        | MarketRoute::ToggleCommentLike(_, _)
        | MarketRoute::UpsertReview(_)
        | MarketRoute::DeleteReview(_)
        | MarketRoute::ToggleReviewHelpful(_, _)
        | MarketRoute::GetReviewCuration(_)
        | MarketRoute::SetReviewCuration(_) => {
            pg17_social::dispatch(pool, runtime, req, ctx, route)
        }
        MarketRoute::CreateAttachmentIntent(_)
        | MarketRoute::UploadAttachmentContent(_, _)
        | MarketRoute::DeleteAttachment(_, _)
        | MarketRoute::GetAttachmentContent(_, _)
        | MarketRoute::ListPhotoReviews(_) => {
            pg17_attachments::dispatch(state, pool, runtime, req, ctx, route)
        }
    }
}

pub(super) fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_PRIVATE_NO_STORE.into()));
    err
}

pub(super) fn require_pg_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| private_no_store_err(database_unavailable_503(DOMAIN)))
}

pub(super) fn optional_viewer_id(ctx: &RequestContext) -> Option<&str> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.trim())
        .filter(|id| !id.is_empty() && !id.contains('\0'))
}

pub(super) fn require_pg17_user_403(ctx: &RequestContext) -> Result<String, ApiError> {
    optional_viewer_id(ctx)
        .map(str::to_string)
        .ok_or_else(|| private_no_store_err(ApiError::forbidden(pg_market::LOGIN_REQUIRED_MSG)))
}

pub(super) fn require_pg17_user_401(
    ctx: &RequestContext,
    code: &str,
    msg: &str,
) -> Result<String, ApiError> {
    optional_viewer_id(ctx)
        .map(str::to_string)
        .ok_or_else(|| private_no_store_err(ApiError::unauthorized(Some(code), msg)))
}

pub(super) fn require_pg17_active_actor(
    pool: &PgRwPool,
    ctx: &RequestContext,
) -> Result<String, ApiError> {
    let uid = require_pg17_user_403(ctx)?;
    let check = uid.clone();
    pool.with_query_client(move |client| {
        Box::pin(async move { pg_market::require_active_actor(&client, &check).await })
    })
    .map_err(map_pg_rw_err)
}

pub(super) fn require_pg17_staff_actor(
    pool: &PgRwPool,
    ctx: &RequestContext,
    forbidden_code: Option<&str>,
    forbidden_msg: &str,
) -> Result<String, ApiError> {
    let forbidden = || match forbidden_code {
        Some(code) => private_no_store_err(ApiError::new(
            403,
            json!({
                "statusCode": 403,
                "error": "Forbidden",
                "code": code,
                "message": forbidden_msg,
            }),
        )),
        None => private_no_store_err(ApiError::forbidden(forbidden_msg)),
    };
    let uid = optional_viewer_id(ctx)
        .map(str::to_string)
        .ok_or_else(forbidden)?;
    let check = uid.clone();
    pool.with_query_client(move |client| {
        Box::pin(async move { pg_market::require_staff_actor(&client, &check).await })
    })
    .map_err(|err| match err {
        PgRwError::Forbidden(_) | PgRwError::Unauthorized(_) => forbidden(),
        other => map_pg_rw_err(other),
    })
}

pub(super) fn coded_err(status: u16, error: &str, code: &str, message: &str) -> ApiError {
    private_no_store_err(ApiError::new(
        status,
        json!({
            "statusCode": status,
            "error": error,
            "code": code,
            "message": message,
        }),
    ))
}

fn has_sensitive_fragment(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    [
        "postgres://",
        "postgresql://",
        "sqlstate",
        "detail:",
        "key (",
        "select ",
        "insert ",
        "update ",
        "delete ",
        "objectpath",
        "bucket",
        "providerid",
        "paymentkey",
        "leasetoken",
        "market-review-images/",
        "database error",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

fn redact_msg<'a>(raw: &'a str, fallback: &'a str) -> &'a str {
    let trimmed = raw.trim();
    if trimmed.is_empty() || has_sensitive_fragment(trimmed) {
        fallback
    } else {
        trimmed
    }
}

fn split_coded_msg(raw: &str) -> Option<(&str, &str)> {
    let (code, rest) = raw.split_once(':')?;
    let code = code.trim();
    let msg = rest.trim();
    if SAFE_CODE_PREFIXES.iter().any(|p| code.starts_with(p))
        && !code.contains(char::is_whitespace)
        && !msg.is_empty()
        && !has_sensitive_fragment(msg)
    {
        Some((code, msg))
    } else {
        None
    }
}

fn safe_conflict_details(details: Option<Value>) -> Option<Value> {
    let Value::Object(map) = details? else {
        return None;
    };
    let mut safe = serde_json::Map::new();
    for key in ["currentRevision"] {
        if let Some(val) = map.get(key) {
            if val.is_number() {
                safe.insert(key.to_string(), val.clone());
            }
        }
    }
    (!safe.is_empty()).then_some(Value::Object(safe))
}

pub(super) fn map_pg_rw_err(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => {
            ApiError::unauthorized(None, redact_msg(&m, pg_market::LOGIN_REQUIRED_MSG))
        }
        PgRwError::Forbidden(m) if m == pg_cur::ERR_CURATION_FORBIDDEN => coded_err(
            403,
            "Forbidden",
            pg_cur::ERR_CURATION_FORBIDDEN,
            "관리자만 마켓 후기 노출을 조정할 수 있어요.",
        ),
        PgRwError::Forbidden(m) if m == "review_attachment_account_unavailable" => coded_err(
            403,
            "Forbidden",
            "review_attachment_account_unavailable",
            "활성화된 계정으로만 후기 사진을 등록할 수 있어요.",
        ),
        PgRwError::Forbidden(m) => {
            ApiError::forbidden(redact_msg(&m, pg_market::ACTIVE_ACCOUNT_REQUIRED_MSG))
        }
        PgRwError::NotFound(m) if m == pg_cur::ERR_CURATION_NOT_FOUND => {
            coded_err(404, "Not Found", pg_cur::ERR_CURATION_NOT_FOUND, "후기를 찾을 수 없어요.")
        }
        PgRwError::NotFound(m) if m == "review_attachment_not_found" => coded_err(
            404,
            "Not Found",
            "review_attachment_not_found",
            "후기 사진을 찾을 수 없어요.",
        ),
        PgRwError::NotFound(m) if m == "review_attachment_review_not_found" => coded_err(
            404,
            "Not Found",
            "review_attachment_review_not_found",
            "후기를 찾을 수 없어요.",
        ),
        PgRwError::NotFound(m) => match split_coded_msg(&m) {
            Some((code, msg)) => coded_err(404, "Not Found", code, msg),
            None => ApiError::not_found(redact_msg(&m, "요청한 마켓 리소스를 찾을 수 없어요.")),
        },
        PgRwError::BadRequest(m) if m == pg_cur::ERR_CURATION_INVALID_ID => coded_err(
            400,
            "Bad Request",
            pg_cur::ERR_CURATION_INVALID_ID,
            "유효하지 않은 후기 식별자예요.",
        ),
        PgRwError::BadRequest(m) if m == pg_cur::ERR_CURATION_INVALID_INPUT => coded_err(
            400,
            "Bad Request",
            pg_cur::ERR_CURATION_INVALID_INPUT,
            "후기 큐레이션 입력이 올바르지 않아요.",
        ),
        PgRwError::BadRequest(m) if m == pg_cur::ERR_CURATION_BATCH_TOO_LARGE => coded_err(
            400,
            "Bad Request",
            pg_cur::ERR_CURATION_BATCH_TOO_LARGE,
            "조회할 후기 ID가 너무 많아요.",
        ),
        PgRwError::BadRequest(m) if m == "review_attachment_invalid_object" => coded_err(
            400,
            "Bad Request",
            "review_attachment_invalid_object",
            "후기 사진 저장 정보가 올바르지 않아요.",
        ),
        PgRwError::BadRequest(m) if m == "review_attachment_invalid_input" => coded_err(
            400,
            "Bad Request",
            "review_attachment_invalid_input",
            "후기 사진 요청 입력이 올바르지 않아요.",
        ),
        PgRwError::BadRequest(m) if m == "review_photo_cursor_invalid" => coded_err(
            400,
            "Bad Request",
            "review_photo_cursor_invalid",
            "포토 후기 커서가 올바르지 않아요.",
        ),
        PgRwError::BadRequest(m) if m == pg_rec::ERR_AI_INPUT_TOO_LARGE => coded_err(
            400,
            "Bad Request",
            pg_rec::ERR_AI_INPUT_TOO_LARGE,
            "AI 추천 입력 크기가 상한을 초과했어요.",
        ),
        PgRwError::BadRequest(m) => match split_coded_msg(&m) {
            Some((code, msg)) => coded_err(400, "Bad Request", code, msg),
            None => ApiError::bad_request(redact_msg(&m, pg_market::INVALID_INPUT_MSG)),
        },
        PgRwError::Conflict {
            code: Some(code),
            message,
            details,
        } => {
            if code == "commerce_payment_required"
                && details
                    .as_ref()
                    .and_then(|d| d.get("statusCode"))
                    .and_then(Value::as_u64)
                    == Some(402)
            {
                let amount = details
                    .as_ref()
                    .and_then(|d| d.get("amount"))
                    .and_then(Value::as_i64)
                    .unwrap_or(0)
                    .max(0);
                let currency = details
                    .as_ref()
                    .and_then(|d| d.get("currency"))
                    .and_then(Value::as_str)
                    .filter(|s| *s == "KRW")
                    .unwrap_or("KRW");
                let resource_id = details
                    .as_ref()
                    .and_then(|d| d.get("resourceId"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                ApiError::new(
                    402,
                    json!({
                        "statusCode": 402,
                        "error": "Payment Required",
                        "code": "commerce_payment_required",
                        "message": redact_msg(&message, "이 리소스는 결제 후 내 소재에 추가할 수 있어요."),
                        "amount": amount,
                        "currency": currency,
                        "resourceId": resource_id,
                    }),
                )
            } else if code == pg_rec::ERR_AI_NO_CANDIDATES {
                coded_err(
                    422,
                    "Unprocessable Entity",
                    pg_rec::ERR_AI_NO_CANDIDATES,
                    redact_msg(&message, "조건에 맞는 공개 추천 후보가 없어요."),
                )
            } else if code == pg_rec::ERR_AI_CATALOG_CHANGED {
                coded_err(
                    409,
                    "Conflict",
                    pg_rec::ERR_AI_CATALOG_CHANGED,
                    redact_msg(
                        &message,
                        "추천을 생성하는 동안 공개 카탈로그 상태가 바뀌었어요. 다시 시도해 주세요.",
                    ),
                )
            } else if SAFE_CODE_PREFIXES.iter().any(|p| code.starts_with(p))
                || code == "attachment_already_attached"
            {
                ApiError::conflict(
                    &code,
                    redact_msg(&message, pg_market::CONFLICT_MSG),
                    safe_conflict_details(details),
                )
            } else {
                ApiError::conflict(
                    "creator_marketplace_conflict",
                    redact_msg(&message, pg_market::CONFLICT_MSG),
                    None,
                )
            }
        }
        PgRwError::Conflict {
            code: None,
            message,
            ..
        } => ApiError::new(
            409,
            json!({
                "statusCode": 409,
                "error": "Conflict",
                "message": redact_msg(&message, pg_market::CONFLICT_MSG),
            }),
        ),
        PgRwError::RateLimited(m) if m == "review_attachment_quota_exceeded" => coded_err(
            429,
            "Too Many Requests",
            "review_attachment_quota_exceeded",
            "사진 첨부 허용 한도를 초과했어요.",
        ),
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": redact_msg(&m, "요청이 너무 많아요. 잠시 후 다시 시도해 주세요."),
            }),
        ),
        PgRwError::Unavailable(m) if m == pg_rec::ERR_AI_INVALID_RESPONSE => coded_err(
            502,
            "Bad Gateway",
            pg_rec::ERR_AI_INVALID_RESPONSE,
            "AI 추천 응답 형식이 올바르지 않아요.",
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => database_unavailable_503(DOMAIN),
    };
    private_no_store_err(mapped)
}
