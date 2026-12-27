#![forbid(unsafe_code)]
//! 커뮤니티 도메인 33개 라우트 PG17 직접 읽기/쓰기 핸들러(카페 6 · 거버넌스 14 · 게시글 9 · 리뷰 4).
//! - `/api/community/participation*`는 제외하며 첨부파일 5개 라우트는 `pg17_attachments`가 소유한다.
//! - 고정 경로 키워드는 `//` 병합 후 ASCII 대소문자를 무시하고, ID/슬러그는 `req.path` 원문 대소문자를 보존한다.
//! - `state.pg_rw` 미연결 시 `503 DATABASE_UNAVAILABLE`(`private, no-store, max-age=0`)로 fail-closed 한다.

use std::collections::HashMap;
use std::net::IpAddr;

use serde_json::{json, Value};

use super::pg17_attachments::is_r2_storage_configured;
use super::post_validation::validate_reply_payload;
use super::types::{CommunityAttachmentRuntime, POST_KINDS};
use super::{
    enforce_community_rate_limit, has_auth_headers, parse_body_object_lenient, parse_body_value,
    parse_bool_query, parse_limit_default, private_no_store_json, private_vary_json,
    viewer_id_from_ctx, RateLimitRule, PRIVATE_NO_STORE_CACHE_CONTROL, PUBLIC_BOARDS_CACHE_CONTROL,
    PUBLIC_BOARDS_VARY,
};
use crate::catalog_store::CatalogTitle;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::community::{
    self as pg_community, cafes as pg_cafes, governance as pg_gov, posts as pg_posts,
    reviews as pg_reviews,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const DOMAIN: &str = "community";
const PUBLIC_LIST_CACHE_CONTROL: &str =
    "public, max-age=30, s-maxage=120, stale-while-revalidate=300, stale-if-error=86400";
const TEN_MIN_MS: u64 = 10 * 60_000;
const HOUR_MS: u64 = 60 * 60_000;

#[derive(Debug, Clone, PartialEq, Eq)]
enum CommunityRoute<'a> {
    ListBoards,
    ListCafes,
    CreateCafe,
    GetCafe(&'a str),
    UpdateCafe(&'a str),
    ArchiveCafe(&'a str),
    JoinCafe(&'a str),
    LeaveCafe(&'a str),
    ListMembers(&'a str),
    UpdateMemberRole(&'a str, &'a str),
    TransferOwnership(&'a str),
    ListJoinRequests(&'a str),
    ReviewJoinRequest(&'a str, &'a str),
    ListInvites(&'a str),
    CreateInvite(&'a str),
    RevokeInvite(&'a str, &'a str),
    ListBans(&'a str),
    BanMember(&'a str),
    UnbanMember(&'a str, &'a str),
    ListModerationLogs(&'a str),
    ListPosts,
    CreatePost,
    GetPost(&'a str),
    DeletePost(&'a str),
    TogglePostLike(&'a str),
    ReportPost(&'a str),
    ListPostReplies(&'a str),
    CreatePostReply(&'a str),
    DeletePostReply(&'a str, &'a str),
    GetReviews,
    ListReviewReplies(&'a str),
    CreateReviewReply(&'a str),
    DeleteReviewReply(&'a str, &'a str),
}

fn kw(seg: &str, expected: &str) -> bool {
    seg.eq_ignore_ascii_case(expected)
}

fn parse_community_route<'a>(method: &HttpMethod, path: &'a str) -> Option<CommunityRoute<'a>> {
    use CommunityRoute as R;
    use HttpMethod::{Delete, Get, Head, Patch, Post};
    let segs: Vec<&'a str> = path.split('/').filter(|s| !s.is_empty()).collect();
    if segs.first().is_none_or(|a| !kw(a, "api")) {
        return None;
    }
    if segs.get(1).is_some_and(|b| kw(b, "community"))
        && segs.get(2).is_some_and(|c| kw(c, "participation"))
    {
        return None;
    }
    match (method, segs.as_slice()) {
        // Cafes (6)
        (Get | Head, [_, b, c]) if kw(b, "community") && kw(c, "boards") => Some(R::ListBoards),
        (Get | Head, [_, b, c]) if kw(b, "community") && kw(c, "cafes") => Some(R::ListCafes),
        (Post, [_, b, c]) if kw(b, "community") && kw(c, "cafes") => Some(R::CreateCafe),
        (Get | Head, [_, b, c, s]) if kw(b, "community") && kw(c, "cafes") => Some(R::GetCafe(s)),
        (Patch, [_, b, c, s]) if kw(b, "community") && kw(c, "cafes") => Some(R::UpdateCafe(s)),
        (Delete, [_, b, c, s]) if kw(b, "community") && kw(c, "cafes") => Some(R::ArchiveCafe(s)),
        // Governance (14)
        (Post, [_, b, c, s, e]) if kw(b, "community") && kw(c, "cafes") && kw(e, "membership") => Some(R::JoinCafe(s)),
        (Delete, [_, b, c, s, e]) if kw(b, "community") && kw(c, "cafes") && kw(e, "membership") => Some(R::LeaveCafe(s)),
        (Get | Head, [_, b, c, s, e]) if kw(b, "community") && kw(c, "cafes") && kw(e, "members") => Some(R::ListMembers(s)),
        (Patch, [_, b, c, s, e, t]) if kw(b, "community") && kw(c, "cafes") && kw(e, "members") => Some(R::UpdateMemberRole(s, t)),
        (Post, [_, b, c, s, e]) if kw(b, "community") && kw(c, "cafes") && kw(e, "ownership") => Some(R::TransferOwnership(s)),
        (Get | Head, [_, b, c, s, e]) if kw(b, "community") && kw(c, "cafes") && kw(e, "join-requests") => Some(R::ListJoinRequests(s)),
        (Patch, [_, b, c, s, e, id]) if kw(b, "community") && kw(c, "cafes") && kw(e, "join-requests") => Some(R::ReviewJoinRequest(s, id)),
        (Get | Head, [_, b, c, s, e]) if kw(b, "community") && kw(c, "cafes") && kw(e, "invites") => Some(R::ListInvites(s)),
        (Post, [_, b, c, s, e]) if kw(b, "community") && kw(c, "cafes") && kw(e, "invites") => Some(R::CreateInvite(s)),
        (Delete, [_, b, c, s, e, id]) if kw(b, "community") && kw(c, "cafes") && kw(e, "invites") => Some(R::RevokeInvite(s, id)),
        (Get | Head, [_, b, c, s, e]) if kw(b, "community") && kw(c, "cafes") && kw(e, "bans") => Some(R::ListBans(s)),
        (Post, [_, b, c, s, e]) if kw(b, "community") && kw(c, "cafes") && kw(e, "bans") => Some(R::BanMember(s)),
        (Delete, [_, b, c, s, e, u]) if kw(b, "community") && kw(c, "cafes") && kw(e, "bans") => Some(R::UnbanMember(s, u)),
        (Get | Head, [_, b, c, s, e]) if kw(b, "community") && kw(c, "cafes") && kw(e, "moderation-logs") => Some(R::ListModerationLogs(s)),
        // Posts (9)
        (Get | Head, [_, b, c]) if kw(b, "community") && kw(c, "posts") => Some(R::ListPosts),
        (Post, [_, b, c]) if kw(b, "community") && kw(c, "posts") => Some(R::CreatePost),
        (Get | Head, [_, b, c, p]) if kw(b, "community") && kw(c, "posts") => Some(R::GetPost(p)),
        (Delete, [_, b, c, p]) if kw(b, "community") && kw(c, "posts") => Some(R::DeletePost(p)),
        (Post, [_, b, c, p, e]) if kw(b, "community") && kw(c, "posts") && kw(e, "like") => Some(R::TogglePostLike(p)),
        (Post, [_, b, c, p, e]) if kw(b, "community") && kw(c, "posts") && kw(e, "reports") => Some(R::ReportPost(p)),
        (Get | Head, [_, b, c, p, e]) if kw(b, "community") && kw(c, "posts") && kw(e, "replies") => Some(R::ListPostReplies(p)),
        (Post, [_, b, c, p, e]) if kw(b, "community") && kw(c, "posts") && kw(e, "replies") => Some(R::CreatePostReply(p)),
        (Delete, [_, b, c, p, e, r]) if kw(b, "community") && kw(c, "posts") && kw(e, "replies") => Some(R::DeletePostReply(p, r)),
        // Reviews (4)
        (Get | Head, [_, b]) if kw(b, "reviews") => Some(R::GetReviews),
        (Get | Head, [_, b, r, d]) if kw(b, "reviews") && kw(d, "replies") => Some(R::ListReviewReplies(r)),
        (Post, [_, b, r, d]) if kw(b, "reviews") && kw(d, "replies") => Some(R::CreateReviewReply(r)),
        (Delete, [_, b, r, d, rid]) if kw(b, "reviews") && kw(d, "replies") => Some(R::DeleteReviewReply(r, rid)),
        _ => None,
    }
}

pub(super) fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), PRIVATE_NO_STORE_CACHE_CONTROL.into()));
    err
}

pub(super) fn require_pg_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| private_no_store_err(database_unavailable_503(DOMAIN)))
}

fn require_pg17_user_401(ctx: &RequestContext) -> Result<String, ApiError> {
    viewer_id_from_ctx(ctx)
        .filter(|id| !id.contains('\0'))
        .map(str::to_string)
        .ok_or_else(|| {
            private_no_store_err(ApiError::unauthorized(None, pg_community::LOGIN_REQUIRED_MSG))
        })
}

fn check_rate(
    runtime: &CommunityAttachmentRuntime,
    state: &CoreState,
    req: &HttpRequest,
    peer: Option<IpAddr>,
    uid: &str,
    rule: RateLimitRule,
) -> Result<(), ApiError> {
    enforce_community_rate_limit(runtime, state, req, peer, uid, rule).map_err(private_no_store_err)
}

pub(super) fn map_pg_rw_err(err: PgRwError) -> ApiError {
    let coded = |status: u16, error: &str, code: &str| {
        ApiError::new(status, json!({ "statusCode": status, "error": error, "code": code }))
    };
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) if m.starts_with("community_attachment_") => coded(404, "Not Found", &m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) if m.starts_with("community_attachment_") => coded(400, "Bad Request", &m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code: Some(c), message, details } => ApiError::conflict(&c, &message, details),
        PgRwError::Conflict { code: None, message, details } => {
            let mut body = json!({ "statusCode": 409, "error": "Conflict", "message": message });
            if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                map.extend(extra);
            }
            ApiError::new(409, body)
        }
        PgRwError::RateLimited(m) if m.starts_with("community_attachment_") => coded(429, "Too Many Requests", &m),
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => database_unavailable_503(DOMAIN),
    };
    private_no_store_err(mapped)
}

fn reject_nul_param(value: &str, label: &str) -> Result<(), ApiError> {
    if value.trim().is_empty() || value.contains('\0') {
        return Err(private_no_store_err(ApiError::bad_request(label)));
    }
    Ok(())
}

fn mine_param_truthy(req: &HttpRequest, mine_only: bool) -> bool {
    mine_only
        || req.query.iter().any(|(k, vals)| {
            k.eq_ignore_ascii_case("mine")
                && vals.iter().any(|v| {
                    let lower = v.trim().to_ascii_lowercase();
                    !lower.is_empty() && lower != "0" && lower != "false"
                })
        })
}

fn list_cache_response(
    req: &HttpRequest,
    ctx: &RequestContext,
    mine_only: bool,
    body: &Value,
) -> HttpResponse {
    let mut res = HttpResponse::json(200, body);
    let public_ok = matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && ctx.auth_user.is_none()
        && !has_auth_headers(req)
        && !mine_param_truthy(req, mine_only);
    res.set_header(
        "Cache-Control",
        if public_ok { PUBLIC_LIST_CACHE_CONTROL } else { PRIVATE_NO_STORE_CACHE_CONTROL },
    );
    res.set_header("Vary", PUBLIC_BOARDS_VARY);
    res
}

fn apply_attachment_availability(val: &mut Value, available: bool) {
    if available {
        return;
    }
    match val {
        Value::Object(obj) if obj.get("scope").and_then(Value::as_str) == Some("cafe") => {
            obj.insert("attachmentsAvailable".into(), json!(false));
        }
        Value::Object(obj) => {
            if let Some(items) = obj.get_mut("items").and_then(Value::as_array_mut) {
                for item in items {
                    if let Value::Object(item_obj) = item {
                        if item_obj.get("scope").and_then(Value::as_str) == Some("cafe") {
                            item_obj.insert("attachmentsAvailable".into(), json!(false));
                        }
                    }
                }
            }
        }
        _ => {}
    }
}

fn handle_list_boards(
    pool: &PgRwPool,
    req: &HttpRequest,
    viewer_id: Option<&str>,
    public_cache: bool,
) -> Result<HttpResponse, ApiError> {
    let limit = parse_limit_default(req.query_first("limit"), 20);
    let body = pg_cafes::list_boards(
        pool,
        req.query_first("scope"),
        req.query_first("q"),
        req.query_first("sort"),
        limit,
        viewer_id,
    )
    .map_err(map_pg_rw_err)?;
    if public_cache {
        let mut res = HttpResponse::json(200, &body);
        res.set_header("Cache-Control", PUBLIC_BOARDS_CACHE_CONTROL);
        res.set_header("Vary", PUBLIC_BOARDS_VARY);
        Ok(res)
    } else {
        Ok(private_vary_json(200, &body))
    }
}

pub(super) fn handle_public_boards_cacheable(
    state: &CoreState,
    req: &HttpRequest,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        || !matches!(parse_community_route(&req.method, &req.path), Some(CommunityRoute::ListBoards))
        || has_auth_headers(req)
    {
        return Ok(None);
    }
    let pool = require_pg_pool(state)?;
    handle_list_boards(pool, req, None, true).map(Some)
}

fn join_reviews_with_catalog(
    state: &CoreState,
    rows: Vec<pg_reviews::ReviewFeedRow>,
    sort: &str,
    limit: usize,
    offset: usize,
    now_ms: u64,
) -> Value {
    let catalog_file = state.config.catalog_file.as_deref();
    let (total, avg, spoiler_pct, distinct_titles, top_reviewed, page_rows) =
        state.catalog.snapshot_read(catalog_file, |snap| {
            let mut matched = Vec::with_capacity(rows.len());
            let mut rating_sum = 0.0_f64;
            let mut spoiler_count = 0_usize;
            let mut by_title: HashMap<usize, usize> = HashMap::new();
            for row in rows {
                let Some(&title_idx) = snap.by_id.get(row.title_id.as_str()) else { continue };
                if snap.titles.get(title_idx).is_none() { continue; }
                rating_sum += f64::from(row.rating_x10) / 10.0;
                if row.spoiler { spoiler_count += 1; }
                *by_title.entry(title_idx).or_insert(0) += 1;
                matched.push((row, title_idx));
            }
            let total = matched.len();
            let avg = if total > 0 { rating_sum / (total as f64) } else { 0.0 };
            let spoiler_pct = if total > 0 {
                (((spoiler_count as f64) / (total as f64)) * 100.0).round() as u64
            } else {
                0
            };
            let distinct_titles = by_title.len();
            let mut top_entries: Vec<(&CatalogTitle, usize)> = by_title
                .into_iter()
                .filter_map(|(idx, count)| snap.titles.get(idx).map(|t| (t, count)))
                .collect();
            top_entries.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.id.cmp(&b.0.id)));
            top_entries.truncate(5);
            let top_reviewed: Vec<Value> = top_entries
                .into_iter()
                .map(|(title, count)| json!({ "title": title, "count": count }))
                .collect();
            let start = offset.min(total);
            let end = start.saturating_add(limit).min(total);
            let page_rows: Vec<(pg_reviews::ReviewFeedRow, CatalogTitle)> = matched
                .into_iter()
                .skip(start)
                .take(end - start)
                .filter_map(|(row, title_idx)| snap.titles.get(title_idx).cloned().map(|t| (row, t)))
                .collect();
            (total, avg, spoiler_pct, distinct_titles, top_reviewed, page_rows)
        });
    let start = offset.min(total);
    let feed: Vec<Value> = page_rows
        .into_iter()
        .map(|(row, title)| {
            let rating = if row.rating_x10 % 10 == 0 {
                json!(row.rating_x10 / 10)
            } else {
                json!(f64::from(row.rating_x10) / 10.0)
            };
            json!({
                "id": row.id, "titleId": row.title_id, "userId": row.user_id,
                "author": row.author, "avatar": row.avatar, "rating": rating,
                "text": row.text, "tags": row.tags, "spoiler": row.spoiler,
                "likes": row.likes, "createdAt": row.created_at,
                "progress": "정주행중", "title": title,
            })
        })
        .collect();
    let has_more = start + feed.len() < total;
    let next_offset = has_more.then_some(start + feed.len());
    json!({
        "sort": sort, "feed": feed, "nextOffset": next_offset, "hasMore": has_more,
        "topReviewed": top_reviewed,
        "stats": {
            "total": total, "avg": avg, "spoilerPct": spoiler_pct,
            "distinctTitles": distinct_titles,
        },
        "generatedAt": format_iso8601_utc(now_ms),
        "source": "database",
    })
}

pub(super) fn handle(
    state: &CoreState,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = parse_community_route(&req.method, &req.path) else {
        return Ok(None);
    };
    let pool = require_pg_pool(state)?;
    dispatch(state, pool, runtime, req, ctx, peer, route)
        .map(Some)
        .map_err(private_no_store_err)
}

fn dispatch(
    state: &CoreState,
    pool: &PgRwPool,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
    route: CommunityRoute<'_>,
) -> Result<HttpResponse, ApiError> {
    use CommunityRoute as R;
    let viewer = viewer_id_from_ctx(ctx);
    match route {
        // Cafes (6)
        R::ListBoards => {
            let public_cache = ctx.auth_user.is_none() && !has_auth_headers(req);
            handle_list_boards(pool, req, if public_cache { None } else { viewer }, public_cache)
        }
        R::ListCafes => {
            let mine_only = parse_bool_query(req.query_first("mine"));
            if mine_only && viewer.is_none() {
                return Err(private_no_store_err(ApiError::unauthorized(None, pg_community::LOGIN_REQUIRED_MSG)));
            }
            let limit = req.query_first("limit").map(|raw| parse_limit_default(Some(raw), 40));
            let body = pg_cafes::list_cafes(pool, &pg_cafes::ListCafesQuery {
                genre: req.query_first("genre"), kind: req.query_first("kind"),
                query: req.query_first("q"), sort: req.query_first("sort"),
                mine_only, viewer_id: viewer, limit,
            }).map_err(map_pg_rw_err)?;
            Ok(list_cache_response(req, ctx, mine_only, &body))
        }
        R::CreateCafe => {
            let uid = require_pg17_user_401(ctx)?;
            check_rate(runtime, state, req, peer, &uid, RateLimitRule { bucket: "cafe-create", limit: 4, window_ms: HOUR_MS })?;
            let body = parse_body_object_lenient(req);
            Ok(private_no_store_json(201, &pg_cafes::create_cafe(pool, &uid, &body).map_err(map_pg_rw_err)?))
        }
        R::GetCafe(slug) => {
            reject_nul_param(slug, "slug 필요")?;
            Ok(private_no_store_json(200, &pg_cafes::get_cafe(pool, slug, viewer).map_err(map_pg_rw_err)?))
        }
        R::UpdateCafe(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            reject_nul_param(slug, "slug 필요")?;
            let body = parse_body_object_lenient(req);
            Ok(private_no_store_json(200, &pg_cafes::update_cafe(pool, slug, &uid, &body).map_err(map_pg_rw_err)?))
        }
        R::ArchiveCafe(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            reject_nul_param(slug, "slug 필요")?;
            Ok(private_no_store_json(200, &pg_cafes::archive_cafe(pool, slug, &uid).map_err(map_pg_rw_err)?))
        }
        // Governance (14)
        R::JoinCafe(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            check_rate(runtime, state, req, peer, &uid, RateLimitRule { bucket: "cafe-join", limit: 30, window_ms: TEN_MIN_MS })?;
            let body = parse_body_object_lenient(req);
            Ok(private_no_store_json(201, &pg_gov::join_cafe(pool, slug, &uid, &body).map_err(map_pg_rw_err)?))
        }
        R::LeaveCafe(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            Ok(private_no_store_json(200, &pg_gov::leave_cafe(pool, slug, &uid).map_err(map_pg_rw_err)?))
        }
        R::ListMembers(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            Ok(private_no_store_json(200, &pg_gov::list_members(pool, slug, &uid).map_err(map_pg_rw_err)?))
        }
        R::UpdateMemberRole(slug, target) => {
            let uid = require_pg17_user_401(ctx)?;
            let body = parse_body_object_lenient(req);
            Ok(private_no_store_json(200, &pg_gov::update_member_role(pool, slug, target, &uid, &body).map_err(map_pg_rw_err)?))
        }
        R::TransferOwnership(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            let body = parse_body_object_lenient(req);
            Ok(private_no_store_json(201, &pg_gov::transfer_ownership(pool, slug, &uid, &body).map_err(map_pg_rw_err)?))
        }
        R::ListJoinRequests(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            Ok(private_no_store_json(200, &pg_gov::list_join_requests(pool, slug, &uid).map_err(map_pg_rw_err)?))
        }
        R::ReviewJoinRequest(slug, req_id) => {
            let uid = require_pg17_user_401(ctx)?;
            let body = parse_body_object_lenient(req);
            Ok(private_no_store_json(200, &pg_gov::review_join_request(pool, slug, req_id, &uid, &body).map_err(map_pg_rw_err)?))
        }
        R::ListInvites(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            Ok(private_no_store_json(200, &pg_gov::list_invites(pool, slug, &uid).map_err(map_pg_rw_err)?))
        }
        R::CreateInvite(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            check_rate(runtime, state, req, peer, &uid, RateLimitRule { bucket: "cafe-invite", limit: 20, window_ms: HOUR_MS })?;
            let body = parse_body_object_lenient(req);
            Ok(private_no_store_json(201, &pg_gov::create_invite(pool, slug, &uid, &body).map_err(map_pg_rw_err)?))
        }
        R::RevokeInvite(slug, invite_id) => {
            let uid = require_pg17_user_401(ctx)?;
            Ok(private_no_store_json(200, &pg_gov::revoke_invite(pool, slug, invite_id, &uid).map_err(map_pg_rw_err)?))
        }
        R::ListBans(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            Ok(private_no_store_json(200, &pg_gov::list_bans(pool, slug, &uid).map_err(map_pg_rw_err)?))
        }
        R::BanMember(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            let body = parse_body_object_lenient(req);
            Ok(private_no_store_json(201, &pg_gov::ban_member(pool, slug, &uid, &body).map_err(map_pg_rw_err)?))
        }
        R::UnbanMember(slug, banned_user) => {
            let uid = require_pg17_user_401(ctx)?;
            Ok(private_no_store_json(200, &pg_gov::unban_member(pool, slug, banned_user, &uid).map_err(map_pg_rw_err)?))
        }
        R::ListModerationLogs(slug) => {
            let uid = require_pg17_user_401(ctx)?;
            let limit = parse_limit_default(req.query_first("limit"), 20);
            Ok(private_no_store_json(200, &pg_gov::list_moderation_logs(pool, slug, &uid, limit).map_err(map_pg_rw_err)?))
        }
        // Posts (9)
        R::ListPosts => {
            let mine_only = parse_bool_query(req.query_first("mine"));
            if mine_only && viewer.is_none() {
                return Err(private_no_store_err(ApiError::unauthorized(None, pg_community::LOGIN_REQUIRED_MSG)));
            }
            let kind = req.query_first("kind").filter(|k| POST_KINDS.contains(k));
            let limit = parse_limit_default(req.query_first("limit"), 20);
            let mut body = pg_posts::list_posts(pool, &pg_posts::ListPostsQuery {
                scope: req.query_first("scope"), target_id: req.query_first("targetId"), kind,
                sort: req.query_first("sort"), query: req.query_first("q"), tag: req.query_first("tag"),
                cursor: req.query_first("cursor"), limit, mine_only, viewer_id: viewer,
            }).map_err(map_pg_rw_err)?;
            apply_attachment_availability(&mut body, is_r2_storage_configured());
            Ok(list_cache_response(req, ctx, mine_only, &body))
        }
        R::CreatePost => {
            let uid = require_pg17_user_401(ctx)?;
            check_rate(runtime, state, req, peer, &uid, RateLimitRule { bucket: "fan-post", limit: 12, window_ms: TEN_MIN_MS })?;
            let body = parse_body_object_lenient(req);
            let mut out = pg_posts::create_post(pool, &uid, &body).map_err(map_pg_rw_err)?;
            apply_attachment_availability(&mut out, is_r2_storage_configured());
            Ok(private_vary_json(201, &out))
        }
        R::GetPost(post_id) => {
            reject_nul_param(post_id, "postId 필요")?;
            let mut out = pg_posts::get_post(pool, post_id, viewer).map_err(map_pg_rw_err)?;
            apply_attachment_availability(&mut out, is_r2_storage_configured());
            Ok(private_vary_json(200, &out))
        }
        R::DeletePost(post_id) => {
            let uid = require_pg17_user_401(ctx)?;
            reject_nul_param(post_id, "postId 필요")?;
            Ok(private_vary_json(200, &pg_posts::delete_post(pool, post_id, &uid).map_err(map_pg_rw_err)?))
        }
        R::TogglePostLike(post_id) => {
            let uid = require_pg17_user_401(ctx)?;
            check_rate(runtime, state, req, peer, &uid, RateLimitRule { bucket: "fan-like", limit: 120, window_ms: TEN_MIN_MS })?;
            reject_nul_param(post_id, "postId 필요")?;
            Ok(private_vary_json(201, &pg_posts::toggle_post_like(pool, post_id, &uid).map_err(map_pg_rw_err)?))
        }
        R::ReportPost(post_id) => {
            let uid = require_pg17_user_401(ctx)?;
            check_rate(runtime, state, req, peer, &uid, RateLimitRule { bucket: "fan-report", limit: 10, window_ms: TEN_MIN_MS })?;
            reject_nul_param(post_id, "postId 필요")?;
            let raw_body = parse_body_value(req);
            Ok(private_vary_json(201, &pg_posts::report_post(pool, post_id, &uid, &raw_body).map_err(map_pg_rw_err)?))
        }
        R::ListPostReplies(post_id) => {
            reject_nul_param(post_id, "postId 필요")?;
            Ok(private_vary_json(200, &pg_posts::list_post_replies(pool, post_id, viewer).map_err(map_pg_rw_err)?))
        }
        R::CreatePostReply(post_id) => {
            let uid = require_pg17_user_401(ctx)?;
            check_rate(runtime, state, req, peer, &uid, RateLimitRule { bucket: "fan-reply", limit: 30, window_ms: TEN_MIN_MS })?;
            reject_nul_param(post_id, "postId 필요")?;
            let body = parse_body_object_lenient(req);
            Ok(private_vary_json(201, &pg_posts::create_post_reply(pool, post_id, &uid, &body).map_err(map_pg_rw_err)?))
        }
        R::DeletePostReply(post_id, reply_id) => {
            let uid = require_pg17_user_401(ctx)?;
            reject_nul_param(post_id, "postId/replyId 필요")?;
            reject_nul_param(reply_id, "postId/replyId 필요")?;
            Ok(private_vary_json(200, &pg_posts::delete_post_reply(pool, post_id, reply_id, &uid).map_err(map_pg_rw_err)?))
        }
        // Reviews (4)
        R::GetReviews => {
            let sort = pg_reviews::normalize_review_sort(req.query_first("sort"));
            let spoiler_hide = req.query_first("spoiler") == Some("hide");
            let rating_filter = pg_reviews::normalize_review_rating_filter(req.query_first("rating")).map(str::to_string);
            let user_id = req.query_first("userId").map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
            let limit = pg_reviews::parse_reviews_limit(req.query_first("limit"));
            let offset = pg_reviews::parse_reviews_offset(req.query_first("offset"));
            let rows = pg_reviews::list_reviews(pool, &pg_reviews::ReviewFeedQuery {
                sort: sort.to_string(), spoiler_hide, rating_filter, user_id,
                viewer_id: viewer.map(str::to_string), include_hidden: false,
                limit: pg_reviews::REVIEW_FEED_SCAN_MAX_LIMIT, offset: 0,
            }).map_err(map_pg_rw_err)?;
            let body = join_reviews_with_catalog(state, rows, sort, limit, offset, unix_timestamp_ms());
            Ok(private_vary_json(200, &body))
        }
        R::ListReviewReplies(review_id) => {
            reject_nul_param(review_id, "reviewId 필요")?;
            Ok(private_vary_json(200, &pg_reviews::list_review_replies(pool, review_id, viewer).map_err(map_pg_rw_err)?))
        }
        R::CreateReviewReply(review_id) => {
            let uid = require_pg17_user_401(ctx)?;
            check_rate(runtime, state, req, peer, &uid, RateLimitRule { bucket: "review-reply", limit: 20, window_ms: TEN_MIN_MS })?;
            reject_nul_param(review_id, "reviewId 필요")?;
            pg_reviews::reject_reserved_market_review_id(review_id).map_err(map_pg_rw_err)?;
            let body = parse_body_object_lenient(req);
            let parsed = validate_reply_payload(&body)?;
            let out = pg_reviews::create_review_reply(pool, &pg_reviews::CreateReviewReplyInput {
                review_id: review_id.to_string(), user_id: uid, parent_id: parsed.parent_id,
                text: parsed.text, spoiler: parsed.spoiler,
            }).map_err(map_pg_rw_err)?;
            Ok(private_vary_json(201, &out))
        }
        R::DeleteReviewReply(review_id, reply_id) => {
            let uid = require_pg17_user_401(ctx)?;
            reject_nul_param(review_id, "reviewId/replyId 필요")?;
            reject_nul_param(reply_id, "reviewId/replyId 필요")?;
            pg_reviews::reject_reserved_market_review_id(review_id).map_err(map_pg_rw_err)?;
            pg_reviews::reject_reserved_market_review_id(reply_id).map_err(map_pg_rw_err)?;
            Ok(private_vary_json(200, &pg_reviews::delete_review_reply(pool, &uid, review_id, reply_id).map_err(map_pg_rw_err)?))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::community::tests::{ctx_for, make_state, req_json, resp_header};

    fn hdr<'a>(err: &'a ApiError, name: &str) -> Option<&'a str> {
        err.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    #[test]
    fn route_parser_collapses_slashes_preserves_case_and_excludes_participation() {
        assert_eq!(parse_community_route(&HttpMethod::Get, "//api//COMMUNITY//boards//"), Some(CommunityRoute::ListBoards));
        assert_eq!(parse_community_route(&HttpMethod::Patch, "//api//community//CAFES//MyCafeSlug"), Some(CommunityRoute::UpdateCafe("MyCafeSlug")));
        assert_eq!(parse_community_route(&HttpMethod::Delete, "//api//community//posts//Post_AbC//REPLIES//Rep_XyZ"), Some(CommunityRoute::DeletePostReply("Post_AbC", "Rep_XyZ")));
        assert_eq!(parse_community_route(&HttpMethod::Get, "//api//REVIEWS//Rev_123//replies"), Some(CommunityRoute::ListReviewReplies("Rev_123")));
        assert_eq!(parse_community_route(&HttpMethod::Get, "//api//community//participation//status"), None);
        assert_eq!(parse_community_route(&HttpMethod::Get, "/api/community/cafes/s/attachment-policy"), None);
    }

    #[test]
    fn fails_closed_503_with_no_store_when_pg_rw_is_none() {
        let state = make_state();
        let runtime = CommunityAttachmentRuntime::default();
        let req = req_json(HttpMethod::Get, "//api//community//boards", &[], None);
        let err = match handle(&state, &runtime, &req, &ctx_for(None), None) {
            Err(e) => e,
            Ok(_) => panic!("503"),
        };
        assert_eq!(err.status, 503);
        assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
        assert_eq!(hdr(&err, "Cache-Control"), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
        let pb_err = match handle_public_boards_cacheable(&state, &req) {
            Err(e) => e,
            Ok(_) => panic!("pb 503"),
        };
        assert_eq!(pb_err.status, 503);
        assert_eq!(hdr(&pb_err, "Cache-Control"), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
    }

    #[test]
    fn auth_401_and_error_redaction_always_set_private_no_store() {
        let err401 = require_pg17_user_401(&ctx_for(None)).expect_err("401");
        assert_eq!(err401.status, 401);
        assert_eq!(hdr(&err401, "Cache-Control"), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
        assert_eq!(require_pg17_user_401(&ctx_for(Some("u-1\0bad"))).expect_err("401 nul").status, 401);

        let unavail = map_pg_rw_err(PgRwError::Unavailable(
            "postgres://u:secret@host/db SQLSTATE 42P01 codeHash".into(),
        ));
        assert_eq!(unavail.status, 503);
        assert_eq!(hdr(&unavail, "Cache-Control"), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
        let raw = unavail.body.to_string();
        for leaked in ["postgres://", "secret", "SQLSTATE", "42P01", "codeHash", "objectPath", "bucket"] {
            assert!(!raw.contains(leaked), "leaked {leaked} in {raw}");
        }

        let _state = make_state();
        let req = req_json(HttpMethod::Get, "/api/community/cafes", &[], None);
        let pub_res = list_cache_response(&req, &ctx_for(None), false, &json!({ "items": [] }));
        assert_eq!(resp_header(&pub_res, "Vary"), Some(PUBLIC_BOARDS_VARY));
        let auth_res = list_cache_response(&req, &ctx_for(Some("u-1")), false, &json!({ "items": [] }));
        assert_eq!(resp_header(&auth_res, "Cache-Control"), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
    }

    #[test]
    fn reviews_catalog_join_computes_stats_and_pagination() {
        let state = make_state();
        let rows = vec![
            pg_reviews::ReviewFeedRow {
                id: "r1".into(), title_id: "t-1".into(), user_id: "u-owner".into(),
                author: "방장".into(), avatar: "#336699".into(), rating_x10: 50,
                text: "명작이에요".into(), tags: vec!["추천".into()], spoiler: false,
                likes: 10, created_at: "2026-10-01T00:00:00.000Z".into(),
            },
            pg_reviews::ReviewFeedRow {
                id: "r2".into(), title_id: "t-2".into(), user_id: "u-mod".into(),
                author: "운영자".into(), avatar: "#336699".into(), rating_x10: 35,
                text: "스포 포함".into(), tags: vec![], spoiler: true,
                likes: 2, created_at: "2026-09-30T00:00:00.000Z".into(),
            },
            pg_reviews::ReviewFeedRow {
                id: "r-missing".into(), title_id: "unknown-title".into(), user_id: "u-mod".into(),
                author: "운영자".into(), avatar: "#336699".into(), rating_x10: 10,
                text: "카탈로그 외 작품".into(), tags: vec![], spoiler: false,
                likes: 0, created_at: "2026-09-29T00:00:00.000Z".into(),
            },
        ];
        let out = join_reviews_with_catalog(&state, rows, "recent", 1, 0, 1_760_000_000_000);
        assert_eq!(out["stats"]["total"], 2);
        assert_eq!(out["stats"]["distinctTitles"], 2);
        assert_eq!(out["stats"]["spoilerPct"], 50);
        assert_eq!(out["feed"].as_array().map(Vec::len), Some(1));
        assert_eq!(out["feed"][0]["rating"], 5);
        assert_eq!(out["feed"][0]["title"]["id"], "t-1");
        assert_eq!(out["hasMore"], true);
        assert_eq!(out["nextOffset"], 1);
        assert_eq!(out["source"], "database");
    }
}
