#![forbid(unsafe_code)]
//! 관리자 콘솔(`/api/admin/*`) 57개 통합 라우터 (`AdminController` 50 + `AdminTrafficController` 3 + `AdminCloudWorkboardController` 2 + `AiOperationsController` 2).

mod ai_ops_validation;
mod content_reports;
mod guard_and_audit;
mod moderation_and_content;
mod ops_and_system;
mod pg17;
mod pg17_content_and_boards;
mod plans_and_campaigns;
mod promos_announcements_security;
mod revenue_ledger;
mod traffic_aggregation;
pub mod types;
mod users_and_revenue;
mod web_vitals_aggregation;
mod workboard_traffic_ai;
mod workboard_validation;

#[cfg(test)]
mod pg17_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_extended;
#[cfg(test)]
mod tests_security_and_validation;

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub use types::{
    effective_user_role_and_status, is_session_valid_for_epoch, record_community_post,
    record_content_report, record_fan_post_report, record_moderation_comment,
    record_moderation_review, record_revenue_event, sync_user_from_storage, AdminConsoleLedger,
    AnnouncementRecord, AuditLogRecord, BannedWordRecord, CampaignRecord, CommunityPostRecord,
    ContentReportRecord, FanPostReportRecord, ModerationCommentRecord, ModerationReviewRecord,
    PlanRecord, PromoRecord, RevenueEventRecord, SecurityIpRuleRecord, UserAdminOverlay,
};

fn overlay_entry_role_status(o: &UserAdminOverlay) -> (Option<String>, Option<String>) {
    let role = o.role.as_deref().map(str::to_ascii_lowercase);
    let status = if o.merged_into_user_id.is_some() {
        Some("merged".to_string())
    } else {
        o.status.as_deref().map(str::to_ascii_lowercase)
    };
    (role, status)
}

/// 단일 사용자의 `AdminConsoleLedger.user_overlays` 기반 `(role, status)` 오버레이를 조회한다.
pub fn overlay_role_and_status(
    state: &CoreState,
    user_id: &str,
) -> Result<(Option<String>, Option<String>), ApiError> {
    let val = run_ledger(state, &state.admin_console, true, |guard| {
        let (role, status) = guard
            .user_overlays
            .get(user_id)
            .map(overlay_entry_role_status)
            .unwrap_or((None, None));
        Ok(json!({ "role": role, "status": status }))
    })?;
    let role = val.get("role").and_then(Value::as_str).map(str::to_string);
    let status = val.get("status").and_then(Value::as_str).map(str::to_string);
    Ok((role, status))
}

/// 사용자별 `(role, status)` 오버레이 튜플.
pub(crate) type RoleStatusOverlay = (Option<String>, Option<String>);

/// 여러 사용자의 `AdminConsoleLedger.user_overlays` 기반 `(role, status)` 오버레이를 1회 락으로 일괄 조회한다.
pub(crate) fn overlay_roles_and_statuses(
    state: &CoreState,
    user_ids: &HashSet<&str>,
) -> Result<HashMap<String, RoleStatusOverlay>, ApiError> {
    let val = run_ledger(state, &state.admin_console, true, |guard| {
        let mut out = serde_json::Map::new();
        for &uid in user_ids {
            if let Some(o) = guard.user_overlays.get(uid) {
                let (role, status) = overlay_entry_role_status(o);
                out.insert(uid.to_string(), json!({ "role": role, "status": status }));
            }
        }
        Ok(Value::Object(out))
    })?;
    let mut map = HashMap::new();
    if let Value::Object(entries) = val {
        for (uid, item) in entries {
            let role = item.get("role").and_then(Value::as_str).map(str::to_string);
            let status = item
                .get("status")
                .and_then(Value::as_str)
                .map(str::to_string);
            map.insert(uid, (role, status));
        }
    }
    Ok(map)
}

fn split_segments(path: &str) -> Vec<&str> {
    path.trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect()
}

