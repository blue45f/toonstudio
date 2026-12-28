#![forbid(unsafe_code)]
//! `MembershipWalletController` 14개 라우트 핸들러 (카탈로그·마일스톤·개요·권한·활동 적립·관리자 9개).

use std::sync::Mutex;

use serde_json::{json, Value};

use super::catalog_and_pricing::{
    effective_activity_policy, effective_plan_policy_json, evaluate_growth_milestones_json,
    is_activity_point_key, is_creator_level, is_membership_plan_id, is_seller_level,
    is_trust_level, is_valid_policy_key, policy_catalog_json, reward_point_expiry_ms,
    sanitize_activity_claim_metadata, PUBLIC_WALLET_ASSET,
};
use super::wallet_ledger::GrantLotInput;
use super::{
    bounded_str, bounded_text, catalog_cache_json, kst_day_bounds, no_store_json,
    non_negative_u64, parse_body_object, positive_u64, require_admin_mutation, require_admin_read,
    require_user_actor, signed_non_zero_i64, MemberLevelRecord, MembershipGrantRecord,
    MembershipWalletLedger, PolicyOverrideRecord, WalletLotRecord, DAY_MS,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(crate) fn user_created_at_ms(state: &CoreState, user_id: &str) -> Option<u64> {
    if let Some(pg) = &state.pg_read {
        if let Ok(Some(row)) = pg.query_opt(
            r#"SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM "user" WHERE id::text = $1 LIMIT 1"#,
            &[&user_id],
        ) {
            if let Ok(iso) = row.try_get::<_, String>(0) {
                if let Some(ms) = parse_iso8601_ms(&iso).and_then(|v| u64::try_from(v).ok()) {
                    return Some(ms);
                }
            }
        }
    }
    state
        .storage
        .find_user_by_id(user_id)
        .and_then(|u| parse_iso8601_ms(&u.created_at))
        .and_then(|v| u64::try_from(v).ok())
}

fn creator_signals(state: &CoreState, user_id: &str) -> (bool, u64) {
    if let Some(pg) = &state.pg_read {
        if let Ok(Some(row)) = pg.query_opt(
            r#"SELECT
                 EXISTS(SELECT 1 FROM creator_profile WHERE "userId"::text = $1 AND "isVerifiedCreator" = true),
                 (SELECT COUNT(*)::bigint FROM creator_work WHERE "userId"::text = $1 AND status = 'published' AND hidden = false)"#,
            &[&user_id],
        ) {
            let verified: bool = row.try_get(0).unwrap_or(false);
            let works: i64 = row.try_get(1).unwrap_or(0);
            return (verified, works.max(0) as u64);
        }
    }
    let works = state
        .creator_studio
        .inner
        .read()
        .map(|g| {
            g.works
                .values()
                .filter(|w| w.author_id == user_id && w.status == "published")
                .count() as u64
        })
        .unwrap_or(0);
    (false, works)
}

fn growth_milestone_counts(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    user_id: &str,
) -> (u64, u64, u64) {
    if let Some(pg) = &state.pg_read {
        if let Ok(Some(row)) = pg.query_opt(
            r#"SELECT
                 (SELECT COUNT(*)::bigint FROM creator_work WHERE "userId"::text = $1 AND status = 'published' AND hidden = false),
                 (SELECT COUNT(*)::bigint FROM creator_work WHERE "userId"::text = $1 AND status = 'published' AND hidden = false AND "seriesId" IS NOT NULL AND "episodeNo" IS NOT NULL),
                 (SELECT COUNT(*)::bigint FROM creator_asset WHERE "userId"::text = $1 AND "moderationStatus" <> 'rejected' AND hidden = false)"#,
            &[&user_id],
        ) {
            let w: i64 = row.try_get(0).unwrap_or(0);
            let e: i64 = row.try_get(1).unwrap_or(0);
            let m: i64 = row.try_get(2).unwrap_or(0);
            return (w.max(0) as u64, e.max(0) as u64, m.max(0) as u64);
        }
        return (0, 0, 0);
    }
    let (works, episodes, assets) = state
        .creator_studio
        .inner
        .read()
        .map(|g| {
            let w = g.works.values().filter(|w| w.author_id == user_id && w.status == "published").count() as u64;
            let ep = g.works.values().filter(|w| w.author_id == user_id && w.status == "published" && w.series_id.is_some()).count() as u64;
            let a = g.assets.values().filter(|a| a.author_id == user_id && a.moderation_status != "rejected").count() as u64;
            (w, ep, a)
        })
        .unwrap_or((0, 0, 0));
    let releases = run_ledger(state, ledger, true, |d| {
        Ok(json!(d
            .market_releases
            .values()
            .filter(|r| r.publisher_id == user_id && !r.hidden_or_delisted)
            .count() as u64))
    })
    .ok()
    .and_then(|v| v.as_u64())
    .unwrap_or(0);
    (works, episodes, assets.saturating_add(releases))
}

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
    orig: &[&str],
    now_ms: u64,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, lower) {
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "catalog"]) => {
            let val = run_ledger(state, ledger, true, |d| Ok(policy_catalog_json(&d.policy_overrides)))?;
            Ok(Some(catalog_cache_json(req, ctx, &val)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "growth-milestones"]) => {
            let val = if let Some(actor) = state.domain_actor(ctx)? {
                let counts = growth_milestone_counts(state, ledger, &actor.id);
                evaluate_growth_milestones_json(true, Some(counts))
            } else {
                evaluate_growth_milestones_json(false, None)
            };
            Ok(Some(catalog_cache_json(req, ctx, &val)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "overview"]) => {
            let actor = require_user_actor(state, ctx)?;
            let created_ms = user_created_at_ms(state, &actor.id);
            let (verified, works) = creator_signals(state, &actor.id);
            let val = run_ledger(state, ledger, false, |d| {
                Ok(d.compute_overview(&actor.id, created_ms, verified, works, now_ms))
            })?;
            Ok(Some(no_store_json(200, &val)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "entitlements"]) => {
            let actor = require_user_actor(state, ctx)?;
            let created_ms = user_created_at_ms(state, &actor.id);
            let val = run_ledger(state, ledger, false, |d| {
                d.ensure_beta_founder_promotion(&actor.id, created_ms, now_ms);
                let plan_id = d.resolve_membership_plan(&actor.id, now_ms);
                let plan = effective_plan_policy_json(plan_id, &d.policy_overrides);
                Ok(json!({ "planId": plan_id, "entitlements": plan["entitlements"] }))
            })?;
            Ok(Some(no_store_json(200, &val)))
        }
        (HttpMethod::Post, ["api", "membership", "activity", "claim"]) => {
            handle_activity_claim(state, ledger, req, ctx, now_ms).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "membership", "policy"]) => {
            let _admin = require_admin_read(state, ctx)?;
            let val = run_ledger(state, ledger, true, |d| {
                let mut catalog = policy_catalog_json(&d.policy_overrides);
                let overrides: Vec<Value> = d
                    .policy_overrides
                    .iter()
                    .map(|(k, v)| json!({
                        "key": k, "value": v.value, "active": v.active,
                        "updatedBy": v.updated_by, "updatedAt": format_iso8601_utc(v.updated_at_ms),
                    }))
                    .collect();
                if let Some(obj) = catalog.as_object_mut() {
                    obj.insert("overrides".into(), Value::Array(overrides));
                }
                Ok(catalog)
            })?;
            Ok(Some(no_store_json(200, &val)))
        }
        (HttpMethod::Post, ["api", "admin", "membership", "policy", _]) => {
            handle_admin_set_policy(state, ledger, req, ctx, orig.get(4).copied().unwrap_or(""), now_ms).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "membership", "paid-operations"]) => {
            let _admin = require_admin_read(state, ctx)?;
            let val = run_ledger(state, ledger, true, |d| Ok(json!({ "paidOperationsEnabled": d.paid_operations_enabled })))?;
            Ok(Some(no_store_json(200, &val)))
        }
        (HttpMethod::Post, ["api", "admin", "membership", "paid-operations"]) => {
            let _admin = require_admin_mutation(state, ctx)?;
            let body = parse_body_object(req)?;
            let Some(Value::Bool(enabled)) = body.get("enabled") else {
                return Err(ApiError::bad_request("유료 운영 값은 true/false여야 해요."));
            };
            let enabled = *enabled;
            let val = run_ledger(state, ledger, false, |d| {
                d.paid_operations_enabled = enabled;
                Ok(json!({ "paidOperationsEnabled": enabled }))
            })?;
            Ok(Some(no_store_json(201, &val)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "membership", "users", _]) => {
            let _admin = require_admin_read(state, ctx)?;
            let target_id = bounded_str(orig.get(4).copied().unwrap_or(""), 160);
            if target_id.is_empty() {
                return Err(ApiError::bad_request("대상 사용자 ID가 필요해요."));
            }
            let created_ms = user_created_at_ms(state, &target_id);
            let (verified, works) = creator_signals(state, &target_id);
            let val = run_ledger(state, ledger, false, |d| {
                Ok(d.compute_overview(&target_id, created_ms, verified, works, now_ms))
            })?;
            Ok(Some(no_store_json(200, &val)))
        }
        (HttpMethod::Post, ["api", "admin", "membership", "users", _, "wallet-adjustments"]) => {
            handle_admin_wallet_adjustment(state, ledger, req, ctx, orig.get(4).copied().unwrap_or(""), now_ms).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "membership", "users", _, "memberships"]) => {
            handle_admin_apply_membership(state, ledger, req, ctx, orig.get(4).copied().unwrap_or(""), now_ms).map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "membership", "users", _, "memberships", _, "revoke"]) => {
            handle_admin_revoke_membership(
                state,
                ledger,
                ctx,
                orig.get(4).copied().unwrap_or(""),
                orig.get(6).copied().unwrap_or(""),
                now_ms,
            )
            .map(Some)
        }
        (HttpMethod::Post, ["api", "admin", "membership", "users", _, "levels"]) => {
            handle_admin_update_levels(state, ledger, req, ctx, orig.get(4).copied().unwrap_or(""), now_ms).map(Some)
        }
        _ => Ok(None),
    }
}

