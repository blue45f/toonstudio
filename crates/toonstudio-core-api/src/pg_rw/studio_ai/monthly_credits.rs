#![forbid(unsafe_code)]
//! Studio AI 월 기본 크레딧·커뮤니티 활동 적립·월간 공용 GPU 풀 저장소 (`0153`).
//!
//! - `studio_ai_monthly_credit_ledger` PK `("userId", "utcMonth")`
//! - `studio_ai_activity_reward_event` UNIQUE `("userId", "idempotencyKey")` & `("userId", "action", "referenceId")`
//! - `studio_ai_monthly_gpu_pool_usage` PK `"utcMonth"`
//! - 락 순서: `grant_activity_reward`는 `pg_advisory_xact_lock(hashtext('studio-ai-monthly-credits:'||userId))` 후 행 잠금;
//!   `evaluate_gpu_budget`는 `studio_ai_monthly_gpu_pool_usage` -> `studio_ai_monthly_credit_ledger` 순서.

use serde::{Deserialize, Serialize};
use tokio_postgres::Row;
use deadpool_postgres::Transaction;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

use super::{
    decode_err, is_utc_day_key, is_utc_month_key, map_ai_pg_error, require_non_empty_id,
    require_user_id,
};

pub const ALLOWED_CREDIT_PLANS: [&str; 4] = ["free", "creator", "pro", "team"];
pub const ALLOWED_REWARD_ACTIONS: [&str; 4] =
    ["post", "comment", "review", "helpful-feedback"];
pub const DEFAULT_BASE_MONTHLY_CREDITS: i32 = 500;
pub const DEFAULT_GPU_POOL_CAP_CREDITS: i32 = 15_000;
pub const DEFAULT_SINGLE_USER_MAX_GPU_CREDITS: i32 = 750;
pub const MONTHLY_CREDITS_LOCK_PREFIX: &str = "studio-ai-monthly-credits:";

const ADVISORY_LOCK_USER_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtext($1::text))"#;

// Authoritative reference ownership & visibility queries verified against:
// - post: public."fan_post" (apps/api/src/platform/database/schema/community.schema.ts)
// - comment: public."fan_post_reply" + public."fan_post" (community.schema.ts)
// - review: public."review" (apps/api/src/platform/database/schema/catalog.schema.ts)
// - helpful-feedback: public."feedback_post" (0038_feedback_community.sql, community.schema.ts;
//   no dedicated accepted/helpful column exists, so operator-set progress = 'completed' is required)
const VERIFY_POST_REF_SQL: &str = r#"SELECT "userId"::text, COALESCE("hidden", true)::bool
FROM public."fan_post"
WHERE "id" = $1::text
LIMIT 1"#;

const VERIFY_COMMENT_REF_SQL: &str = r#"SELECT r."userId"::text, COALESCE(r."deletedAt" IS NOT NULL OR p."hidden", true)::bool
FROM public."fan_post_reply" AS r
INNER JOIN public."fan_post" AS p ON p."id" = r."postId"
WHERE r."id" = $1::text
LIMIT 1"#;

const VERIFY_REVIEW_REF_SQL: &str = r#"SELECT "userId"::text, COALESCE("hidden", true)::bool
FROM public."review"
WHERE "id" = $1::text
LIMIT 1"#;

const VERIFY_HELPFUL_FEEDBACK_REF_SQL: &str = r#"SELECT "userId"::text, COALESCE("hidden", true)::bool, "progress"::text
FROM public."feedback_post"
WHERE "id" = $1::text
LIMIT 1"#;

const SELECT_POOL_SQL: &str = r#"SELECT "poolCapCredits"::integer, "totalUsedCredits"::integer,
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_monthly_gpu_pool_usage"
WHERE "utcMonth" = $1::text
LIMIT 1"#;

const UPSERT_POOL_SQL: &str = r#"INSERT INTO "studio_ai_monthly_gpu_pool_usage" ("utcMonth", "poolCapCredits", "totalUsedCredits")
VALUES ($1::text, $2::integer, 0)
ON CONFLICT ("utcMonth") DO NOTHING"#;