/// 기존 21개 `/api/admin/<subdomain>` 네이티브 모듈과 충돌하지 않도록
/// 관리자 콘솔 57개 라우트 경로 패턴만 정확히 `true`로 판별한다.
pub fn matches_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    let segs = split_segments(&lower);
    matches!(
        segs.as_slice(),
        ["api", "admin", "me"]
            | ["api", "admin", "config"]
            | ["api", "admin", "content", _, _, "visibility"]
            | ["api", "admin", "community", "posts"]
            | ["api", "admin", "community", "posts", _]
            | ["api", "admin", "community", "posts", _, "attachments", "clear"]
            | ["api", "admin", "users"]
            | ["api", "admin", "users", "bulk-status"]
            | ["api", "admin", "users", "export", "csv"]
            | ["api", "admin", "users", _, "test-account" | "role" | "status" | "details" | "revoke-sessions"]
            | ["api", "admin", "account-deletion-jobs"]
            | ["api", "admin", "account-deletion-jobs", _, "requeue"]
            | ["api", "admin", "dashboard"]
            | ["api", "admin", "plans"]
            | ["api", "admin", "revenue"]
            | ["api", "admin", "revenue", "bulk-status"]
            | ["api", "admin", "revenue", "export", "csv"]
            | ["api", "admin", "campaigns"]
            | ["api", "admin", "campaigns", _]
            | ["api", "admin", "audit-logs"]
            | ["api", "admin", "system", "health" | "maintenance" | "revoke-sessions"]
            | ["api", "admin", "benchmark"]
            | ["api", "admin", "moderation", "comments" | "reviews" | "banned-words"]
            | ["api", "admin", "moderation", "banned-words", _]
            | ["api", "admin", "promos"]
            | ["api", "admin", "promos", _]
            | ["api", "admin", "promos", _, "toggle"]
            | ["api", "admin", "announcements"]
            | ["api", "admin", "announcements", _]
            | ["api", "admin", "announcements", _, "toggle"]
            | ["api", "admin", "security", "ip-rules"]
            | ["api", "admin", "security", "ip-rules", _]
            | ["api", "admin", "reports"]
            | ["api", "admin", "reports", _, "resolve"]
            | ["api", "admin", "traffic"]
            | ["api", "admin", "traffic", "web-vitals" | "pulse"]
            | ["api", "admin", "cloud-workboard"]
            | ["api", "admin", "ai-operations"]
    ) || matches!(
        segs.as_slice(),
        ["api", "admin", "users", id] if *id != "export"
    ) || matches!(
        segs.as_slice(),
        ["api", "admin", "revenue", id, "status" | "settle"] if *id != "export" && *id != "bulk-status"
    )
}