fn handle_activity_claim(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user_actor(state, ctx)?;
    let body = parse_body_object(req)?;
    let activity = body.get("activity").and_then(Value::as_str).unwrap_or("");
    if !is_activity_point_key(activity) {
        return Err(ApiError::bad_request("지원하지 않는 포인트 활동이에요."));
    }
    let val = grant_activity_points(state, ledger, now_ms, ActivityGrantInput {
        user_id: &actor.id,
        activity,
        source_ref: bounded_text(body.get("sourceRef"), 180),
        metadata: sanitize_activity_claim_metadata(body.get("metadata")),
        client_claim: true,
    })?;
    Ok(no_store_json(201, &val))
}

struct ActivityGrantInput<'a> {
    user_id: &'a str,
    activity: &'a str,
    source_ref: String,
    metadata: serde_json::Map<String, Value>,
    client_claim: bool,
}

/// 운세 컨트롤러에서 결과를 만든 뒤 호출하는 서버 전용 적립 경로.
/// 외부 activity/계정/적립액을 받지 않고 같은 지갑 원장과 제한 정책만 사용한다.
pub(in crate::routes) fn grant_fortune_use(
    state: &CoreState,
    ctx: &RequestContext,
    mode: &str,
    now_ms: u64,
) -> Result<(), ApiError> {
    if state.config.is_pg17_domain_enabled("membership-wallet") {
        let Some(uid) = ctx
            .auth_user
            .as_ref()
            .map(|u| u.user_id.as_str())
            .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
        else {
            return Ok(());
        };
        if let Some(pool) = state.pg_rw.as_deref() {
            let _ = crate::pg_rw::membership_wallet::rewards::grant_activity_points(
                pool,
                uid,
                "fortune.used",
                &random_uuid_v4(),
                Some(&json!({ "mode": mode })),
                false,
            );
        }
        return Ok(());
    }
    let Some(actor) = state.domain_actor(ctx)? else {
        return Ok(());
    };
    grant_activity_points(
        state,
        &state.membership_wallet,
        now_ms,
        ActivityGrantInput {
            user_id: &actor.id,
            activity: "fortune.used",
            source_ref: random_uuid_v4(),
            metadata: serde_json::Map::from_iter([("mode".into(), json!(mode))]),
            client_claim: false,
        },
    )?;
    Ok(())
}

