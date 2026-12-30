#![forbid(unsafe_code)]
//! `membership_wallet` 카탈로그·과금모드·보상·사전예약·추천·팀 한도 PG17 직접 읽기/쓰기.
//! 통합 메모: `routes/mod.rs`(`mod membership_wallet;`) 및 `routes/membership_wallet/mod.rs`
//! (`mod catalog_and_pricing;`)에 `pub(crate)` 필요. `super::ledger` 정본 시그니처:
//! - `ensure_account_tx(tx: &Transaction<'_>, user_id: &str, asset: &str) -> Result<AccountRow, PgRwError>` (`id: String`)
//!   - `grant_lot_tx(tx: &Transaction<'_>, input: GrantLotInput<'_>) -> Result<GrantOutcome, PgRwError>` (`checkout.rs`와 동일)
//!
//! 전역 락 순서(`mod.rs` 정본): `activity-credit-pool` -> `app-setting` -> `membership-credit`
//! -> `membership-activity` -> `wallet-reservation:<uid>:<asset>` (오름차순) -> `wallet_account` (오름차순).
//! 런타임 DDL, `DELETE`/`TRUNCATE`, `wallet_ledger_entry` `UPDATE` 금지.

use std::collections::BTreeMap;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use super::ledger::{ensure_account_tx, grant_lot_tx, GrantLotInput};
use super::{
    decode_err, kst_day_bounds, kst_month_bounds, log_admin_audit_tx, map_pg_error,
    read_app_setting_json_tx, read_paid_operations_enabled, sql, update_app_setting_json_tx,
    validate_actor_id, write_app_setting_json_tx, TeamQuotaAllocation,
    MONTHLY_ACTIVITY_CREDIT_POOL_CAP, REFERRAL_CLAIMS_SETTING_KEY, REFERRAL_CLAIM_CAP,
    TEAM_QUOTAS_SETTING_KEY, TEAM_QUOTA_CAP, WAITLIST_CAP, WAITLIST_SETTING_KEY,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::routes::membership_wallet::catalog_and_pricing::{
    activity_reward_expiry_ms, base_activity_policy, billing_mode_catalog_json,
    effective_activity_policy, evaluate_growth_milestones_json, find_credit_pack,
    is_activity_point_key, is_membership_plan_id, policy_catalog_json, reward_point_expiry_ms,
    sanitize_activity_claim_metadata, PUBLIC_WALLET_ASSET, REFERRAL_BONUS_CREDITS,
};
use crate::routes::membership_wallet::PolicyOverrideRecord;

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const MAX_ACTIVE_TEAM_QUOTAS_PER_OWNER: usize = 20;
const TEAM_QUOTA_OWNER_LIMIT_CODE: &str = "TEAM_QUOTA_OWNER_LIMIT_REACHED";
const TEAM_QUOTA_OWNER_LIMIT_MSG: &str =
    "한 계정당 활성 팀 크레딧 할당은 최대 20건까지 만들 수 있어요.";
const TEAM_QUOTA_CAPACITY_REACHED_CODE: &str = "TEAM_QUOTA_CAPACITY_REACHED";
const TEAM_QUOTA_CAPACITY_REACHED_MSG: &str =
    "팀 크레딧 할당 대기열이 가득 찼어요. 기존 할당을 정리한 뒤 다시 시도해 주세요.";
const SELECT_ACTIVE_VERIFIED_USER_SQL: &str = r#"SELECT "id"::text FROM public."user"
WHERE "id" = $1::text AND "status" = 'active' AND "emailVerified" IS NOT NULL LIMIT 1"#;

fn bounded_chars(raw: &str, max: usize) -> String { raw.trim().chars().take(max).collect() }
fn conflict_msg(msg: &str) -> PgRwError { PgRwError::Conflict { code: None, message: msg.into(), details: None } }
fn conflict_coded(code: &str, msg: &str) -> PgRwError {
    PgRwError::Conflict { code: Some(code.into()), message: msg.into(), details: None }
}
fn normalize_inviter_code(raw: &str) -> String {
    let s = raw.trim();
    s.strip_prefix("TS-").map_or_else(|| s.to_string(), |r| r.trim().to_string())
}

fn milestone_policy(key: &str) -> Option<(u64, &'static str)> {
    match key {
        "welcome" => Some((100, "신규 가입 웰컴")),
        "profile-complete" => Some((100, "크리에이터 프로필 완성")),
        "first-public-work" => Some((300, "첫 작품 공개")),
        "beta-feedback-accepted" => Some((150, "채택된 베타 피드백")),
        "bug-report-accepted" => Some((100, "채택된 버그 제보")),
        _ => None,
    }
}

fn milestone_credit_spec(key: &str) -> Option<(u64, &'static str)> {
    match key {
        "welcome" => Some((50, "신규 가입 첫 시작 보너스 크레딧")),
        "first-public-work" => Some((100, "첫 작품 공개 달성 보너스 크레딧")),
        "beta-feedback-accepted" => Some((100, "베타 안정성 피드백 채택 보너스 크레딧")),
        "bug-report-accepted" => Some((100, "저장·복구 버그 제보 채택 보너스 크레딧")),
        _ => None,
    }
}

fn activity_credit_spec(activity: &str, kind: Option<&str>) -> Option<(u64, &'static str, &'static str)> {
    match activity {
        "creator.work.published" if kind == Some("webtoon") => Some((50, "webtoon", "웹툰 공개 활동 보너스 크레딧")),
        "creator.work.published" => Some((30, "illustration", "그림·일러스트 공개 활동 보너스 크레딧")),
        "creator.work.created" => Some((20, "workspace", "공유 검수·파티 작업방 개설 보너스 크레딧")),
        "community.post.created" => Some((10, "post", "커뮤니티 창작글 게시 보너스 크레딧")),
        "community.comment.created" => Some((5, "comment", "작품·커뮤니티 댓글 활동 보너스 크레딧")),
        _ => None,
    }
}

fn extract_items(cur: Option<Value>) -> Vec<Value> {
    match cur {
        Some(Value::Object(mut o)) => match o.remove("items") { Some(Value::Array(a)) => a, _ => Vec::new() },
        _ => Vec::new(),
    }
}
fn push_capped(items: &mut Vec<Value>, entry: Value, cap: usize) {
    if items.len() >= cap { items.drain(0..items.len() + 1 - cap); }
    items.push(entry);
}
fn wrap_quotas(items: &[TeamQuotaAllocation]) -> Value { json!({ "items": items, "count": items.len() }) }
fn parse_quotas(cur: Option<Value>) -> Vec<TeamQuotaAllocation> {
    extract_items(cur).into_iter().filter_map(|v| serde_json::from_value(v).ok()).collect()
}
fn in_cooldown(now_ms: u64, latest_iso: Option<&str>, secs: u64) -> bool {
    secs > 0 && latest_iso.and_then(parse_iso8601_ms).and_then(|v| u64::try_from(v).ok())
        .is_some_and(|last| now_ms.saturating_sub(last) < secs * 1_000)
}

fn validate_waitlist_input(input: &Value) -> Result<(String, String), PgRwError> {
    let tt = input.get("targetType").and_then(Value::as_str).unwrap_or("");
    let tid = input.get("targetId").and_then(Value::as_str).map(str::trim).unwrap_or("");
    match tt {
        "plan" if is_membership_plan_id(tid) && tid != "free" => Ok((tt.into(), tid.into())),
        "plan" => Err(PgRwError::BadRequest("유효한 구독 등급을 선택해 주세요.".into())),
        "credit-pack" if find_credit_pack(tid).is_some() => Ok((tt.into(), tid.into())),
        "credit-pack" => Err(PgRwError::BadRequest("유효한 크레딧 팩을 선택해 주세요.".into())),
        _ => Err(PgRwError::BadRequest("사전예약 대상 유형이 올바르지 않아요.".into())),
    }
}

fn apply_waitlist_entry(cur: Option<Value>, uid: &str, tt: &str, tid: &str, at: &str) -> (Value, bool, usize) {
    let mut items = extract_items(cur);
    let dup = items.iter().any(|x| x["userId"].as_str() == Some(uid) && x["targetType"].as_str() == Some(tt) && x["targetId"].as_str() == Some(tid));
    if !dup { push_capped(&mut items, json!({ "userId": uid, "targetType": tt, "targetId": tid, "recordedAt": at }), WAITLIST_CAP); }
    let count = items.len();
    (json!({ "items": items, "count": count }), dup, count)
}

fn validate_source_ref_for_prefix(prefix_len: usize, source_ref: &str, require_non_empty: bool, msg: &str) -> Result<String, PgRwError> {
    let trimmed = source_ref.trim();
    let max_ref = super::ledger::MAX_GRANT_SOURCE_KEY_CHARS.saturating_sub(prefix_len);
    if (require_non_empty && trimmed.is_empty()) || trimmed.contains('\0') || trimmed.chars().count() > max_ref {
        return Err(PgRwError::BadRequest(msg.into()));
    }
    Ok(trimmed.to_string())
}
fn should_grant_activity_credit_bonus(client_claim: bool, ref_clean: &str, pt_res: &Value) -> bool {
    !client_claim
        && !ref_clean.is_empty()
        && pt_res.get("restricted").and_then(Value::as_bool) != Some(true)
        && pt_res.get("disabled").and_then(Value::as_bool) != Some(true)
}
fn validate_referral_ids(invitee: &str, raw_inviter: &str) -> Result<(String, String), PgRwError> {
    let inv_e = validate_actor_id(invitee, LOGIN_REQUIRED_MSG)?;
    if inv_e.chars().count() > 80 {
        return Err(PgRwError::BadRequest("유효한 동료 초대 정보를 확인해 주세요.".into()));
    }
    let inv_r = normalize_inviter_code(raw_inviter);
    if !(2..=80).contains(&inv_r.chars().count()) || inv_r.contains('\0') {
        return Err(PgRwError::BadRequest("유효한 동료 초대 코드를 입력해 주세요.".into()));
    }
    if inv_r == inv_e { return Err(PgRwError::BadRequest("본인의 초대 코드는 등록할 수 없어요.".into())); }
    Ok((inv_e, inv_r))
}

fn validate_quota_input(owner: &str, assistant: &str, limit: u64, note: Option<&Value>)
    -> Result<(String, String, String, String, String), PgRwError>
{
    let owner_id = validate_actor_id(owner, LOGIN_REQUIRED_MSG)?;
    let aid = assistant.trim();
    if !(2..=80).contains(&aid.chars().count()) || aid.contains('\0') {
        return Err(PgRwError::BadRequest("한도를 배정할 어시스턴트 식별자를 입력해 주세요.".into()));
    }
    if aid == owner_id { return Err(PgRwError::BadRequest("본인 계정에는 외주 한도를 별도 배정할 필요가 없어요.".into())); }
    if !(10..=20_000).contains(&limit) { return Err(PgRwError::BadRequest("배정 한도는 10 C 이상 20,000 C 이하 정수여야 해요.".into())); }
    let obj = note.and_then(Value::as_object);
    let pick = |k: &str, max: usize, fb: &str| obj.and_then(|m| m.get(k)).and_then(Value::as_str)
        .map(|s| bounded_chars(s, max)).filter(|s| !s.is_empty()).unwrap_or_else(|| fb.to_string());
    Ok((owner_id, aid.into(), pick("workspaceId", 80, "default-review-room"),
        pick("assistantNickname", 40, aid), pick("roleKo", 30, "선화·채색 어시스턴트")))
}

async fn load_overrides(c: &PgRwClient<'_>) -> Result<BTreeMap<String, PolicyOverrideRecord>, PgRwError> {
    let mut map = BTreeMap::new();
    for r in c.query(sql::SELECT_ACTIVE_POLICY_OVERRIDES_SQL, &[]).await.map_err(map_pg_error)? {
        map.insert(r.try_get(0).map_err(decode_err)?, PolicyOverrideRecord {
            value: r.try_get(1).map_err(decode_err)?, active: true, updated_by: None, updated_at_ms: 0,
        });
    }
    Ok(map)
}
async fn trust_restricted_tx(tx: &Transaction<'_>, uid: &str) -> Result<bool, PgRwError> {
    Ok(match tx.query_opt(sql::SELECT_MEMBER_TRUST_LEVEL_SQL, &[&uid]).await.map_err(map_pg_error)? {
        Some(r) => r.try_get::<_, Option<String>>(0).map_err(decode_err)?.as_deref() == Some("restricted"),
        None => false,
    })
}
async fn lot_exists_tx(tx: &Transaction<'_>, uid: &str, asset: &str, key: &str) -> Result<bool, PgRwError> {
    Ok(tx.query_opt(sql::SELECT_WALLET_LOT_BY_USER_ASSET_KEY_SQL, &[&uid, &asset, &key]).await.map_err(map_pg_error)?.is_some())
}
async fn pool_allows_tx(tx: &Transaction<'_>, start: &str, end: &str, add: u64) -> Result<bool, PgRwError> {
    let total: i64 = match tx.query_opt(sql::SUM_MONTHLY_ACTIVITY_CREDIT_POOL_SQL, &[&start, &end]).await.map_err(map_pg_error)? {
        Some(r) => r.try_get(0).map_err(decode_err)?, None => 0,
    };
    Ok((total.max(0) as u64).saturating_add(add) <= MONTHLY_ACTIVITY_CREDIT_POOL_CAP)
}
async fn activity_window_tx(tx: &Transaction<'_>, uid: &str, asset: &str, src: &str, start: &str, end: &str) -> Result<(u64, Option<String>), PgRwError> {
    Ok(match tx.query_opt(sql::COUNT_ACTIVITY_LOTS_IN_WINDOW_SQL, &[&uid, &asset, &src, &start, &end]).await.map_err(map_pg_error)? {
        Some(r) => (r.try_get::<_, i64>(0).map_err(decode_err)?.max(0) as u64, r.try_get(1).map_err(decode_err)?), None => (0, None),
    })
}
async fn detect_work_kind_tx(tx: &Transaction<'_>, wid: &str) -> Result<Option<&'static str>, PgRwError> {
    let Some(r) = tx.query_opt(sql::SELECT_WORK_CONTENT_KIND_SQL, &[&wid]).await.map_err(map_pg_error)? else { return Ok(None); };
    let (fmt, series, pages): (Option<String>, Option<String>, i32) = (r.try_get(0).map_err(decode_err)?, r.try_get(1).map_err(decode_err)?, r.try_get(2).map_err(decode_err)?);
    Ok(Some(if series.is_some() || (fmt.as_deref() == Some("cuttoon") && pages >= 2) { "webtoon" } else { "illustration" }))
}
async fn require_active_user_tx(
    tx: &Transaction<'_>,
    user_id: &str,
    sql_query: &str,
    err: PgRwError,
) -> Result<(), PgRwError> {
    if tx.query_opt(sql_query, &[&user_id]).await.map_err(map_pg_error)?.is_none() {
        return Err(err);
    }
    Ok(())
}
fn insert_team_quota_checked(
    items: &mut Vec<TeamQuotaAllocation>,
    rec: TeamQuotaAllocation,
) -> Result<TeamQuotaAllocation, PgRwError> {
    let owner_active = items
        .iter()
        .filter(|q| q.owner_user_id == rec.owner_user_id && q.status == "active")
        .count();
    if owner_active >= MAX_ACTIVE_TEAM_QUOTAS_PER_OWNER {
        return Err(conflict_coded(TEAM_QUOTA_OWNER_LIMIT_CODE, TEAM_QUOTA_OWNER_LIMIT_MSG));
    }
    if items.len() >= TEAM_QUOTA_CAP {
        return Err(conflict_coded(TEAM_QUOTA_CAPACITY_REACHED_CODE, TEAM_QUOTA_CAPACITY_REACHED_MSG));
    }
    let copy = rec.clone();
    items.insert(0, rec);
    Ok(copy)
}
async fn mutate_quotas_tx<R, F: FnOnce(&mut Vec<TeamQuotaAllocation>) -> Result<R, PgRwError>>(tx: &Transaction<'_>, f: F) -> Result<R, PgRwError> {
    tx.execute(sql::ADVISORY_LOCK_APP_SETTING_SQL, &[&TEAM_QUOTAS_SETTING_KEY]).await.map_err(map_pg_error)?;
    let mut items = parse_quotas(read_app_setting_json_tx(tx, TEAM_QUOTAS_SETTING_KEY).await?);
    let out = f(&mut items)?;
    write_app_setting_json_tx(tx, TEAM_QUOTAS_SETTING_KEY, &wrap_quotas(&items)).await?;
    Ok(out)
}

/// 멤버십·활동 보상 정책 카탈로그 조회 (`membership_policy_override` 활성 행 병합).
pub fn get_catalog(pool: &PgRwPool) -> Result<Value, PgRwError> {
    pool.with_query_client(|c| Box::pin(async move { Ok(policy_catalog_json(&load_overrides(&c).await?)) }))
}

/// 성장 마일스톤 평가 (비인증은 DB 미조회, 인증 시 DB 오류는 그대로 전파).
pub fn get_growth_milestones(pool: &PgRwPool, user_id: Option<&str>) -> Result<Value, PgRwError> {
    let Some(uid) = user_id.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string) else {
        return Ok(evaluate_growth_milestones_json(false, None));
    };
    let counts = pool.with_query_client(|c| Box::pin(async move {
        let Some(r) = c.query_opt(sql::SELECT_GROWTH_MILESTONE_COUNTS_SQL, &[&uid]).await.map_err(map_pg_error)? else { return Ok((0_u64, 0_u64, 0_u64)); };
        Ok((r.try_get::<_, i64>(0).map_err(decode_err)?.max(0) as u64, r.try_get::<_, i64>(1).map_err(decode_err)?.max(0) as u64, r.try_get::<_, i64>(2).map_err(decode_err)?.max(0) as u64))
    }))?;
    Ok(evaluate_growth_milestones_json(true, Some(counts)))
}

/// 과금 모드 카탈로그 조회 (`paid_operations_enabled` 읽기 실패 시 `false` 폴백, `CREDIT_PURCHASES_ENABLED=false`).
pub fn get_billing_mode(pool: &PgRwPool) -> Result<Value, PgRwError> {
    pool.with_query_client(|c| Box::pin(async move { Ok(billing_mode_catalog_json(read_paid_operations_enabled(&c, false).await?)) }))
}

/// 활동 포인트 적립(365일) + 서버 확인 시 선택적 `studio_credit` 90일 보너스 (보너스 오류 삼킴).
pub fn grant_activity_points(
    pool: &PgRwPool, user_id: &str, activity_key: &str, source_ref: &str, metadata: Option<&Value>, client_claim: bool,
) -> Result<Value, PgRwError> {
    let user = validate_actor_id(user_id, LOGIN_REQUIRED_MSG)?;
    let activity = activity_key.trim().to_string();
    if !is_activity_point_key(&activity) { return Err(PgRwError::BadRequest("지원하지 않는 포인트 활동이에요.".into())); }
    let ref_clean = validate_source_ref_for_prefix(
        "activity:".len() + activity.chars().count() + 1, source_ref, false,
        "포인트 적립 근거 식별자 길이가 올바르지 않아요.",
    )?;
    let base_meta = if client_claim { sanitize_activity_claim_metadata(metadata) } else { metadata.and_then(Value::as_object).cloned().unwrap_or_default() };
    let meta_kind = base_meta.get("contentType").or_else(|| base_meta.get("kind")).and_then(Value::as_str).filter(|k| matches!(*k, "webtoon" | "illustration")).map(str::to_string);
    let now_ms = unix_timestamp_ms();
    let (day_key, day_start_ms, day_end_ms) = kst_day_bounds(now_ms);
    let (ds_iso, de_iso) = (format_iso8601_utc(day_start_ms), format_iso8601_utc(day_end_ms));
    let pt_res = {
        let (u, act, r_id, dk, ds, de, mut meta) = (user.clone(), activity.clone(), ref_clean.clone(), day_key.clone(), ds_iso.clone(), de_iso.clone(), base_meta);
        pool.with_rw_tx(|tx| Box::pin(async move {
            tx.execute(sql::ADVISORY_LOCK_MEMBERSHIP_ACTIVITY_SQL, &[&u, &act]).await.map_err(map_pg_error)?;
            if trust_restricted_tx(tx, &u).await? { return Ok(json!({ "granted": false, "restricted": true, "activity": act, "points": 0 })); }
            if r_id.is_empty() { return Err(PgRwError::BadRequest("포인트 적립 근거 식별자가 필요해요.".into())); }
            let policy = effective_activity_policy(&act, &load_overrides(&PgRwClient::Tx(tx)).await?).ok_or_else(|| PgRwError::BadRequest("지원하지 않는 포인트 활동이에요.".into()))?;
            if client_claim && policy.claim_mode != "client" { return Err(PgRwError::Forbidden("이 활동은 서버가 확인한 경우에만 포인트를 적립해요.".into())); }
            if policy.points == 0 || policy.daily_grant_limit == 0 { return Ok(json!({ "granted": false, "disabled": true, "activity": act, "points": 0 })); }
            let (src, src_key) = (format!("activity:{act}"), format!("activity:{act}:{r_id}"));
            let account = ensure_account_tx(tx, &u, PUBLIC_WALLET_ASSET).await?;
            if tx.query_opt(sql::SELECT_WALLET_LOT_ID_BY_KEY_SQL, &[&account.id, &src_key]).await.map_err(map_pg_error)?.is_some() {
                return Ok(json!({ "granted": false, "idempotent": true, "activity": act, "points": 0, "dailyGrantLimit": policy.daily_grant_limit }));
            }
            let (count, latest) = activity_window_tx(tx, &u, PUBLIC_WALLET_ASSET, &src, &ds, &de).await?;
            if count >= policy.daily_grant_limit {
                return Ok(json!({ "granted": false, "capped": true, "activity": act, "points": 0, "dailyGrantLimit": policy.daily_grant_limit, "nextResetAt": de }));
            }
            if in_cooldown(now_ms, latest.as_deref(), policy.cooldown_seconds) {
                return Ok(json!({ "granted": false, "cooldown": true, "activity": act, "points": 0, "cooldownSeconds": policy.cooldown_seconds }));
            }
            meta.insert("activity".into(), json!(act));
            meta.insert("dayKey".into(), json!(dk));
            let expires_at = format_iso8601_utc(reward_point_expiry_ms(now_ms));
            let meta_val = Value::Object(meta);
            let g = grant_lot_tx(tx, GrantLotInput {
                user_id: &u, asset: PUBLIC_WALLET_ASSET, amount: policy.points, source: &src,
                source_key: &src_key, source_ref: Some(&r_id), expires_at: Some(&expires_at),
                reason: policy.label, metadata: &meta_val, entry_type: None,
            }).await?;
            Ok(json!({ "granted": g.granted, "lotId": g.lot_id, "accountId": g.account_id, "amount": g.amount, "activity": act, "points": if g.granted { policy.points } else { 0 }, "dailyGrantLimit": policy.daily_grant_limit, "remainingDailyGrants": policy.daily_grant_limit.saturating_sub(count + u64::from(g.granted)) }))
        }))?
    };
    if should_grant_activity_credit_bonus(client_claim, &ref_clean, &pt_res) {
        let (cycle, m_start, m_end) = kst_month_bounds(now_ms);
        let (ms_iso, me_iso) = (format_iso8601_utc(m_start), format_iso8601_utc(m_end));
        let _ = pool.with_rw_tx(|tx| Box::pin(async move {
            tx.execute(sql::ADVISORY_LOCK_ACTIVITY_CREDIT_POOL_SQL, &[&cycle]).await.map_err(map_pg_error)?;
            tx.execute(sql::ADVISORY_LOCK_MEMBERSHIP_ACTIVITY_SQL, &[&user, &activity]).await.map_err(map_pg_error)?;
            if trust_restricted_tx(tx, &user).await? { return Ok(()); }
            let detected = if activity == "creator.work.published" && meta_kind.is_none() { detect_work_kind_tx(tx, &ref_clean).await? } else { None };
            let Some((amt, kind_label, reason)) = activity_credit_spec(&activity, meta_kind.as_deref().or(detected)) else { return Ok(()); };
            let (src, sk) = (format!("activity:{activity}"), format!("activity:{activity}:{ref_clean}"));
            if !pool_allows_tx(tx, &ms_iso, &me_iso, amt).await? || lot_exists_tx(tx, &user, "studio_credit", &sk).await? { return Ok(()); }
            let (cnt, latest) = activity_window_tx(tx, &user, "studio_credit", &src, &ds_iso, &de_iso).await?;
            let cd = if activity == "creator.work.created" { 0 } else { base_activity_policy(&activity).map_or(0, |p| p.cooldown_seconds) };
            if cnt >= 1 || in_cooldown(now_ms, latest.as_deref(), cd) { return Ok(()); }
            let b_ref = if activity == "creator.work.created" { format!("{sk}:{day_key}") } else { sk.clone() };
            let expires_at = format_iso8601_utc(activity_reward_expiry_ms(now_ms));
            let meta_val = json!({ "activityKey": activity, "contentKind": kind_label, "dayKey": day_key });
            let _ = grant_lot_tx(tx, GrantLotInput {
                user_id: &user, asset: "studio_credit", amount: amt, source: &src,
                source_key: &sk, source_ref: Some(&b_ref), expires_at: Some(&expires_at),
                reason, metadata: &meta_val, entry_type: None,
            }).await?;
            Ok(())
        }));
    }
    Ok(pt_res)
}

/// 마일스톤 포인트(365일) 적립 + 해당 시 선택적 `studio_credit` 90일 보너스 (월간 풀 한도 내 best-effort).
pub fn grant_reward_milestone(pool: &PgRwPool, user_id: &str, milestone_key: &str, source_ref: &str) -> Result<Value, PgRwError> {
    let user = validate_actor_id(user_id, LOGIN_REQUIRED_MSG)?;
    let milestone = bounded_chars(milestone_key, 80);
    let (points, label) = milestone_policy(&milestone).ok_or_else(|| PgRwError::BadRequest("지원하지 않는 리워드 마일스톤이에요.".into()))?;
    let ref_clean = validate_source_ref_for_prefix(
        "activity:milestone.".len() + milestone.chars().count() + 1, source_ref, true,
        "리워드 근거 식별자가 필요하거나 너무 길어요.",
    )?;
    let now_ms = unix_timestamp_ms();
    let (restricted, res) = {
        let (u, m, r) = (user.clone(), milestone.clone(), ref_clean.clone());
        pool.with_rw_tx(|tx| Box::pin(async move {
            if trust_restricted_tx(tx, &u).await? { return Ok((true, json!({ "granted": false, "restricted": true, "milestone": m, "points": 0 }))); }
            let sk = format!("reward:{m}:{r}");
            let expires_at = format_iso8601_utc(reward_point_expiry_ms(now_ms));
            let meta_val = json!({ "milestone": m });
            let g = grant_lot_tx(tx, GrantLotInput {
                user_id: &u, asset: PUBLIC_WALLET_ASSET, amount: points, source: "event",
                source_key: &sk, source_ref: Some(&r), expires_at: Some(&expires_at),
                reason: label, metadata: &meta_val, entry_type: None,
            }).await?;
            Ok((false, json!({ "granted": g.granted, "lotId": g.lot_id, "accountId": g.account_id, "amount": g.amount })))
        }))?
    };
    if !restricted {
        if let Some((amt, reason)) = milestone_credit_spec(&milestone) {
            let (cycle, m_start, m_end) = kst_month_bounds(now_ms);
            let (ms_iso, me_iso) = (format_iso8601_utc(m_start), format_iso8601_utc(m_end));
            let (src, sk) = (format!("activity:milestone.{milestone}"), format!("activity:milestone.{milestone}:{ref_clean}"));
            let _ = pool.with_rw_tx(|tx| Box::pin(async move {
                tx.execute(sql::ADVISORY_LOCK_ACTIVITY_CREDIT_POOL_SQL, &[&cycle]).await.map_err(map_pg_error)?;
                if trust_restricted_tx(tx, &user).await? { return Ok(()); }
                if !pool_allows_tx(tx, &ms_iso, &me_iso, amt).await? || lot_exists_tx(tx, &user, "studio_credit", &sk).await? { return Ok(()); }
                let expires_at = format_iso8601_utc(activity_reward_expiry_ms(now_ms));
                let meta_val = json!({ "milestone": milestone });
                let _ = grant_lot_tx(tx, GrantLotInput {
                    user_id: &user, asset: "studio_credit", amount: amt, source: &src,
                    source_key: &sk, source_ref: Some(&ref_clean), expires_at: Some(&expires_at),
                    reason, metadata: &meta_val, entry_type: None,
                }).await?;
                Ok(())
            }));
        }
    }
    Ok(res)
}

/// 무결제 사전예약 수요 기록 (`app_setting['credit_waitlist_summary']`, advisory lock, 최대 500건).
pub fn register_waitlist_intent(pool: &PgRwPool, user_id: &str, input: &Value) -> Result<Value, PgRwError> {
    let user = validate_actor_id(user_id, LOGIN_REQUIRED_MSG)?;
    let (tt, tid) = validate_waitlist_input(input)?;
    let recorded_at = format_iso8601_utc(unix_timestamp_ms());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let (mut dup, mut count) = (false, 0_usize);
        update_app_setting_json_tx(tx, WAITLIST_SETTING_KEY, |cur| {
            let (next, d, c) = apply_waitlist_entry(cur, &user, &tt, &tid, &recorded_at);
            dup = d; count = c; Ok(next)
        }).await?;
        let target_ref = format!("{tt}:{tid}");
        log_admin_audit_tx(tx, &user, "membership_wallet.waitlist_intent", "credit_waitlist", Some(&target_ref), &json!({ "chargedKrw": 0, "alreadyRegistered": dup })).await?;
        Ok(json!({ "registered": true, "chargedKrw": 0, "targetType": tt, "targetId": tid, "alreadyRegistered": dup, "totalWaitlistCount": count, "recordedAt": recorded_at }))
    }))
}

