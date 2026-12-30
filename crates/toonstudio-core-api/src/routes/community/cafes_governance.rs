#![forbid(unsafe_code)]
//! 게시판 목록(`/api/community/boards`) 및 카페 CRUD·가입·탈퇴 핸들러(8개 라우트).

use std::collections::BTreeMap;
use std::net::IpAddr;
use std::sync::Mutex;

use serde_json::{json, Value};

use super::cafe_access::{
    accessible_cafe_slugs, effective_viewer_role, project_cafe, push_moderation_log, require_cafe,
    require_manage_role, resolve_unique_slug, validate_cafe_create_input,
    validate_cafe_update_input, viewer_state_for_cafe, ModLogInput,
};
use super::types::{
    CommunityAttachmentRuntime, CommunityCafeMemberRecord, CommunityCafeRecord, CommunityLedger,
    COMMUNITY_CAFE_KINDS, MAX_OWNED_COMMUNITIES,
};
use super::{
    clean_inline, conflict_msg, enforce_community_rate_limit, has_auth_headers, no_store_json,
    parse_body_object_lenient, parse_bool_query, parse_limit_default, private_vary_json,
    require_user_401, snapshot_blocked_users, viewer_id_from_ctx, RateLimitRule,
    PRIVATE_NO_STORE_CACHE_CONTROL, PUBLIC_BOARDS_CACHE_CONTROL, PUBLIC_BOARDS_VARY,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const CAFE_CREATE_LIMIT: usize = 4;
const CAFE_CREATE_WINDOW_MS: u64 = 60 * 60_000;

pub(super) fn handle_list_boards(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    req: &HttpRequest,
    viewer_id: Option<&str>,
    public_cache: bool,
) -> Result<HttpResponse, ApiError> {
    let scope = req
        .query_first("scope")
        .filter(|s| matches!(*s, "title" | "author" | "pencafe" | "cafe" | "all"))
        .unwrap_or("all");
    let sort = match req.query_first("sort") {
        Some("recent") => "recent",
        _ => "popular",
    };
    let limit = parse_limit_default(req.query_first("limit"), 20);
    let search = req
        .query_first("q")
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_default();
    let now_ms = unix_timestamp_ms();
    let blocked = snapshot_blocked_users(state, viewer_id)?;

    let body = run_ledger(state, ledger, true, |data| {
        let accessible_cafes = accessible_cafe_slugs(data, viewer_id, now_ms);
        let mut grouped: BTreeMap<(String, String, String), (usize, usize, u64)> = BTreeMap::new();
        for post in &data.posts {
            if post.hidden || blocked.contains(&post.user_id) {
                continue;
            }
            if scope != "all" && post.scope != scope {
                continue;
            }
            if post.scope == "cafe" && !accessible_cafes.contains(&post.target_id) {
                continue;
            }
            if !search.is_empty() && !post.target_label.to_lowercase().contains(&search) {
                continue;
            }
            let post_replies = data
                .post_replies
                .iter()
                .filter(|r| r.post_id == post.id && !blocked.contains(&r.user_id))
                .count();
            let key = (
                post.scope.clone(),
                post.target_id.clone(),
                post.target_label.clone(),
            );
            let entry = grouped.entry(key).or_insert((0, 0, 0));
            entry.0 += 1;
            entry.1 += post_replies;
            entry.2 = entry.2.max(post.created_at_ms);
        }
        type BoardRollupRow = ((String, String, String), (usize, usize, u64));
        let mut rows: Vec<BoardRollupRow> = grouped.into_iter().collect();
        if sort == "recent" {
            rows.sort_by(|a, b| b.1 .2.cmp(&a.1 .2).then_with(|| b.1 .0.cmp(&a.1 .0)));
        } else {
            rows.sort_by(|a, b| {
                b.1 .1
                    .cmp(&a.1 .1)
                    .then_with(|| b.1 .0.cmp(&a.1 .0))
                    .then_with(|| b.1 .2.cmp(&a.1 .2))
            });
        }
        rows.truncate(limit);
        let items: Vec<Value> = rows
            .into_iter()
            .map(|((sc, tid, label), (post_count, reply_count, latest_ms))| {
                json!({
                    "scope": sc,
                    "targetId": tid,
                    "targetLabel": label,
                    "postCount": post_count,
                    "replyCount": reply_count,
                    "latestPostAt": format_iso8601_utc(latest_ms),
                })
            })
            .collect();
        Ok(json!({
            "items": items,
            "meta": {
                "scope": scope,
                "sort": sort,
                "limit": limit,
                "total": items.len(),
                "generatedAt": format_iso8601_utc(now_ms),
            }
        }))
    })?;

    if public_cache {
        let mut res = HttpResponse::json(200, &body);
        res.set_header("Cache-Control", PUBLIC_BOARDS_CACHE_CONTROL);
        res.set_header("Vary", PUBLIC_BOARDS_VARY);
        Ok(res)
    } else {
        Ok(private_vary_json(200, &body))
    }
}

pub(super) fn handle_list_cafes(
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
    let sort = match req.query_first("sort") {
        Some("recent") => "recent",
        _ => "popular",
    };
    let genre = clean_inline(req.query_first("genre").unwrap_or(""), 30);
    let kind = req
        .query_first("kind")
        .filter(|k| COMMUNITY_CAFE_KINDS.contains(k));
    let search = clean_inline(req.query_first("q").unwrap_or(""), 80).to_lowercase();
    let now_ms = unix_timestamp_ms();

    let body = run_ledger(state, ledger, true, |data| {
        let owner_ids: Vec<&str> = data.cafes.iter().map(|c| c.created_by.as_str()).collect();
        let profiles = state.domain_profiles(owner_ids, false)?;
        let mut matched: Vec<(&CommunityCafeRecord, usize, usize)> = data
            .cafes
            .iter()
            .filter(|c| !c.hidden && c.status == "active")
            .filter(|c| {
                let st = viewer_state_for_cafe(data, &c.id, viewer_id, now_ms);
                let is_member = !st.banned && st.role.is_some();
                let is_pending = !st.banned && !is_member && st.pending_request_id.is_some();
                if mine_only {
                    is_member || is_pending
                } else {
                    c.visibility == "public" || is_member
                }
            })
            .filter(|c| genre.is_empty() || c.genre == genre)
            .filter(|c| kind.is_none_or(|k| c.kind == k))
            .filter(|c| {
                search.is_empty()
                    || c.name.to_lowercase().contains(&search)
                    || c.description.to_lowercase().contains(&search)
            })
            .map(|c| {
                let mc = data
                    .cafe_members
                    .iter()
                    .filter(|m| m.cafe_id == c.id)
                    .count();
                let pc = data
                    .posts
                    .iter()
                    .filter(|p| p.scope == "cafe" && p.target_id == c.slug && !p.hidden)
                    .count();
                (c, mc, pc)
            })
            .collect();
        if sort == "recent" {
            matched.sort_by_key(|a| std::cmp::Reverse(a.0.created_at_ms));
        } else {
            matched.sort_by(|a, b| {
                b.1.cmp(&a.1)
                    .then_with(|| b.2.cmp(&a.2))
                    .then_with(|| b.0.created_at_ms.cmp(&a.0.created_at_ms))
            });
        }
        matched.truncate(40);
        let items: Vec<Value> = matched
            .into_iter()
            .map(|(c, _, _)| project_cafe(data, c, viewer_id, &profiles, now_ms))
            .collect();
        Ok(json!({
            "items": items,
            "meta": {
                "sort": sort,
                "total": items.len(),
                "generatedAt": format_iso8601_utc(now_ms),
            }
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

pub(super) fn handle_create_cafe(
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
            bucket: "cafe-create",
            limit: CAFE_CREATE_LIMIT,
            window_ms: CAFE_CREATE_WINDOW_MS,
        },
    )?;
    let body_map = parse_body_object_lenient(req);
    let input = validate_cafe_create_input(&body_map)?;
    let now_ms = unix_timestamp_ms();

    let out = run_ledger(state, ledger, false, |data| {
        let active_owned = data
            .cafe_members
            .iter()
            .filter(|m| m.user_id == user_id && m.role == "owner")
            .filter(|m| {
                data.cafes
                    .iter()
                    .any(|c| c.id == m.cafe_id && c.status == "active")
            })
            .count();
        if active_owned >= MAX_OWNED_COMMUNITIES {
            return Err(conflict_msg(&format!(
                "한 계정은 활성 커뮤니티를 최대 {MAX_OWNED_COMMUNITIES}개까지 운영할 수 있어요."
            )));
        }
        let slug = resolve_unique_slug(data, &input.name, input.slug.as_deref())?;
        let cafe_id = random_uuid_v4();
        data.cafes.push(CommunityCafeRecord {
            id: cafe_id.clone(),
            slug: slug.clone(),
            name: input.name,
            description: input.description,
            genre: input.genre,
            kind: input.kind,
            tags: input.tags,
            visibility: input.visibility.clone(),
            join_policy: input.join_policy.clone(),
            posting_policy: input.posting_policy,
            rules: input.rules,
            status: "active".to_string(),
            created_by: user_id.clone(),
            hidden: false,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        });
        data.cafe_members.push(CommunityCafeMemberRecord {
            cafe_id: cafe_id.clone(),
            user_id: user_id.clone(),
            role: "owner".to_string(),
            joined_at_ms: now_ms,
        });
        push_moderation_log(
            data,
            ModLogInput {
                cafe_id: &cafe_id,
                actor_id: Some(&user_id),
                action: "community-created",
                target_user_id: None,
                target_post_id: None,
                metadata: json!({
                    "visibility": input.visibility,
                    "joinPolicy": input.join_policy
                }),
            },
            now_ms,
        );
        let profiles = state.domain_profiles([user_id.as_str()], false)?;
        let cafe = require_cafe(data, &slug)?;
        Ok(project_cafe(data, cafe, Some(&user_id), &profiles, now_ms))
    })?;
    Ok(no_store_json(201, &out))
}

pub(super) fn handle_get_cafe(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    if slug.trim().is_empty() {
        return Err(ApiError::bad_request("slug 필요"));
    }
    let viewer_id = viewer_id_from_ctx(ctx);
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |data| {
        let cafe = require_cafe(data, slug)?;
        let profiles = state.domain_profiles([cafe.created_by.as_str()], false)?;
        Ok(project_cafe(data, cafe, viewer_id, &profiles, now_ms))
    })?;
    Ok(no_store_json(200, &out))
}

pub(super) fn handle_update_cafe(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let body_map = parse_body_object_lenient(req);
    let input = validate_cafe_update_input(&body_map)?;
    let now_ms = unix_timestamp_ms();

    let out = run_ledger(state, ledger, false, |data| {
        let (cafe_ref, _) = require_manage_role(data, slug, &actor_id, now_ms)?;
        if cafe_ref.status == "archived" {
            return Err(ApiError::forbidden("보관된 커뮤니티 설정은 변경할 수 없어요."));
        }
        let cafe_id = cafe_ref.id.clone();
        let cafe_slug = cafe_ref.slug.clone();
        if let Some(cafe) = data.cafes.iter_mut().find(|c| c.id == cafe_id) {
            if let Some(v) = input.name {
                cafe.name = v;
            }
            if let Some(v) = input.description {
                cafe.description = v;
            }
            if let Some(v) = input.genre {
                cafe.genre = v;
            }
            if let Some(v) = input.kind {
                cafe.kind = v;
            }
            if let Some(v) = input.tags {
                cafe.tags = v;
            }
            if let Some(v) = input.visibility {
                cafe.visibility = v;
            }
            if let Some(v) = input.join_policy {
                cafe.join_policy = v;
            }
            if let Some(v) = input.posting_policy {
                cafe.posting_policy = v;
            }
            if let Some(v) = input.rules {
                cafe.rules = v;
            }
            cafe.updated_at_ms = now_ms;
        }
        push_moderation_log(
            data,
            ModLogInput {
                cafe_id: &cafe_id,
                actor_id: Some(&actor_id),
                action: "settings-updated",
                target_user_id: None,
                target_post_id: None,
                metadata: json!({ "fields": input.touched_fields.join(",") }),
            },
            now_ms,
        );
        let cafe = require_cafe(data, &cafe_slug)?;
        let profiles = state.domain_profiles([cafe.created_by.as_str()], false)?;
        Ok(project_cafe(data, cafe, Some(&actor_id), &profiles, now_ms))
    })?;
    Ok(no_store_json(200, &out))
}

pub(super) fn handle_archive_cafe(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |data| {
        let cafe = require_cafe(data, slug)?;
        let role = effective_viewer_role(data, &cafe.id, Some(&actor_id), now_ms);
        if role.as_deref() != Some("owner") {
            return Err(ApiError::forbidden("소유자만 커뮤니티를 보관할 수 있어요."));
        }
        let cafe_id = cafe.id.clone();
        let cafe_slug = cafe.slug.clone();
        if cafe.status != "archived" {
            if let Some(c) = data.cafes.iter_mut().find(|c| c.id == cafe_id) {
                c.status = "archived".to_string();
                c.updated_at_ms = now_ms;
            }
            push_moderation_log(
                data,
                ModLogInput {
                    cafe_id: &cafe_id,
                    actor_id: Some(&actor_id),
                    action: "community-archived",
                    target_user_id: None,
                    target_post_id: None,
                    metadata: crate::http_types::json_empty_object(),
                },
                now_ms,
            );
        }
        let refreshed = require_cafe(data, &cafe_slug)?;
        let profiles = state.domain_profiles([refreshed.created_by.as_str()], false)?;
        Ok(project_cafe(
            data,
            refreshed,
            Some(&actor_id),
            &profiles,
            now_ms,
        ))
    })?;
    Ok(no_store_json(200, &out))
}
