#![forbid(unsafe_code)]
//! `membership-wallet` 26개 라우트 PG 17 직접 읽기/쓰기 핸들러.
//! 모든 `PgRwPool` 호출은 동기 실행하며, 실패 시 내부 PG/DSN 문자열을 노출하지 않고 `no-store` 헤더로 닫는다.

use std::collections::BTreeMap;

use serde_json::{json, Value};

use super::billing_and_quotas::normalize_inviter_code;
use super::catalog_and_pricing::{decoration_catalog_json, policy_catalog_json};
use super::{
    bounded_str, bounded_text, catalog_cache_json, coded_error, no_store_json, parse_body_object,
    positive_u64, signed_non_zero_i64, non_negative_u64, PolicyOverrideRecord, DAY_MS,
    NO_STORE_CACHE_CONTROL,
};
use crate::crypto::format_iso8601_utc;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::{membership_wallet as pg_mw, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const DOMAIN: &str = "membership-wallet";

fn no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), NO_STORE_CACHE_CONTROL.into()));
    err
}

pub(super) fn unavailable_503() -> ApiError {
    no_store_err(database_unavailable_503(DOMAIN))
}

fn log_pg_rw_error(kind: &str, message: &str) {
    let redacted = redact_pg_error_text(message, "");
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_membership_wallet_error",
            "kind": kind,
            "message": redacted,
        })
    );
}

fn split_coded_message(raw: &str) -> (Option<&str>, &str) {
    if let Some((code, msg)) = raw.split_once(": ") {
        if !code.is_empty()
            && code.len() <= 64
            && code
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return (Some(code), msg);
        }
    }
    (None, raw)
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => {
            let (code, msg) = split_coded_message(&m);
            match code {
                Some(c) => coded_error(401, c, msg, None),
                None => ApiError::unauthorized(None, msg),
            }
        }
        PgRwError::Forbidden(m) => {
            let (code, msg) = split_coded_message(&m);
            match code {
                Some(c) => coded_error(403, c, msg, None),
                None => ApiError::forbidden(msg),
            }
        }
        PgRwError::NotFound(m) => {
            let (code, msg) = split_coded_message(&m);
            match code {
                Some(c) => coded_error(404, c, msg, None),
                None => ApiError::not_found(msg),
            }
        }
        PgRwError::BadRequest(m) => {
            let (code, msg) = split_coded_message(&m);
            match code {
                Some(c) => coded_error(400, c, msg, None),
                None => ApiError::bad_request(msg),
            }
        }
        PgRwError::Conflict {
            code,
            message,
            details,
        } => match code {
            Some(c) => coded_error(409, &c, &message, details),
            None => {
                let mut body = json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": message,
                });
                if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                    for (k, v) in extra {
                        map.insert(k, v);
                    }
                }
                ApiError::new(409, body)
            }
        },
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(msg) => {
            let (code, clean) = split_coded_message(&msg);
            if code == Some(pg_mw::checkout::NATIVE_PURCHASE_DISABLED_CODE) {
                coded_error(
                    503,
                    pg_mw::checkout::NATIVE_PURCHASE_DISABLED_CODE,
                    clean,
                    None,
                )
            } else {
                log_pg_rw_error("unavailable", &msg);
                database_unavailable_503(DOMAIN)
            }
        }
        PgRwError::InvalidConfig(msg) => {
            log_pg_rw_error("invalid_config", &msg);
            database_unavailable_503(DOMAIN)
        }
    };
    no_store_err(mapped)
}

fn require_uid(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
        .ok_or_else(|| no_store_err(ApiError::forbidden("로그인이 필요해요.")))
}

fn require_uid_coded<'a>(ctx: &'a RequestContext, code: &str) -> Result<&'a str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
        .ok_or_else(|| no_store_err(coded_error(403, code, "로그인이 필요해요.", None)))
}

fn require_paid_ops_gate(pool: &PgRwPool, denied_message: &str) -> Result<(), ApiError> {
    let enabled = pool
        .with_query_client(|c| {
            Box::pin(async move { pg_mw::read_paid_operations_enabled(&c, true).await })
        })
        .map_err(map_pg_rw_error)?;
    if !enabled {
        return Err(no_store_err(coded_error(
            403,
            pg_mw::checkout::PAID_OPERATIONS_DISABLED,
            denied_message,
            None,
        )));
    }
    Ok(())
}