/// 동료 초대 양방향 크레딧 보너스 (단일 TX: 초대자 존재 선검증 -> 양측 +100C -> `credit_referral_claims` 최대 1000건).
pub fn claim_referral_bonus(pool: &PgRwPool, invitee_user_id: &str, inviter_user_id: &str) -> Result<Value, PgRwError> {
    let (invitee, inviter) = validate_referral_ids(invitee_user_id, inviter_user_id)?;
    let now_ms = unix_timestamp_ms();
    let exp_ms = activity_reward_expiry_ms(now_ms);
    let (claimed_at, exp_iso) = (format_iso8601_utc(now_ms), format_iso8601_utc(exp_ms));
    let (cycle, m_start, m_end) = kst_month_bounds(now_ms);
    let (ms_iso, me_iso) = (format_iso8601_utc(m_start), format_iso8601_utc(m_end));
    pool.with_rw_tx(|tx| Box::pin(async move {
        tx.execute(sql::ADVISORY_LOCK_ACTIVITY_CREDIT_POOL_SQL, &[&cycle]).await.map_err(map_pg_error)?;
        tx.execute(sql::ADVISORY_LOCK_APP_SETTING_SQL, &[&REFERRAL_CLAIMS_SETTING_KEY]).await.map_err(map_pg_error)?;
        require_active_user_tx(
            tx,
            &invitee,
            SELECT_ACTIVE_VERIFIED_USER_SQL,
            PgRwError::Forbidden("이메일 인증이 완료된 활성 계정만 동료 초대 보너스를 받을 수 있어요.".into()),
        ).await?;
        require_active_user_tx(
            tx,
            &inviter,
            SELECT_ACTIVE_VERIFIED_USER_SQL,
            PgRwError::BadRequest("유효한 동료 초대 코드를 입력해 주세요.".into()),
        ).await?;
        if trust_restricted_tx(tx, &invitee).await? {
            return Err(PgRwError::Forbidden("이용이 제한된 계정은 동료 초대 보너스를 받을 수 없어요.".into()));
        }
        if trust_restricted_tx(tx, &inviter).await? {
            return Err(PgRwError::BadRequest("현재 보너스를 지급할 수 없는 초대 코드예요.".into()));
        }
        super::lock_wallet_reservation_pair_tx(tx, (&invitee, "studio_credit"), (&inviter, "studio_credit")).await?;
        for uid in super::sorted_user_id_pair(&invitee, &inviter) {
            tx.query_opt(sql::LOCK_WALLET_ACCOUNT_SQL, &[&uid, &"studio_credit"]).await.map_err(map_pg_error)?;
        }
        let mut items = extract_items(read_app_setting_json_tx(tx, REFERRAL_CLAIMS_SETTING_KEY).await?);
        let invitee_key = format!("activity:referral.invitee:{invitee}");
        if items.iter().any(|r| r["inviteeUserId"].as_str() == Some(invitee.as_str())) || lot_exists_tx(tx, &invitee, "studio_credit", &invitee_key).await? {
            return Err(conflict_msg("이미 동료 초대 보너스를 수령한 계정이에요."));
        }
        if !pool_allows_tx(tx, &ms_iso, &me_iso, REFERRAL_BONUS_CREDITS.saturating_mul(2)).await? {
            return Err(conflict_msg("이번 달 무상 보너스 크레딧 발행 한도가 모두 소진됐어요."));
        }
        let invitee_meta = json!({ "inviterUserId": inviter, "role": "invitee" });
        let g = grant_lot_tx(tx, GrantLotInput {
            user_id: &invitee, asset: "studio_credit", amount: REFERRAL_BONUS_CREDITS,
            source: "activity:referral.invitee", source_key: &invitee_key, source_ref: Some(&inviter),
            expires_at: Some(&exp_iso), reason: "동료 초대 합류 보너스 크레딧",
            metadata: &invitee_meta, entry_type: None,
        }).await?;
        if !g.granted { return Err(conflict_msg("이미 동료 초대 보너스를 수령한 계정이에요.")); }
        let inviter_key = format!("activity:referral.inviter:{inviter}:{invitee}");
        let inviter_meta = json!({ "inviteeUserId": invitee, "role": "inviter" });
        let inviter_grant = grant_lot_tx(tx, GrantLotInput {
            user_id: &inviter, asset: "studio_credit", amount: REFERRAL_BONUS_CREDITS,
            source: "activity:referral.inviter", source_key: &inviter_key, source_ref: Some(&invitee),
            expires_at: Some(&exp_iso), reason: "동료 초대 성사 보너스 크레딧",
            metadata: &inviter_meta, entry_type: None,
        }).await?;
        // 초대자 보너스의 lotId/accountId는 응답 계약에 포함되지 않으므로 실제 신규 지급 수량만 반영한다.
        let inviter_credits = if inviter_grant.granted { inviter_grant.amount } else { 0 };
        push_capped(&mut items, json!({ "inviteeUserId": invitee, "inviterUserId": inviter, "claimedAt": claimed_at }), REFERRAL_CLAIM_CAP);
        write_app_setting_json_tx(tx, REFERRAL_CLAIMS_SETTING_KEY, &json!({ "items": items, "count": items.len() })).await?;
        log_admin_audit_tx(tx, &invitee, "membership_wallet.referral_claim", "credit_referral", Some(&inviter), &json!({ "inviteeCredits": REFERRAL_BONUS_CREDITS, "inviterCredits": inviter_credits })).await?;
        Ok(json!({ "claimed": true, "inviteeCredits": REFERRAL_BONUS_CREDITS, "inviterCredits": inviter_credits, "inviterUserId": inviter, "expiresAt": exp_iso }))
    }))
}

