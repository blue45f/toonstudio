#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 카탈로그(7) · 게시/수명주기/검수(7) · 라이브러리(5) · AI 추천(1) PG17 핸들러.

use serde_json::{json, Value};

use super::catalog_cursor::{parse_list_query, CatalogListQuery};
use super::manifest_validation::validate_publish_manifest;
use super::pg17::{
    coded_err, map_pg_rw_err, optional_viewer_id, private_no_store_err, require_pg17_active_actor,
    require_pg17_staff_actor, require_pg17_user_401, require_pg17_user_403, MarketRoute,
    PUBLIC_RESOURCE_CACHE_CONTROL, VARY_AUTH_HEADERS,
};
use super::recommendations::{is_safe_ai_reason, parse_recommendation_request};
use super::semver_and_canon::is_valid_resource_key;
use super::{
    parse_strict_json_object, private_no_store_json, require_uuid_param, CACHE_PRIVATE_NO_STORE,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator_marketplace::{
    self as pg_market, catalog as pg_cat, library as pg_lib,
    publish_moderation as pg_pub, recommendations as pg_rec,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::native_dispatch::has_sensitive_auth_headers;
use crate::security_middleware::{ApiError, RequestContext};

fn public_read_json(
    req: &HttpRequest,
    ctx: &RequestContext,
    value: &Value,
    cacheable: bool,
) -> HttpResponse {
    let mut res = HttpResponse::json(200, value);
    let public_ok = cacheable
        && matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && ctx.auth_user.is_none()
        && !has_sensitive_auth_headers(req);
    res.set_header(
        "Cache-Control",
        if public_ok {
            PUBLIC_RESOURCE_CACHE_CONTROL
        } else {
            CACHE_PRIVATE_NO_STORE
        },
    );
    res.set_header("Vary", VARY_AUTH_HEADERS);
    res
}

fn to_pg_catalog_input(q: &CatalogListQuery) -> pg_cat::CatalogListInput {
    pg_cat::CatalogListInput {
        limit: Some(q.limit),
        cursor: q.cursor.clone(),
        search: q.search.clone(),
        tag: q.tag.clone(),
        kind: q.kind.clone(),
        license: q.license.clone(),
        publisher_id: q.publisher.clone(),
        contains_ai: q.contains_ai,
        engine: q.engine.clone(),
        commercial: q.commercial,
        origin: q.origin.clone(),
        sort: q.sort.clone(),
    }
}

fn parse_history_paging(
    req: &HttpRequest,
    require_pkg: bool,
) -> Result<(usize, Option<i32>, Option<String>), ApiError> {
    for key in req.query.keys() {
        let allowed = if require_pkg {
            matches!(key.as_str(), "limit" | "cursor" | "packageId")
        } else {
            matches!(key.as_str(), "limit" | "cursor")
        };
        if !allowed {
            return Err(ApiError::bad_request("허용되지 않은 이력 조회 파라미터예요."));
        }
    }
    let limit = match req.query_first("limit") {
        None => pg_market::MAX_PAGE_SIZE,
        Some(raw) => {
            let n: usize = raw
                .trim()
                .parse()
                .map_err(|_| ApiError::bad_request("limit은 1~20 정수여야 해요."))?;
            if !(1..=pg_market::MAX_PAGE_SIZE).contains(&n) {
                return Err(ApiError::bad_request("limit은 1~20 정수여야 해요."));
            }
            n
        }
    };
    let cursor = match req.query_first("cursor") {
        None => None,
        Some(raw) => {
            let n: i32 = raw
                .trim()
                .parse()
                .map_err(|_| ApiError::bad_request("cursor는 양의 정수여야 해요."))?;
            if !(1..=pg_market::MAX_RELEASE_ORDINAL).contains(&n) {
                return Err(ApiError::bad_request("cursor 범위를 벗어났어요."));
            }
            Some(n)
        }
    };
    let pkg = if require_pkg {
        let p = req
            .query_first("packageId")
            .map(str::trim)
            .filter(|s| is_valid_resource_key(s))
            .ok_or_else(|| ApiError::bad_request("packageId가 올바르지 않아요."))?;
        Some(p.to_string())
    } else {
        None
    };
    Ok((limit, cursor, pkg))
}

fn sanitize_reason_fragment(raw: &str, max_chars: usize) -> String {
    const FORBIDDEN: [&[u8]; 5] = [b"https:", b"http:", b"javascript:", b"data:", b"www."];
    let mut cleaned: String = raw
        .chars()
        .map(|c| {
            if (c as u32) < 32
                || (c as u32) == 127
                || matches!(c, '<' | '>' | '[' | ']' | '`')
            {
                ' '
            } else {
                c
            }
        })
        .collect();
    loop {
        let bytes = cleaned.as_bytes();
        let found = FORBIDDEN.iter().find_map(|pat| {
            (bytes.len() >= pat.len())
                .then(|| {
                    bytes
                        .windows(pat.len())
                        .position(|w| w.eq_ignore_ascii_case(pat))
                })
                .flatten()
                .map(|pos| (pos, pos + pat.len()))
        });
        let Some((s, e)) = found else {
            break;
        };
        cleaned.replace_range(s..e, " ");
    }
    cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max_chars)
        .collect::<String>()
        .trim()
        .to_string()
}

fn deterministic_rank_pg_candidates(
    brief: &str,
    candidates: &[pg_rec::RecommendationCandidate],
) -> pg_rec::AiCompletionOutput {
    let brief_lower = brief.trim().to_lowercase();
    let mut scored: Vec<(&pg_rec::RecommendationCandidate, i64)> = candidates
        .iter()
        .map(|c| {
            let mut s = 0i64;
            let name_l = c.name.to_lowercase();
            if name_l == brief_lower {
                s += 1200;
            } else if name_l.contains(&brief_lower) && !brief_lower.is_empty() {
                s += 400;
            }
            for tok in brief_lower.split_whitespace() {
                if name_l.contains(tok) {
                    s += 120;
                }
                if c.tags.iter().any(|t| t.to_lowercase().contains(tok)) {
                    s += 80;
                }
            }
            (c, s)
        })
        .collect();
    scored.sort_by(|(a, sa), (b, sb)| {
        sb.cmp(sa)
            .then_with(|| b.created_at.cmp(&a.created_at))
            .then_with(|| b.id.cmp(&a.id))
    });
    let picked: Vec<Value> = scored
        .into_iter()
        .take(pg_rec::MARKET_AI_MAX_RECOMMENDATIONS)
        .map(|(c, score)| {
            let tag_hint = c
                .tags
                .iter()
                .take(3)
                .map(|t| sanitize_reason_fragment(t, 24))
                .filter(|t| !t.is_empty())
                .collect::<Vec<_>>()
                .join(", ");
            let display_name = sanitize_reason_fragment(&c.name, 40);
            let name_ref = if display_name.is_empty() {
                "공개 소재"
            } else {
                display_name.as_str()
            };
            let raw_reason = if !tag_hint.is_empty() && score > 0 {
                format!(
                    "{name_ref}({}) 소재의 {tag_hint} 태그가 요청한 제작 의도와 잘 맞아요.",
                    c.kind
                )
            } else {
                format!("{name_ref}({}) 공개 소재를 현재 작업 조건의 후보로 추천해요.", c.kind)
            };
            let candidate_reason: String = raw_reason
                .chars()
                .take(pg_rec::MARKET_AI_REASON_MAX_CHARS)
                .collect();
            let reason = if is_safe_ai_reason(&candidate_reason) {
                candidate_reason
            } else {
                "현재 작업 조건과 잘 맞는 공개 마켓 소재로 추천해요.".to_string()
            };
            json!({ "id": c.id, "reason": reason })
        })
        .collect();
    pg_rec::AiCompletionOutput {
        provider: "toonstudio_catalog_ranker".into(),
        model: "catalog-relevance-deterministic".into(),
        content: json!({ "items": picked }).to_string(),
    }
}

pub(super) fn handle_recommendations_with<F>(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    ai_call: F,
) -> Result<HttpResponse, ApiError>
where
    F: FnOnce(&str, &[pg_rec::RecommendationCandidate]) -> Result<pg_rec::AiCompletionOutput, PgRwError>,
{
    let unauth = || {
        private_no_store_err(ApiError::unauthorized(
            Some("MARKET_AI_LOGIN_REQUIRED"),
            "마켓 AI 추천을 사용하려면 로그인해 주세요.",
        ))
    };
    let uid = require_pg17_user_401(
        ctx,
        "MARKET_AI_LOGIN_REQUIRED",
        "마켓 AI 추천을 사용하려면 로그인해 주세요.",
    )?;
    let check_uid = uid.clone();
    pool.with_query_client(move |client| {
        Box::pin(async move { pg_market::require_active_actor(&client, &check_uid).await })
    })
    .map_err(|err| match err {
        PgRwError::Forbidden(_) | PgRwError::Unauthorized(_) => unauth(),
        other => map_pg_rw_err(other),
    })?;

    req.single_header("idempotency-key")
        .map(str::trim)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(|| {
            coded_err(
                400,
                "Bad Request",
                "MARKET_AI_IDEMPOTENCY_REQUIRED",
                "유효한 Idempotency-Key UUID 헤더가 필요해요.",
            )
        })?;
    let body = parse_strict_json_object(req)?;
    let parsed = parse_recommendation_request(&body)?;
    let filters = pg_rec::RecommendationFilters {
        search: parsed.filters.search,
        tag: parsed.filters.tag,
        kind: parsed.filters.kind,
        license: parsed.filters.license,
        publisher: parsed.filters.publisher,
        contains_ai: parsed.filters.contains_ai,
        engine: parsed.filters.engine,
        commercial: parsed.filters.commercial,
        origin: parsed.filters.origin,
    };
    // 외부 AI 호출은 `execute_recommendations_outside_tx` 내부에서 DB 트랜잭션 완전 종료 후 실행된다.
    let val = pg_rec::execute_recommendations_outside_tx(pool, &parsed.brief, &filters, ai_call)
        .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn dispatch(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    route: MarketRoute<'_>,
) -> Result<HttpResponse, ApiError> {
    match route {
        MarketRoute::ListPublic => {
            let query = parse_list_query(req)?;
            let input = to_pg_catalog_input(&query);
            let val = pg_cat::list_public_resources(pool, &input, optional_viewer_id(ctx))
                .map_err(map_pg_rw_err)?;
            Ok(public_read_json(req, ctx, &val, true))
        }
        MarketRoute::ListMine => {
            let uid = require_pg17_user_403(ctx)?;
            let query = parse_list_query(req)?;
            let input = to_pg_catalog_input(&query);
            let val = pg_cat::list_mine_resources(pool, &uid, &input).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::ListOwnedHeads => {
            let uid = require_pg17_user_403(ctx)?;
            let query = parse_list_query(req)?;
            let input = to_pg_catalog_input(&query);
            let val = pg_cat::list_owned_heads(pool, &uid, &input).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::ListOwnedHistory => {
            let uid = require_pg17_user_403(ctx)?;
            let (limit, cursor, pkg_opt) = parse_history_paging(req, true)?;
            let pkg = pkg_opt.unwrap_or_default();
            let val = pg_cat::list_owned_history(pool, &uid, &pkg, limit, cursor)
                .map_err(map_pg_rw_err)?
                .ok_or_else(|| {
                    coded_err(
                        404,
                        "Not Found",
                        "creator_marketplace_owned_history_not_found",
                        "내 마켓 패키지 이력을 찾지 못했어요.",
                    )
                })?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::GetIdentity(raw_id) => {
            let id = require_uuid_param(raw_id, "id")?;
            let val = pg_cat::get_resource_identity(pool, &id)
                .map_err(map_pg_rw_err)?
                .ok_or_else(|| {
                    coded_err(
                        404,
                        "Not Found",
                        "creator_marketplace_identity_not_found",
                        "확인할 마켓 릴리스 식별자를 찾지 못했어요.",
                    )
                })?;
            let cacheable = val.get("availability").and_then(Value::as_str) == Some("listed");
            Ok(public_read_json(req, ctx, &val, cacheable))
        }
        MarketRoute::GetPublicHistory(raw_id) => {
            let id = require_uuid_param(raw_id, "id")?;
            let (limit, cursor, _) = parse_history_paging(req, false)?;
            let val = pg_cat::get_public_history(pool, &id, limit, cursor)
                .map_err(map_pg_rw_err)?
                .ok_or_else(|| {
                    coded_err(
                        404,
                        "Not Found",
                        "creator_marketplace_history_anchor_not_found",
                        "릴리스 이력을 확인할 마켓 리소스를 찾지 못했어요.",
                    )
                })?;
            let cacheable = val
                .get("anchor")
                .and_then(|a| a.get("listed"))
                .and_then(Value::as_bool)
                == Some(true);
            Ok(public_read_json(req, ctx, &val, cacheable))
        }
        MarketRoute::GetById(raw_id) => {
            let id = require_uuid_param(raw_id, "id")?;
            let val = pg_cat::get_resource_by_id(pool, &id, optional_viewer_id(ctx))
                .map_err(map_pg_rw_err)?
                .ok_or_else(|| ApiError::not_found("공유 리소스를 찾을 수 없어요."))?;
            Ok(public_read_json(req, ctx, &val, true))
        }
        MarketRoute::Publish => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let body = parse_strict_json_object(req)?;
            let v = validate_publish_manifest(&body)?;
            let input = pg_pub::PublishResourceInput {
                package_id: v.package_id,
                name: v.name,
                description: v.description,
                tags: v.tags,
                kind: v.kind,
                resource_version: v.resource_version,
                minimum_studio_version: v.minimum_studio_version,
                license: v.license,
                provenance_origin: v.provenance_origin,
                manifest: v.manifest,
                manifest_hash: v.manifest_hash,
                manifest_byte_size: v.manifest_byte_size,
            };
            let val = pg_pub::publish_resource(pool, &uid, &input).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &val))
        }
        MarketRoute::DeleteOwned(raw_id) => {
            let uid = require_pg17_user_403(ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            if !pg_pub::delete_owned_resource(pool, &uid, &id).map_err(map_pg_rw_err)? {
                return Err(ApiError::not_found("목록에서 내릴 공유 리소스를 찾을 수 없어요."));
            }
            Ok(private_no_store_json(200, &json!({ "delisted": true })))
        }
        MarketRoute::RelistOwned(raw_id) => {
            let uid = require_pg17_user_403(ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let val = pg_pub::relist_owned_resource(pool, &uid, &id)
                .map_err(map_pg_rw_err)?
                .ok_or_else(|| {
                    coded_err(
                        404,
                        "Not Found",
                        "creator_marketplace_relist_target_not_found",
                        "다시 등록할 내 마켓 리소스를 찾지 못했어요.",
                    )
                })?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::Report(raw_id) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let body = parse_strict_json_object(req)?;
            if body.keys().any(|k| !matches!(k.as_str(), "reason" | "details")) {
                return Err(ApiError::bad_request("신고 요청 형식이 올바르지 않아요."));
            }
            let reason = body
                .get("reason")
                .and_then(Value::as_str)
                .filter(|r| pg_market::REPORT_REASONS.contains(r))
                .ok_or_else(|| ApiError::bad_request("올바른 신고 사유를 선택해 주세요."))?
                .to_string();
            let details = match body.get("details") {
                None => String::new(),
                Some(Value::String(s)) if s.trim().chars().count() <= 500 => s.trim().to_string(),
                _ => return Err(ApiError::bad_request("신고 상세 내용은 500자 이하여야 해요.")),
            };
            let input = pg_pub::ReportResourceInput {
                resource_id: id,
                reason,
                details,
            };
            let val = pg_pub::report_resource(pool, &uid, &input).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &val))
        }
        MarketRoute::ListModeration => {
            let uid = require_pg17_staff_actor(pool, ctx, None, pg_market::ADMIN_ONLY_MSG)?;
            for key in req.query.keys() {
                if !matches!(key.as_str(), "status" | "limit" | "offset") {
                    return Err(ApiError::bad_request("허용되지 않은 검수 큐 파라미터예요."));
                }
            }
            let status = match req.query_first("status") {
                None => None,
                Some(s) if pg_market::REPORT_STATUSES.contains(&s) => Some(s.to_string()),
                Some(_) => return Err(ApiError::bad_request("올바르지 않은 신고 상태예요.")),
            };
            let limit = match req.query_first("limit") {
                None => None,
                Some(raw) => {
                    let n: usize = raw
                        .trim()
                        .parse()
                        .map_err(|_| ApiError::bad_request("limit은 1~50 정수여야 해요."))?;
                    if !(1..=pg_market::MAX_MODERATION_PAGE_SIZE).contains(&n) {
                        return Err(ApiError::bad_request("limit은 1~50 정수여야 해요."));
                    }
                    Some(n)
                }
            };
            let offset = match req.query_first("offset") {
                None => None,
                Some(raw) => {
                    let n: usize = raw
                        .trim()
                        .parse()
                        .map_err(|_| ApiError::bad_request("offset은 0~1000000 정수여야 해요."))?;
                    if n > pg_market::MAX_MODERATION_OFFSET {
                        return Err(ApiError::bad_request("offset은 0~1000000 정수여야 해요."));
                    }
                    Some(n)
                }
            };
            let query = pg_pub::ModerationQueueQuery {
                status,
                limit,
                offset,
            };
            let val = pg_pub::list_moderation_queue(pool, &uid, &query).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::ModerateResource(raw_id) => {
            let uid = require_pg17_staff_actor(pool, ctx, None, pg_market::ADMIN_ONLY_MSG)?;
            let id = require_uuid_param(raw_id, "id")?;
            let body = parse_strict_json_object(req)?;
            if body
                .keys()
                .any(|k| !matches!(k.as_str(), "action" | "sourceReportId" | "note"))
            {
                return Err(ApiError::bad_request("모더레이션 요청 형식이 올바르지 않아요."));
            }
            let action = body
                .get("action")
                .and_then(Value::as_str)
                .filter(|a| pg_market::MODERATION_ACTIONS.contains(a))
                .ok_or_else(|| ApiError::bad_request("지원하지 않는 모더레이션 동작이에요."))?
                .to_string();
            let note = body
                .get("note")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 500)
                .ok_or_else(|| ApiError::bad_request("검수 메모는 1~500자여야 해요."))?
                .to_string();
            let source_report_id = match body.get("sourceReportId") {
                None => None,
                Some(Value::String(s)) if is_valid_uuid(s) => Some(s.to_ascii_lowercase()),
                _ => return Err(ApiError::bad_request("sourceReportId는 UUID여야 해요.")),
            };
            let input = pg_pub::ModerateResourceInput {
                resource_id: id,
                action,
                note,
                source_report_id,
            };
            let val = pg_pub::moderate_resource(pool, &uid, &input)
                .map_err(map_pg_rw_err)?
                .ok_or_else(|| {
                    coded_err(
                        404,
                        "Not Found",
                        "creator_marketplace_moderation_target_not_found",
                        "검수할 마켓 리소스를 찾지 못했어요.",
                    )
                })?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::DismissOrphanReport(raw_id) => {
            let uid = require_pg17_staff_actor(
                pool,
                ctx,
                None,
                "관리자만 고아 마켓 신고를 종결할 수 있어요.",
            )?;
            let id = require_uuid_param(raw_id, "id")?;
            let body = parse_strict_json_object(req)?;
            if body.len() != 2 || body.get("action").and_then(Value::as_str) != Some("dismiss") {
                return Err(ApiError::bad_request("고아 신고 종결 요청 형식이 올바르지 않아요."));
            }
            let note = body
                .get("note")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 500)
                .ok_or_else(|| ApiError::bad_request("검수 메모는 1~500자여야 해요."))?
                .to_string();
            let val = pg_pub::dismiss_orphan_report(pool, &uid, &id, &note)
                .map_err(map_pg_rw_err)?
                .ok_or_else(|| {
                    coded_err(
                        404,
                        "Not Found",
                        "creator_marketplace_orphan_report_not_found",
                        "종결할 마켓 신고를 찾지 못했어요.",
                    )
                })?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::ListLibrary => {
            let uid = require_pg17_user_403(ctx)?;
            for key in req.query.keys() {
                if !matches!(key.as_str(), "limit" | "cursor" | "view" | "logicalPackId") {
                    return Err(ApiError::bad_request("허용되지 않은 라이브러리 파라미터예요."));
                }
            }
            let limit = match req.query_first("limit") {
                None => None,
                Some(raw) => {
                    let n: usize = raw
                        .trim()
                        .parse()
                        .map_err(|_| ApiError::bad_request("limit은 1~50 정수여야 해요."))?;
                    if !(1..=pg_market::MAX_LIBRARY_PAGE_SIZE).contains(&n) {
                        return Err(ApiError::bad_request("limit은 1~50 정수여야 해요."));
                    }
                    Some(n)
                }
            };
            let view = match req.query_first("view") {
                None => None,
                Some(v) if matches!(v, "active" | "archived" | "all") => Some(v.to_string()),
                Some(_) => return Err(ApiError::bad_request("지원하지 않는 view 값이에요.")),
            };
            let logical_pack_id = match req.query_first("logicalPackId") {
                None => None,
                Some(raw) if pg_lib::is_valid_logical_pack_id(raw) => Some(raw.to_string()),
                Some(_) => {
                    return Err(ApiError::bad_request("logicalPackId 형식이 올바르지 않아요."));
                }
            };
            let input = pg_lib::LibraryListInput {
                view,
                logical_pack_id,
                limit,
                cursor: req.query_first("cursor").map(str::to_string),
            };
            let val = pg_lib::list_library(pool, &uid, &input).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::ResolveAcquisitionTarget(raw_id) => {
            let uid = require_pg17_user_403(ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let val =
                pg_lib::resolve_acquisition_target(pool, &uid, &id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::Acquire(raw_id) => {
            let uid = require_pg17_user_403(ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let val = pg_lib::acquire_resource(pool, &uid, &id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::ConfirmStudioInstall(raw_id) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let body = parse_strict_json_object(req)?;
            if body.len() != 3 || body.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
                return Err(ApiError::bad_request("설치 확인 요청 형식이 올바르지 않아요."));
            }
            let logical_pack_id = body
                .get("logicalPackId")
                .and_then(Value::as_str)
                .filter(|s| pg_lib::is_valid_logical_pack_id(s))
                .ok_or_else(|| ApiError::bad_request("logicalPackId 형식이 올바르지 않아요."))?
                .to_string();
            let package_fingerprint = body
                .get("packageFingerprint")
                .and_then(Value::as_str)
                .ok_or_else(|| ApiError::bad_request("packageFingerprint 형식이 올바르지 않아요."))?
                .to_string();
            let input = pg_lib::ConfirmStudioInstallInput {
                release_id: id,
                logical_pack_id,
                package_fingerprint,
            };
            let val =
                pg_lib::confirm_studio_install(pool, &uid, &input).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::SetLibraryArchived(raw_id) => {
            let uid = require_pg17_active_actor(pool, ctx)?;
            let id = require_uuid_param(raw_id, "id")?;
            let body = parse_strict_json_object(req)?;
            if body.len() != 1 {
                return Err(ApiError::bad_request("보관 요청 형식이 올바르지 않아요."));
            }
            let archived = body
                .get("archived")
                .and_then(Value::as_bool)
                .ok_or_else(|| ApiError::bad_request("archived 불리언 값이 필요해요."))?;
            let val = pg_lib::set_library_archived(pool, &uid, &id, archived)
                .map_err(map_pg_rw_err)?
                .ok_or_else(|| {
                    coded_err(
                        404,
                        "Not Found",
                        "creator_marketplace_library_item_not_found",
                        "내 라이브러리 항목을 찾을 수 없어요.",
                    )
                })?;
            Ok(private_no_store_json(200, &val))
        }
        MarketRoute::Recommendations => {
            handle_recommendations_with(pool, req, ctx, |_prompt, cands| {
                // 현재 PG17 경로에는 외부 LLM 키가 연결되어 있지 않으므로 결정론 랭커를 트랜잭션 밖에서 실행한다.
                Ok(deterministic_rank_pg_candidates(
                    &extract_brief_or_empty(_prompt),
                    cands,
                ))
            })
        }
        _ => Err(ApiError::not_found("지원하지 않는 마켓 경로예요.")),
    }
}

fn extract_brief_or_empty(prompt_json: &str) -> String {
    serde_json::from_str::<Value>(prompt_json)
        .ok()
        .and_then(|v| v.get("brief").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_default()
}