fn require_admin_mutation(pool: &PgRwPool, actor_id: &str) -> Result<(), ApiError> {
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move { pg_mw::require_admin_mutation_tx(tx, &actor).await })
    })
    .map_err(map_pg_rw_error)
}

fn project_overview(overview: &pg_mw::WalletOverview) -> Value {
    json!({
        "membership": overview.membership,
        "economy": overview.economy,
        "wallet": {
            "points": overview.points,
            "studioCredits": overview.studio_credits,
        },
        "creditCycle": overview.credit_cycle,
        "levels": overview.levels,
        "creatorProgress": overview.creator_progress,
        "recentLedger": overview.recent_ledger,
    })
}

fn merge_admin_policy_catalog(raw: &Value) -> Value {
    let overrides_val = raw
        .get("overrides")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut active_overrides = BTreeMap::new();
    for item in &overrides_val {
        if item.get("active").and_then(Value::as_bool) != Some(true) {
            continue;
        }
        let Some(key) = item.get("key").and_then(Value::as_str) else {
            continue;
        };
        let value = item.get("value").cloned().unwrap_or_else(|| json!({}));
        active_overrides.insert(
            key.to_string(),
            PolicyOverrideRecord {
                value,
                active: true,
                updated_by: item
                    .get("updatedBy")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                updated_at_ms: 0,
            },
        );
    }
    let mut catalog = policy_catalog_json(&active_overrides);
    if let Some(obj) = catalog.as_object_mut() {
        obj.insert("overrides".into(), Value::Array(overrides_val));
    }
    catalog
}