/// 사용자(결재자 또는 어시스턴트)가 속한 팀 크레딧 한도 목록 조회.
pub fn list_team_quotas(pool: &PgRwPool, user_id: &str) -> Result<Vec<TeamQuotaAllocation>, PgRwError> {
    let user = validate_actor_id(user_id, LOGIN_REQUIRED_MSG)?;
    pool.with_query_client(|c| Box::pin(async move {
        let raw: Option<Value> = match c.query_opt(sql::SELECT_APP_SETTING_SQL, &[&TEAM_QUOTAS_SETTING_KEY]).await.map_err(map_pg_error)? {
            Some(r) => r.try_get(0).map_err(decode_err)?, None => None,
        };
        Ok(parse_quotas(raw).into_iter().filter(|q| q.owner_user_id == user || q.assistant_user_id == user).collect())
    }))
}

/// 팀 공용 크레딧 한도 배정 (활성 계정 검증, 자가 배정 400, 10..=20000, 계정당 활성 20건·전역 500건 무축출 409).
pub fn allocate_team_quota(pool: &PgRwPool, owner_user_id: &str, assistant_user_id: &str, credit_limit: u64, note: Option<&Value>) -> Result<TeamQuotaAllocation, PgRwError> {
    let (owner, assistant, ws, nick, role_ko) = validate_quota_input(owner_user_id, assistant_user_id, credit_limit, note)?;
    let created_at = format_iso8601_utc(unix_timestamp_ms());
    pool.with_rw_tx(|tx| Box::pin(async move {
        require_active_user_tx(
            tx,
            &owner,
            sql::SELECT_ACTIVE_USER_SQL,
            PgRwError::Forbidden("활성 상태의 계정만 팀 크레딧 한도를 배정할 수 있어요.".into()),
        ).await?;
        require_active_user_tx(
            tx,
            &assistant,
            sql::SELECT_ACTIVE_USER_SQL,
            PgRwError::BadRequest("유효한 활성 어시스턴트 계정을 찾을 수 없어요.".into()),
        ).await?;
        let rec = TeamQuotaAllocation {
            allocation_id: format!("quota-{}", random_uuid_v4()), owner_user_id: owner.clone(), workspace_id: ws.clone(),
            assistant_user_id: assistant.clone(), assistant_nickname: nick, role_ko,
            limit_credits: credit_limit, used_credits: 0, remaining_credits: credit_limit,
            status: "active".into(), created_at, revoked_at: None,
        };
        let out = mutate_quotas_tx(tx, |items| insert_team_quota_checked(items, rec)).await?;
        log_admin_audit_tx(tx, &owner, "membership_wallet.subwallet_allocate", "team_subwallet", Some(&out.allocation_id), &json!({ "assistantUserId": assistant, "workspaceId": ws, "limitCredits": credit_limit })).await?;
        Ok(out)
    }))
}

