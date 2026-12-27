#![forbid(unsafe_code)]
//! `membership_wallet` 관리자 조회·변경 PostgreSQL 17 직접 R/W 모듈.
//! - 조회(`staff_read`): 활성 `admin`/`operator` (`FOR SHARE`).
//! - 변경(`admin` 전용): 활성 `admin` 단독 (`FOR SHARE`) + 동일 RW 트랜잭션 `admin_audit_logs` 기록.
//! - 자동 DDL, `DELETE`/`TRUNCATE`, `wallet_ledger_entry` UPDATE, `membership_policy_change` 직접 쓰기 금지.
//!   (`membership_policy_change` 이력은 0077 `membership_policy_change_capture` 트리거가 소유한다.)

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use super::{
    decode_err, log_admin_audit_tx, map_pg_error, read_paid_operations_enabled,
    require_admin_mutation_tx, require_staff_read_tx, sql, validate_actor_id,
    write_app_setting_json_tx, PaidOpsState, WalletOverview, ADMIN_REQUIRED_MSG, DAY_MS,
    PAID_OPERATIONS_SETTING_KEY, POINT_EXPIRY_DAYS, STAFF_REQUIRED_MSG,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

const MAX_ADJUSTMENT_AMOUNT: u64 = 1_000_000_000;
const MAX_TRUST_SCORE: i32 = 1_000;
const MEMBERSHIP_PLAN_IDS: [&str; 4] = ["free", "creator", "pro", "team"];
const ACTIVITY_POINT_KEYS: [&str; 6] = [
    "creator.work.created", "creator.work.published", "community.post.created",
    "community.comment.created", "fortune.used", "playground.used",
];
const CREDIT_FEATURE_KEYS: [&str; 12] = [
    "ai.text.generate", "ai.translation", "ai.image.analyze", "ai.image.removeBackground",
    "ai.image.upscale", "ai.image.generate", "ai.storyboard.generate", "ai.voice.generate",
    "ai.video.generate", "ai.3d.generate", "market.purchase", "render.server",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AdminGate {
    StaffRead,
    AdminMutation,
}

impl AdminGate {
    #[cfg(test)]
    fn allows_role(self, role: &str) -> bool {
        match self {
            Self::StaffRead => matches!(role, "admin" | "operator"),
            Self::AdminMutation => role == "admin",
        }
    }
}

async fn authorize_tx(tx: &Transaction<'_>, actor_id: &str, gate: AdminGate) -> Result<String, PgRwError> {
    match gate {
        AdminGate::StaffRead => {
            let _role = require_staff_read_tx(tx, actor_id).await?;
            validate_actor_id(actor_id, STAFF_REQUIRED_MSG)
        }
        AdminGate::AdminMutation => {
            require_admin_mutation_tx(tx, actor_id).await?;
            validate_actor_id(actor_id, ADMIN_REQUIRED_MSG)
        }
    }
}

fn bounded_str(raw: &str, max_chars: usize) -> String { raw.trim().chars().take(max_chars).collect() }

fn validate_non_empty(raw: &str, max_chars: usize, msg: &str) -> Result<String, PgRwError> {
    if raw.contains('\0') { return Err(PgRwError::BadRequest(msg.into())); }
    let trimmed = bounded_str(raw, max_chars);
    if trimmed.is_empty() { return Err(PgRwError::BadRequest(msg.into())); }
    Ok(trimmed)
}

fn is_valid_policy_key(key: &str) -> bool {
    key.strip_prefix("plan:").is_some_and(|p| MEMBERSHIP_PLAN_IDS.contains(&p))
        || key.strip_prefix("activity:").is_some_and(|a| ACTIVITY_POINT_KEYS.contains(&a))
        || key.strip_prefix("credit:").is_some_and(|c| CREDIT_FEATURE_KEYS.contains(&c))
}

fn validate_policy_override(key: &str, value: &Value, active: Option<bool>) -> Result<(String, bool), PgRwError> {
    let key = validate_non_empty(key, 180, "지원하지 않는 정책 키예요.")?;
    if !is_valid_policy_key(&key) { return Err(PgRwError::BadRequest("지원하지 않는 정책 키예요.".into())); }
    if !value.is_object() { return Err(PgRwError::BadRequest("정책 값은 객체여야 해요.".into())); }
    Ok((key, active.unwrap_or(true)))
}

fn validate_wallet_adjustment(
    target_user_id: &str, asset: &str, amount: i64, reason: &str, request_key: &str,
) -> Result<(String, String, String, String), PgRwError> {
    let target_id = validate_non_empty(target_user_id, 160, "대상 사용자 ID가 필요해요.")?;
    if asset != "reward_point" && asset != "studio_credit" { return Err(PgRwError::BadRequest("지원하지 않는 지갑 자산이에요.".into())); }
    if amount == 0 || amount.unsigned_abs() > MAX_ADJUSTMENT_AMOUNT { return Err(PgRwError::BadRequest("지갑 조정량 값이 올바르지 않아요.".into())); }
    let req_key = validate_non_empty(request_key, 160, "지급 요청 식별자가 필요해요.")?;
    let trimmed_reason = bounded_str(reason, 240);
    let effective_reason = if trimmed_reason.is_empty() {
        if amount > 0 { "관리자 수동 지급".into() } else { "관리자 수동 회수".into() }
    } else { trimmed_reason };
    Ok((target_id, asset.to_string(), req_key, effective_reason))
}

fn admin_grant_source_key(actor_id: &str, request_key: &str) -> Result<String, PgRwError> {
    super::ledger::validate_grant_source_key(&format!("admin:{actor_id}:{request_key}"))
}
fn admin_debit_idempotency_key(actor_id: &str, request_key: &str) -> String { bounded_str(&format!("adjust:{actor_id}:{request_key}"), 200) }
fn membership_grant_key(request_key: &str) -> String { bounded_str(&format!("admin:{request_key}"), 240) }

fn validate_membership_window(starts_at: &str, ends_at: &str) -> Result<(String, String), PgRwError> {
    let parse = |raw: &str| (!raw.contains('\0')).then(|| parse_iso8601_ms(raw.trim()).and_then(|ms| u64::try_from(ms).ok())).flatten();
    let start_ms = parse(starts_at).ok_or_else(|| PgRwError::BadRequest("멤버십 시작 시각이 올바르지 않아요.".into()))?;
    let end_ms = parse(ends_at).ok_or_else(|| PgRwError::BadRequest("멤버십 종료 시각이 올바르지 않아요.".into()))?;
    if end_ms <= start_ms { return Err(PgRwError::BadRequest("멤버십 종료 시각은 시작 시각보다 늦어야 해요.".into())); }
    Ok((format_iso8601_utc(start_ms), format_iso8601_utc(end_ms)))
}

fn resolve_trust_score(trust_score: Option<i32>) -> Result<i32, PgRwError> {
    match trust_score {
        None => Ok(0),
        Some(v) if (0..=MAX_TRUST_SCORE).contains(&v) => Ok(v),
        Some(_) => Err(PgRwError::BadRequest("신뢰 점수 값이 올바르지 않아요.".into())),
    }
}

fn validate_levels(
    target_user_id: &str, creator_level: &str, trust_level: &str, seller_level: &str, trust_score: Option<i32>,
) -> Result<(String, i32), PgRwError> {
    let target_id = validate_non_empty(target_user_id, 160, "대상 사용자 ID가 필요해요.")?;
    if !matches!(creator_level, "new" | "verified" | "active" | "trusted" | "professional" | "partner") {
        return Err(PgRwError::BadRequest("지원하지 않는 Creator Level이에요.".into()));
    }
    if !matches!(trust_level, "new" | "verified" | "trusted" | "restricted") {
        return Err(PgRwError::BadRequest("지원하지 않는 Trust Level이에요.".into()));
    }
    if !matches!(seller_level, "none" | "starter" | "verified" | "professional") {
        return Err(PgRwError::BadRequest("지원하지 않는 Seller Level이에요.".into()));
    }
    Ok((target_id, resolve_trust_score(trust_score)?))
}

const EAGER_TOP_UP_ERROR_MSG: &str = "지갑 요약을 갱신하지 못했어요. 잠시 후 다시 확인해 주세요.";

fn build_eager_top_up(requested_plan_id: &str, applied: bool, overview_res: Option<Result<WalletOverview, PgRwError>>) -> Value {
    if !applied { return json!({ "toppedUp": false, "requestedPlanId": requested_plan_id }); }
    match overview_res {
        Some(Ok(ov)) => json!({
            "toppedUp": true, "requestedPlanId": requested_plan_id,
            "resolvedPlanId": ov.membership.get("planId").cloned().unwrap_or(Value::Null),
            "monthlyIncluded": ov.credit_cycle.get("monthlyIncluded").cloned().unwrap_or(Value::Null),
            "availableCredits": ov.studio_credits.available,
        }),
        Some(Err(_)) => json!({
            "toppedUp": false,
            "requestedPlanId": requested_plan_id,
            "error": EAGER_TOP_UP_ERROR_MSG,
        }),
        None => json!({ "toppedUp": false, "requestedPlanId": requested_plan_id }),
    }
}

/// 정책 오버라이드 전체 조회 (`admin` + `operator`).
pub fn admin_get_policy(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let _ = authorize_tx(tx, &actor, AdminGate::StaffRead).await?;
        let rows = tx.query(sql::LIST_ALL_POLICY_OVERRIDES_SQL, &[]).await.map_err(map_pg_error)?;
        let mut overrides = Vec::with_capacity(rows.len());
        for row in rows {
            overrides.push(json!({
                "key": row.try_get::<_, String>(0).map_err(decode_err)?,
                "value": row.try_get::<_, Value>(1).map_err(decode_err)?,
                "active": row.try_get::<_, bool>(2).map_err(decode_err)?,
                "updatedBy": row.try_get::<_, Option<String>>(3).map_err(decode_err)?,
                "updatedAt": row.try_get::<_, Option<String>>(4).map_err(decode_err)?,
            }));
        }
        Ok(json!({ "overrides": overrides }))
    }))
}