fn handle_wallet_and_admin(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
    orig: &[&str],
    now_ms: u64,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, lower) {
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "catalog"]) => {
            let val = pg_mw::rewards::get_catalog(pool).map_err(map_pg_rw_error)?;
            Ok(Some(catalog_cache_json(req, ctx, &val)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "growth-milestones"]) => {
            let uid = ctx
                .auth_user
                .as_ref()
                .map(|u| u.user_id.as_str())
                .filter(|id| !id.trim().is_empty() && !id.contains('\0'));
            let val = pg_mw::rewards::get_growth_milestones(pool, uid).map_err(map_pg_rw_error)?;
            Ok(Some(catalog_cache_json(req, ctx, &val)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "overview"]) => {
            let uid = require_uid(ctx)?;
            let overview = pg_mw::ledger::get_overview(pool, uid).map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(200, &project_overview(&overview))))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "entitlements"]) => {
            let uid = require_uid(ctx)?;
            let val = pg_mw::ledger::get_entitlements(pool, uid).map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(200, &val)))
        }
        (HttpMethod::Post, ["api", "membership", "activity", "claim"]) => {
            let uid = require_uid(ctx)?;
            let body = parse_body_object(req).map_err(no_store_err)?;
            let activity = body.get("activity").and_then(Value::as_str).unwrap_or("");
            let source_ref = bounded_text(body.get("sourceRef"), 180);
            let val = pg_mw::rewards::grant_activity_points(
                pool,
                uid,
                activity,
                &source_ref,
                body.get("metadata"),
                true,
            )
            .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "membership", "policy"]) => {
            let uid = require_uid(ctx)?;
            let raw = pg_mw::admin::admin_get_policy(pool, uid).map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(200, &merge_admin_policy_catalog(&raw))))
        }
        (HttpMethod::Post, ["api", "admin", "membership", "policy", _]) => {
            let uid = require_uid(ctx)?;
            require_admin_mutation(pool, uid)?;
            let key = orig.get(4).copied().unwrap_or("");
            let body = parse_body_object(req).map_err(no_store_err)?;
            let Some(value) = body.get("value").filter(|v| v.is_object()) else {
                return Err(no_store_err(ApiError::bad_request(
                    "정책 값은 객체여야 해요.",
                )));
            };
            let active = match body.get("active") {
                None => Some(true),
                Some(Value::Bool(b)) => Some(*b),
                Some(_) => Some(false),
            };
            let val = pg_mw::admin::admin_set_policy_override(pool, uid, key, value, active)
                .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "admin", "membership", "paid-operations"],
        ) => {
            let uid = require_uid(ctx)?;
            let state =
                pg_mw::admin::admin_get_paid_operations(pool, uid).map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(
                200,
                &json!({ "paidOperationsEnabled": state.paid_operations_enabled }),
            )))
        }
        (HttpMethod::Post, ["api", "admin", "membership", "paid-operations"]) => {
            let uid = require_uid(ctx)?;
            require_admin_mutation(pool, uid)?;
            let body = parse_body_object(req).map_err(no_store_err)?;
            let Some(Value::Bool(enabled)) = body.get("enabled") else {
                return Err(no_store_err(ApiError::bad_request(
                    "유료 운영 값은 true/false여야 해요.",
                )));
            };
            let state = pg_mw::admin::admin_set_paid_operations(pool, uid, *enabled)
                .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(
                201,
                &json!({ "paidOperationsEnabled": state.paid_operations_enabled }),
            )))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "membership", "users", _]) => {
            let uid = require_uid(ctx)?;
            let target_id = bounded_str(orig.get(4).copied().unwrap_or(""), 160);
            let overview =
                pg_mw::admin::admin_get_user(pool, uid, &target_id).map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(200, &project_overview(&overview))))
        }
        (
            HttpMethod::Post,
            ["api", "admin", "membership", "users", _, "wallet-adjustments"],
        ) => {
            let uid = require_uid(ctx)?;
            require_admin_mutation(pool, uid)?;
            let target_id = orig.get(4).copied().unwrap_or("");
            let body = parse_body_object(req).map_err(no_store_err)?;
            let asset = body.get("asset").and_then(Value::as_str).unwrap_or("");
            let delta = signed_non_zero_i64(
                body.get("delta").or_else(|| body.get("units")),
                "지갑 조정량",
                1_000_000_000,
            )
            .map_err(no_store_err)?;
            let request_key = bounded_text(body.get("requestKey"), 160);
            let reason = bounded_text(body.get("reason"), 240);
            let val = pg_mw::admin::admin_adjust_wallet(
                pool,
                uid,
                target_id,
                asset,
                delta,
                &reason,
                &request_key,
            )
            .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        (HttpMethod::Post, ["api", "admin", "membership", "users", _, "memberships"]) => {
            let uid = require_uid(ctx)?;
            require_admin_mutation(pool, uid)?;
            let target_id = orig.get(4).copied().unwrap_or("");
            let body = parse_body_object(req).map_err(no_store_err)?;
            let plan_id = body.get("planId").and_then(Value::as_str).unwrap_or("");
            let duration_days = positive_u64(body.get("durationDays"), "멤버십 기간", 3_650)
                .map_err(no_store_err)?;
            let request_key = bounded_text(body.get("requestKey"), 160);
            let starts_at = format_iso8601_utc(now_ms);
            let ends_at = format_iso8601_utc(now_ms.saturating_add(duration_days * DAY_MS));
            let val = pg_mw::admin::admin_apply_membership(
                pool,
                uid,
                target_id,
                plan_id,
                &starts_at,
                &ends_at,
                &request_key,
            )
            .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        (
            HttpMethod::Post,
            ["api", "admin", "membership", "users", _, "memberships", _, "revoke"],
        ) => {
            let uid = require_uid(ctx)?;
            let target_id = orig.get(4).copied().unwrap_or("");
            let membership_id = orig.get(6).copied().unwrap_or("");
            let val = pg_mw::admin::admin_revoke_membership(pool, uid, target_id, membership_id)
                .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        (HttpMethod::Post, ["api", "admin", "membership", "users", _, "levels"]) => {
            let uid = require_uid(ctx)?;
            require_admin_mutation(pool, uid)?;
            let target_id = orig.get(4).copied().unwrap_or("");
            let body = parse_body_object(req).map_err(no_store_err)?;
            let creator_level = body
                .get("creatorLevel")
                .and_then(Value::as_str)
                .unwrap_or("");
            let trust_level = body.get("trustLevel").and_then(Value::as_str).unwrap_or("");
            let seller_level = body
                .get("sellerLevel")
                .and_then(Value::as_str)
                .unwrap_or("");
            let trust_score = match body.get("trustScore") {
                None => None,
                some => Some(
                    non_negative_u64(some, "신뢰 점수", 1_000).map_err(no_store_err)? as i32,
                ),
            };
            let val = pg_mw::admin::admin_update_levels(
                pool,
                uid,
                target_id,
                creator_level,
                trust_level,
                seller_level,
                trust_score,
            )
            .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        _ => Ok(None),
    }
}

fn handle_billing_and_quotas(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
    orig: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, lower) {
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "billing-mode"]) => {
            let val = pg_mw::rewards::get_billing_mode(pool).map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(200, &val)))
        }
        (HttpMethod::Post, ["api", "membership", "waitlist-intent"]) => {
            let uid = require_uid(ctx)?;
            let body = Value::Object(parse_body_object(req).map_err(no_store_err)?);
            let val =
                pg_mw::rewards::register_waitlist_intent(pool, uid, &body).map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        (HttpMethod::Post, ["api", "membership", "referral-claim"]) => {
            let uid = require_uid(ctx)?;
            let body = parse_body_object(req).map_err(no_store_err)?;
            let inviter = normalize_inviter_code(body.get("inviterCode"));
            let val = pg_mw::rewards::claim_referral_bonus(pool, uid, &inviter)
                .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        (HttpMethod::Post, ["api", "membership", "credit-packs", "purchase"]) => {
            require_paid_ops_gate(
                pool,
                "유료 운영이 비활성화되어 있어 크레딧 구매를 실행할 수 없어요.",
            )?;
            let uid = require_uid_coded(ctx, "credit_purchase_login_required")?;
            let body = parse_body_object(req).map_err(no_store_err)?;
            let pack_id = body.get("packId").and_then(Value::as_str).unwrap_or("");
            let request_id = body.get("requestId").and_then(Value::as_str).unwrap_or("");
            let confirm_id = body.get("paymentConfirmationId").and_then(Value::as_str);
            let val = pg_mw::checkout::purchase_credit_pack(
                pool, uid, pack_id, request_id, confirm_id,
            )
            .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "team-quotas"]) => {
            let uid = require_uid(ctx)?;
            let items = pg_mw::rewards::list_team_quotas(pool, uid).map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(200, &json!({ "items": items }))))
        }
        (HttpMethod::Post, ["api", "membership", "team-quotas", "allocate"]) => {
            let uid = require_uid(ctx)?;
            let body = parse_body_object(req).map_err(no_store_err)?;
            let assistant_id = body
                .get("assistantUserId")
                .and_then(Value::as_str)
                .unwrap_or("");
            let credit_limit = super::parse_trunc_i64(body.get("limitCredits"))
                .filter(|&n| (10..=20_000).contains(&n))
                .ok_or_else(|| {
                    no_store_err(ApiError::bad_request(
                        "배정 한도는 10 C 이상 20,000 C 이하 정수여야 해요.",
                    ))
                })? as u64;
            let note = Value::Object(body.clone());
            let item = pg_mw::rewards::allocate_team_quota(
                pool,
                uid,
                assistant_id,
                credit_limit,
                Some(&note),
            )
            .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &json!(item))))
        }
        (HttpMethod::Post, ["api", "membership", "team-quotas", _, "spend"]) => {
            let uid = require_uid(ctx)?;
            let allocation_id = orig.get(3).copied().unwrap_or("");
            let body = parse_body_object(req).map_err(no_store_err)?;
            let amount = super::parse_trunc_i64(body.get("amountCredits"))
                .filter(|&n| n >= 1)
                .ok_or_else(|| {
                    no_store_err(ApiError::bad_request(
                        "차감할 크레딧 수량은 1 C 이상이어야 해요.",
                    ))
                })? as u64;
            let item = pg_mw::rewards::spend_team_quota(pool, uid, allocation_id, amount, None)
                .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &json!(item))))
        }
        (HttpMethod::Post, ["api", "membership", "team-quotas", _, "revoke"]) => {
            let uid = require_uid(ctx)?;
            let allocation_id = orig.get(3).copied().unwrap_or("");
            let val = pg_mw::rewards::revoke_team_quota(pool, uid, allocation_id)
                .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        _ => Ok(None),
    }
}