/// 어시스턴트 팀 한도 차감 (`advisory lock` 직렬화).
pub fn spend_team_quota(pool: &PgRwPool, assistant_user_id: &str, allocation_id: &str, amount: u64, _note: Option<&str>) -> Result<TeamQuotaAllocation, PgRwError> {
    let assistant = validate_actor_id(assistant_user_id, LOGIN_REQUIRED_MSG)?;
    let alloc_id = allocation_id.trim().to_string();
    if alloc_id.is_empty() || amount == 0 { return Err(PgRwError::BadRequest("차감할 크레딧 수량은 1 C 이상이어야 해요.".into())); }
    pool.with_rw_tx(|tx| Box::pin(async move {
        mutate_quotas_tx(tx, |items| {
            let q = items.iter_mut().find(|q| q.allocation_id == alloc_id).ok_or_else(|| PgRwError::BadRequest("배정된 팀 크레딧 한도를 찾을 수 없어요.".into()))?;
            if q.assistant_user_id != assistant { return Err(PgRwError::Forbidden("해당 작업방 한도를 사용할 권한이 없어요.".into())); }
            if q.status != "active" { return Err(PgRwError::Forbidden("이미 회수된 작업방 크레딧 한도예요.".into())); }
            if q.used_credits.saturating_add(amount) > q.limit_credits { return Err(PgRwError::Forbidden("배정된 회차 작업 크레딧 한도를 초과했어요.".into())); }
            q.used_credits += amount; q.remaining_credits = q.limit_credits - q.used_credits;
            Ok(q.clone())
        }).await
    }))
}

