#![forbid(unsafe_code)]
//! `CreditBillingModeController` 8개 라우트 (과금 모드 · 사전예약 · 추천 보상 · 크레딧 팩 구매 · 팀 한도 배정).

use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::catalog_and_pricing::{
    activity_reward_expiry_ms, billing_mode_catalog_json, find_credit_pack, is_membership_plan_id,
    CREDIT_PURCHASES_ENABLED, MONTHLY_ACTIVITY_CREDIT_POOL_CAP, REFERRAL_BONUS_CREDITS,
};
use super::wallet_ledger::GrantLotInput;
use super::{
    bounded_text, coded_error, kst_month_bounds, no_store_json, parse_body_object, parse_trunc_i64,
    require_user_actor, require_user_actor_coded, MembershipWalletLedger, ReferralClaimRecord,
    TeamAssistantQuotaRecord, WaitlistIntentRecord, PAID_OPERATIONS_DISABLED, REFERRAL_CLAIM_CAP,
    TEAM_QUOTA_CAP, WAITLIST_CAP,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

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
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "billing-mode"]) => {
            let val = run_ledger(state, ledger, true, |d| {
                Ok(billing_mode_catalog_json(d.paid_operations_enabled))
            })?;
            Ok(Some(no_store_json(200, &val)))
        }
        (HttpMethod::Post, ["api", "membership", "waitlist-intent"]) => {
            handle_waitlist_intent(state, ledger, req, ctx, now_ms).map(Some)
        }
        (HttpMethod::Post, ["api", "membership", "referral-claim"]) => {
            handle_referral_claim(state, ledger, req, ctx, now_ms).map(Some)
        }
        (HttpMethod::Post, ["api", "membership", "credit-packs", "purchase"]) => {
            handle_credit_pack_purchase(
                state,
                ledger,
                req,
                ctx,
                CREDIT_PURCHASES_ENABLED,
                now_ms,
            )
            .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "membership", "team-quotas"]) => {
            handle_list_team_quotas(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "membership", "team-quotas", "allocate"]) => {
            handle_allocate_team_quota(state, ledger, req, ctx, now_ms).map(Some)
        }
        (HttpMethod::Post, ["api", "membership", "team-quotas", _, "spend"]) => {
            let allocation_id = orig.get(3).copied().unwrap_or("");
            handle_spend_team_quota(state, ledger, req, ctx, allocation_id).map(Some)
        }
        (HttpMethod::Post, ["api", "membership", "team-quotas", _, "revoke"]) => {
            let allocation_id = orig.get(3).copied().unwrap_or("");
            handle_revoke_team_quota(state, ledger, ctx, allocation_id, now_ms).map(Some)
        }
        _ => Ok(None),
    }
}

fn handle_waitlist_intent(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user_actor(state, ctx)?;
    let body = parse_body_object(req)?;
    let target_type = body.get("targetType").and_then(Value::as_str).unwrap_or("");
    let target_id = body
        .get("targetId")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if target_type != "plan" && target_type != "credit-pack" {
        return Err(ApiError::bad_request(
            "사전예약 대상 유형이 올바르지 않아요.",
        ));
    }
    if target_type == "plan" {
        if !is_membership_plan_id(target_id) || target_id == "free" {
            return Err(ApiError::bad_request("유효한 구독 등급을 선택해 주세요."));
        }
    } else if find_credit_pack(target_id).is_none() {
        return Err(ApiError::bad_request("유효한 크레딧 팩을 선택해 주세요."));
    }

    let val = run_ledger(state, ledger, false, |d| {
        let duplicate = d.waitlist_entries.iter().any(|item| {
            item.user_id == actor.id
                && item.target_type == target_type
                && item.target_id == target_id
        });
        if !duplicate {
            if d.waitlist_entries.len() >= WAITLIST_CAP {
                let overflow = d.waitlist_entries.len() + 1 - WAITLIST_CAP;
                d.waitlist_entries.drain(0..overflow);
            }
            d.waitlist_entries.push(WaitlistIntentRecord {
                user_id: actor.id.clone(),
                target_type: target_type.to_string(),
                target_id: target_id.to_string(),
                recorded_at_ms: now_ms,
            });
        }
        Ok(json!({
            "registered": true,
            "chargedKrw": 0,
            "targetType": target_type,
            "targetId": target_id,
            "alreadyRegistered": duplicate,
            "totalWaitlistCount": d.waitlist_entries.len(),
            "recordedAt": format_iso8601_utc(now_ms),
        }))
    })?;
    Ok(no_store_json(201, &val))
}