fn grant_activity_points(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    now_ms: u64,
    input: ActivityGrantInput<'_>,
) -> Result<Value, ApiError> {
    let ActivityGrantInput {
        user_id,
        activity,
        source_ref,
        metadata,
        client_claim,
    } = input;
    run_ledger(state, ledger, false, |d| {
        if d.member_levels
            .get(user_id)
            .is_some_and(|l| l.trust_level == "restricted")
        {
            return Ok(
                json!({ "granted": false, "restricted": true, "activity": activity, "points": 0 }),
            );
        }
        if source_ref.is_empty() {
            return Err(ApiError::bad_request("포인트 적립 근거 식별자가 필요해요."));
        }
        let policy = effective_activity_policy(activity, &d.policy_overrides)
            .ok_or_else(|| ApiError::bad_request("지원하지 않는 포인트 활동이에요."))?;
        if client_claim && policy.claim_mode != "client" {
            return Err(ApiError::forbidden(
                "이 활동은 서버가 확인한 경우에만 포인트를 적립해요.",
            ));
        }
        if policy.points == 0 || policy.daily_grant_limit == 0 {
            return Ok(
                json!({ "granted": false, "disabled": true, "activity": activity, "points": 0 }),
            );
        }
        let source = format!("activity:{activity}");
        let source_key = bounded_str(&format!("{source}:{source_ref}"), 240);
        let (day_key, day_start, day_end) = kst_day_bounds(now_ms);
        let account_id = d.ensure_account(user_id, PUBLIC_WALLET_ASSET, now_ms);
        if d.lots
            .iter()
            .any(|l| l.account_id == account_id && l.source_key == source_key)
        {
            return Ok(json!({
                "granted": false, "idempotent": true, "activity": activity,
                "points": 0, "dailyGrantLimit": policy.daily_grant_limit,
            }));
        }
        let today_lots: Vec<&WalletLotRecord> = d
            .lots
            .iter()
            .filter(|l| {
                l.user_id == user_id
                    && l.asset == PUBLIC_WALLET_ASSET
                    && l.source == source
                    && l.created_at_ms >= day_start
                    && l.created_at_ms < day_end
            })
            .collect();
        let count = today_lots.len() as u64;
        if count >= policy.daily_grant_limit {
            return Ok(json!({
                "granted": false, "capped": true, "activity": activity, "points": 0,
                "dailyGrantLimit": policy.daily_grant_limit, "nextResetAt": format_iso8601_utc(day_end),
            }));
        }
        if let Some(latest) = today_lots.iter().map(|l| l.created_at_ms).max() {
            if policy.cooldown_seconds > 0
                && now_ms.saturating_sub(latest) < policy.cooldown_seconds * 1_000
            {
                return Ok(json!({
                    "granted": false, "cooldown": true, "activity": activity,
                    "points": 0, "cooldownSeconds": policy.cooldown_seconds,
                }));
            }
        }
        let mut meta = metadata;
        meta.insert("activity".into(), json!(activity));
        meta.insert("dayKey".into(), json!(day_key));
        let grant = d.grant_lot(
            GrantLotInput {
                user_id,
                asset: PUBLIC_WALLET_ASSET,
                amount: policy.points,
                source: &source,
                source_key: &source_key,
                source_ref: Some(source_ref),
                expires_at_ms: Some(reward_point_expiry_ms(now_ms)),
                reason: policy.label,
                metadata: Value::Object(meta),
                entry_type: None,
            },
            now_ms,
        );
        Ok(json!({
            "granted": grant.granted, "lotId": grant.lot_id, "accountId": grant.account_id,
            "amount": grant.amount, "activity": activity,
            "points": if grant.granted { policy.points } else { 0 },
            "dailyGrantLimit": policy.daily_grant_limit,
            "remainingDailyGrants": policy.daily_grant_limit.saturating_sub(count + u64::from(grant.granted)),
        }))
    })
}