/// 팀 한도 즉시 회수 (멱등, `releasedCredits` 반환).
pub fn revoke_team_quota(pool: &PgRwPool, owner_user_id: &str, allocation_id: &str) -> Result<Value, PgRwError> {
    let owner = validate_actor_id(owner_user_id, LOGIN_REQUIRED_MSG)?;
    let alloc_id = allocation_id.trim().to_string();
    if alloc_id.is_empty() { return Err(PgRwError::BadRequest("회수할 팀 크레딧 한도를 찾을 수 없어요.".into())); }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let (out, assistant_id, released) = mutate_quotas_tx(tx, |items| {
            let q = items.iter_mut().find(|q| q.allocation_id == alloc_id).ok_or_else(|| PgRwError::BadRequest("회수할 팀 크레딧 한도를 찾을 수 없어요.".into()))?;
            if q.owner_user_id != owner { return Err(PgRwError::Forbidden("팀 한도를 배정한 결재자만 회수할 수 있어요.".into())); }
            let released = if q.status == "active" { q.remaining_credits } else { 0 };
            q.remaining_credits = 0; q.status = "revoked".into();
            if q.revoked_at.is_none() { q.revoked_at = Some(now_iso); }
            let mut val = serde_json::to_value(&*q).unwrap_or_else(|_| crate::http_types::json_empty_object());
            if let Some(obj) = val.as_object_mut() { obj.insert("releasedCredits".into(), json!(released)); }
            Ok((val, q.assistant_user_id.clone(), released))
        }).await?;
        log_admin_audit_tx(tx, &owner, "membership_wallet.subwallet_revoke", "team_subwallet", Some(&alloc_id), &json!({ "assistantUserId": assistant_id, "releasedCredits": released })).await?;
        Ok(out)
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_waitlist_referral_quota_caps_and_policies() {
        assert!(validate_waitlist_input(&json!({ "targetType": "plan", "targetId": "free" })).is_err());
        assert!(validate_waitlist_input(&json!({ "targetType": "plan", "targetId": "pro" })).is_ok());
        assert!(validate_waitlist_input(&json!({ "targetType": "credit-pack", "targetId": "bad" })).is_err());
        assert!(validate_waitlist_input(&json!({ "targetType": "credit-pack", "targetId": "credit-pack-500" })).is_ok());
        let (st, dup1, c1) = apply_waitlist_entry(None, "u1", "plan", "pro", "2026-12-27T00:00:00.000Z");
        let (mut cur, dup2, c2) = apply_waitlist_entry(Some(st), "u1", "plan", "pro", "2026-12-27T00:01:00.000Z");
        assert!(!dup1 && c1 == 1 && dup2 && c2 == 1);
        for i in 0..WAITLIST_CAP + 5 { cur = apply_waitlist_entry(Some(cur), &format!("u-{i}"), "plan", "creator", "2026-12-27T00:02:00.000Z").0; }
        assert_eq!(extract_items(Some(cur)).len(), WAITLIST_CAP);
        assert!(validate_referral_ids("u1", "TS-u1").is_err());
        assert!(validate_referral_ids("u1", "a").is_err());
        assert_eq!(validate_referral_ids("u1", "TS-u2").unwrap(), ("u1".into(), "u2".into()));
        let mut refs = Vec::new();
        for i in 0..REFERRAL_CLAIM_CAP + 3 { push_capped(&mut refs, json!({ "inviteeUserId": format!("i-{i}") }), REFERRAL_CLAIM_CAP); }
        assert_eq!(refs.len(), REFERRAL_CLAIM_CAP);
        assert_eq!(refs[0]["inviteeUserId"], "i-3");
        assert!(matches!(validate_quota_input("pd", "pd", 100, None), Err(PgRwError::BadRequest(_))));
        assert!(matches!(validate_quota_input("pd", "a1", 9, None), Err(PgRwError::BadRequest(_))));
        assert!(matches!(validate_quota_input("pd", "a1", 20_001, None), Err(PgRwError::BadRequest(_))));
        assert_eq!(validate_quota_input("pd", "a1", 500, Some(&json!({ "workspaceId": "ep-1", "assistantNickname": "민수" }))).unwrap(),
            ("pd".into(), "a1".into(), "ep-1".into(), "민수".into(), "선화·채색 어시스턴트".into()));
        assert_eq!(TEAM_QUOTA_CAP, 500);
        assert_eq!(milestone_policy("profile-complete"), Some((100, "크리에이터 프로필 완성")));
        assert_eq!(milestone_policy("welcome"), Some((100, "신규 가입 웰컴")));
        assert_eq!(milestone_policy("first-public-work"), Some((300, "첫 작품 공개")));
        assert_eq!((milestone_credit_spec("welcome").map(|s| s.0), milestone_credit_spec("first-public-work").map(|s| s.0), milestone_credit_spec("profile-complete")), (Some(50), Some(100), None));
        assert_eq!((activity_credit_spec("creator.work.published", Some("webtoon")).map(|s| s.0), activity_credit_spec("creator.work.published", Some("illustration")).map(|s| s.0), activity_credit_spec("fortune.used", None)), (Some(50), Some(30), None));
        assert!(base_activity_policy("playground.used").is_some_and(|p| p.claim_mode == "client"));
        assert!(!should_grant_activity_credit_bonus(false, "r1", &json!({ "granted": false, "restricted": true })));
        assert!(!should_grant_activity_credit_bonus(false, "r1", &json!({ "granted": false, "disabled": true })));
        assert!(!should_grant_activity_credit_bonus(true, "r1", &json!({ "granted": true })));
        assert!(!should_grant_activity_credit_bonus(false, "", &json!({ "granted": true })));
        assert!(should_grant_activity_credit_bonus(false, "r1", &json!({ "granted": true })));
        assert!(should_grant_activity_credit_bonus(false, "r1", &json!({ "granted": false, "capped": true })));
        assert!(validate_referral_ids(&"u".repeat(81), "inviter-1").is_err());
        let (ie, ir) = validate_referral_ids(&"e".repeat(80), &"r".repeat(80)).unwrap();
        assert!(format!("activity:referral.inviter:{ir}:{ie}").chars().count() <= super::super::ledger::MAX_GRANT_SOURCE_KEY_CHARS);
        assert!(validate_source_ref_for_prefix("activity:community.comment.created:".len(), &"x".repeat(160), true, "err").is_err());
        assert!(validate_source_ref_for_prefix("activity:milestone.beta-feedback-accepted:".len(), &"x".repeat(152), true, "err").is_ok());
        assert!(validate_source_ref_for_prefix("activity:milestone.beta-feedback-accepted:".len(), &"x".repeat(153), true, "err").is_err());
        assert!(sql::SELECT_ACTIVE_USER_SQL.contains(r#"AND "status" = 'active'"#));
        assert!(SELECT_ACTIVE_VERIFIED_USER_SQL.contains(r#""status" = 'active'"#));
        assert!(SELECT_ACTIVE_VERIFIED_USER_SQL.contains(r#""emailVerified" IS NOT NULL"#));
    }

    fn sample_quota(id: &str, owner: &str, assistant: &str, status: &str) -> TeamQuotaAllocation {
        TeamQuotaAllocation {
            allocation_id: id.into(),
            owner_user_id: owner.into(),
            workspace_id: "ws-1".into(),
            assistant_user_id: assistant.into(),
            assistant_nickname: "보조".into(),
            role_ko: "선화·채색 어시스턴트".into(),
            limit_credits: 100,
            used_credits: 0,
            remaining_credits: if status == "active" { 100 } else { 0 },
            status: status.into(),
            created_at: "2026-12-27T00:00:00.000Z".into(),
            revoked_at: (status != "active").then(|| "2026-12-27T00:01:00.000Z".into()),
        }
    }

    #[test]
    fn enforces_team_quota_caps_without_eviction_and_propagates_milestone_errors() {
        let mut items: Vec<TeamQuotaAllocation> = (0..MAX_ACTIVE_TEAM_QUOTAS_PER_OWNER)
            .map(|i| sample_quota(&format!("q-{i}"), "owner-1", &format!("a-{i}"), "active"))
            .collect();
        let owner_err = insert_team_quota_checked(&mut items, sample_quota("q-over", "owner-1", "a-over", "active"))
            .unwrap_err();
        assert_eq!(items.len(), MAX_ACTIVE_TEAM_QUOTAS_PER_OWNER);
        assert!(matches!(
            &owner_err,
            PgRwError::Conflict { code: Some(c), .. } if c == TEAM_QUOTA_OWNER_LIMIT_CODE
        ));
        assert!(insert_team_quota_checked(&mut items, sample_quota("q-other", "owner-2", "a-x", "active")).is_ok());
        assert_eq!(items.len(), MAX_ACTIVE_TEAM_QUOTAS_PER_OWNER + 1);

        let mut with_revoked: Vec<TeamQuotaAllocation> = (0..MAX_ACTIVE_TEAM_QUOTAS_PER_OWNER - 1)
            .map(|i| sample_quota(&format!("r-act-{i}"), "owner-r", &format!("a-{i}"), "active"))
            .collect();
        with_revoked.push(sample_quota("r-rev", "owner-r", "a-rev", "revoked"));
        assert!(insert_team_quota_checked(&mut with_revoked, sample_quota("r-last", "owner-r", "a-last", "active")).is_ok());
        assert_eq!(with_revoked.len(), MAX_ACTIVE_TEAM_QUOTAS_PER_OWNER + 1);

        let mut full: Vec<TeamQuotaAllocation> = (0..TEAM_QUOTA_CAP)
            .map(|i| sample_quota(&format!("g-{i}"), &format!("owner-{i}"), "a-1", "active"))
            .collect();
        let first_id = full[0].allocation_id.clone();
        let last_id = full[TEAM_QUOTA_CAP - 1].allocation_id.clone();
        let cap_err = insert_team_quota_checked(&mut full, sample_quota("g-new", "owner-new", "a-1", "active"))
            .unwrap_err();
        assert_eq!(full.len(), TEAM_QUOTA_CAP);
        assert_eq!(full[0].allocation_id, first_id);
        assert_eq!(full[TEAM_QUOTA_CAP - 1].allocation_id, last_id);
        assert!(matches!(
            &cap_err,
            PgRwError::Conflict { code: Some(c), message, .. }
                if c == TEAM_QUOTA_CAPACITY_REACHED_CODE && message == TEAM_QUOTA_CAPACITY_REACHED_MSG
        ));

        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        drop(listener);
        let pool = PgRwPool::from_settings(&crate::pg_read::PgReadSettings {
            dsn: format!("postgres://mw:secret@127.0.0.1:{port}/toonstudio?sslmode=disable"),
            max_size: 1,
            connection_mode: crate::pg_tls::PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .expect("closed pool");
        assert!(get_growth_milestones(&pool, None).is_ok());
        assert!(matches!(get_growth_milestones(&pool, Some("u-1")), Err(PgRwError::Unavailable(_))));
    }
}
