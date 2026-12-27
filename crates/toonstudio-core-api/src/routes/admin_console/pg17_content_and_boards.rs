#![forbid(unsafe_code)]
//! 관리자 콘솔 PG17 직접 읽기/쓰기 분기 — 모더레이션·신고(12), 프로모션·공지·IP규칙(11), 트래픽·보드(7).
//!
//! - 모든 변경 요청은 본문 파싱·엄격 스키마 검증 전에 `require_actor_id` 및 `verify_actor_tier`로
//!   활성 관리자/운영자 권한을 검증한다.
//! - 개인 작업 보드·AI 운영 보드는 기존 엄격 검증기(`workboard_validation`, `ai_ops_validation`)를
//!   그대로 연결해 직전 스냅샷 전이·증빙·SHA40·승인 잠금 규칙을 보존한다.

use serde_json::{Map, Value};

use super::ai_ops_validation::{validate_ai_operations_prior, validate_ai_operations_save};
use super::guard_and_audit::{
    optional_body_object, parse_optional_timestamp_ms, parse_positive_usize, require_body_object,
    require_command_bool,
};
use super::pg17::{
    map_pg_rw_err, private_no_store_json, require_actor_id, verify_actor_tier,
    with_private_no_store_err, AdminRoute,
};
use super::web_vitals_aggregation::parse_web_vitals_device_type;
use super::workboard_validation::{validate_cloud_workboard_save, validate_cloud_workboard_update};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::admin_console::{
    moderation_reports as pg_mod, promos_announcements_security as pg_pas,
    traffic_boards as pg_tb, AdminAccessTier,
};
use crate::pg_rw::PgRwPool;
use crate::security_middleware::{ApiError, RequestContext};

fn bad_req(msg: &str) -> ApiError {
    with_private_no_store_err(ApiError::bad_request(msg))
}

fn parse_finite_number_opt(val: Option<&Value>, err_msg: &str) -> Result<Option<f64>, ApiError> {
    match val {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => n
            .as_f64()
            .filter(|v| v.is_finite())
            .map(Some)
            .ok_or_else(|| bad_req(err_msg)),
        Some(Value::String(s)) => s
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|v| v.is_finite())
            .map(Some)
            .ok_or_else(|| bad_req(err_msg)),
        Some(_) => Err(bad_req(err_msg)),
    }
}

fn parse_optional_iso_utc(val: Option<&Value>, err_msg: &str) -> Result<Option<String>, ApiError> {
    let ms = parse_optional_timestamp_ms(val, err_msg).map_err(with_private_no_store_err)?;
    match ms {
        None => Ok(None),
        Some(v) => u64::try_from(v)
            .map(|u| Some(format_iso8601_utc(u)))
            .map_err(|_| bad_req(err_msg)),
    }
}

pub(super) fn parse_promo_input(
    map: &Map<String, Value>,
) -> Result<pg_pas::PromoUpsertInput, ApiError> {
    let id = match map.get("id") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Some(Value::String(_)) => None,
        Some(_) => return Err(bad_req("프로모션 ID가 올바르지 않아요.")),
    };
    let discount_type = match map.get("discountType") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => Some(s.clone()),
        Some(_) => return Err(bad_req("지원하지 않는 할인 유형이에요.")),
    };
    let discount_value =
        parse_finite_number_opt(map.get("discountValue"), "할인 값은 유한한 양수여야 해요.")?;
    let max_uses =
        parse_finite_number_opt(map.get("maxUses"), "최대 사용 횟수는 유한한 양수여야 해요.")?;
    let expires_at =
        parse_optional_iso_utc(map.get("expiresAt"), "만료 일시가 올바른 날짜가 아니에요.")?;
    Ok(pg_pas::PromoUpsertInput {
        id,
        code: map
            .get("code")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        discount_type,
        discount_value,
        max_uses,
        is_active: Some(map.get("isActive") != Some(&Value::Bool(false))),
        expires_at,
    })
}