fn handle_admin_set_policy(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_key: &str,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let admin = require_admin_mutation(state, ctx)?;
    let key = bounded_str(raw_key, 180);
    if !is_valid_policy_key(&key) {
        return Err(ApiError::bad_request("지원하지 않는 정책 키예요."));
    }
    let body = parse_body_object(req)?;
    let Some(value) = body.get("value").filter(|v| v.is_object()).cloned() else {
        return Err(ApiError::bad_request("정책 값은 객체여야 해요."));
    };
    let active = match body.get("active") {
        None => true,
        Some(Value::Bool(b)) => *b,
        Some(_) => false,
    };
    let val = run_ledger(state, ledger, false, |d| {
        d.policy_overrides.insert(
            key.clone(),
            PolicyOverrideRecord {
                value: value.clone(),
                active,
                updated_by: Some(admin.id.clone()),
                updated_at_ms: now_ms,
            },
        );
        Ok(json!({ "key": key, "value": value, "active": active }))
    })?;
    Ok(no_store_json(201, &val))
}

fn handle_admin_wallet_adjustment(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_target_id: &str,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let admin = require_admin_mutation(state, ctx)?;
    let target_id = bounded_str(raw_target_id, 160);
    if target_id.is_empty() {
        return Err(ApiError::bad_request("대상 사용자 ID가 필요해요."));
    }
    let body = parse_body_object(req)?;
    let asset = body.get("asset").and_then(Value::as_str).unwrap_or("");
    if asset != PUBLIC_WALLET_ASSET && asset != "studio_credit" {
        return Err(ApiError::bad_request("지원하지 않는 지갑 자산이에요."));
    }
    let delta = signed_non_zero_i64(body.get("delta").or_else(|| body.get("units")), "지갑 조정량", 1_000_000_000)?;
    let request_key = bounded_text(body.get("requestKey"), 160);
    if request_key.is_empty() {
        return Err(ApiError::bad_request("지급 요청 식별자가 필요해요."));
    }
    let raw_reason = bounded_text(body.get("reason"), 240);
    let reason = if raw_reason.is_empty() {
        if delta > 0 { "관리자 수동 지급".to_string() } else { "관리자 수동 회수".to_string() }
    } else {
        raw_reason
    };

    let val = run_ledger(state, ledger, false, |d| {
        if delta > 0 {
            let source_key = format!("admin:{}:{request_key}", admin.id);
            let expires = if asset == PUBLIC_WALLET_ASSET { Some(reward_point_expiry_ms(now_ms)) } else { None };
            let res = d.grant_lot(
                GrantLotInput {
                    user_id: &target_id,
                    asset,
                    amount: delta as u64,
                    source: "admin",
                    source_key: &source_key,
                    source_ref: Some(request_key),
                    expires_at_ms: expires,
                    reason: &reason,
                    metadata: json!({ "adminId": admin.id, "delta": delta }),
                    entry_type: None,
                },
                now_ms,
            );
            if res.granted {
                Ok(json!({ "granted": true, "lotId": res.lot_id, "accountId": res.account_id, "amount": res.amount }))
            } else {
                Ok(json!({ "granted": false, "lotId": res.lot_id }))
            }
        } else {
            let idem_key = format!("adjust:{}:{request_key}", admin.id);
            d.debit_asset(
                &target_id,
                asset,
                delta.unsigned_abs(),
                &idem_key,
                &reason,
                Some(request_key),
                json!({ "adminId": admin.id, "delta": delta }),
                now_ms,
            )
        }
    })?;
    Ok(no_store_json(201, &val))
}