pub(crate) fn normalize_inviter_code(raw: Option<&Value>) -> String {
    let clean = raw.and_then(Value::as_str).map(str::trim).unwrap_or("");
    if let Some(stripped) = clean.strip_prefix("TS-") {
        stripped.trim().to_string()
    } else {
        clean.to_string()
    }
}

fn handle_referral_claim(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user_actor(state, ctx)?;
    let body = parse_body_object(req)?;
    let inviter_user_id = normalize_inviter_code(body.get("inviterCode"));
    let code_len = inviter_user_id.chars().count();
    if !(2..=80).contains(&code_len) {
        return Err(ApiError::bad_request(
            "유효한 동료 초대 코드를 입력해 주세요.",
        ));
    }
    if inviter_user_id == actor.id {
        return Err(ApiError::bad_request(
            "본인의 초대 코드는 등록할 수 없어요.",
        ));
    }

    let val = run_ledger(state, ledger, false, |d| {
        let invitee_source_key = format!("activity:referral.invitee:{}", actor.id);
        let already = d
            .referral_claims
            .iter()
            .any(|r| r.invitee_user_id == actor.id)
            || d.lots.iter().any(|l| {
                l.user_id == actor.id
                    && l.asset == "studio_credit"
                    && l.source_key == invitee_source_key
            });
        if already {
            return Err(ApiError::new(
                409,
                json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": "이미 동료 초대 보너스를 수령한 계정이에요.",
                }),
            ));
        }

        let (_, month_start, month_end) = kst_month_bounds(now_ms);
        let monthly_pool: u64 = d
            .lots
            .iter()
            .filter(|l| {
                l.asset == "studio_credit"
                    && l.source.starts_with("activity:")
                    && l.created_at_ms >= month_start
                    && l.created_at_ms < month_end
            })
            .map(|l| l.granted_amount)
            .fold(0_u64, u64::saturating_add);
        let total_needed = REFERRAL_BONUS_CREDITS * 2;
        if monthly_pool.saturating_add(total_needed) > MONTHLY_ACTIVITY_CREDIT_POOL_CAP {
            return Err(ApiError::new(
                409,
                json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": "이번 달 무상 보너스 크레딧 발행 한도가 모두 소진됐어요.",
                }),
            ));
        }

        let expires_at_ms = activity_reward_expiry_ms(now_ms);
        d.grant_lot(
            GrantLotInput {
                user_id: &actor.id,
                asset: "studio_credit",
                amount: REFERRAL_BONUS_CREDITS,
                source: "activity:referral.invitee",
                source_key: &invitee_source_key,
                source_ref: Some(inviter_user_id.clone()),
                expires_at_ms: Some(expires_at_ms),
                reason: "동료 초대 합류 보너스 크레딧",
                metadata: json!({ "inviterUserId": inviter_user_id, "role": "invitee" }),
                entry_type: None,
            },
            now_ms,
        );
        let inviter_source_key = format!("activity:referral.inviter:{inviter_user_id}:{}", actor.id);
        d.grant_lot(
            GrantLotInput {
                user_id: &inviter_user_id,
                asset: "studio_credit",
                amount: REFERRAL_BONUS_CREDITS,
                source: "activity:referral.inviter",
                source_key: &inviter_source_key,
                source_ref: Some(actor.id.clone()),
                expires_at_ms: Some(expires_at_ms),
                reason: "동료 초대 성사 보너스 크레딧",
                metadata: json!({ "inviteeUserId": actor.id, "role": "inviter" }),
                entry_type: None,
            },
            now_ms,
        );
        if d.referral_claims.len() >= REFERRAL_CLAIM_CAP {
            let overflow = d.referral_claims.len() + 1 - REFERRAL_CLAIM_CAP;
            d.referral_claims.drain(0..overflow);
        }
        d.referral_claims.push(ReferralClaimRecord {
            invitee_user_id: actor.id.clone(),
            inviter_user_id: inviter_user_id.clone(),
            claimed_at_ms: now_ms,
        });

        Ok(json!({
            "claimed": true,
            "inviteeCredits": REFERRAL_BONUS_CREDITS,
            "inviterCredits": REFERRAL_BONUS_CREDITS,
            "inviterUserId": inviter_user_id,
            "expiresAt": format_iso8601_utc(expires_at_ms),
        }))
    })?;
    Ok(no_store_json(201, &val))
}