pub(super) fn parse_announcement_input(
    map: &Map<String, Value>,
) -> Result<pg_pas::AnnouncementUpsertInput, ApiError> {
    let id = match map.get("id") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Some(_) => return Err(bad_req("공지사항 ID가 올바르지 않아요.")),
    };
    let starts_at =
        parse_optional_iso_utc(map.get("startsAt"), "시작 일시이(가) 올바른 날짜가 아니에요.")?;
    let ends_at =
        parse_optional_iso_utc(map.get("endsAt"), "종료 일시이(가) 올바른 날짜가 아니에요.")?;
    Ok(pg_pas::AnnouncementUpsertInput {
        id,
        title: map
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        content: map.get("content").and_then(Value::as_str).map(str::to_string),
        level: map.get("level").and_then(Value::as_str).map(str::to_string),
        placement: map
            .get("placement")
            .and_then(Value::as_str)
            .map(str::to_string),
        target_role: map
            .get("targetRole")
            .and_then(Value::as_str)
            .map(str::to_string),
        is_active: Some(map.get("isActive") != Some(&Value::Bool(false))),
        starts_at,
        ends_at,
    })
}

pub(super) fn parse_ip_rule_payload(
    map: &Map<String, Value>,
) -> Result<(String, Option<String>), ApiError> {
    let ip = map
        .get("ipAddress")
        .and_then(Value::as_str)
        .ok_or_else(|| bad_req("IP 주소는 문자열로 입력해 주세요."))?
        .to_string();
    let reason = map.get("reason").and_then(Value::as_str).map(str::to_string);
    Ok((ip, reason))
}

pub(super) fn validate_workboard_update_adapter(
    next_board: &Value,
    prev_board: &Value,
    now_ms: i64,
) -> Result<(), String> {
    validate_cloud_workboard_update(next_board, prev_board, now_ms).map_err(|err| {
        err.body
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("작업 보드의 형식과 근거 정보를 확인해주세요.")
            .to_string()
    })
}

pub(super) fn validate_ai_ops_prior_adapter(
    next_snapshot: &Value,
    prior_snapshot: Option<&Value>,
) -> Result<(), String> {
    validate_ai_operations_prior(next_snapshot, prior_snapshot).map_err(|err| {
        err.body
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("운영 보드 변경 내용을 확인해 주세요.")
            .to_string()
    })
}

