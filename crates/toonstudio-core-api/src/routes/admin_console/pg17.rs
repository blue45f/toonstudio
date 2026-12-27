#![forbid(unsafe_code)]
//! 관리자 콘솔(`/api/admin/*`) 57개 라우트 PostgreSQL 17 직접 읽기/쓰기 핸들러.
//!
//! - `state.config.is_pg17_domain_enabled("admin")` 활성 시 `state.pg_rw` 미연결이면
//!   인메모리 원장·SQLite 폴백 없이 `503 DATABASE_UNAVAILABLE`(`private, no-store, max-age=0`)로 fail-closed 한다.
//! - 고정 경로 키워드는 `//` 병합 후 ASCII 대소문자를 무시하고, 식별자(ID·복합 신고 키)는 `req.path` 원문을 보존한다.
//! - 변경 요청은 본문 JSON 파싱 전에 `require_actor_id` 및 `verify_actor_tier`로 활성 권한을 먼저 검증한다.

use serde_json::{json, Value};

use super::guard_and_audit::{
    bad_request_with_error, csv_response, forbidden_with_error, optional_body_object,
    parse_positive_usize, require_body_object, CACHE_PRIVATE_NO_STORE,
};
use super::pg17_content_and_boards as content_boards;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::admin_console::{
    self as pg_admin, ops as pg_ops, plans_revenue_campaigns as pg_prc, users as pg_users,
    AdminAccessTier, ADMIN_MUTATION_ONLY_MSG, AI_OPS_LOGIN_REQUIRED_MSG, LOGIN_REQUIRED_MSG,
    MEMBER_MUTATION_ONLY_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

pub(super) const ADMIN_DOMAIN: &str = "admin";

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum AdminRoute<'a> {
    // Ops / Config / Dashboard / Audit / System / Benchmark (9)
    GetMe,
    GetConfig,
    SetConfig,
    GetDashboard,
    GetAuditLogs,
    GetSystemHealth,
    SetMaintenanceMode,
    RevokeAllSessions,
    GetBenchmark,
    // Content Visibility & Community Posts (4)
    SetContentVisibility(&'a str, &'a str),
    ListCommunityPosts,
    DeleteCommunityPost(&'a str),
    ClearCommunityPostAttachments(&'a str),
    // Users (8)
    ListUsers,
    BulkSetUserStatus,
    ExportUsersCsv,
    GetUserDetails(&'a str),
    SetUserTestAccount(&'a str),
    SetUserRole(&'a str),
    SetUserStatus(&'a str),
    DeleteUser(&'a str),
    // Plans, Revenue & Campaigns (10)
    GetPlans,
    UpsertPlan,
    GetRevenue,
    BulkSetRevenueStatus,
    ExportRevenueCsv,
    SetRevenueStatus(&'a str),
    SettleRevenue(&'a str),
    GetCampaigns,
    UpsertCampaign,
    DeleteCampaign(&'a str),
    // Moderation & Reports (8)
    ListModerationComments,
    ListModerationReviews,
    GetBannedWords,
    AddBannedWord,
    TestBannedWords,
    DeleteBannedWord(&'a str),
    GetContentReports,
    ResolveContentReport(&'a str),
    // Promos, Announcements & Security IP Rules (11)
    GetPromos,
    UpsertPromo,
    TogglePromo(&'a str),
    DeletePromo(&'a str),
    GetAnnouncements,
    UpsertAnnouncement,
    ToggleAnnouncement(&'a str),
    DeleteAnnouncement(&'a str),
    GetIpRules,
    AddIpRule,
    DeleteIpRule(&'a str),
    // Traffic, Cloud Workboard & AI Operations (7)
    GetTrafficOverview,
    GetTrafficWebVitals,
    GetTrafficPulse,
    GetCloudWorkboard,
    SaveCloudWorkboard,
    GetAiOperations,
    SaveAiOperations,
}

#[inline]
fn kw(seg: &str, expected_lower: &str) -> bool {
    seg.eq_ignore_ascii_case(expected_lower)
}

pub(super) fn parse_admin_route<'a>(method: &HttpMethod, path: &'a str) -> Option<AdminRoute<'a>> {
    use AdminRoute as R;
    use HttpMethod::{Delete, Get, Head, Post};
    let segs: Vec<&'a str> = path.split('/').filter(|s| !s.is_empty()).collect();
    if segs.len() < 3 || !kw(segs[0], "api") || !kw(segs[1], "admin") {
        return None;
    }
    match (method, segs.as_slice()) {
        // Ops / System / Benchmark (9)
        (Get | Head, [_, _, a]) if kw(a, "me") => Some(R::GetMe),
        (Get | Head, [_, _, a]) if kw(a, "config") => Some(R::GetConfig),
        (Post, [_, _, a]) if kw(a, "config") => Some(R::SetConfig),
        (Get | Head, [_, _, a]) if kw(a, "dashboard") => Some(R::GetDashboard),
        (Get | Head, [_, _, a]) if kw(a, "audit-logs") => Some(R::GetAuditLogs),
        (Get | Head, [_, _, a, b]) if kw(a, "system") && kw(b, "health") => Some(R::GetSystemHealth),
        (Post, [_, _, a, b]) if kw(a, "system") && kw(b, "maintenance") => {
            Some(R::SetMaintenanceMode)
        }
        (Post, [_, _, a, b]) if kw(a, "system") && kw(b, "revoke-sessions") => {
            Some(R::RevokeAllSessions)
        }
        (Get | Head, [_, _, a]) if kw(a, "benchmark") => Some(R::GetBenchmark),

        // Content Visibility & Community Posts (4)
        (Post, [_, _, a, ctype, cid, d]) if kw(a, "content") && kw(d, "visibility") => {
            Some(R::SetContentVisibility(ctype, cid))
        }
        (Get | Head, [_, _, a, b]) if kw(a, "community") && kw(b, "posts") => {
            Some(R::ListCommunityPosts)
        }
        (Delete, [_, _, a, b, pid]) if kw(a, "community") && kw(b, "posts") => {
            Some(R::DeleteCommunityPost(pid))
        }
        (Post, [_, _, a, b, pid, d, e])
            if kw(a, "community")
                && kw(b, "posts")
                && kw(d, "attachments")
                && kw(e, "clear") =>
        {
            Some(R::ClearCommunityPostAttachments(pid))
        }

        // Users (8)
        (Get | Head, [_, _, a]) if kw(a, "users") => Some(R::ListUsers),
        (Post, [_, _, a, b]) if kw(a, "users") && kw(b, "bulk-status") => {
            Some(R::BulkSetUserStatus)
        }
        (Get | Head, [_, _, a, b, c])
            if kw(a, "users") && kw(b, "export") && kw(c, "csv") =>
        {
            Some(R::ExportUsersCsv)
        }
        (Get | Head, [_, _, a, uid, c]) if kw(a, "users") && kw(c, "details") => {
            Some(R::GetUserDetails(uid))
        }
        (Post, [_, _, a, uid, c]) if kw(a, "users") && kw(c, "test-account") => {
            Some(R::SetUserTestAccount(uid))
        }
        (Post, [_, _, a, uid, c]) if kw(a, "users") && kw(c, "role") => Some(R::SetUserRole(uid)),
        (Post, [_, _, a, uid, c]) if kw(a, "users") && kw(c, "status") => {
            Some(R::SetUserStatus(uid))
        }
        (Delete, [_, _, a, uid])
            if kw(a, "users") && !kw(uid, "export") && !kw(uid, "bulk-status") =>
        {
            Some(R::DeleteUser(uid))
        }

        // Plans, Revenue & Campaigns (10)
        (Get | Head, [_, _, a]) if kw(a, "plans") => Some(R::GetPlans),
        (Post, [_, _, a]) if kw(a, "plans") => Some(R::UpsertPlan),
        (Get | Head, [_, _, a]) if kw(a, "revenue") => Some(R::GetRevenue),
        (Post, [_, _, a, b]) if kw(a, "revenue") && kw(b, "bulk-status") => {
            Some(R::BulkSetRevenueStatus)
        }
        (Get | Head, [_, _, a, b, c])
            if kw(a, "revenue") && kw(b, "export") && kw(c, "csv") =>
        {
            Some(R::ExportRevenueCsv)
        }
        (Post, [_, _, a, eid, c])
            if kw(a, "revenue")
                && kw(c, "status")
                && !kw(eid, "export")
                && !kw(eid, "bulk-status") =>
        {
            Some(R::SetRevenueStatus(eid))
        }
        (Post, [_, _, a, eid, c])
            if kw(a, "revenue")
                && kw(c, "settle")
                && !kw(eid, "export")
                && !kw(eid, "bulk-status") =>
        {
            Some(R::SettleRevenue(eid))
        }
        (Get | Head, [_, _, a]) if kw(a, "campaigns") => Some(R::GetCampaigns),
        (Post, [_, _, a]) if kw(a, "campaigns") => Some(R::UpsertCampaign),
        (Delete, [_, _, a, cid]) if kw(a, "campaigns") => Some(R::DeleteCampaign(cid)),

        // Moderation & Reports (8)
        (Get | Head, [_, _, a, b]) if kw(a, "moderation") && kw(b, "comments") => {
            Some(R::ListModerationComments)
        }
        (Get | Head, [_, _, a, b]) if kw(a, "moderation") && kw(b, "reviews") => {
            Some(R::ListModerationReviews)
        }
        (Get | Head, [_, _, a, b]) if kw(a, "moderation") && kw(b, "banned-words") => {
            Some(R::GetBannedWords)
        }
        (Post, [_, _, a, b]) if kw(a, "moderation") && kw(b, "banned-words") => {
            Some(R::AddBannedWord)
        }
        (Post, [_, _, a, b, c])
            if kw(a, "moderation") && kw(b, "banned-words") && kw(c, "test") =>
        {
            Some(R::TestBannedWords)
        }
        (Delete, [_, _, a, b, wid])
            if kw(a, "moderation") && kw(b, "banned-words") && !kw(wid, "test") =>
        {
            Some(R::DeleteBannedWord(wid))
        }
        (Get | Head, [_, _, a]) if kw(a, "reports") => Some(R::GetContentReports),
        (Post, [_, _, a, rid, c]) if kw(a, "reports") && kw(c, "resolve") => {
            Some(R::ResolveContentReport(rid))
        }

        // Promos, Announcements & Security IP Rules (11)
        (Get | Head, [_, _, a]) if kw(a, "promos") => Some(R::GetPromos),
        (Post, [_, _, a]) if kw(a, "promos") => Some(R::UpsertPromo),
        (Post, [_, _, a, pid, c]) if kw(a, "promos") && kw(c, "toggle") => {
            Some(R::TogglePromo(pid))
        }
        (Delete, [_, _, a, pid]) if kw(a, "promos") => Some(R::DeletePromo(pid)),
        (Get | Head, [_, _, a]) if kw(a, "announcements") => Some(R::GetAnnouncements),
        (Post, [_, _, a]) if kw(a, "announcements") => Some(R::UpsertAnnouncement),
        (Post, [_, _, a, aid, c]) if kw(a, "announcements") && kw(c, "toggle") => {
            Some(R::ToggleAnnouncement(aid))
        }
        (Delete, [_, _, a, aid]) if kw(a, "announcements") => Some(R::DeleteAnnouncement(aid)),
        (Get | Head, [_, _, a, b]) if kw(a, "security") && kw(b, "ip-rules") => {
            Some(R::GetIpRules)
        }
        (Post, [_, _, a, b]) if kw(a, "security") && kw(b, "ip-rules") => Some(R::AddIpRule),
        (Delete, [_, _, a, b, rid]) if kw(a, "security") && kw(b, "ip-rules") => {
            Some(R::DeleteIpRule(rid))
        }

        // Traffic, Cloud Workboard & AI Operations (7)
        (Get | Head, [_, _, a]) if kw(a, "traffic") => Some(R::GetTrafficOverview),
        (Get | Head, [_, _, a, b]) if kw(a, "traffic") && kw(b, "web-vitals") => {
            Some(R::GetTrafficWebVitals)
        }
        (Get | Head, [_, _, a, b]) if kw(a, "traffic") && kw(b, "pulse") => {
            Some(R::GetTrafficPulse)
        }
        (Get | Head, [_, _, a]) if kw(a, "cloud-workboard") => Some(R::GetCloudWorkboard),
        (Post, [_, _, a]) if kw(a, "cloud-workboard") => Some(R::SaveCloudWorkboard),
        (Get | Head, [_, _, a]) if kw(a, "ai-operations") => Some(R::GetAiOperations),
        (Post, [_, _, a]) if kw(a, "ai-operations") => Some(R::SaveAiOperations),
        _ => None,
    }
}

pub(super) fn with_private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_PRIVATE_NO_STORE.into()));
    err
}

pub(super) fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

fn require_pg_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| with_private_no_store_err(database_unavailable_503(ADMIN_DOMAIN)))
}

pub(super) fn require_actor_id(
    ctx: &RequestContext,
    tier: AdminAccessTier,
) -> Result<String, ApiError> {
    let anon_msg = match tier {
        AdminAccessTier::AiOpsRead | AdminAccessTier::AiOpsWrite => AI_OPS_LOGIN_REQUIRED_MSG,
        _ => LOGIN_REQUIRED_MSG,
    };
    let Some(session) = ctx.auth_user.as_ref() else {
        return Err(with_private_no_store_err(ApiError::forbidden(anon_msg)));
    };
    let uid = session.user_id.trim();
    if uid.is_empty() || session.user_id.contains('\0') || uid.len() > 256 {
        return Err(with_private_no_store_err(ApiError::forbidden(anon_msg)));
    }
    Ok(uid.to_string())
}

pub(super) fn verify_actor_tier(
    pool: &PgRwPool,
    actor_id: &str,
    tier: AdminAccessTier,
) -> Result<(), ApiError> {
    let uid = actor_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            pg_admin::require_actor_client_with_tier(&client, &uid, tier)
                .await
                .map(|_| ())
        })
    })
    .map_err(map_pg_rw_err)
}

pub(super) fn map_pg_rw_err(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m)
            if m == ADMIN_MUTATION_ONLY_MSG || m == MEMBER_MUTATION_ONLY_MSG =>
        {
            forbidden_with_error(&m)
        }
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code: Some(c),
            message,
            details,
        } => ApiError::conflict(&c, &message, details),
        PgRwError::Conflict {
            code: None,
            message,
            details,
        } => {
            let mut body = json!({
                "statusCode": 409,
                "error": "Conflict",
                "message": message,
            });
            if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                map.extend(extra);
            }
            ApiError::new(409, body)
        }
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": m,
            }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503(ADMIN_DOMAIN)
        }
    };
    with_private_no_store_err(mapped)
}