/// 정책 오버라이드 저장 (`admin` 전용; 이력은 0077 `membership_policy_change_capture` 트리거가 기록).
pub fn admin_set_policy_override(
    pool: &PgRwPool, actor_id: &str, key: &str, value: &Value, active: Option<bool>,
) -> Result<Value, PgRwError> {
    let (actor, raw_key, value) = (actor_id.to_string(), key.to_string(), value.clone());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let actor = authorize_tx(tx, &actor, AdminGate::AdminMutation).await?;
        let (key, active) = validate_policy_override(&raw_key, &value, active)?;
        tx.execute(sql::UPSERT_POLICY_OVERRIDE_SQL, &[&key, &value, &active, &actor]).await.map_err(map_pg_error)?;
        log_admin_audit_tx(
            tx, &actor, "membership_wallet.policy_override", "membership_policy",
            Some(&key), &json!({ "active": active, "value": &value }),
        ).await?;
        Ok(json!({ "key": key, "value": value, "active": active }))
    }))
}

/// 유료 운영 마스터 스위치 조회 (`admin` + `operator`, 저장소 장애 시 503).
pub fn admin_get_paid_operations(pool: &PgRwPool, actor_id: &str) -> Result<PaidOpsState, PgRwError> {
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let _ = authorize_tx(tx, &actor, AdminGate::StaffRead).await?;
        Ok(PaidOpsState { paid_operations_enabled: read_paid_operations_enabled(&PgRwClient::Tx(tx), true).await? })
    }))
}

