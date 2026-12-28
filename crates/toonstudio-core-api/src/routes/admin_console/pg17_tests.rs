#![forbid(unsafe_code)]
//! 관리자 콘솔 PG17 직접 읽기/쓰기 경로 파싱·fail-closed 503·RBAC·오류 마스킹·검증기 어댑터 테스트.

use serde_json::json;

use super::guard_and_audit::CACHE_PRIVATE_NO_STORE;
use super::pg17::{handle as pg17_handle, map_pg_rw_err, parse_admin_route, require_actor_id, AdminRoute};
use super::pg17_content_and_boards::{
    parse_announcement_input, parse_ip_rule_payload, parse_promo_input,
    validate_ai_ops_prior_adapter, validate_workboard_update_adapter,
};
use super::tests::{ctx_for, make_fixture, make_req};
use crate::http_types::HttpMethod;
use crate::pg_rw::admin_console::{
    AdminAccessTier, ADMIN_MUTATION_ONLY_MSG, AI_OPS_LOGIN_REQUIRED_MSG, LOGIN_REQUIRED_MSG,
    MEMBER_MUTATION_ONLY_MSG,
};
use crate::pg_rw::PgRwError;
use crate::security_middleware::ApiError;

fn err_header<'a>(err: &'a ApiError, name: &str) -> Option<&'a str> {
    err.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_str())
}