pub(super) fn dispatch(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    route: AdminRoute<'_>,
) -> Result<HttpResponse, ApiError> {
    use AdminAccessTier::{AdminMutation, AiOpsRead, AiOpsWrite, CloudWorkboardAdmin, Staff};
    use AdminRoute as R;

    match route {
        // ── Content Visibility & Community Posts (4) ────────────────────────
        R::SetContentVisibility(content_type, content_id) => {
            let uid = require_actor_id(ctx, Staff)?;
            verify_actor_tier(pool, &uid, Staff)?;
            let map = require_body_object(req).map_err(with_private_no_store_err)?;
            let hidden =
                require_command_bool(map.get("hidden"), "hidden").map_err(with_private_no_store_err)?;
            let out = pg_mod::set_content_visibility(pool, &uid, content_type, content_id, hidden)
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::ListCommunityPosts => {
            let uid = require_actor_id(ctx, Staff)?;
            let query = pg_mod::CommunityPostsQuery {
                scope: req.query_first("scope").map(str::to_string),
                q: req.query_first("q").map(str::to_string),
                visibility: req.query_first("visibility").map(str::to_string),
                limit: Some(parse_positive_usize(req.query_first("limit"), 50, 1, 200)),
            };
            let body = pg_mod::list_community_posts(pool, &uid, &query).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::DeleteCommunityPost(post_id) => {
            let uid = require_actor_id(ctx, Staff)?;
            let out = pg_mod::delete_community_post(pool, &uid, post_id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &out))
        }
        R::ClearCommunityPostAttachments(post_id) => {
            let uid = require_actor_id(ctx, Staff)?;
            let out = pg_mod::clear_community_post_attachments(pool, &uid, post_id)
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }

        // ── Moderation & Reports (8) ────────────────────────────────────────
        R::ListModerationComments => {
            let uid = require_actor_id(ctx, Staff)?;
            let limit = parse_positive_usize(req.query_first("limit"), 50, 1, 200);
            let body = pg_mod::list_moderation_comments(
                pool,
                &uid,
                req.query_first("q"),
                Some(limit),
            )
            .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::ListModerationReviews => {
            let uid = require_actor_id(ctx, Staff)?;
            let limit = parse_positive_usize(req.query_first("limit"), 50, 1, 200);
            let body = pg_mod::list_moderation_reviews(
                pool,
                &uid,
                req.query_first("q"),
                Some(limit),
            )
            .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::GetBannedWords => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_mod::get_banned_words(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::AddBannedWord => {
            let uid = require_actor_id(ctx, Staff)?;
            verify_actor_tier(pool, &uid, Staff)?;
            let map = require_body_object(req).map_err(with_private_no_store_err)?;
            let word = map.get("word").and_then(Value::as_str).unwrap_or("");
            let category = map.get("category").and_then(Value::as_str);
            let out = pg_mod::add_banned_word(pool, &uid, word, category).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::TestBannedWords => {
            let uid = require_actor_id(ctx, Staff)?;
            verify_actor_tier(pool, &uid, Staff)?;
            let map = require_body_object(req).map_err(with_private_no_store_err)?;
            let text = map.get("text").and_then(Value::as_str).unwrap_or("");
            let out = pg_mod::test_banned_words(pool, &uid, text).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::DeleteBannedWord(word_id) => {
            let uid = require_actor_id(ctx, Staff)?;
            let out = pg_mod::delete_banned_word(pool, &uid, word_id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &out))
        }
        R::GetContentReports => {
            let uid = require_actor_id(ctx, Staff)?;
            let limit = parse_positive_usize(req.query_first("limit"), 50, 1, 200);
            let body = pg_mod::get_content_reports(
                pool,
                &uid,
                req.query_first("status"),
                Some(limit),
            )
            .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::ResolveContentReport(report_id) => {
            let uid = require_actor_id(ctx, Staff)?;
            verify_actor_tier(pool, &uid, Staff)?;
            let map = optional_body_object(req).map_err(with_private_no_store_err)?;
            let action = if map.get("action").and_then(Value::as_str) == Some("dismiss") {
                "dismiss"
            } else {
                "resolve"
            };
            let note = map.get("note").and_then(Value::as_str);
            let out = pg_mod::resolve_content_report(pool, &uid, report_id, action, note)
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }

        // ── Promos, Announcements & Security IP Rules (11) ──────────────────
        R::GetPromos => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_pas::get_promos(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::UpsertPromo => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            verify_actor_tier(pool, &uid, AdminMutation)?;
            let map = require_body_object(req).map_err(with_private_no_store_err)?;
            let input = parse_promo_input(&map)?;
            let out = pg_pas::upsert_promo(pool, &uid, &input).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::TogglePromo(promo_id) => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            let out = pg_pas::toggle_promo(pool, &uid, promo_id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::DeletePromo(promo_id) => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            let out = pg_pas::delete_promo(pool, &uid, promo_id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &out))
        }
        R::GetAnnouncements => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_pas::get_announcements(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::UpsertAnnouncement => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            verify_actor_tier(pool, &uid, AdminMutation)?;
            let map = require_body_object(req).map_err(with_private_no_store_err)?;
            let input = parse_announcement_input(&map)?;
            let out = pg_pas::upsert_announcement(pool, &uid, &input).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::ToggleAnnouncement(ann_id) => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            let out = pg_pas::toggle_announcement(pool, &uid, ann_id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::DeleteAnnouncement(ann_id) => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            let out = pg_pas::delete_announcement(pool, &uid, ann_id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &out))
        }
        R::GetIpRules => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_pas::get_ip_rules(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::AddIpRule => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            verify_actor_tier(pool, &uid, AdminMutation)?;
            let map = require_body_object(req).map_err(with_private_no_store_err)?;
            let (ip, reason) = parse_ip_rule_payload(&map)?;
            let out =
                pg_pas::add_ip_rule(pool, &uid, &ip, reason.as_deref()).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::DeleteIpRule(rule_id) => {
            let uid = require_actor_id(ctx, AdminMutation)?;
            let out = pg_pas::delete_ip_rule(pool, &uid, rule_id).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &out))
        }

        // ── Traffic, Cloud Workboard & AI Operations (7) ────────────────────
        R::GetTrafficOverview => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_tb::get_traffic_overview(pool, &uid, req.query_first("days"), None)
                .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::GetTrafficWebVitals => {
            let uid = require_actor_id(ctx, Staff)?;
            verify_actor_tier(pool, &uid, Staff)?;
            let device_type =
                parse_web_vitals_device_type(req).map_err(with_private_no_store_err)?;
            let body = pg_tb::get_traffic_web_vitals(
                pool,
                &uid,
                req.query_first("days"),
                device_type,
            )
            .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::GetTrafficPulse => {
            let uid = require_actor_id(ctx, Staff)?;
            let body = pg_tb::get_traffic_pulse(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::GetCloudWorkboard => {
            let uid = require_actor_id(ctx, CloudWorkboardAdmin)?;
            let body = pg_tb::get_cloud_workboard(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::SaveCloudWorkboard => {
            let uid = require_actor_id(ctx, CloudWorkboardAdmin)?;
            verify_actor_tier(pool, &uid, CloudWorkboardAdmin)?;
            let now_ms = i64::try_from(unix_timestamp_ms())
                .map_err(|_| bad_req("현재 시각을 계산할 수 없어요."))?;
            let parsed = validate_cloud_workboard_save(&req.body, now_ms)
                .map_err(with_private_no_store_err)?;
            let expected_revision = i64::try_from(parsed.expected_revision)
                .map_err(|_| bad_req("작업 보드의 형식과 근거 정보를 확인해주세요."))?;
            let input = pg_tb::CloudWorkboardSaveInput {
                expected_revision,
                mutation_id: parsed.mutation_id,
                import_history: parsed.import_history,
                board: parsed.board,
            };
            let out = pg_tb::save_cloud_workboard(
                pool,
                &uid,
                input,
                Some(validate_workboard_update_adapter),
            )
            .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        R::GetAiOperations => {
            let uid = require_actor_id(ctx, AiOpsRead)?;
            let body = pg_tb::get_ai_operations(pool, &uid).map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(200, &body))
        }
        R::SaveAiOperations => {
            let uid = require_actor_id(ctx, AiOpsWrite)?;
            verify_actor_tier(pool, &uid, AiOpsWrite)?;
            let now_ms = i64::try_from(unix_timestamp_ms())
                .map_err(|_| bad_req("현재 시각을 계산할 수 없어요."))?;
            let parsed = validate_ai_operations_save(&req.body, now_ms)
                .map_err(with_private_no_store_err)?;
            let expected_revision = i32::try_from(parsed.expected_revision)
                .map_err(|_| bad_req("저장 요청 형식이 올바르지 않아요 (expectedRevision)."))?;
            let input = pg_tb::AiOperationsSaveInput {
                expected_revision,
                mutation_id: parsed.mutation_id,
                snapshot: parsed.snapshot,
            };
            let out = pg_tb::save_ai_operations(
                pool,
                &uid,
                input,
                Some(validate_ai_ops_prior_adapter),
            )
            .map_err(map_pg_rw_err)?;
            Ok(private_no_store_json(201, &out))
        }
        _ => Err(bad_req("지원하지 않는 관리자 요청이에요.")),
    }
}