/// 유료 운영 마스터 스위치 변경 (`admin` 전용).
pub fn admin_set_paid_operations(pool: &PgRwPool, actor_id: &str, enabled: bool) -> Result<PaidOpsState, PgRwError> {
    let actor = actor_id.to_string();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let actor = authorize_tx(tx, &actor, AdminGate::AdminMutation).await?;
        write_app_setting_json_tx(tx, PAID_OPERATIONS_SETTING_KEY, &json!({ "enabled": enabled })).await?;
        log_admin_audit_tx(
            tx, &actor, "membership_wallet.paid_operations", "membership_policy",
            Some("paidOperationsEnabled"), &json!({ "enabled": enabled }),
        ).await?;
        Ok(PaidOpsState { paid_operations_enabled: enabled })
    }))
}

/// 대상 사용자 지갑 개요 조회 (`admin` + `operator` 확인 후 `ledger::get_overview` 위임).
pub fn admin_get_user(pool: &PgRwPool, actor_id: &str, target_user_id: &str) -> Result<WalletOverview, PgRwError> {
    let (actor, raw_target) = (actor_id.to_string(), target_user_id.to_string());
    let target_id = pool.with_rw_tx(move |tx| Box::pin(async move {
        let _ = authorize_tx(tx, &actor, AdminGate::StaffRead).await?;
        validate_non_empty(&raw_target, 160, "대상 사용자 ID가 필요해요.")
    }))?;
    super::ledger::get_overview(pool, &target_id)
}