pub(super) fn require_body_obj_value(
    req: &HttpRequest,
    custom_err: Option<&str>,
) -> Result<Value, ApiError> {
    let map = match custom_err {
        Some(msg) => {
            require_body_object(req).map_err(|_| with_private_no_store_err(bad_request_with_error(msg)))?
        }
        None => require_body_object(req).map_err(with_private_no_store_err)?,
    };
    Ok(Value::Object(map))
}

pub(super) fn optional_body_obj_value(req: &HttpRequest) -> Result<Option<Value>, ApiError> {
    if req.body.is_empty() {
        return Ok(None);
    }
    let map = optional_body_object(req).map_err(with_private_no_store_err)?;
    Ok(Some(Value::Object(map)))
}

fn serialize_config(cfg: pg_ops::AppConfig) -> Result<Value, ApiError> {
    serde_json::to_value(cfg)
        .map_err(|_| with_private_no_store_err(database_unavailable_503(ADMIN_DOMAIN)))
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = parse_admin_route(&req.method, &req.path) else {
        return Ok(None);
    };
    let pool = require_pg_pool(state)?;
    dispatch(pool, req, ctx, route)
        .map(Some)
        .map_err(with_private_no_store_err)
}

fn dispatch(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    route: AdminRoute<'_>,
) -> Result<HttpResponse, ApiError> {
    use AdminAccessTier::{AdminMutation, MemberMutationAdmin, Staff};
    use AdminRoute as R;

    match route {
        // ── Ops / Config / Dashboard / Audit / System / Benchmark (9) ───────
        R::GetMe => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_ops::get_admin_me(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::GetConfig => {
            let uid = require_actor_id(ctx, Staff)?;
            let cfg = pg_ops::get_config(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &serialize_config(cfg)?))
        }
        R::SetConfig => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            verify_actor_tier(pool, &uid, AdminMutation)?;
            let body = require_body_obj_value(req, Some("설정 변경 본문은 객체여야 해요."))?;
            let cfg = pg_ops::set_config(pool, &uid, &body).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &serialize_config(cfg)?))
        }
        R::GetDashboard => {
            let uid = require_actor_id(ctx, Staff)?;
            let body =
                pg_ops::get_dashboard(pool, &uid, req.query_first("days")).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::GetAuditLogs => {
            let uid = require_actor_id(ctx, Staff)?;
            let query = pg_ops::AuditLogQuery {
                action: req.query_first("action").map(str::to_string),
                admin_id: req.query_first("adminId").map(str::to_string),
                search: req.query_first("search").map(str::to_string),
                limit: Some(parse_positive_usize(req.query_first("limit"), 50, 1, 200)),
            };
            let body = pg_ops::get_audit_logs(pool, &uid, &query).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::GetSystemHealth => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_ops::get_system_health(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::SetMaintenanceMode => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            verify_actor_tier(pool, &uid, AdminMutation)?;
            let body = require_body_obj_value(req, None)?;
            let cfg = pg_ops::set_maintenance_mode(pool, &uid, &body).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &serialize_config(cfg)?))
        }
        R::RevokeAllSessions => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            let body = pg_ops::revoke_all_sessions(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &body))
        }
        R::GetBenchmark => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            let body = pg_ops::get_benchmark(
                pool,
                &uid,
                req.query_first("iterations"),
                req.query_first("warmup"),
            )
            .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }

        // ── Users (8) ───────────────────────────────────────────────────────
        R::ListUsers => {
            let uid = require_actor_id(ctx, Staff)?;
            let query = pg_users::UserListQuery {
                q: req.query_first("q").map(str::to_string),
                limit: Some(parse_positive_usize(req.query_first("limit"), 50, 1, 200)),
                offset: Some(parse_positive_usize(
                    req.query_first("offset"),
                    0,
                    0,
                    1_000_000,
                )),
                role: req.query_first("role").map(str::to_string),
                status: req.query_first("status").map(str::to_string),
                sort: req.query_first("sort").map(str::to_string),
                direction: req.query_first("direction").map(str::to_string),
            };
            let body = pg_users::list_users(pool, &uid, &query).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::BulkSetUserStatus => {
            let uid = require_actor_id(ctx, MemberMutationAdmin)?;
            verify_actor_tier(pool, &uid, MemberMutationAdmin)?;
            let body = require_body_obj_value(req, None)?;
            let out = pg_users::bulk_set_user_status(pool, &uid, &body).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::ExportUsersCsv => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            // `pg_users::export_users_csv` already prepends UTF-8 BOM (`\u{FEFF}`).
            let csv = pg_users::export_users_csv(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(csv_response("members.csv", false, csv))
        }
        R::GetUserDetails(target_id) => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_users::get_user_details(pool, &uid, target_id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::SetUserTestAccount(target_id) => {
            let uid = require_actor_id(ctx, MemberMutationAdmin)?;
            verify_actor_tier(pool, &uid, MemberMutationAdmin)?;
            let body = require_body_obj_value(req, Some("유효한 계정 구분 변경이 필요해요."))?;
            let out = pg_users::set_user_test_account(pool, &uid, target_id, &body)
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::SetUserRole(target_id) => {
            let uid = require_actor_id(ctx, MemberMutationAdmin)?;
            verify_actor_tier(pool, &uid, MemberMutationAdmin)?;
            let body = require_body_obj_value(req, None)?;
            let out =
                pg_users::set_user_role(pool, &uid, target_id, &body).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::SetUserStatus(target_id) => {
            let uid = require_actor_id(ctx, MemberMutationAdmin)?;
            verify_actor_tier(pool, &uid, MemberMutationAdmin)?;
            let body = require_body_obj_value(req, None)?;
            let out =
                pg_users::set_user_status(pool, &uid, target_id, &body).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::DeleteUser(target_id) => {
            let uid = require_actor_id(ctx, MemberMutationAdmin)?;
            verify_actor_tier(pool, &uid, MemberMutationAdmin)?;
            let body = optional_body_obj_value(req)?;
            let out = pg_users::delete_user(pool, &uid, target_id, body.as_ref())
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &out))
        }

        // ── Plans, Revenue & Campaigns (10) ─────────────────────────────────
        R::GetPlans => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_prc::get_plans(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::UpsertPlan => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            verify_actor_tier(pool, &uid, AdminMutation)?;
            let body = require_body_obj_value(req, None)?;
            let out = pg_prc::upsert_plan(pool, &uid, &body).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::GetRevenue => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_prc::get_revenue(
                pool,
                &uid,
                req.query_first("days"),
                req.query_first("status"),
            )
            .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::BulkSetRevenueStatus => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            verify_actor_tier(pool, &uid, AdminMutation)?;
            let body = require_body_obj_value(req, None)?;
            let out = pg_prc::bulk_set_revenue_status(pool, &uid, &body).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::ExportRevenueCsv => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            let csv = pg_prc::export_revenue_csv(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(csv_response("revenue_ledger.csv", false, csv))
        }
        R::SetRevenueStatus(event_id) => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            verify_actor_tier(pool, &uid, AdminMutation)?;
            let body = require_body_obj_value(req, None)?;
            let out = pg_prc::set_revenue_status(pool, &uid, event_id, &body)
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::SettleRevenue(event_id) => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            verify_actor_tier(pool, &uid, AdminMutation)?;
            let body = optional_body_obj_value(req)?;
            let out = pg_prc::settle_revenue_event(pool, &uid, event_id, body.as_ref())
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::GetCampaigns => {
            let uid = require_actor_id(ctx, Staff)?;
            let query = pg_prc::CampaignListQuery {
                creator_id: req.query_first("creatorId").map(str::to_string),
                is_active: req.query_first("isActive").map(str::to_string),
                title: req.query_first("title").map(str::to_string),
            };
            let body = pg_prc::get_campaigns(pool, &uid, &query).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::UpsertCampaign => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            verify_actor_tier(pool, &uid, AdminMutation)?;
            let body = require_body_obj_value(req, None)?;
            let out = pg_prc::upsert_campaign(pool, &uid, &body).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::DeleteCampaign(campaign_id) => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            let out = pg_prc::delete_campaign(pool, &uid, campaign_id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &out))
        }

        // ── Content, Moderation, Reports, Promos, Traffic & Boards (30) ─────
        other => content_boards::dispatch(pool, req, ctx, other),
    }
}