pub(crate) fn execute_credit_pack_purchase_in_ledger(
    d: &mut MembershipWalletLedger,
    user_id: &str,
    body: &Map<String, Value>,
    purchases_enabled: bool,
    now_ms: u64,
) -> Result<Value, ApiError> {
    let pack_id = bounded_text(body.get("packId"), 200);
    if pack_id.is_empty() {
        return Err(coded_error(
            400,
            "credit_purchase_invalid_input",
            "크레딧 팩 식별자가 필요해요.",
            None,
        ));
    }
    let request_id = bounded_text(body.get("requestId"), 200);
    if request_id.is_empty() {
        return Err(coded_error(
            400,
            "credit_purchase_invalid_input",
            "구매 요청 식별자가 필요해요.",
            None,
        ));
    }
    let Some(pack) = find_credit_pack(&pack_id) else {
        return Err(coded_error(
            400,
            "credit_purchase_pack_not_found",
            "판매하지 않는 크레딧 팩이에요.",
            Some(json!({ "packId": pack_id })),
        ));
    };
    if !d.paid_operations_enabled {
        return Err(coded_error(
            403,
            PAID_OPERATIONS_DISABLED,
            "유료 운영이 비활성화되어 있어 크레딧 구매를 실행할 수 없어요.",
            Some(json!({ "packId": pack.id })),
        ));
    }
    if !purchases_enabled {
        return Err(coded_error(
            403,
            "credit_purchase_disabled",
            "크레딧 구매가 아직 열려 있지 않아요. 실제 과금은 사업자등록·PG 심사 후 활성화돼요.",
            Some(json!({ "packId": pack.id })),
        ));
    }
    let payment_confirmation_id = bounded_text(body.get("paymentConfirmationId"), 200);
    if payment_confirmation_id.is_empty() {
        return Err(coded_error(
            409,
            "credit_purchase_payment_unconfirmed",
            "결제 확인 식별자가 없어 크레딧을 적립할 수 없어요.",
            Some(json!({ "packId": pack.id })),
        ));
    }
    let request_key = format!("credit-purchase:{request_id}");
    let reason = format!("크레딧 팩 충전 ({})", pack.id);
    let grant = d.grant_lot(
        GrantLotInput {
            user_id,
            asset: "studio_credit",
            amount: pack.credits,
            source: "purchase",
            source_key: &request_key,
            source_ref: Some(payment_confirmation_id.clone()),
            expires_at_ms: None,
            reason: &reason,
            metadata: json!({
                "packId": pack.id,
                "paymentConfirmationId": payment_confirmation_id,
            }),
            entry_type: Some("purchase"),
        },
        now_ms,
    );
    if !grant.granted {
        return Err(coded_error(
            409,
            "credit_purchase_grant_failed",
            "크레딧 적립에 실패했어요. 결제 확인 식별자로 대조가 필요해요.",
            Some(json!({
                "packId": pack.id,
                "paymentConfirmationId": payment_confirmation_id,
            })),
        ));
    }
    Ok(json!({
        "purchaseIntentId": request_key,
        "packId": pack.id,
        "credits": pack.credits,
        "krwPrice": pack.krw_price,
        "granted": true,
        "expiresAt": Value::Null,
    }))
}

fn handle_credit_pack_purchase(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    purchases_enabled: bool,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user_actor_coded(state, ctx, "credit_purchase_login_required")?;
    let body = parse_body_object(req)?;
    let val = run_ledger(state, ledger, false, |d| {
        execute_credit_pack_purchase_in_ledger(d, &actor.id, &body, purchases_enabled, now_ms)
    })?;
    Ok(no_store_json(201, &val))
}

fn project_team_quota(q: &TeamAssistantQuotaRecord) -> Value {
    json!({
        "allocationId": q.allocation_id,
        "ownerUserId": q.owner_user_id,
        "workspaceId": q.workspace_id,
        "assistantUserId": q.assistant_user_id,
        "assistantNickname": q.assistant_nickname,
        "roleKo": q.role_ko,
        "limitCredits": q.limit_credits,
        "usedCredits": q.used_credits,
        "remainingCredits": q.remaining_credits,
        "status": q.status,
        "createdAt": format_iso8601_utc(q.created_at_ms),
        "revokedAt": q.revoked_at_ms.map(format_iso8601_utc),
    })
}