/// 관리자 수동 지급/회수 (`admin` 전용; 양수는 롯 지급, 음수는 FIFO 회수).
pub fn admin_adjust_wallet(
    pool: &PgRwPool, actor_id: &str, target_user_id: &str, asset: &str,
    amount: i64, reason: &str, request_key: &str,
) -> Result<Value, PgRwError> {
    let (actor, raw_target, raw_asset, raw_reason, raw_key) = (
        actor_id.to_string(), target_user_id.to_string(), asset.to_string(),
        reason.to_string(), request_key.to_string(),
    );
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let actor = authorize_tx(tx, &actor, AdminGate::AdminMutation).await?;
        let (target_id, asset, req_key, effective_reason) =
            validate_wallet_adjustment(&raw_target, &raw_asset, amount, &raw_reason, &raw_key)?;
        let meta = json!({ "adminId": actor, "delta": amount });
        let out = if amount > 0 {
            let source_key = admin_grant_source_key(&actor, &req_key)?;
            let expires_at = (asset == "reward_point")
                .then(|| format_iso8601_utc(unix_timestamp_ms().saturating_add(POINT_EXPIRY_DAYS * DAY_MS)));
            let res = super::ledger::grant_lot_tx(tx, super::ledger::GrantLotInput {
                user_id: &target_id, asset: &asset, amount: amount as u64, source: "admin",
                source_key: &source_key, source_ref: Some(&req_key), expires_at: expires_at.as_deref(),
                reason: &effective_reason, metadata: &meta, entry_type: None,
            }).await?;
            if res.granted {
                json!({ "granted": true, "lotId": res.lot_id, "accountId": res.account_id, "amount": res.amount })
            } else {
                json!({ "granted": false, "lotId": res.lot_id })
            }
        } else {
            let idem_key = admin_debit_idempotency_key(&actor, &req_key);
            let res = super::ledger::debit_asset_tx(
                tx, &target_id, &asset, amount.unsigned_abs(),
                &effective_reason, Some(&req_key), &idem_key, &meta,
            ).await?;
            json!({
                "adjusted": res.adjusted,
                "idempotent": res.idempotent,
                "accountId": res.account_id,
                "amount": res.amount,
            })
        };
        log_admin_audit_tx(
            tx, &actor, "membership_wallet.benefit_apply", "user",
            Some(&target_id), &json!({ "asset": asset, "delta": amount, "requestKey": req_key }),
        ).await?;
        Ok(out)
    }))
}

/// 관리자 멤버십 부여 (`admin` 전용; 커밋 후 신규 적용 시에만 `get_overview` 즉시 지급 훅 호출).
pub fn admin_apply_membership(
    pool: &PgRwPool, actor_id: &str, target_user_id: &str, plan_id: &str,
    starts_at: &str, ends_at: &str, request_key: &str,
) -> Result<Value, PgRwError> {
    let (actor, raw_target, raw_plan, raw_start, raw_end, raw_key) = (
        actor_id.to_string(), target_user_id.to_string(), plan_id.to_string(),
        starts_at.to_string(), ends_at.to_string(), request_key.to_string(),
    );
    let (id, applied, target_id, plan_id, ends_iso) = pool.with_rw_tx(move |tx| Box::pin(async move {
        let actor = authorize_tx(tx, &actor, AdminGate::AdminMutation).await?;
        let target_id = validate_non_empty(&raw_target, 160, "대상 사용자 ID가 필요해요.")?;
        let plan_id = raw_plan.trim().to_string();
        if !MEMBERSHIP_PLAN_IDS.contains(&plan_id.as_str()) {
            return Err(PgRwError::BadRequest("지원하지 않는 멤버십 플랜이에요.".into()));
        }
        let (starts_iso, ends_iso) = validate_membership_window(&raw_start, &raw_end)?;
        let req_key = validate_non_empty(&raw_key, 160, "멤버십 요청 식별자가 필요해요.")?;
        let (grant_key, source, membership_id) = (membership_grant_key(&req_key), "admin", random_uuid_v4());
        let inserted = tx.query_opt(
            sql::INSERT_MEMBERSHIP_GRANT_SQL,
            &[&membership_id, &target_id, &plan_id, &source, &grant_key, &req_key, &starts_iso, &ends_iso, &actor],
        ).await.map_err(map_pg_error)?;
        let (id, applied) = match inserted {
            Some(row) => (row.try_get::<_, String>(0).map_err(decode_err)?, true),
            None => (membership_id, false),
        };
        log_admin_audit_tx(
            tx, &actor, "membership_wallet.membership_apply", "user", Some(&target_id),
            &json!({ "planId": plan_id, "startsAt": starts_iso, "endsAt": ends_iso, "requestKey": req_key }),
        ).await?;
        Ok((id, applied, target_id, plan_id, ends_iso))
    }))?;
    let overview_res = applied.then(|| super::ledger::get_overview(pool, &target_id));
    Ok(json!({
        "id": id, "applied": applied, "planId": plan_id, "endsAt": ends_iso,
        "creditTopUp": build_eager_top_up(&plan_id, applied, overview_res),
    }))
}