fn handle_checkout(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, lower) {
        (HttpMethod::Post, ["api", "membership", "wallet", "spend"]) => {
            require_paid_ops_gate(
                pool,
                "유료 운영이 비활성화되어 있어 크레딧 지출을 실행할 수 없어요.",
            )?;
            let uid = require_uid_coded(ctx, "spend_login_required")?;
            let body = parse_body_object(req).map_err(no_store_err)?;
            let feature = body.get("resourceId").and_then(Value::as_str).unwrap_or("");
            let point_price = super::parse_safe_i64(body.get("pointPrice"))
                .filter(|&n| (1..=1_000_000_000).contains(&n))
                .ok_or_else(|| {
                    no_store_err(coded_error(
                        400,
                        "spend_invalid_input",
                        "지출 가격 값이 올바르지 않아요.",
                        None,
                    ))
                })? as u64;
            let request_id = body.get("requestId").and_then(Value::as_str).unwrap_or("");
            let raw = pg_mw::checkout::spend_credits(pool, uid, feature, point_price, request_id)
                .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(
                201,
                &json!({
                    "spendEventId": raw["spendEventId"],
                    "balance": raw["balance"],
                }),
            )))
        }
        (HttpMethod::Post, ["api", "membership", "marketplace", "credit-payment"]) => {
            require_paid_ops_gate(
                pool,
                "유료 운영이 비활성화되어 있어 마켓 크레딧 결제를 실행할 수 없어요.",
            )?;
            let uid = require_uid(ctx)?;
            let body = parse_body_object(req).map_err(no_store_err)?;
            let release_id = body.get("releaseId").and_then(Value::as_str).unwrap_or("");
            let request_id = body.get("requestId").and_then(Value::as_str).unwrap_or("");
            let val = pg_mw::checkout::checkout_marketplace_credits(
                pool,
                uid,
                release_id,
                request_id,
                state.config.is_production(),
            )
            .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "decorations", "catalog"]) => {
            Ok(Some(catalog_cache_json(
                req,
                ctx,
                &decoration_catalog_json(),
            )))
        }
        (HttpMethod::Post, ["api", "membership", "decorations", "credit-purchase"]) => {
            require_paid_ops_gate(
                pool,
                "유료 운영이 비활성화되어 있어 꾸미기 아이템 결제를 실행할 수 없어요.",
            )?;
            let uid = require_uid_coded(ctx, "decoration_login_required")?;
            let body = parse_body_object(req).map_err(no_store_err)?;
            let item_id = body.get("itemId").and_then(Value::as_str).unwrap_or("");
            let request_id = body.get("requestId").and_then(Value::as_str).unwrap_or("");
            let val =
                pg_mw::checkout::purchase_decoration_credits(pool, uid, item_id, request_id)
                    .map_err(map_pg_rw_error)?;
            Ok(Some(no_store_json(201, &val)))
        }
        _ => Ok(None),
    }
}