const LOCK_POOL_SQL: &str = r#"SELECT "poolCapCredits"::integer, "totalUsedCredits"::integer,
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_monthly_gpu_pool_usage"
WHERE "utcMonth" = $1::text
FOR UPDATE"#;

const SELECT_USER_LEDGER_SQL: &str = r#"SELECT "planId"::text, "baseMonthlyCredits"::integer, "activityEarnedCredits"::integer,
  "usedCredits"::integer, "gpuPoolUsedCredits"::integer,
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_monthly_credit_ledger"
WHERE "userId" = $1::text AND "utcMonth" = $2::text
LIMIT 1"#;

const UPSERT_USER_LEDGER_SQL: &str = r#"INSERT INTO "studio_ai_monthly_credit_ledger" (
  "userId", "utcMonth", "planId", "baseMonthlyCredits",
  "activityEarnedCredits", "usedCredits", "gpuPoolUsedCredits"
)
VALUES ($1::text, $2::text, $3::text, $4::integer, 0, 0, 0)
ON CONFLICT ("userId", "utcMonth") DO NOTHING"#;

const LOCK_USER_LEDGER_SQL: &str = r#"SELECT "planId"::text, "baseMonthlyCredits"::integer, "activityEarnedCredits"::integer,
  "usedCredits"::integer, "gpuPoolUsedCredits"::integer,
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "studio_ai_monthly_credit_ledger"
WHERE "userId" = $1::text AND "utcMonth" = $2::text
FOR UPDATE"#;

const SELECT_DAILY_REWARDS_SQL: &str = r#"SELECT "action"::text, COUNT(*)::integer AS "grantCount",
  COALESCE(SUM("creditsAwarded"), 0)::integer AS "earnedCredits"
FROM "studio_ai_activity_reward_event"
WHERE "userId" = $1::text AND "utcDay" = $2::text
GROUP BY "action""#;

const SELECT_EXISTING_REWARD_SQL: &str = r#"SELECT "creditsAwarded"::integer
FROM "studio_ai_activity_reward_event"
WHERE "userId" = $1::text
  AND ("idempotencyKey" = $2::text OR ("action" = $3::text AND "referenceId" = $4::text))
LIMIT 1"#;

const INSERT_REWARD_EVENT_SQL: &str = r#"INSERT INTO "studio_ai_activity_reward_event" (
  "id", "userId", "utcMonth", "utcDay", "action", "referenceId", "idempotencyKey", "creditsAwarded"
)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::integer)"#;

const ADD_ACTIVITY_CREDITS_SQL: &str = r#"UPDATE "studio_ai_monthly_credit_ledger"
SET "activityEarnedCredits" = "activityEarnedCredits" + $3::integer,
    "updatedAt" = now()
WHERE "userId" = $1::text AND "utcMonth" = $2::text"#;

const ADD_POOL_USAGE_SQL: &str = r#"UPDATE "studio_ai_monthly_gpu_pool_usage"
SET "totalUsedCredits" = "totalUsedCredits" + $2::integer,
    "updatedAt" = now()
WHERE "utcMonth" = $1::text"#;

const ADD_USER_GPU_USAGE_SQL: &str = r#"UPDATE "studio_ai_monthly_credit_ledger"
SET "usedCredits" = "usedCredits" + $3::integer,
    "gpuPoolUsedCredits" = "gpuPoolUsedCredits" + $3::integer,
    "updatedAt" = now()
WHERE "userId" = $1::text AND "utcMonth" = $2::text"#;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyActionCounts {
    pub post: i32,
    pub comment: i32,
    pub review: i32,
    pub helpful_feedback: i32,
}

impl DailyActionCounts {
    fn get(&self, action: &str) -> i32 {
        match action {
            "post" => self.post,
            "comment" => self.comment,
            "review" => self.review,
            "helpful-feedback" => self.helpful_feedback,
            _ => 0,
        }
    }

