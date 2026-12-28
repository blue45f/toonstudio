#![forbid(unsafe_code)]
//! 창작 스튜디오 협업 확장 서브컨트롤러 8종(31개 엔드포인트) 순수 Rust 원장 및 핸들러.

mod collab_ops;
mod ledger;
mod pg17_ext;
mod pg17_ext_comments;
mod pg17_ext_scoped;
pub(in crate::routes) mod pg17_shared;
mod pg17_social_team;
mod pg17_works;
mod pg17_works_publishing;
mod production;
mod review_completion;
mod review_links;
mod role_workspace;
mod scoped_write;
mod team_comments;
mod team_comments_helpers;

#[cfg(test)]
mod pg17_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_collab;

pub use ledger::CreatorStudioExtLedger;

use serde_json::{json, Value};
use std::sync::Mutex;

use super::CoreState;
use crate::crypto::parse_iso8601_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct WorkAccess {
    pub role: Option<&'static str>,
    pub view: bool,
    pub comment: bool,
    pub edit: bool,
    pub manage_members: bool,
}

#[derive(Debug, Clone)]
pub(super) struct WorkAccessSnapshot {
    pub owner_id: String,
    pub title: String,
    pub current_revision: u64,
    pub access: WorkAccess,
}

#[derive(Debug, Clone)]
pub(super) struct WorkSnapshot {
    pub owner_id: String,
    pub title: String,
    pub synopsis: String,
    pub content: Value,
    pub current_revision: u64,
    pub team_doc_revision: u64,
    pub draft_expires_at_ms: Option<u64>,
    pub access: WorkAccess,
}

fn resolve_work_access(
    guard: &crate::routes::creator_studio_store::CreatorStudioInner,
    work_id: &str,
    author_id: &str,
    actor_id: Option<&str>,
) -> WorkAccess {
    match actor_id {
        None => WorkAccess::default(),
        Some(uid) if uid == author_id => WorkAccess {
            role: Some("owner"),
            view: true,
            comment: true,
            edit: true,
            manage_members: true,
        },
        Some(uid) => {
            let member = guard
                .team_members
                .get(work_id)
                .and_then(|list| list.iter().find(|m| m.user_id == uid));
            match member.filter(|m| matches!(m.status.as_str(), "accepted" | "active")) {
                Some(m) => match m.role.as_str() {
                    "owner" | "admin" => WorkAccess {
                        role: Some("admin"),
                        view: true,
                        comment: true,
                        edit: true,
                        manage_members: true,
                    },
                    "editor" => WorkAccess {
                        role: Some("editor"),
                        view: true,
                        comment: true,
                        edit: true,
                        manage_members: false,
                    },
                    "commenter" | "reviewer" => WorkAccess {
                        role: Some("commenter"),
                        view: true,
                        comment: true,
                        edit: false,
                        manage_members: false,
                    },
                    "viewer" => WorkAccess {
                        role: Some("viewer"),
                        view: true,
                        comment: false,
                        edit: false,
                        manage_members: false,
                    },
                    _ => WorkAccess::default(),
                },
                None => WorkAccess::default(),
            }
        }
    }
}

/// 권한·제목·리비전만 경량으로 조회한다(`work.content` 복제·`draft_rooms` 순회 없음).
pub(super) fn load_work_access(
    state: &CoreState,
    work_id: &str,
    actor_id: Option<&str>,
) -> Result<Option<WorkAccessSnapshot>, ApiError> {
    let guard = state
        .creator_studio
        .inner
        .read()
        .map_err(|_| ApiError::new(503, json!({ "error": "Creator state unavailable" })))?;
    let Some(work) = guard.works.get(work_id) else {
        return Ok(None);
    };
    let access = resolve_work_access(&guard, work_id, &work.author_id, actor_id);
    Ok(Some(WorkAccessSnapshot {
        owner_id: work.author_id.clone(),
        title: work.title.clone(),
        current_revision: work.current_revision,
        access,
    }))
}

/// `state.creator_studio` 읽기 잠금을 짧게 취득해 전체 스냅샷을 복제한 뒤 즉시 해제한다.
/// 호출자는 이 함수 반환 후에만 `run_ledger`를 호출해야 중첩 잠금이 발생하지 않는다.
pub(super) fn load_work_full_snapshot(
    state: &CoreState,
    work_id: &str,
    actor_id: Option<&str>,
) -> Result<Option<WorkSnapshot>, ApiError> {
    let guard = state
        .creator_studio
        .inner
        .read()
        .map_err(|_| ApiError::new(503, json!({ "error": "Creator state unavailable" })))?;
    let Some(work) = guard.works.get(work_id) else {
        return Ok(None);
    };
    let access = resolve_work_access(&guard, work_id, &work.author_id, actor_id);
    let team_doc_revision = guard
        .team_docs
        .get(work_id)
        .map(|d| d.version)
        .unwrap_or(work.current_revision);
    let draft_expires_at_ms = guard
        .draft_rooms
        .values()
        .filter(|r| r.work_id == work_id && r.promoted_revision.is_none())
        .filter_map(|r| {
            parse_iso8601_ms(&r.expires_at)
                .filter(|&ms| ms > 0)
                .map(|ms| ms as u64)
        })
        .min();
    Ok(Some(WorkSnapshot {
        owner_id: work.author_id.clone(),
        title: work.title.clone(),
        synopsis: work.synopsis.clone(),
        content: work.content.clone(),
        current_revision: work.current_revision,
        team_doc_revision,
        draft_expires_at_ms,
        access,
    }))
}