fn handle_admin_apply_membership(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_target_id: &str,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let admin = require_admin_mutation(state, ctx)?;
    let target_id = bounded_str(raw_target_id, 160);
    if target_id.is_empty() {
        return Err(ApiError::bad_request("대상 사용자 ID가 필요해요."));
    }
    let body = parse_body_object(req)?;
    let plan_id = body.get("planId").and_then(Value::as_str).unwrap_or("");
    if !is_membership_plan_id(plan_id) {
        return Err(ApiError::bad_request("지원하지 않는 멤버십 플랜이에요."));
    }
    let duration_days = positive_u64(body.get("durationDays"), "멤버십 기간", 3_650)?;
    let request_key = bounded_text(body.get("requestKey"), 160);
    if request_key.is_empty() {
        return Err(ApiError::bad_request("멤버십 요청 식별자가 필요해요."));
    }
    let created_ms = user_created_at_ms(state, &target_id);
    let (verified, works) = creator_signals(state, &target_id);

    let val = run_ledger(state, ledger, false, |d| {
        let grant_key = format!("admin:{request_key}");
        let ends_at_ms = now_ms.saturating_add(duration_days * DAY_MS);
        let membership_id = random_uuid_v4();
        let applied = !d.membership_grants.iter().any(|g| g.user_id == target_id && g.grant_key == grant_key);
        if applied {
            d.membership_grants.push(MembershipGrantRecord {
                id: membership_id.clone(),
                user_id: target_id.clone(),
                plan_id: plan_id.to_string(),
                source: "admin".to_string(),
                grant_key,
                source_ref: Some(request_key),
                status: "active".to_string(),
                starts_at_ms: now_ms,
                ends_at_ms: Some(ends_at_ms),
                auto_renew: false,
                created_by: Some(admin.id.clone()),
                updated_at_ms: now_ms,
            });
        }
        let credit_top_up = if applied {
            let overview = d.compute_overview(&target_id, created_ms, verified, works, now_ms);
            json!({
                "toppedUp": true,
                "requestedPlanId": plan_id,
                "resolvedPlanId": overview["membership"]["planId"],
                "monthlyIncluded": overview["creditCycle"]["monthlyIncluded"],
                "availableCredits": overview["wallet"]["studioCredits"]["available"],
            })
        } else {
            json!({ "toppedUp": false, "requestedPlanId": plan_id })
        };
        Ok(json!({
            "id": membership_id, "applied": applied, "planId": plan_id,
            "endsAt": format_iso8601_utc(ends_at_ms), "creditTopUp": credit_top_up,
        }))
    })?;
    Ok(no_store_json(201, &val))
}