pub(super) fn handle(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let (lower, orig) = super::route_segments(req);
    let now_ms = crate::crypto::unix_timestamp_ms();
    if let Some(res) = handle_wallet_and_admin(pool, req, ctx, &lower, &orig, now_ms)? {
        return Ok(Some(res));
    }
    if let Some(res) = handle_billing_and_quotas(pool, req, ctx, &lower, &orig)? {
        return Ok(Some(res));
    }
    handle_checkout(state, pool, req, ctx, &lower)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    fn make_req(method: HttpMethod, target: &str, body: &[u8]) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![],
            body: Bytes::copy_from_slice(body),
        }
    }

    fn ctx_for(uid: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-mw-pg17".into(),
            auth_user: uid.map(|id| VerifiedSession {
                user_id: id.into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        }
    }

    fn cache_hdr(err: &ApiError) -> Option<&str> {
        err.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
            .map(|(_, v)| v.as_str())
    }

    fn closed_pool(secret: &str) -> PgRwPool {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        drop(listener);
        PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("postgres://mw:{secret}@127.0.0.1:{port}/toonstudio?sslmode=disable"),
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .expect("closed pool")
    }

    #[test]
    fn fails_closed_when_pg_rw_missing_and_never_falls_back_to_memory() {
        let mut cfg = ServerConfig::from_env_map(|_| None).expect("default cfg");
        cfg.rust_pg17_domains.insert(DOMAIN.into());
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory");
        let ledger = Mutex::new(super::super::MembershipWalletLedger::default());
        for (method, path) in [
            (HttpMethod::Get, "/api/membership/overview"),
            (HttpMethod::Post, "/api/membership/wallet/spend"),
            (HttpMethod::Get, "/api/admin/membership/policy"),
            (HttpMethod::Post, "/api/admin/membership/paid-operations"),
        ] {
            let err = super::super::handle(&state, &ledger, &make_req(method, path, b"{}"), &ctx_for(Some("u1")))
                .err()
                .expect("expected 503");
            assert_eq!(err.status, 503, "{path}");
            assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE", "{path}");
            assert_eq!(err.body["capability"], DOMAIN, "{path}");
            assert_eq!(cache_hdr(&err), Some(NO_STORE_CACHE_CONTROL));
        }
    }

    #[test]
    fn maps_coded_errors_redacts_closed_port_503_and_preserves_wire_shapes() {
        assert_eq!(
            split_coded_message("PAID_OPERATIONS_DISABLED: 유료 비활성"),
            (Some("PAID_OPERATIONS_DISABLED"), "유료 비활성")
        );
        assert_eq!(split_coded_message("일반 한국어 메시지"), (None, "일반 한국어 메시지"));
        let paid_err = map_pg_rw_error(PgRwError::Forbidden(
            "PAID_OPERATIONS_DISABLED: 비활성".into(),
        ));
        assert_eq!((paid_err.status, paid_err.body["code"].as_str()), (403, Some("PAID_OPERATIONS_DISABLED")));
        assert_eq!(cache_hdr(&paid_err), Some(NO_STORE_CACHE_CONTROL));

        let unavail = map_pg_rw_error(PgRwError::Unavailable(
            concat!("postgres", "://", "mw:superSecretPw@127.0.0.1:5432/app").into(),
        ));
        assert_eq!(unavail.status, 503);
        assert!(!unavail.body.to_string().contains("superSecretPw"));

        let prod_err = map_pg_rw_error(PgRwError::Unavailable(
            "commerce_native_purchase_unavailable: 결제 준비 중".into(),
        ));
        assert_eq!(
            (prod_err.status, prod_err.body["code"].as_str()),
            (503, Some("commerce_native_purchase_unavailable"))
        );

        let pool = closed_pool("mwHiddenSecret");
        let state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).expect("default cfg"),
            Arc::new(InMemoryStorage::new()),
            "in-memory",
        );
        for (method, path) in [
            (HttpMethod::Get, "/api/membership/overview"),
            (HttpMethod::Post, "/api/membership/wallet/spend"),
            (HttpMethod::Post, "/api/membership/marketplace/credit-payment"),
            (HttpMethod::Post, "/api/membership/decorations/credit-purchase"),
            (HttpMethod::Post, "/api/membership/credit-packs/purchase"),
            (HttpMethod::Get, "/api/admin/membership/policy"),
            (HttpMethod::Post, "/api/admin/membership/paid-operations"),
        ] {
            let err = handle(&state, &pool, &make_req(method, path, b"{}"), &ctx_for(Some("u1")))
                .err()
                .expect("expected 503");
            assert_eq!(err.status, 503, "{path}");
            assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE", "{path}");
            assert!(!err.body.to_string().contains("mwHiddenSecret"), "{path}");
            assert_eq!(cache_hdr(&err), Some(NO_STORE_CACHE_CONTROL));
        }

        // 비인증 정적 카탈로그(꾸미기)는 DB 장애와 무관하게 200 반환
        let deco = handle(
            &state,
            &pool,
            &make_req(HttpMethod::Get, "/api/membership/decorations/catalog", b""),
            &ctx_for(None),
        )
        .expect("ok")
        .expect("some");
        assert_eq!(deco.status, 200);
        let ResponseBody::Bytes(bytes) = deco.body else {
            panic!("bytes");
        };
        assert!(serde_json::from_slice::<Value>(&bytes).is_ok());

        // StaffRead 경로(admin_get_policy)도 닫힌 포트에서 503으로 실패하는지 확인
        let staff_err = pg_mw::admin::admin_get_policy(&pool, "op-1").expect_err("503");
        assert_eq!(map_pg_rw_error(staff_err).status, 503);
    }
}