pub(super) fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

pub(super) fn require_auth_forbidden(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.trim())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))
}

pub(super) fn parse_json_body(req: &HttpRequest) -> Result<Value, ApiError> {
    serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))
}

pub(super) fn has_control_chars(s: &str) -> bool {
    s.chars().any(|c| {
        let cp = u32::from(c);
        cp <= 31 || (127..=159).contains(&cp)
    })
}

pub(super) fn is_opaque_id(s: &str, max_chars: usize) -> bool {
    let len = s.chars().count();
    len >= 1 && len <= max_chars && s == s.trim() && !s.contains('\\') && !has_control_chars(s)
}

pub(super) fn is_scoped_work_id(s: &str) -> bool {
    let b = s.as_bytes();
    (1..=160).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|c| {
            c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'@' | b'/' | b'-')
        })
}

pub(crate) fn matches_path(path: &str) -> bool {
    let segs = pg17_shared::collapsed_segments(path);
    let kw = pg17_shared::kw;
    match segs.as_slice() {
        [a, b, c, d]
            if kw(a, "api")
                && kw(b, "creator")
                && ((kw(c, "studio") && kw(d, "personal-kit"))
                    || (kw(c, "role-profiles") && kw(d, "batch"))
                    || (kw(c, "studio-live") && kw(d, "auth-ticket"))
                    || kw(c, "role-workspaces")
                    || kw(c, "review")) =>
        {
            true
        }
        [a, b, c] if kw(a, "api") && kw(b, "creator") && kw(c, "role-directory") => true,
        [a, b, c, _tok, e]
            if kw(a, "api") && kw(b, "creator") && kw(c, "review") && kw(e, "feedback") =>
        {
            true
        }
        [a, b, c, _id, e]
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && (kw(e, "production") || kw(e, "review-links") || kw(e, "scoped-write")) =>
        {
            true
        }
        [a, b, c, _id, e, f]
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && (((kw(e, "screen-share") || kw(e, "voice")) && kw(f, "ice"))
                    || (kw(e, "team") && kw(f, "comments"))) =>
        {
            true
        }
        [a, b, c, _id, e, f, g]
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && ((kw(e, "review-links") && kw(g, "revoke"))
                    || (kw(e, "team") && kw(f, "comments"))
                    || (kw(e, "team") && kw(f, "document") && kw(g, "offline-owner-receipt"))
                    || (kw(e, "production-tasks") && kw(g, "review-completion"))) =>
        {
            true
        }
        [a, b, c, _id, e, f, _tid, h]
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments")
                && (kw(h, "replies")
                    || kw(h, "resolve")
                    || kw(h, "reopen")
                    || kw(h, "reanchor")
                    || kw(h, "visibility")
                    || kw(h, "read")) =>
        {
            true
        }
        _ => false,
    }
}