/// 관리자 콘솔 57개 엔드포인트 진입점.
pub fn handle(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    if state.config.is_pg17_domain_enabled("admin") {
        return pg17::handle(state, req, ctx);
    }
    let lower = split_segments(&req.normalized_lower_path);
    let orig = split_segments(&req.path);
    let seg = |i: usize| {
        orig.get(i)
            .copied()
            .unwrap_or_else(|| lower.get(i).copied().unwrap_or(""))
    };

    match (&req.method, lower.as_slice()) {
        // AdminController: Me / Config / Dashboard / Audit / System / Benchmark (9)
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "me"]) => {
            ops_and_system::handle_get_me(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "config"]) => {
            ops_and_system::handle_get_config(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "config"]) => {
            ops_and_system::handle_set_config(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "dashboard"]) => {
            ops_and_system::handle_get_dashboard(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "audit-logs"]) => {
            ops_and_system::handle_get_audit_logs(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "system", "health"]) => {
            ops_and_system::handle_get_system_health(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "system", "maintenance"]) => {
            ops_and_system::handle_set_maintenance_mode(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "system", "revoke-sessions"]) => {
            ops_and_system::handle_revoke_all_sessions(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "benchmark"]) => {
            ops_and_system::handle_get_benchmark(state, ledger, req, ctx).map(Some)
        }

        // AdminController: Content Visibility & Community Posts (4)
        (HttpMethod::Post, ["api", "admin", "content", _, _, "visibility"]) => {
            moderation_and_content::handle_set_content_visibility(
                state,
                ledger,
                req,
                ctx,
                seg(3),
                seg(4),
            )
            .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "community", "posts"]) => {
            moderation_and_content::handle_list_community_posts(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Delete, ["api", "admin", "community", "posts", _]) => {
            moderation_and_content::handle_delete_community_post(state, ledger, ctx, seg(4))
                .map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "community", "posts", _, "attachments", "clear"]) => {
            moderation_and_content::handle_clear_community_post_attachments(
                state,
                ledger,
                ctx,
                seg(4),
            )
            .map(Some)
        }

        // AdminController: Users (8)
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "users"]) => {
            users_and_revenue::handle_list_users(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "users", "bulk-status"]) => {
            users_and_revenue::handle_bulk_set_user_status(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "users", "export", "csv"]) => {
            users_and_revenue::handle_export_users_csv(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "users", _, "details"]) => {
            users_and_revenue::handle_get_user_details(state, ledger, ctx, seg(3)).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "users", _, "test-account"]) => {
            users_and_revenue::handle_set_user_test_account(state, ledger, req, ctx, seg(3))
                .map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "users", _, "role"]) => {
            users_and_revenue::handle_set_user_role(state, ledger, req, ctx, seg(3)).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "users", _, "status"]) => {
            users_and_revenue::handle_set_user_status(state, ledger, req, ctx, seg(3)).map(Some)
        }
        (HttpMethod::Delete, ["api", "admin", "users", _]) => {
            users_and_revenue::handle_delete_user(state, ledger, req, ctx, seg(3)).map(Some)
        }

        // AdminController: Plans, Revenue & Campaigns (10)
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "plans"]) => {
            plans_and_campaigns::handle_get_plans(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "plans"]) => {
            plans_and_campaigns::handle_upsert_plan(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "revenue"]) => {
            revenue_ledger::handle_get_revenue(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "revenue", "bulk-status"]) => {
            revenue_ledger::handle_bulk_set_revenue_status(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "revenue", "export", "csv"]) => {
            revenue_ledger::handle_export_revenue_csv(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "revenue", _, "status"]) => {
            revenue_ledger::handle_set_revenue_status(state, ledger, req, ctx, seg(3)).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "revenue", _, "settle"]) => {
            revenue_ledger::handle_settle_revenue(state, ledger, req, ctx, seg(3)).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "campaigns"]) => {
            plans_and_campaigns::handle_get_campaigns(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "campaigns"]) => {
            plans_and_campaigns::handle_upsert_campaign(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Delete, ["api", "admin", "campaigns", _]) => {
            plans_and_campaigns::handle_delete_campaign(state, ledger, ctx, seg(3)).map(Some)
        }

        // AdminController: Moderation & Reports (8)
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "moderation", "comments"]) => {
            moderation_and_content::handle_list_moderation_comments(state, ledger, req, ctx)
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "moderation", "reviews"]) => {
            moderation_and_content::handle_list_moderation_reviews(state, ledger, req, ctx)
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "moderation", "banned-words"]) => {
            moderation_and_content::handle_get_banned_words(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "moderation", "banned-words"]) => {
            moderation_and_content::handle_add_banned_word(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "moderation", "banned-words", "test"]) => {
            moderation_and_content::handle_test_banned_words(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Delete, ["api", "admin", "moderation", "banned-words", _]) => {
            moderation_and_content::handle_delete_banned_word(state, ledger, ctx, seg(4)).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "reports"]) => {
            content_reports::handle_get_content_reports(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "reports", _, "resolve"]) => {
            content_reports::handle_resolve_content_report(state, ledger, req, ctx, seg(3))
                .map(Some)
        }

        // AdminController: Promos, Announcements, Security IP Rules (11)
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "promos"]) => {
            promos_announcements_security::handle_get_promos(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "promos"]) => {
            promos_announcements_security::handle_upsert_promo(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "promos", _, "toggle"]) => {
            promos_announcements_security::handle_toggle_promo(state, ledger, ctx, seg(3)).map(Some)
        }
        (HttpMethod::Delete, ["api", "admin", "promos", _]) => {
            promos_announcements_security::handle_delete_promo(state, ledger, ctx, seg(3)).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "announcements"]) => {
            promos_announcements_security::handle_get_announcements(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "announcements"]) => {
            promos_announcements_security::handle_upsert_announcement(state, ledger, req, ctx)
                .map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "announcements", _, "toggle"]) => {
            promos_announcements_security::handle_toggle_announcement(state, ledger, ctx, seg(3))
                .map(Some)
        }
        (HttpMethod::Delete, ["api", "admin", "announcements", _]) => {
            promos_announcements_security::handle_delete_announcement(state, ledger, ctx, seg(3))
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "security", "ip-rules"]) => {
            promos_announcements_security::handle_get_ip_rules(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "security", "ip-rules"]) => {
            promos_announcements_security::handle_add_ip_rule(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Delete, ["api", "admin", "security", "ip-rules", _]) => {
            promos_announcements_security::handle_delete_ip_rule(state, ledger, ctx, seg(4))
                .map(Some)
        }

        // AdminTrafficController (3)
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "traffic"]) => {
            workboard_traffic_ai::handle_get_traffic_overview(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "traffic", "web-vitals"]) => {
            workboard_traffic_ai::handle_get_traffic_web_vitals(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "traffic", "pulse"]) => {
            workboard_traffic_ai::handle_get_traffic_pulse(state, ledger, ctx).map(Some)
        }

        // AdminCloudWorkboardController (2)
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "cloud-workboard"]) => {
            workboard_traffic_ai::handle_get_cloud_workboard(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "cloud-workboard"]) => {
            workboard_traffic_ai::handle_save_cloud_workboard(state, ledger, req, ctx).map(Some)
        }

        // AiOperationsController (2)
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "ai-operations"]) => {
            workboard_traffic_ai::handle_get_ai_operations(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "ai-operations"]) => {
            workboard_traffic_ai::handle_save_ai_operations(state, ledger, req, ctx).map(Some)
        }

        _ => Ok(None),
    }
}