    fn set(&mut self, action: &str, value: i32) {
        match action {
            "post" => self.post = value,
            "comment" => self.comment = value,
            "review" => self.review = value,
            "helpful-feedback" => self.helpful_feedback = value,
            _ => {}
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthlyUserLedgerState {
    pub plan_id: String,
    pub base_monthly_credits: i32,
    pub activity_earned_credits: i32,
    pub used_credits: i32,
    pub gpu_pool_used_credits: i32,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthlyCreditsSnapshot {
    pub user_ledger: Option<MonthlyUserLedgerState>,
    pub daily_activity_earned_credits: i32,
    pub daily_action_counts: DailyActionCounts,
    pub gpu_pool_cap_credits: i32,
    pub gpu_pool_total_used_credits: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GetMonthlyStateInput {
    pub user_id: Option<String>,
    pub utc_month: String,
    pub utc_day: String,
    pub fallback_plan_id: String,
    pub fallback_base_credits: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GrantActivityRewardInput {
    pub user_id: String,
    pub utc_month: String,
    pub utc_day: String,
    pub plan_id: String,
    pub base_monthly_credits: i32,
    pub action: String,
    pub reference_id: String,
    pub idempotency_key: String,
    pub reward_credits: i32,
    pub action_daily_grant_limit: i32,
    pub daily_activity_credit_cap: i32,
    pub monthly_activity_credit_cap: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ActivityRewardReason {
    RewardGranted,
    IdempotentReplay,
    ActionDailyLimitReached,
    DailyActivityCreditCapReached,
    MonthlyActivityCreditCapReached,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrantActivityRewardOutcome {
    pub granted: bool,
    pub idempotent_replay: bool,
    pub reason_code: ActivityRewardReason,
    pub credits_awarded: i32,
    pub original_credits_awarded: i32,
    pub snapshot: MonthlyCreditsSnapshot,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EvaluateGpuBudgetInput {
    pub user_id: String,
    pub utc_month: String,
    pub utc_day: String,
    pub plan_id: String,
    pub base_monthly_credits: i32,
    pub requested_units: i32,
    pub pool_cap_credits: i32,
    pub single_user_max_gpu_credits: i32,
    pub consume: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum GpuBudgetReason {
    Allowed,
    SingleUserGpuMonopolyCapReached,
    SharedGpuPoolExhausted,
    MonthlyCreditsExhausted,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvaluateGpuBudgetOutcome {
    pub allowed: bool,
    pub consumed: bool,
    pub reason_code: GpuBudgetReason,
    pub snapshot_before: MonthlyCreditsSnapshot,
    pub snapshot_after: MonthlyCreditsSnapshot,
}

pub fn is_valid_plan(plan: &str) -> bool {
    ALLOWED_CREDIT_PLANS.contains(&plan)
}

pub fn is_valid_reward_action(action: &str) -> bool {
    ALLOWED_REWARD_ACTIONS.contains(&action)
}

fn validate_month_day(utc_month: &str, utc_day: &str) -> Result<(), PgRwError> {
    if !is_utc_month_key(utc_month) || !is_utc_day_key(utc_day) || !utc_day.starts_with(utc_month) {
        return Err(PgRwError::BadRequest("UTC 월/일 키 형식이 올바르지 않아요.".into()));
    }
    Ok(())
}

fn validate_non_neg(value: i32, label: &str) -> Result<i32, PgRwError> {
    if value < 0 {
        return Err(PgRwError::BadRequest(format!("{label} 값은 0 이상이어야 해요.")));
    }
    Ok(value)
}

fn decode_user_ledger(
    row: Option<&Row>,
    fallback_plan: &str,
    fallback_base: i32,
) -> Result<MonthlyUserLedgerState, PgRwError> {
    let Some(row) = row else {
        return Ok(MonthlyUserLedgerState {
            plan_id: fallback_plan.to_string(),
            base_monthly_credits: fallback_base,
            activity_earned_credits: 0,
            used_credits: 0,
            gpu_pool_used_credits: 0,
            updated_at: None,
        });
    };
    let plan: String = row.try_get(0).map_err(decode_err)?;
    Ok(MonthlyUserLedgerState {
        plan_id: if is_valid_plan(&plan) { plan } else { fallback_plan.to_string() },
        base_monthly_credits: row.try_get::<_, i32>(1).map_err(decode_err)?.max(0),
        activity_earned_credits: row.try_get::<_, i32>(2).map_err(decode_err)?.max(0),
        used_credits: row.try_get::<_, i32>(3).map_err(decode_err)?.max(0),
        gpu_pool_used_credits: row.try_get::<_, i32>(4).map_err(decode_err)?.max(0),
        updated_at: row.try_get(5).map_err(decode_err)?,
    })
}

fn decode_daily_rewards(rows: &[Row]) -> Result<(i32, DailyActionCounts), PgRwError> {
    let mut counts = DailyActionCounts::default();
    let mut total_earned = 0_i32;
    for row in rows {
        let action: String = row.try_get(0).map_err(decode_err)?;
        let grant_count = row.try_get::<_, i32>(1).map_err(decode_err)?.max(0);
        let earned = row.try_get::<_, i32>(2).map_err(decode_err)?.max(0);
        total_earned = total_earned.saturating_add(earned);
        counts.set(&action, grant_count);
    }
    Ok((total_earned, counts))
}

fn decode_pool(row: Option<&Row>, default_cap: i32) -> Result<(i32, i32), PgRwError> {
    match row {
        Some(r) => Ok((
            r.try_get::<_, i32>(0).map_err(decode_err)?.max(1),
            r.try_get::<_, i32>(1).map_err(decode_err)?.max(0),
        )),
        None => Ok((default_cap, 0)),
    }
}

pub async fn get_monthly_state_client(
    client: &PgRwClient<'_>,
    input: &GetMonthlyStateInput,
) -> Result<MonthlyCreditsSnapshot, PgRwError> {
    validate_month_day(&input.utc_month, &input.utc_day)?;
    if !is_valid_plan(&input.fallback_plan_id) {
        return Err(PgRwError::BadRequest("허용되지 않은 플랜 값이에요.".into()));
    }
    let fallback_base = validate_non_neg(input.fallback_base_credits, "baseMonthlyCredits")?;
    let pool_row = client
        .query_opt(SELECT_POOL_SQL, &[&input.utc_month])
        .await
        .map_err(map_ai_pg_error)?;
    let (pool_cap, pool_used) = decode_pool(pool_row.as_ref(), DEFAULT_GPU_POOL_CAP_CREDITS)?;
    let Some(raw_uid) = input.user_id.as_deref() else {
        return Ok(MonthlyCreditsSnapshot {
            user_ledger: None,
            daily_activity_earned_credits: 0,
            daily_action_counts: DailyActionCounts::default(),
            gpu_pool_cap_credits: pool_cap,
            gpu_pool_total_used_credits: pool_used,
        });
    };
    let uid = require_user_id(raw_uid)?;
    let user_row = client
        .query_opt(SELECT_USER_LEDGER_SQL, &[&uid, &input.utc_month])
        .await
        .map_err(map_ai_pg_error)?;
    let daily_rows = client
        .query(SELECT_DAILY_REWARDS_SQL, &[&uid, &input.utc_day])
        .await
        .map_err(map_ai_pg_error)?;
    let (daily_earned, daily_counts) = decode_daily_rewards(&daily_rows)?;
    Ok(MonthlyCreditsSnapshot {
        user_ledger: Some(decode_user_ledger(
            user_row.as_ref(),
            &input.fallback_plan_id,
            fallback_base,
        )?),
        daily_activity_earned_credits: daily_earned,
        daily_action_counts: daily_counts,
        gpu_pool_cap_credits: pool_cap,
        gpu_pool_total_used_credits: pool_used,
    })
}

pub fn get_monthly_state(
    pool: &PgRwPool,
    input: GetMonthlyStateInput,
) -> Result<MonthlyCreditsSnapshot, PgRwError> {
    pool.with_query_client(move |client| {
        Box::pin(async move { get_monthly_state_client(&client, &input).await })
    })
}

async fn verify_reward_reference_tx(
    tx: &Transaction<'_>,
    uid: &str,
    action: &str,
    ref_id: &str,
) -> Result<(), PgRwError> {
    let check_owner_and_visibility = |row: Option<Row>, missing_msg: &str| -> Result<(), PgRwError> {
        let Some(r) = row else {
            return Err(PgRwError::BadRequest(missing_msg.to_string()));
        };
        let owner_id: String = r.try_get(0).map_err(decode_err)?;
        let hidden_or_deleted: bool = r.try_get(1).map_err(decode_err)?;
        if hidden_or_deleted && owner_id != uid {
            return Err(PgRwError::BadRequest(missing_msg.to_string()));
        }
        if owner_id != uid {
            return Err(PgRwError::Forbidden(
                "본인이 작성한 활동만 크레딧으로 적립할 수 있어요.".into(),
            ));
        }
        if hidden_or_deleted {
            return Err(PgRwError::BadRequest(
                "비공개 또는 삭제된 활동은 크레딧으로 적립할 수 없어요.".into(),
            ));
        }
        Ok(())
    };
    match action {
        "post" => {
            let row = tx
                .query_opt(VERIFY_POST_REF_SQL, &[&ref_id])
                .await
                .map_err(map_ai_pg_error)?;
            check_owner_and_visibility(row, "적립 대상 게시글을 찾을 수 없어요.")
        }
        "comment" => {
            let row = tx
                .query_opt(VERIFY_COMMENT_REF_SQL, &[&ref_id])
                .await
                .map_err(map_ai_pg_error)?;
            check_owner_and_visibility(row, "적립 대상 댓글을 찾을 수 없어요.")
        }
        "review" => {
            let row = tx
                .query_opt(VERIFY_REVIEW_REF_SQL, &[&ref_id])
                .await
                .map_err(map_ai_pg_error)?;
            check_owner_and_visibility(row, "적립 대상 리뷰를 찾을 수 없어요.")
        }
        "helpful-feedback" => {
            let row = tx
                .query_opt(VERIFY_HELPFUL_FEEDBACK_REF_SQL, &[&ref_id])
                .await
                .map_err(map_ai_pg_error)?;
            let Some(r) = row else {
                return Err(PgRwError::BadRequest(
                    "적립 대상 피드백을 찾을 수 없어요.".into(),
                ));
            };
            let owner_id: String = r.try_get(0).map_err(decode_err)?;
            let hidden: bool = r.try_get(1).map_err(decode_err)?;
            let progress: String = r.try_get(2).map_err(decode_err)?;
            if hidden && owner_id != uid {
                return Err(PgRwError::BadRequest(
                    "적립 대상 피드백을 찾을 수 없어요.".into(),
                ));
            }
            if owner_id != uid {
                return Err(PgRwError::Forbidden(
                    "본인이 작성한 피드백만 크레딧으로 적립할 수 있어요.".into(),
                ));
            }
            if hidden {
                return Err(PgRwError::BadRequest(
                    "비공개 처리된 피드백은 크레딧으로 적립할 수 없어요.".into(),
                ));
            }
            if progress != "completed" {
                return Err(PgRwError::BadRequest(
                    "운영 검토 후 반영 완료된 피드백만 크레딧으로 적립할 수 있어요.".into(),
                ));
            }
            Ok(())
        }
        _ => Err(PgRwError::BadRequest(
            "허용되지 않은 활동 적립 유형이에요.".into(),
        )),
    }
}

pub fn grant_activity_reward(
    pool: &PgRwPool,
    input: GrantActivityRewardInput,
) -> Result<GrantActivityRewardOutcome, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    validate_month_day(&input.utc_month, &input.utc_day)?;
    if !is_valid_plan(&input.plan_id) {
        return Err(PgRwError::BadRequest("허용되지 않은 플랜 값이에요.".into()));
    }
    if !is_valid_reward_action(&input.action) {
        return Err(PgRwError::BadRequest("허용되지 않은 활동 적립 유형이에요.".into()));
    }
    let ref_id = require_non_empty_id(&input.reference_id, "referenceId")?;
    let idem_key = require_non_empty_id(&input.idempotency_key, "idempotencyKey")?;
    let base_credits = validate_non_neg(input.base_monthly_credits, "baseMonthlyCredits")?;
    let reward_credits = validate_non_neg(input.reward_credits, "rewardCredits")?;
    let action_limit = validate_non_neg(input.action_daily_grant_limit, "actionDailyGrantLimit")?;
    let daily_cap = validate_non_neg(input.daily_activity_credit_cap, "dailyActivityCreditCap")?;
    let monthly_cap =
        validate_non_neg(input.monthly_activity_credit_cap, "monthlyActivityCreditCap")?;
    let lock_key = format!("{MONTHLY_CREDITS_LOCK_PREFIX}{uid}");
    let event_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(ADVISORY_LOCK_USER_SQL, &[&lock_key])
                .await
                .map_err(map_ai_pg_error)?;
            verify_reward_reference_tx(tx, &uid, &input.action, &ref_id).await?;
            tx.execute(
                UPSERT_USER_LEDGER_SQL,
                &[&uid, &input.utc_month, &input.plan_id, &base_credits],
            )
            .await
            .map_err(map_ai_pg_error)?;
            let ledger_row = tx
                .query_opt(LOCK_USER_LEDGER_SQL, &[&uid, &input.utc_month])
                .await
                .map_err(map_ai_pg_error)?;
            let ledger = decode_user_ledger(ledger_row.as_ref(), &input.plan_id, base_credits)?;
            let existing_reward = tx
                .query_opt(
                    SELECT_EXISTING_REWARD_SQL,
                    &[&uid, &idem_key, &input.action, &ref_id],
                )
                .await
                .map_err(map_ai_pg_error)?;
            let daily_rows = tx
                .query(SELECT_DAILY_REWARDS_SQL, &[&uid, &input.utc_day])
                .await
                .map_err(map_ai_pg_error)?;
            let (daily_earned, mut daily_counts) = decode_daily_rewards(&daily_rows)?;
            let pool_row = tx
                .query_opt(SELECT_POOL_SQL, &[&input.utc_month])
                .await
                .map_err(map_ai_pg_error)?;
            let (pool_cap, pool_used) =
                decode_pool(pool_row.as_ref(), DEFAULT_GPU_POOL_CAP_CREDITS)?;
            let base_snapshot = MonthlyCreditsSnapshot {
                user_ledger: Some(ledger.clone()),
                daily_activity_earned_credits: daily_earned,
                daily_action_counts: daily_counts.clone(),
                gpu_pool_cap_credits: pool_cap,
                gpu_pool_total_used_credits: pool_used,
            };
            if let Some(row) = existing_reward {
                let original = row.try_get::<_, i32>(0).map_err(decode_err)?.max(0);
                return Ok(GrantActivityRewardOutcome {
                    granted: false,
                    idempotent_replay: true,
                    reason_code: ActivityRewardReason::IdempotentReplay,
                    credits_awarded: 0,
                    original_credits_awarded: original,
                    snapshot: base_snapshot,
                });
            }
            if daily_counts.get(&input.action) >= action_limit {
                return Ok(GrantActivityRewardOutcome {
                    granted: false,
                    idempotent_replay: false,
                    reason_code: ActivityRewardReason::ActionDailyLimitReached,
                    credits_awarded: 0,
                    original_credits_awarded: 0,
                    snapshot: base_snapshot,
                });
            }
            let remaining_daily = daily_cap.saturating_sub(daily_earned);
            if remaining_daily <= 0 {
                return Ok(GrantActivityRewardOutcome {
                    granted: false,
                    idempotent_replay: false,
                    reason_code: ActivityRewardReason::DailyActivityCreditCapReached,
                    credits_awarded: 0,
                    original_credits_awarded: 0,
                    snapshot: base_snapshot,
                });
            }
            let remaining_monthly = monthly_cap.saturating_sub(ledger.activity_earned_credits);
            if remaining_monthly <= 0 {
                return Ok(GrantActivityRewardOutcome {
                    granted: false,
                    idempotent_replay: false,
                    reason_code: ActivityRewardReason::MonthlyActivityCreditCapReached,
                    credits_awarded: 0,
                    original_credits_awarded: 0,
                    snapshot: base_snapshot,
                });
            }
            let awarded = reward_credits.min(remaining_daily).min(remaining_monthly);
            tx.execute(
                INSERT_REWARD_EVENT_SQL,
                &[
                    &event_id,
                    &uid,
                    &input.utc_month,
                    &input.utc_day,
                    &input.action,
                    &ref_id,
                    &idem_key,
                    &awarded,
                ],
            )
            .await
            .map_err(map_ai_pg_error)?;
            tx.execute(
                ADD_ACTIVITY_CREDITS_SQL,
                &[&uid, &input.utc_month, &awarded],
            )
            .await
            .map_err(map_ai_pg_error)?;
            let mut next_ledger = ledger;
            next_ledger.activity_earned_credits =
                next_ledger.activity_earned_credits.saturating_add(awarded);
            daily_counts.set(
                &input.action,
                daily_counts.get(&input.action).saturating_add(1),
            );
            Ok(GrantActivityRewardOutcome {
                granted: true,
                idempotent_replay: false,
                reason_code: ActivityRewardReason::RewardGranted,
                credits_awarded: awarded,
                original_credits_awarded: awarded,
                snapshot: MonthlyCreditsSnapshot {
                    user_ledger: Some(next_ledger),
                    daily_activity_earned_credits: daily_earned.saturating_add(awarded),
                    daily_action_counts: daily_counts,
                    gpu_pool_cap_credits: pool_cap,
                    gpu_pool_total_used_credits: pool_used,
                },
            })
        })
    })
}

pub fn evaluate_gpu_budget(
    pool: &PgRwPool,
    input: EvaluateGpuBudgetInput,
) -> Result<EvaluateGpuBudgetOutcome, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    validate_month_day(&input.utc_month, &input.utc_day)?;
    if !is_valid_plan(&input.plan_id) {
        return Err(PgRwError::BadRequest("허용되지 않은 플랜 값이에요.".into()));
    }
    if input.pool_cap_credits <= 0 {
        return Err(PgRwError::BadRequest("poolCapCredits 값은 1 이상이어야 해요.".into()));
    }
    let base_credits = validate_non_neg(input.base_monthly_credits, "baseMonthlyCredits")?;
    let requested = validate_non_neg(input.requested_units, "requestedUnits")?;
    let single_cap = validate_non_neg(input.single_user_max_gpu_credits, "singleUserMaxGpuCredits")?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(UPSERT_POOL_SQL, &[&input.utc_month, &input.pool_cap_credits])
                .await
                .map_err(map_ai_pg_error)?;
            let pool_row = tx
                .query_opt(LOCK_POOL_SQL, &[&input.utc_month])
                .await
                .map_err(map_ai_pg_error)?;
            let (pool_cap, pool_used) = decode_pool(pool_row.as_ref(), input.pool_cap_credits)?;
            let user_row = if input.consume {
                tx.execute(
                    UPSERT_USER_LEDGER_SQL,
                    &[&uid, &input.utc_month, &input.plan_id, &base_credits],
                )
                .await
                .map_err(map_ai_pg_error)?;
                tx.query_opt(LOCK_USER_LEDGER_SQL, &[&uid, &input.utc_month])
                    .await
                    .map_err(map_ai_pg_error)?
            } else {
                tx.query_opt(SELECT_USER_LEDGER_SQL, &[&uid, &input.utc_month])
                    .await
                    .map_err(map_ai_pg_error)?
            };
            let ledger = decode_user_ledger(user_row.as_ref(), &input.plan_id, base_credits)?;
            let daily_rows = tx
                .query(SELECT_DAILY_REWARDS_SQL, &[&uid, &input.utc_day])
                .await
                .map_err(map_ai_pg_error)?;
            let (daily_earned, daily_counts) = decode_daily_rewards(&daily_rows)?;
            let before = MonthlyCreditsSnapshot {
                user_ledger: Some(ledger.clone()),
                daily_activity_earned_credits: daily_earned,
                daily_action_counts: daily_counts.clone(),
                gpu_pool_cap_credits: pool_cap,
                gpu_pool_total_used_credits: pool_used,
            };
            let user_total = ledger
                .base_monthly_credits
                .saturating_add(ledger.activity_earned_credits);
            let deny = |reason_code| EvaluateGpuBudgetOutcome {
                allowed: false,
                consumed: false,
                reason_code,
                snapshot_before: before.clone(),
                snapshot_after: before.clone(),
            };
            if ledger.gpu_pool_used_credits.saturating_add(requested) > single_cap {
                return Ok(deny(GpuBudgetReason::SingleUserGpuMonopolyCapReached));
            }
            if pool_used.saturating_add(requested) > pool_cap {
                return Ok(deny(GpuBudgetReason::SharedGpuPoolExhausted));
            }
            if ledger.used_credits.saturating_add(requested) > user_total {
                return Ok(deny(GpuBudgetReason::MonthlyCreditsExhausted));
            }
            if !input.consume {
                return Ok(EvaluateGpuBudgetOutcome {
                    allowed: true,
                    consumed: false,
                    reason_code: GpuBudgetReason::Allowed,
                    snapshot_before: before.clone(),
                    snapshot_after: before,
                });
            }
            tx.execute(ADD_POOL_USAGE_SQL, &[&input.utc_month, &requested])
                .await
                .map_err(map_ai_pg_error)?;
            tx.execute(ADD_USER_GPU_USAGE_SQL, &[&uid, &input.utc_month, &requested])
                .await
                .map_err(map_ai_pg_error)?;
            let mut after_ledger = ledger;
            after_ledger.used_credits = after_ledger.used_credits.saturating_add(requested);
            after_ledger.gpu_pool_used_credits =
                after_ledger.gpu_pool_used_credits.saturating_add(requested);
            Ok(EvaluateGpuBudgetOutcome {
                allowed: true,
                consumed: true,
                reason_code: GpuBudgetReason::Allowed,
                snapshot_before: before,
                snapshot_after: MonthlyCreditsSnapshot {
                    user_ledger: Some(after_ledger),
                    daily_activity_earned_credits: daily_earned,
                    daily_action_counts: daily_counts,
                    gpu_pool_cap_credits: pool_cap,
                    gpu_pool_total_used_credits: pool_used.saturating_add(requested),
                },
            })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_ai::{
        assert_lock_free_read_sql, assert_no_runtime_ddl, assert_sequential_placeholders,
    };

    #[test]
    fn validates_monthly_credit_sql_and_allowlists() {
        for (sql, params) in [
            (SELECT_POOL_SQL, 1),
            (SELECT_USER_LEDGER_SQL, 2),
            (SELECT_DAILY_REWARDS_SQL, 2),
            (SELECT_EXISTING_REWARD_SQL, 4),
            (VERIFY_POST_REF_SQL, 1),
            (VERIFY_COMMENT_REF_SQL, 1),
            (VERIFY_REVIEW_REF_SQL, 1),
            (VERIFY_HELPFUL_FEEDBACK_REF_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_sequential_placeholders(sql, params);
        }
        for (sql, params) in [
            (ADVISORY_LOCK_USER_SQL, 1),
            (UPSERT_POOL_SQL, 2),
            (LOCK_POOL_SQL, 1),
            (UPSERT_USER_LEDGER_SQL, 4),
            (LOCK_USER_LEDGER_SQL, 2),
            (INSERT_REWARD_EVENT_SQL, 8),
            (ADD_ACTIVITY_CREDITS_SQL, 3),
            (ADD_POOL_USAGE_SQL, 2),
            (ADD_USER_GPU_USAGE_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, params);
        }
        assert_eq!(ALLOWED_CREDIT_PLANS, ["free", "creator", "pro", "team"]);
        assert_eq!(
            ALLOWED_REWARD_ACTIONS,
            ["post", "comment", "review", "helpful-feedback"]
        );
        assert!(validate_month_day("2026-12", "2026-12-27").is_ok());
        assert!(validate_month_day("2026-12", "2026-11-27").is_err());
        assert!(VERIFY_POST_REF_SQL.contains(r#"public."fan_post""#));
        assert!(VERIFY_COMMENT_REF_SQL.contains(r#"public."fan_post_reply""#));
        assert!(VERIFY_COMMENT_REF_SQL.contains(r#"deletedAt"#));
        assert!(VERIFY_REVIEW_REF_SQL.contains(r#"public."review""#));
        assert!(VERIFY_HELPFUL_FEEDBACK_REF_SQL.contains(r#"public."feedback_post""#));
        assert!(VERIFY_HELPFUL_FEEDBACK_REF_SQL.contains(r#""progress""#));
        assert_eq!(DEFAULT_SINGLE_USER_MAX_GPU_CREDITS, 750);
    }
}