/// `creator_studio.rs` 비실시간 창작·소셜·팀·발행 64개 라우트를 PG17 직접 R/W로 처리한다.
pub(in crate::routes) fn handle_pg17_creator(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = pg17_shared::collapsed_segments(&req.path);
    let kw = pg17_shared::kw;
    if segs.len() < 2 || !kw(segs[0], "api") || !kw(segs[1], "creator") {
        return Ok(None);
    }
    if segs.get(2).is_some_and(|s| {
        kw(s, "trash") || kw(s, "uploads") || kw(s, "analytics") || kw(s, "marketplace")
    }) {
        return Ok(None);
    }
    let pool = pg17_shared::require_pg_pool(state)?;
    if let Some(res) = pg17_works::dispatch_works(pool, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    pg17_social_team::dispatch_social_and_team(pool, req, ctx, &segs)
}

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.path) {
        return Ok(None);
    }
    if state
        .config
        .is_pg17_domain_enabled(pg17_shared::CREATOR_DOMAIN)
    {
        return pg17_ext::handle(state, req, ctx);
    }
    let raw_segs = pg17_shared::collapsed_segments(&req.path);
    let low_segs: Vec<String> = raw_segs.iter().map(|s| s.to_ascii_lowercase()).collect();
    let low_refs: Vec<&str> = low_segs.iter().map(String::as_str).collect();
    match (&req.method, low_refs.as_slice()) {
        // 1. studio-production (9 routes)
        (HttpMethod::Get | HttpMethod::Head, ["api", "creator", "works", _, "production"]) => {
            production::get_workspace(state, ledger, raw_segs[3], ctx).map(Some)
        }
        (HttpMethod::Put, ["api", "creator", "works", _, "production"]) => {
            production::save_workspace(state, ledger, raw_segs[3], req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "creator", "studio", "personal-kit"]) => {
            production::get_personal_kit(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Put, ["api", "creator", "studio", "personal-kit"]) => {
            production::save_personal_kit(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "creator", "works", _, "review-links"]) => {
            review_links::list_review_links(state, ledger, raw_segs[3], ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "works", _, "review-links"]) => {
            review_links::create_review_link(state, ledger, raw_segs[3], req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "works", _, "review-links", _, "revoke"]) => {
            review_links::revoke_review_link(state, ledger, raw_segs[3], raw_segs[5], ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "creator", "review", _]) => {
            review_links::get_external_review(state, ledger, raw_segs[3]).map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "review", _, "feedback"]) => {
            review_links::add_external_review_feedback(state, ledger, raw_segs[3], req, ctx)
                .map(Some)
        }

        // 2. studio-team-comment (10 routes)
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "creator", "works", _, "team", "comments"],
        ) => team_comments::list_threads(state, ledger, raw_segs[3], req, ctx).map(Some),
        (HttpMethod::Post, ["api", "creator", "works", _, "team", "comments"]) => {
            team_comments::create_thread(state, ledger, raw_segs[3], req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "works", _, "team", "comments", "read"]) => {
            team_comments::mark_all_read(state, ledger, raw_segs[3], ctx).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "creator", "works", _, "team", "comments", _],
        ) => team_comments::get_thread(state, ledger, raw_segs[3], raw_segs[6], req, ctx).map(Some),
        (HttpMethod::Post, ["api", "creator", "works", _, "team", "comments", _, "replies"]) => {
            team_comments::add_reply(state, ledger, raw_segs[3], raw_segs[6], req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "works", _, "team", "comments", _, "resolve"]) => {
            team_comments::transition_thread(
                state,
                ledger,
                raw_segs[3],
                raw_segs[6],
                "resolved",
                ctx,
            )
            .map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "works", _, "team", "comments", _, "reopen"]) => {
            team_comments::transition_thread(state, ledger, raw_segs[3], raw_segs[6], "open", ctx)
                .map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "works", _, "team", "comments", _, "reanchor"]) => {
            team_comments::reanchor_thread(state, ledger, raw_segs[3], raw_segs[6], req, ctx)
                .map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "works", _, "team", "comments", _, "visibility"]) => {
            team_comments::set_visibility(state, ledger, raw_segs[3], raw_segs[6], req, ctx)
                .map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "works", _, "team", "comments", _, "read"]) => {
            team_comments::mark_read(state, ledger, raw_segs[3], raw_segs[6], ctx).map(Some)
        }

        // 3. creator-role-workspace (4 routes)
        (HttpMethod::Get | HttpMethod::Head, ["api", "creator", "role-workspaces", _]) => {
            role_workspace::get_role_workspace(state, ledger, raw_segs[3], ctx).map(Some)
        }
        (HttpMethod::Put, ["api", "creator", "role-workspaces", _]) => {
            role_workspace::save_role_workspace(state, ledger, raw_segs[3], req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "role-profiles", "batch"]) => {
            role_workspace::batch_role_profiles(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "creator", "role-directory"]) => {
            role_workspace::role_directory(state, ledger, req).map(Some)
        }

        // 4. creator-offline-owner-receipt (1 route)
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "creator", "works", _, "team", "document", "offline-owner-receipt"],
        ) => collab_ops::issue_offline_owner_receipt(state, raw_segs[3], req, ctx).map(Some),

        // 5. studio-live-auth-ticket (1 route)
        (HttpMethod::Post, ["api", "creator", "studio-live", "auth-ticket"]) => {
            collab_ops::issue_studio_live_auth_ticket(state, req, ctx).map(Some)
        }

        // 6. studio-voice-ice-policy (2 routes)
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "creator", "works", _, "screen-share", "ice"],
        ) => collab_ops::issue_ice_policy(state, raw_segs[3], "screen-share", ctx).map(Some),
        (HttpMethod::Get | HttpMethod::Head, ["api", "creator", "works", _, "voice", "ice"]) => {
            collab_ops::issue_ice_policy(state, raw_segs[3], "voice", ctx).map(Some)
        }

        // 7. studio-scoped-write (2 routes)
        (HttpMethod::Get | HttpMethod::Head, ["api", "creator", "works", _, "scoped-write"]) => {
            scoped_write::read_scoped_write(state, ledger, raw_segs[3], ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "creator", "works", _, "scoped-write"]) => {
            scoped_write::manage_scoped_write(state, ledger, raw_segs[3], req, ctx).map(Some)
        }

        // 8. studio-review-task-completion (2 routes)
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "creator", "works", _, "production-tasks", _, "review-completion"],
        ) => review_completion::read_review_task_completion(
            state,
            ledger,
            raw_segs[3],
            raw_segs[5],
            ctx,
        )
        .map(Some),
        (
            HttpMethod::Post,
            ["api", "creator", "works", _, "production-tasks", _, "review-completion"],
        ) => review_completion::complete_review_task(
            state,
            ledger,
            raw_segs[3],
            raw_segs[5],
            req,
            ctx,
        )
        .map(Some),

        _ => Ok(None),
    }
}