fn handle_list_team_quotas(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user_actor(state, ctx)?;
    let val = run_ledger(state, ledger, true, |d| {
        let items: Vec<Value> = d
            .team_quotas
            .iter()
            .filter(|q| q.owner_user_id == actor.id || q.assistant_user_id == actor.id)
            .map(project_team_quota)
            .collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(no_store_json(200, &val))
}

fn handle_allocate_team_quota(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let owner = require_user_actor(state, ctx)?;
    let body = parse_body_object(req)?;
    let assistant_user_id = body
        .get("assistantUserId")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let aid_len = assistant_user_id.chars().count();
    if !(2..=80).contains(&aid_len) {
        return Err(ApiError::bad_request(
            "한도를 배정할 어시스턴트 식별자를 입력해 주세요.",
        ));
    }
    if assistant_user_id == owner.id {
        return Err(ApiError::bad_request(
            "본인 계정에는 외주 한도를 별도 배정할 필요가 없어요.",
        ));
    }
    let workspace_id = {
        let raw = bounded_text(body.get("workspaceId"), 80);
        if raw.is_empty() {
            "default-review-room".to_string()
        } else {
            raw
        }
    };
    let limit_credits = parse_trunc_i64(body.get("limitCredits"))
        .filter(|&n| (10..=20_000).contains(&n))
        .ok_or_else(|| {
            ApiError::bad_request("배정 한도는 10 C 이상 20,000 C 이하 정수여야 해요.")
        })? as u64;
    let assistant_nickname = {
        let raw = bounded_text(body.get("assistantNickname"), 40);
        if raw.is_empty() {
            assistant_user_id.clone()
        } else {
            raw
        }
    };
    let role_ko = {
        let raw = bounded_text(body.get("roleKo"), 30);
        if raw.is_empty() {
            "선화·채색 어시스턴트".to_string()
        } else {
            raw
        }
    };

    let val = run_ledger(state, ledger, false, |d| {
        let record = TeamAssistantQuotaRecord {
            allocation_id: format!("quota-{}", random_uuid_v4()),
            owner_user_id: owner.id.clone(),
            workspace_id,
            assistant_user_id,
            assistant_nickname,
            role_ko,
            limit_credits,
            used_credits: 0,
            remaining_credits: limit_credits,
            status: "active".to_string(),
            created_at_ms: now_ms,
            revoked_at_ms: None,
        };
        let out = project_team_quota(&record);
        d.team_quotas.insert(0, record);
        d.team_quotas.truncate(TEAM_QUOTA_CAP);
        Ok(out)
    })?;
    Ok(no_store_json(201, &val))
}

fn handle_spend_team_quota(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    allocation_id: &str,
) -> Result<HttpResponse, ApiError> {
    let assistant = require_user_actor(state, ctx)?;
    let body = parse_body_object(req)?;
    let amount = parse_trunc_i64(body.get("amountCredits"))
        .filter(|&n| n >= 1)
        .ok_or_else(|| ApiError::bad_request("차감할 크레딧 수량은 1 C 이상이어야 해요."))?
        as u64;

    let val = run_ledger(state, ledger, false, |d| {
        let Some(current) = d
            .team_quotas
            .iter_mut()
            .find(|q| q.allocation_id == allocation_id)
        else {
            return Err(ApiError::bad_request(
                "배정된 팀 크레딧 한도를 찾을 수 없어요.",
            ));
        };
        if current.assistant_user_id != assistant.id {
            return Err(ApiError::forbidden(
                "해당 작업방 한도를 사용할 권한이 없어요.",
            ));
        }
        if current.status != "active" {
            return Err(ApiError::forbidden("이미 회수된 작업방 크레딧 한도예요."));
        }
        if current.used_credits.saturating_add(amount) > current.limit_credits {
            return Err(ApiError::forbidden(
                "배정된 회차 작업 크레딧 한도를 초과했어요.",
            ));
        }
        current.used_credits += amount;
        current.remaining_credits = current.limit_credits - current.used_credits;
        Ok(project_team_quota(current))
    })?;
    Ok(no_store_json(201, &val))
}

fn handle_revoke_team_quota(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    ctx: &RequestContext,
    allocation_id: &str,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let owner = require_user_actor(state, ctx)?;
    let val = run_ledger(state, ledger, false, |d| {
        let Some(current) = d
            .team_quotas
            .iter_mut()
            .find(|q| q.allocation_id == allocation_id)
        else {
            return Err(ApiError::bad_request(
                "회수할 팀 크레딧 한도를 찾을 수 없어요.",
            ));
        };
        if current.owner_user_id != owner.id {
            return Err(ApiError::forbidden(
                "팀 한도를 배정한 결재자만 회수할 수 있어요.",
            ));
        }
        let released = if current.status == "active" {
            current.remaining_credits
        } else {
            0
        };
        current.remaining_credits = 0;
        current.status = "revoked".to_string();
        if current.revoked_at_ms.is_none() {
            current.revoked_at_ms = Some(now_ms);
        }
        let mut out = project_team_quota(current);
        if let Some(obj) = out.as_object_mut() {
            obj.insert("releasedCredits".into(), json!(released));
        }
        Ok(out)
    })?;
    Ok(no_store_json(201, &val))
}