#[test]
fn route_parser_maps_all_57_routes_collapses_slashes_and_preserves_id_case() {
    use HttpMethod::{Delete, Get, Head, Post};
    let cases: &[(HttpMethod, &str, AdminRoute<'_>)] = &[
        (Get, "//api//ADMIN//me//", AdminRoute::GetMe),
        (Head, "/api/admin/config", AdminRoute::GetConfig),
        (Post, "//api//admin//CONFIG", AdminRoute::SetConfig),
        (Get, "/api/admin/dashboard", AdminRoute::GetDashboard),
        (Get, "/api/admin/audit-logs", AdminRoute::GetAuditLogs),
        (Get, "//api//admin//SYSTEM//health", AdminRoute::GetSystemHealth),
        (Post, "/api/admin/system/maintenance", AdminRoute::SetMaintenanceMode),
        (Post, "/api/admin/system/revoke-sessions", AdminRoute::RevokeAllSessions),
        (Get, "/api/admin/benchmark", AdminRoute::GetBenchmark),
        (
            Post,
            "//api//admin//CONTENT//fan_post//Post_AbC//VISIBILITY",
            AdminRoute::SetContentVisibility("fan_post", "Post_AbC"),
        ),
        (Get, "/api/admin/community/posts", AdminRoute::ListCommunityPosts),
        (
            Delete,
            "//api//admin//community//posts//Post_XyZ",
            AdminRoute::DeleteCommunityPost("Post_XyZ"),
        ),
        (
            Post,
            "/api/admin/community/posts/Post_XyZ/attachments/clear",
            AdminRoute::ClearCommunityPostAttachments("Post_XyZ"),
        ),
        (Get, "/api/admin/users", AdminRoute::ListUsers),
        (Post, "/api/admin/users/bulk-status", AdminRoute::BulkSetUserStatus),
        (Get, "//api//admin//users//EXPORT//csv", AdminRoute::ExportUsersCsv),
        (Get, "//api//admin//users//User_1//DETAILS", AdminRoute::GetUserDetails("User_1")),
        (Post, "/api/admin/users/User_1/test-account", AdminRoute::SetUserTestAccount("User_1")),
        (Post, "/api/admin/users/User_1/role", AdminRoute::SetUserRole("User_1")),
        (Post, "/api/admin/users/User_1/status", AdminRoute::SetUserStatus("User_1")),
        (Delete, "/api/admin/users/User_1", AdminRoute::DeleteUser("User_1")),
        (Get, "/api/admin/plans", AdminRoute::GetPlans),
        (Post, "/api/admin/plans", AdminRoute::UpsertPlan),
        (Get, "/api/admin/revenue", AdminRoute::GetRevenue),
        (Post, "/api/admin/revenue/bulk-status", AdminRoute::BulkSetRevenueStatus),
        (Get, "/api/admin/revenue/export/csv", AdminRoute::ExportRevenueCsv),
        (Post, "/api/admin/revenue/Rev_1/status", AdminRoute::SetRevenueStatus("Rev_1")),
        (Post, "/api/admin/revenue/Rev_1/settle", AdminRoute::SettleRevenue("Rev_1")),
        (Get, "/api/admin/campaigns", AdminRoute::GetCampaigns),
        (Post, "/api/admin/campaigns", AdminRoute::UpsertCampaign),
        (Delete, "/api/admin/campaigns/Camp_1", AdminRoute::DeleteCampaign("Camp_1")),
        (Get, "/api/admin/moderation/comments", AdminRoute::ListModerationComments),
        (Get, "/api/admin/moderation/reviews", AdminRoute::ListModerationReviews),
        (Get, "/api/admin/moderation/banned-words", AdminRoute::GetBannedWords),
        (Post, "/api/admin/moderation/banned-words", AdminRoute::AddBannedWord),
        (Post, "/api/admin/moderation/banned-words/test", AdminRoute::TestBannedWords),
        (
            Delete,
            "/api/admin/moderation/banned-words/Word_1",
            AdminRoute::DeleteBannedWord("Word_1"),
        ),
        (Get, "/api/admin/reports", AdminRoute::GetContentReports),
        (
            Post,
            "//api//admin//REPORTS//fanpost:Post_A:User_B//resolve",
            AdminRoute::ResolveContentReport("fanpost:Post_A:User_B"),
        ),
        (Get, "/api/admin/promos", AdminRoute::GetPromos),
        (Post, "/api/admin/promos", AdminRoute::UpsertPromo),
        (Post, "/api/admin/promos/Promo_1/toggle", AdminRoute::TogglePromo("Promo_1")),
        (Delete, "/api/admin/promos/Promo_1", AdminRoute::DeletePromo("Promo_1")),
        (Get, "/api/admin/announcements", AdminRoute::GetAnnouncements),
        (Post, "/api/admin/announcements", AdminRoute::UpsertAnnouncement),
        (
            Post,
            "/api/admin/announcements/Ann_1/toggle",
            AdminRoute::ToggleAnnouncement("Ann_1"),
        ),
        (Delete, "/api/admin/announcements/Ann_1", AdminRoute::DeleteAnnouncement("Ann_1")),
        (Get, "/api/admin/security/ip-rules", AdminRoute::GetIpRules),
        (Post, "/api/admin/security/ip-rules", AdminRoute::AddIpRule),
        (Delete, "/api/admin/security/ip-rules/Rule_1", AdminRoute::DeleteIpRule("Rule_1")),
        (Get, "/api/admin/traffic", AdminRoute::GetTrafficOverview),
        (Get, "/api/admin/traffic/web-vitals", AdminRoute::GetTrafficWebVitals),
        (Get, "/api/admin/traffic/pulse", AdminRoute::GetTrafficPulse),
        (Get, "/api/admin/cloud-workboard", AdminRoute::GetCloudWorkboard),
        (Post, "/api/admin/cloud-workboard", AdminRoute::SaveCloudWorkboard),
        (Get, "/api/admin/ai-operations", AdminRoute::GetAiOperations),
        (Post, "/api/admin/ai-operations", AdminRoute::SaveAiOperations),
    ];
    assert_eq!(cases.len(), 57);
    for (method, path, expected) in cases {
        assert_eq!(parse_admin_route(method, path).as_ref(), Some(expected), "{method:?} {path}");
    }

    assert_eq!(parse_admin_route(&Delete, "/api/admin/users/export"), None);
    assert_eq!(parse_admin_route(&Delete, "/api/admin/users/bulk-status"), None);
    assert_eq!(parse_admin_route(&Delete, "/api/admin/moderation/banned-words/test"), None);
    assert_eq!(parse_admin_route(&Post, "/api/admin/revenue/bulk-status/status"), None);
    assert_eq!(parse_admin_route(&Get, "/api/admin/education/licenses"), None);
    assert_eq!(parse_admin_route(&Get, "/api/admin/commerce/settings"), None);
}

#[test]
fn fails_closed_503_with_private_no_store_when_pg_rw_is_unavailable() {
    let (state, _ledger) = make_fixture();
    let targets = [
        (HttpMethod::Get, "//api//admin//me"),
        (HttpMethod::Post, "/api/admin/config"),
        (HttpMethod::Get, "/api/admin/users"),
        (HttpMethod::Get, "/api/admin/revenue/export/csv"),
        (HttpMethod::Post, "/api/admin/moderation/banned-words"),
        (HttpMethod::Post, "/api/admin/reports/fanpost:p-1:u-1/resolve"),
        (HttpMethod::Post, "/api/admin/promos"),
        (HttpMethod::Get, "/api/admin/traffic/web-vitals"),
        (HttpMethod::Post, "/api/admin/cloud-workboard"),
        (HttpMethod::Get, "/api/admin/ai-operations"),
    ];
    for (method, path) in targets {
        let req = make_req(method, path, None);
        let err = match pg17_handle(&state, &req, &ctx_for(Some("admin-1"))) {
            Err(e) => e,
            Ok(_) => panic!("expected fail-closed 503 for {path}"),
        };
        assert_eq!(err.status, 503);
        assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
        assert_eq!(err.body["capability"], "admin");
        assert_eq!(err_header(&err, "Cache-Control"), Some(CACHE_PRIVATE_NO_STORE));
    }
}

#[test]
fn rbac_anon_messages_and_error_redaction_enforce_private_no_store() {
    let anon_staff = require_actor_id(&ctx_for(None), AdminAccessTier::Staff);
    let Err(staff_err) = anon_staff else {
        panic!("expected 403 for anon staff");
    };
    assert_eq!(staff_err.status, 403);
    assert_eq!(staff_err.body["message"], LOGIN_REQUIRED_MSG);
    assert_eq!(err_header(&staff_err, "Cache-Control"), Some(CACHE_PRIVATE_NO_STORE));

    let anon_ai = require_actor_id(&ctx_for(None), AdminAccessTier::AiOpsWrite);
    let Err(ai_err) = anon_ai else {
        panic!("expected 403 for anon ai-ops");
    };
    assert_eq!(ai_err.status, 403);
    assert_eq!(ai_err.body["message"], AI_OPS_LOGIN_REQUIRED_MSG);
    assert_eq!(err_header(&ai_err, "Cache-Control"), Some(CACHE_PRIVATE_NO_STORE));

    let nul_err = match require_actor_id(&ctx_for(Some("admin\0bad")), AdminAccessTier::Staff) {
        Err(e) => e,
        Ok(_) => panic!("expected 403 for NUL actor id"),
    };
    assert_eq!(nul_err.status, 403);

    for msg in [ADMIN_MUTATION_ONLY_MSG, MEMBER_MUTATION_ONLY_MSG] {
        let mapped = map_pg_rw_err(PgRwError::Forbidden(msg.into()));
        assert_eq!(mapped.status, 403);
        assert_eq!(mapped.body["error"], msg);
        assert_eq!(mapped.body["message"], msg);
        assert_eq!(err_header(&mapped, "Cache-Control"), Some(CACHE_PRIVATE_NO_STORE));
    }

    for leaked_err in [
        PgRwError::Unavailable("postgres://u:secret@host/db SQLSTATE 42P01".into()),
        PgRwError::InvalidConfig("postgres://u:pw@host/db".into()),
    ] {
        let mapped = map_pg_rw_err(leaked_err);
        assert_eq!(mapped.status, 503);
        assert_eq!(mapped.body["code"], "DATABASE_UNAVAILABLE");
        let raw = mapped.body.to_string();
        for forbidden in ["postgres://", "secret", "SQLSTATE", "42P01"] {
            assert!(!raw.contains(forbidden), "leaked {forbidden} in {raw}");
        }
        assert_eq!(err_header(&mapped, "Cache-Control"), Some(CACHE_PRIVATE_NO_STORE));
    }
}

#[test]
fn payload_parsers_and_board_validator_adapters_reject_invalid_transitions() {
    let bad_promo = json!({ "code": "X", "discountType": 123 }).as_object().cloned().unwrap_or_default();
    assert!(parse_promo_input(&bad_promo).is_err());
    let bad_promo_exp = json!({ "code": "X", "expiresAt": -1 }).as_object().cloned().unwrap_or_default();
    assert!(parse_promo_input(&bad_promo_exp).is_err());

    let bad_ann = json!({ "id": 99, "title": "공지" }).as_object().cloned().unwrap_or_default();
    assert!(parse_announcement_input(&bad_ann).is_err());
    let bad_ip = json!({ "ipAddress": 123 }).as_object().cloned().unwrap_or_default();
    assert!(parse_ip_rule_payload(&bad_ip).is_err());

    let wb_prev = json!({ "tasks": [] });
    let wb_bad_next = json!({
        "tasks": [{
            "id": "t-1",
            "title": "미검증 완료",
            "stage": "검증 완료",
            "verifiedAt": "",
            "verificationChecks": []
        }]
    });
    assert!(validate_workboard_update_adapter(&wb_bad_next, &wb_prev, 1_760_000_000_000).is_err());

    let ai_prior = json!({
        "items": [{ "id": "item-1", "type": "config", "approvalRequired": true }]
    });
    let ai_bad_next = json!({
        "items": [{ "id": "item-1", "type": "config", "approvalRequired": false }]
    });
    assert!(validate_ai_ops_prior_adapter(&ai_bad_next, Some(&ai_prior)).is_err());
}