/// 관리자 멤버십 회수 (`admin` 전용; `status = 'active'`만 `cancelled`로 전환).
pub fn admin_revoke_membership(
    pool: &PgRwPool, actor_id: &str, target_user_id: &str, membership_id: &str,
) -> Result<Value, PgRwError> {
    let (actor, raw_target, raw_membership) = (
        actor_id.to_string(), target_user_id.to_string(), membership_id.to_string(),
    );
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let actor = authorize_tx(tx, &actor, AdminGate::AdminMutation).await?;
        let target_id = validate_non_empty(&raw_target, 160, "대상 사용자와 멤버십 ID가 필요해요.")?;
        let membership_id = validate_non_empty(&raw_membership, 160, "대상 사용자와 멤버십 ID가 필요해요.")?;
        tx.query_opt(sql::CANCEL_MEMBERSHIP_GRANT_SQL, &[&membership_id, &target_id])
            .await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::NotFound("활성 멤버십을 찾을 수 없어요.".into()))?;
        log_admin_audit_tx(
            tx, &actor, "membership_wallet.membership_revoke", "user",
            Some(&target_id), &json!({ "membershipId": membership_id }),
        ).await?;
        Ok(json!({ "id": membership_id, "revoked": true }))
    }))
}

/// 관리자 회원 등급 갱신 (`admin` 전용; `trust_score` 생략 시 기본값 `0`).
pub fn admin_update_levels(
    pool: &PgRwPool, actor_id: &str, target_user_id: &str,
    creator_level: &str, trust_level: &str, seller_level: &str, trust_score: Option<i32>,
) -> Result<Value, PgRwError> {
    let (actor, raw_target, creator, trust, seller) = (
        actor_id.to_string(), target_user_id.to_string(),
        creator_level.to_string(), trust_level.to_string(), seller_level.to_string(),
    );
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let actor = authorize_tx(tx, &actor, AdminGate::AdminMutation).await?;
        let (target_id, score) = validate_levels(&raw_target, &creator, &trust, &seller, trust_score)?;
        tx.execute(sql::UPSERT_MEMBER_LEVEL_SQL, &[&target_id, &creator, &trust, &seller, &score, &actor])
            .await.map_err(map_pg_error)?;
        log_admin_audit_tx(
            tx, &actor, "membership_wallet.level_update", "user", Some(&target_id),
            &json!({ "creatorLevel": creator, "trustLevel": trust, "sellerLevel": seller, "trustScore": score }),
        ).await?;
        Ok(json!({
            "userId": target_id, "creatorLevel": creator,
            "trustLevel": trust, "sellerLevel": seller, "trustScore": score,
        }))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::membership_wallet::WalletBalance;

    #[test]
    fn enforces_role_gates_and_actor_validation() {
        assert!(AdminGate::StaffRead.allows_role("admin"));
        assert!(AdminGate::StaffRead.allows_role("operator"));
        assert!(!AdminGate::StaffRead.allows_role("user"));
        assert!(AdminGate::AdminMutation.allows_role("admin"));
        assert!(!AdminGate::AdminMutation.allows_role("operator"));
        assert!(!AdminGate::AdminMutation.allows_role("user"));
        assert!(sql::CHECK_STAFF_FOR_SHARE_SQL.contains("IN ('admin', 'operator')"));
        assert!(sql::CHECK_ADMIN_FOR_SHARE_SQL.contains("= 'admin'"));
        assert!(!sql::CHECK_ADMIN_FOR_SHARE_SQL.contains("operator"));
        assert!(matches!(validate_actor_id("", STAFF_REQUIRED_MSG), Err(PgRwError::Forbidden(_))));
        assert!(matches!(validate_actor_id("adm\0x", ADMIN_REQUIRED_MSG), Err(PgRwError::Forbidden(_))));
        assert_eq!(validate_actor_id(" adm-1 ", ADMIN_REQUIRED_MSG).unwrap(), "adm-1");
    }

    #[test]
    fn validates_policy_active_default_trust_score_and_idempotency_keys() {
        assert_eq!(validate_policy_override("plan:pro", &json!({ "entitlements": {} }), None).unwrap(), ("plan:pro".into(), true));
        assert!(!validate_policy_override("credit:ai.image.generate", &json!({}), Some(false)).unwrap().1);
        assert!(validate_policy_override("unknown:pro", &json!({}), None).is_err());
        assert!(validate_policy_override("plan:pro", &json!([]), None).is_err());
        assert_eq!(resolve_trust_score(None).unwrap(), 0);
        assert_eq!(resolve_trust_score(Some(1_000)).unwrap(), 1_000);
        assert!(resolve_trust_score(Some(-1)).is_err());
        assert!(resolve_trust_score(Some(1_001)).is_err());
        assert_eq!(admin_grant_source_key("adm-1", "req-9").unwrap(), "admin:adm-1:req-9");
        assert!(matches!(admin_grant_source_key("adm-1", &"k".repeat(190)), Err(PgRwError::BadRequest(_))));
        assert_eq!(admin_debit_idempotency_key("adm-1", "req-9"), "adjust:adm-1:req-9");
        assert_eq!(membership_grant_key("req-9"), "admin:req-9");
    }

    #[test]
    fn validates_adjustments_membership_window_levels_and_eager_top_up() {
        assert_eq!(validate_wallet_adjustment("u-1", "reward_point", 50, "", "k1").unwrap().3, "관리자 수동 지급");
        assert_eq!(validate_wallet_adjustment("u-1", "studio_credit", -10, " ", "k2").unwrap().3, "관리자 수동 회수");
        assert!(validate_wallet_adjustment("u-1", "cash", 10, "", "k").is_err());
        assert!(validate_wallet_adjustment("u-1", "reward_point", 0, "", "k").is_err());
        assert!(validate_wallet_adjustment("u-1", "reward_point", i64::MIN, "", "k").is_err());
        assert!(validate_membership_window("2026-12-01T00:00:00.000Z", "2026-12-31T00:00:00.000Z").is_ok());
        assert!(validate_membership_window("2026-12-31T00:00:00.000Z", "2026-12-01T00:00:00.000Z").is_err());
        assert_eq!(validate_levels("u-1", "partner", "trusted", "professional", None).unwrap().1, 0);
        assert!(validate_levels("u-1", "bad", "trusted", "none", None).is_err());
        assert_eq!(build_eager_top_up("pro", false, None)["toppedUp"], json!(false));
        let err_top_up = build_eager_top_up("pro", true, Some(Err(PgRwError::Unavailable("SQLSTATE 42P01 db down".into()))));
        assert_eq!(err_top_up["toppedUp"], json!(false));
        assert_eq!(err_top_up["error"], json!(EAGER_TOP_UP_ERROR_MSG));
        assert!(!err_top_up["error"].as_str().unwrap().contains("db down"));
        assert!(!err_top_up["error"].as_str().unwrap().contains("SQLSTATE"));
        let ok = WalletOverview {
            membership: json!({ "planId": "pro" }), economy: json!({}), points: WalletBalance::default(),
            studio_credits: WalletBalance { available: 5_000, ..WalletBalance::default() },
            credit_cycle: json!({ "monthlyIncluded": 5_000 }), levels: json!({}),
            creator_progress: json!({}), recent_ledger: vec![],
        };
        assert_eq!(build_eager_top_up("pro", true, Some(Ok(ok)))["availableCredits"], json!(5_000));
    }
}