fn handle_admin_revoke_membership(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    ctx: &RequestContext,
    raw_target_id: &str,
    raw_membership_id: &str,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let _admin = require_admin_mutation(state, ctx)?;
    let target_id = bounded_str(raw_target_id, 160);
    let membership_id = bounded_str(raw_membership_id, 160);
    if target_id.is_empty() || membership_id.is_empty() {
        return Err(ApiError::bad_request("대상 사용자와 멤버십 ID가 필요해요."));
    }
    let val = run_ledger(state, ledger, false, |d| {
        let Some(grant) = d
            .membership_grants
            .iter_mut()
            .find(|g| g.id == membership_id && g.user_id == target_id && g.status == "active")
        else {
            return Err(ApiError::not_found("활성 멤버십을 찾을 수 없어요."));
        };
        grant.status = "cancelled".to_string();
        grant.updated_at_ms = now_ms;
        Ok(json!({ "id": membership_id, "revoked": true }))
    })?;
    Ok(no_store_json(201, &val))
}

fn handle_admin_update_levels(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_target_id: &str,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let admin = require_admin_mutation(state, ctx)?;
    let target_id = bounded_str(raw_target_id, 160);
    if target_id.is_empty() {
        return Err(ApiError::bad_request("대상 사용자 ID가 필요해요."));
    }
    let body = parse_body_object(req)?;
    let creator_level = body.get("creatorLevel").and_then(Value::as_str).unwrap_or("");
    let trust_level = body.get("trustLevel").and_then(Value::as_str).unwrap_or("");
    let seller_level = body.get("sellerLevel").and_then(Value::as_str).unwrap_or("");
    if !is_creator_level(creator_level) {
        return Err(ApiError::bad_request("지원하지 않는 Creator Level이에요."));
    }
    if !is_trust_level(trust_level) {
        return Err(ApiError::bad_request("지원하지 않는 Trust Level이에요."));
    }
    if !is_seller_level(seller_level) {
        return Err(ApiError::bad_request("지원하지 않는 Seller Level이에요."));
    }
    let trust_score = match body.get("trustScore") {
        None => 0,
        some => non_negative_u64(some, "신뢰 점수", 1_000)?,
    };
    let val = run_ledger(state, ledger, false, |d| {
        d.member_levels.insert(
            target_id.clone(),
            MemberLevelRecord {
                user_id: target_id.clone(),
                creator_level: creator_level.to_string(),
                trust_level: trust_level.to_string(),
                seller_level: seller_level.to_string(),
                trust_score,
                updated_by: Some(admin.id.clone()),
                updated_at_ms: now_ms,
            },
        );
        Ok(json!({
            "userId": target_id, "creatorLevel": creator_level,
            "trustLevel": trust_level, "sellerLevel": seller_level, "trustScore": trust_score,
        }))
    })?;
    Ok(no_store_json(201, &val))
}
