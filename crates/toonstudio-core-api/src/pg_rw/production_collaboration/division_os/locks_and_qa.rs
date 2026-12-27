#![forbid(unsafe_code)]
//! 산업형 분업 OS(`0133`) 바이너리 잠금·QA 검수·정산 원장 PG17 직접 저장소.

use serde_json::{json, Value};
use tokio_postgres::types::ToSql;
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::pg_rw::production_collaboration::division_os::{
    decode_err, is_done_status, map_pg_err, resolve_actor_access_tx, slice_from_row,
    valid_asset_key, BAD_REQ_MSG, QA_VERDICTS, ROLE_CODES, SETTLEMENT_MODELS,
};
use crate::pg_rw::{PgRwError, PgRwPool};

const SLICE_NOT_FOUND_MSG: &str = "컷 슬라이스를 찾을 수 없어요.";

const LOCK_BINARY_KEY_SQL: &str = "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-binary-lock:' || $1::text, 0))";
const LOCK_ROYALTY_EPISODE_SQL: &str = "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-royalty-ledger:' || $1::text || ':' || $2::text, 0))";
const LOCK_SLICE_BY_ID_SQL: &str = r#"SELECT id::text, status::text, project_id::text, episode_id::text
FROM public.production_cut_slice
WHERE id = $1::text AND project_id = $2::text
FOR UPDATE"#;
const LOCK_BINARY_FOR_UPDATE_SQL: &str = r#"SELECT asset_key::text, project_id::text, holder_user_id::text,
  lock_reason::text,
  to_char((locked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_binary_lock
WHERE asset_key = $1::text
FOR UPDATE"#;
const GET_BINARY_LOCK_RO_SQL: &str = r#"SELECT asset_key::text, project_id::text, holder_user_id::text,
  lock_reason::text,
  to_char((locked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_binary_lock
WHERE asset_key = $1::text
LIMIT 1"#;
const UPSERT_BINARY_LOCK_SQL: &str = r#"INSERT INTO public.production_binary_lock
  (asset_key, project_id, holder_user_id, lock_reason, locked_at, expires_at)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text::timestamptz, $6::text::timestamptz)
ON CONFLICT (asset_key) DO UPDATE SET
  project_id = EXCLUDED.project_id,
  holder_user_id = EXCLUDED.holder_user_id,
  lock_reason = EXCLUDED.lock_reason,
  locked_at = EXCLUDED.locked_at,
  expires_at = EXCLUDED.expires_at
RETURNING asset_key::text, project_id::text, holder_user_id::text,
  lock_reason::text,
  to_char((locked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const DELETE_BINARY_LOCK_SQL: &str = r#"DELETE FROM public.production_binary_lock
WHERE asset_key = $1::text
  AND project_id = $2::text
  AND (
    holder_user_id = $3::text
    OR ($4::boolean AND expires_at > $5::text::timestamptz)
    OR ($6::boolean AND expires_at <= $5::text::timestamptz)
  )
RETURNING asset_key::text"#;
const COUNT_ACTIVE_LOCKS_SQL: &str = r#"SELECT count(*)::bigint
FROM public.production_binary_lock
WHERE project_id = $1::text AND expires_at > $2::text::timestamptz"#;
const INSERT_QA_INSPECTION_SQL: &str = r#"INSERT INTO public.production_qa_inspection
  (id, cut_slice_id, revision_hash, palette_drift_max, line_width_cv,
   mobile_375_ok, rights_bom_ok, redline_strokes, verdict, reviewer_user_id, created_at)
VALUES ($1::text, $2::text, $3::text, $4::double precision, $5::double precision,
        $6::boolean, $7::boolean, $8::jsonb, $9::text, $10::text, $11::text::timestamptz)
RETURNING id::text, cut_slice_id::text, revision_hash::text, palette_drift_max, line_width_cv,
  mobile_375_ok, rights_bom_ok, redline_strokes, verdict::text, reviewer_user_id::text,
  to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_SLICE_AFTER_QA_SQL: &str = r#"UPDATE public.production_cut_slice
SET status = $3::text, latest_rev_hash = $4::text, updated_at = $5::text::timestamptz
WHERE id = $1::text AND project_id = $2::text
RETURNING id::text, project_id::text, episode_id::text, stage_code::text,
  cut_start, cut_end, allowed_folders, assignee_user_id::text, status::text,
  CASE WHEN lease_expires_at IS NULL THEN NULL ELSE to_char((lease_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  latest_rev_hash::text,
  CASE WHEN due_at IS NULL THEN NULL ELSE to_char((due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LOCK_ROYALTY_ROW_SQL: &str = r#"SELECT id::text, approved_cuts, base_amount_krw, mg_balance_krw
FROM public.production_royalty_ledger
WHERE project_id = $1::text AND episode_id = $2::text AND payee_user_id = $3::text AND role_code = $4::text
LIMIT 1
FOR UPDATE"#;
const UPDATE_ROYALTY_ROW_SQL: &str = r#"UPDATE public.production_royalty_ledger
SET settlement_model = $2::text, approved_cuts = $3::integer, base_amount_krw = $4::bigint,
    royalty_bps = $5::integer, mg_balance_krw = $6::bigint
WHERE id = $1::text
RETURNING id::text, project_id::text, episode_id::text, payee_user_id::text, role_code::text,
  settlement_model::text, approved_cuts, base_amount_krw, royalty_bps, mg_balance_krw, status::text,
  CASE WHEN settled_at IS NULL THEN NULL ELSE to_char((settled_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END"#;
const INSERT_ROYALTY_ROW_SQL: &str = r#"INSERT INTO public.production_royalty_ledger
  (id, project_id, episode_id, payee_user_id, role_code, settlement_model,
   approved_cuts, base_amount_krw, royalty_bps, mg_balance_krw, status, settled_at)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text,
        $7::integer, $8::bigint, $9::integer, $10::bigint, 'accruing', NULL)
RETURNING id::text, project_id::text, episode_id::text, payee_user_id::text, role_code::text,
  settlement_model::text, approved_cuts, base_amount_krw, royalty_bps, mg_balance_krw, status::text,
  CASE WHEN settled_at IS NULL THEN NULL ELSE to_char((settled_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END"#;
const LIST_PROJECT_ROYALTY_LEDGER_SQL: &str = r#"SELECT id::text, project_id::text, episode_id::text,
  payee_user_id::text, role_code::text, settlement_model::text, approved_cuts,
  base_amount_krw, royalty_bps, mg_balance_krw, status::text,
  CASE WHEN settled_at IS NULL THEN NULL ELSE to_char((settled_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
FROM public.production_royalty_ledger
WHERE project_id = $1::text
  AND ($2::text IS NULL OR episode_id = $2::text)
  AND ($3::text IS NULL OR payee_user_id = $3::text)
  AND ($4::text IS NULL OR settlement_model = $4::text)
ORDER BY episode_id ASC, payee_user_id ASC, role_code ASC"#;

#[derive(Debug, Clone)]
pub struct AcquireBinaryLockInput {
    pub project_id: String,
    pub asset_key: String,
    pub holder_user_id: String,
    pub lock_reason: String,
    pub ttl_minutes: i64,
    pub force_takeover: bool,
    pub now_ms: u64,
}

#[derive(Debug, Clone)]
pub struct ReleaseBinaryLockInput {
    pub actor_user_id: String,
    pub project_id: String,
    pub asset_key: String,
    pub force_opt: Option<bool>,
    pub now_ms: u64,
}

#[derive(Debug, Clone)]
pub struct QaLedgerAccrualInput {
    pub ledger_id: String,
    pub project_id: String,
    pub episode_id: String,
    pub payee_user_id: String,
    pub role_code: String,
    pub settlement_model: String,
    pub cuts_added: i32,
    pub base_amount_added_krw: i64,
    pub flat_amount_krw: Option<i64>,
    pub royalty_bps: i32,
    pub mg_advance_krw: i64,
}

#[derive(Debug, Clone)]
pub struct RecordQaInspectionInput {
    pub inspection_id: String,
    pub project_id: String,
    pub slice_id: String,
    pub revision_hash: String,
    pub palette_drift_max: f64,
    pub line_width_cv: f64,
    pub mobile_375_ok: bool,
    pub rights_bom_ok: bool,
    pub redline_strokes: Value,
    pub verdict: String,
    pub reviewer_user_id: String,
    pub now_iso: String,
    pub accrual: Option<QaLedgerAccrualInput>,
}

#[derive(Debug, Clone, Default)]
pub struct RoyaltyLedgerFilter {
    pub project_id: String,
    pub episode_id: Option<String>,
    pub payee_user_id: Option<String>,
    pub settlement_model: Option<String>,
}

fn lock_from_row(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "assetKey": row.try_get::<_, String>(0).map_err(decode_err)?,
        "projectId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "holderUserId": row.try_get::<_, String>(2).map_err(decode_err)?,
        "lockReason": row.try_get::<_, String>(3).map_err(decode_err)?,
        "lockedAt": row.try_get::<_, String>(4).map_err(decode_err)?,
        "expiresAt": row.try_get::<_, String>(5).map_err(decode_err)?,
    }))
}

fn inspection_from_row(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "cutSliceId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "revisionHash": row.try_get::<_, String>(2).map_err(decode_err)?,
        "paletteDriftMax": row.try_get::<_, f64>(3).map_err(decode_err)?,
        "lineWidthCv": row.try_get::<_, f64>(4).map_err(decode_err)?,
        "mobile375Ok": row.try_get::<_, bool>(5).map_err(decode_err)?,
        "rightsBomOk": row.try_get::<_, bool>(6).map_err(decode_err)?,
        "redlineStrokes": row.try_get::<_, Value>(7).map_err(decode_err)?,
        "verdict": row.try_get::<_, String>(8).map_err(decode_err)?,
        "reviewerUserId": row.try_get::<_, String>(9).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(10).map_err(decode_err)?,
    }))
}

fn royalty_from_row(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "projectId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "episodeId": row.try_get::<_, String>(2).map_err(decode_err)?,
        "payeeUserId": row.try_get::<_, String>(3).map_err(decode_err)?,
        "roleCode": row.try_get::<_, String>(4).map_err(decode_err)?,
        "settlementModel": row.try_get::<_, String>(5).map_err(decode_err)?,
        "approvedCuts": row.try_get::<_, i32>(6).map_err(decode_err)?,
        "baseAmountKrw": row.try_get::<_, i64>(7).map_err(decode_err)?,
        "royaltyBps": row.try_get::<_, i32>(8).map_err(decode_err)?,
        "mgBalanceKrw": row.try_get::<_, i64>(9).map_err(decode_err)?,
        "status": row.try_get::<_, String>(10).map_err(decode_err)?,
        "settledAt": row.try_get::<_, Option<String>>(11).map_err(decode_err)?,
    }))
}

pub fn acquire_binary_lock(pool: &PgRwPool, input: AcquireBinaryLockInput) -> Result<Value, PgRwError> {
    let key = valid_asset_key(&input.asset_key)?;
    if !(5..=1_440).contains(&input.ttl_minutes) || input.lock_reason.trim().is_empty() || input.lock_reason.chars().count() > 500 {
        return Err(PgRwError::BadRequest("잠금 사유 또는 TTL이 올바르지 않아요.".into()));
    }
    let locked_at = format_iso8601_utc(input.now_ms);
    let expires_at = format_iso8601_utc(input.now_ms.saturating_add((input.ttl_minutes as u64) * 60_000));
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let access = resolve_actor_access_tx(tx, &input.holder_user_id, &input.project_id).await?;
            if !access.edit {
                return Err(PgRwError::Forbidden("바이너리 소재 체크아웃은 편집 권한이 필요해요.".into()));
            }
            let can_force_takeover = access.is_pd;
            tx.execute(LOCK_BINARY_KEY_SQL, &[&key]).await.map_err(map_pg_err)?;
            let mut renewed = false;
            let mut evicted: Option<String> = None;
            let mut expired: Option<String> = None;
            if let Some(ex) = tx.query_opt(LOCK_BINARY_FOR_UPDATE_SQL, &[&key]).await.map_err(map_pg_err)? {
                let ex_project: String = ex.try_get(1).map_err(decode_err)?;
                let ex_holder: String = ex.try_get(2).map_err(decode_err)?;
                let ex_reason: String = ex.try_get(3).map_err(decode_err)?;
                let ex_expires_iso: String = ex.try_get(5).map_err(decode_err)?;
                let ex_expires_ms = parse_iso8601_ms(&ex_expires_iso).unwrap_or(0);
                if ex_expires_ms <= input.now_ms as i64 {
                    expired = (ex_project == input.project_id).then_some(ex_holder);
                } else if ex_project != input.project_id {
                    return Err(PgRwError::Conflict {
                        code: Some("binary_lock_conflict".into()),
                        message: "다른 작업자가 해당 바이너리 소재를 단독 체크아웃 중이에요.".into(),
                        details: Some(json!({ "assetKey": key })),
                    });
                } else if ex_holder == input.holder_user_id {
                    renewed = true;
                } else if input.force_takeover {
                    if !can_force_takeover {
                        return Err(PgRwError::Forbidden("활성 잠금 강제 회수는 PD 권한이 필요해요.".into()));
                    }
                    evicted = Some(ex_holder);
                } else {
                    return Err(PgRwError::Conflict {
                        code: Some("binary_lock_conflict".into()),
                        message: "다른 작업자가 해당 바이너리 소재를 단독 체크아웃 중이에요.".into(),
                        details: Some(json!({
                            "assetKey": key, "holderUserId": ex_holder,
                            "lockReason": ex_reason, "expiresAt": ex_expires_iso,
                        })),
                    });
                }
            }
            let params: [&(dyn ToSql + Sync); 6] = [
                &key, &input.project_id, &input.holder_user_id,
                &input.lock_reason, &locked_at, &expires_at,
            ];
            let saved = tx.query_one(UPSERT_BINARY_LOCK_SQL, &params).await.map_err(map_pg_err)?;
            Ok(json!({
                "lock": lock_from_row(&saved)?,
                "renewed": renewed,
                "evictedPreviousHolder": evicted,
                "expiredPreviousHolder": expired,
            }))
        })
    })
}

pub fn get_binary_lock(pool: &PgRwPool, asset_key: &str) -> Result<Option<Value>, PgRwError> {
    let key = valid_asset_key(asset_key)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            client.query_opt(GET_BINARY_LOCK_RO_SQL, &[&key]).await.map_err(map_pg_err)?.as_ref().map(lock_from_row).transpose()
        })
    })
}

pub fn release_binary_lock(
    pool: &PgRwPool,
    input: ReleaseBinaryLockInput,
) -> Result<Option<Value>, PgRwError> {
    let key = valid_asset_key(&input.asset_key)?;
    let now_iso = format_iso8601_utc(input.now_ms);
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let access = resolve_actor_access_tx(tx, &input.actor_user_id, &input.project_id).await?;
            tx.execute(LOCK_BINARY_KEY_SQL, &[&key]).await.map_err(map_pg_err)?;
            let Some(ex) = tx.query_opt(LOCK_BINARY_FOR_UPDATE_SQL, &[&key]).await.map_err(map_pg_err)? else {
                return Ok(None);
            };
            let ex_project: String = ex.try_get(1).map_err(decode_err)?;
            if ex_project != input.project_id {
                return Ok(None);
            }
            let ex_holder: String = ex.try_get(2).map_err(decode_err)?;
            let ex_expires_iso: String = ex.try_get(5).map_err(decode_err)?;
            let is_holder = ex_holder == input.actor_user_id;
            let is_expired = parse_iso8601_ms(&ex_expires_iso).is_some_and(|ms| ms <= input.now_ms as i64);
            let can_force_active = access.is_pd && input.force_opt != Some(false);
            let can_reclaim_expired = access.edit || access.is_pd || access.is_ad;
            if !is_holder {
                if is_expired {
                    if !can_reclaim_expired {
                        return Err(PgRwError::Forbidden("만료된 잠금 정리는 프로젝트 편집 권한이 필요해요.".into()));
                    }
                } else if !access.is_pd {
                    return Err(PgRwError::Forbidden("다른 작업자가 보유 중인 잠금은 본인 또는 PD만 회수할 수 있어요.".into()));
                } else if input.force_opt == Some(false) {
                    return Err(PgRwError::Conflict {
                        code: Some("binary_lock_force_required".into()),
                        message: "타인의 활성 잠금을 해제하려면 force=true 옵션을 허용해야 해요.".into(),
                        details: Some(json!({ "holderUserId": ex_holder })),
                    });
                }
            }
            let params: [&(dyn ToSql + Sync); 6] = [
                &key, &input.project_id, &input.actor_user_id,
                &can_force_active, &now_iso, &can_reclaim_expired,
            ];
            let Some(deleted) = tx.query_opt(DELETE_BINARY_LOCK_SQL, &params).await.map_err(map_pg_err)? else {
                return Ok(None);
            };
            let deleted_key: String = deleted.try_get(0).map_err(decode_err)?;
            Ok(Some(json!({
                "released": true,
                "assetKey": deleted_key,
                "projectId": ex_project,
                "previousHolderUserId": ex_holder,
                "forcedByPd": !is_holder && !is_expired && access.is_pd,
                "expiredReclaim": !is_holder && is_expired,
                "releasedAt": now_iso,
            })))
        })
    })
}

pub fn record_qa_inspection_and_accrue_ledger(
    pool: &PgRwPool,
    input: RecordQaInspectionInput,
) -> Result<Value, PgRwError> {
    if !QA_VERDICTS.contains(&input.verdict.as_str()) {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    if input.verdict == "approved" && !input.rights_bom_ok {
        return Err(PgRwError::BadRequest("rights_bom_approval_blocked: Rights BOM 미통과 슬라이스는 승인할 수 없어요.".into()));
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let access = resolve_actor_access_tx(tx, &input.reviewer_user_id, &input.project_id).await?;
            if !access.is_ad && !access.is_pd {
                return Err(PgRwError::Forbidden("AD 5종 자동 검수 저장은 AD 또는 PD 권한이 필요해요.".into()));
            }
            let ex_row = tx
                .query_opt(LOCK_SLICE_BY_ID_SQL, &[&input.slice_id, &input.project_id])
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::NotFound(SLICE_NOT_FOUND_MSG.into()))?;
            let prev_status: String = ex_row.try_get(1).map_err(decode_err)?;
            let slice_episode_id: String = ex_row.try_get(3).map_err(decode_err)?;
            let was_already_approved = is_done_status(&prev_status);
            let next_slice_status = match input.verdict.as_str() {
                "approved" => if prev_status == "stitched" { "stitched" } else { "approved" },
                "conditional" => "in_qa",
                _ => "retake",
            };
            if let Some(ref acc) = input.accrual {
                if acc.project_id != input.project_id || acc.episode_id != slice_episode_id {
                    return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
                }
            }

            let qa_params: [&(dyn ToSql + Sync); 11] = [
                &input.inspection_id, &input.slice_id, &input.revision_hash,
                &input.palette_drift_max, &input.line_width_cv,
                &input.mobile_375_ok, &input.rights_bom_ok, &input.redline_strokes,
                &input.verdict, &input.reviewer_user_id, &input.now_iso,
            ];
            let qa_row = tx.query_one(INSERT_QA_INSPECTION_SQL, &qa_params).await.map_err(map_pg_err)?;
            let slice_row = tx
                .query_one(UPDATE_SLICE_AFTER_QA_SQL, &[&input.slice_id, &input.project_id, &next_slice_status, &input.revision_hash, &input.now_iso])
                .await
                .map_err(map_pg_err)?;

            let mut ledger_entry = Value::Null;
            let mut ledger_accrued = false;
            if input.verdict == "approved" && !was_already_approved {
                if let Some(acc) = input.accrual {
                    if !ROLE_CODES.contains(&acc.role_code.as_str()) || !SETTLEMENT_MODELS.contains(&acc.settlement_model.as_str()) {
                        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
                    }
                    tx.execute(LOCK_ROYALTY_EPISODE_SQL, &[&acc.project_id, &acc.episode_id]).await.map_err(map_pg_err)?;
                    let row = if let Some(cur) = tx
                        .query_opt(LOCK_ROYALTY_ROW_SQL, &[&acc.project_id, &acc.episode_id, &acc.payee_user_id, &acc.role_code])
                        .await
                        .map_err(map_pg_err)?
                    {
                        let cur_id: String = cur.try_get(0).map_err(decode_err)?;
                        let cur_cuts: i32 = cur.try_get(1).map_err(decode_err)?;
                        let cur_base: i64 = cur.try_get(2).map_err(decode_err)?;
                        let cur_mg: i64 = cur.try_get(3).map_err(decode_err)?;
                        let next_base = if acc.settlement_model == "flat" {
                            acc.flat_amount_krw.unwrap_or(cur_base)
                        } else {
                            cur_base.saturating_add(acc.base_amount_added_krw)
                        };
                        let next_cuts = cur_cuts.saturating_add(acc.cuts_added);
                        let next_mg = cur_mg.saturating_add(acc.mg_advance_krw);
                        tx.query_one(
                            UPDATE_ROYALTY_ROW_SQL,
                            &[&cur_id, &acc.settlement_model, &next_cuts, &next_base, &acc.royalty_bps, &next_mg],
                        )
                        .await
                        .map_err(map_pg_err)?
                    } else {
                        let initial_base = if acc.settlement_model == "flat" {
                            acc.flat_amount_krw.unwrap_or(acc.base_amount_added_krw)
                        } else {
                            acc.base_amount_added_krw
                        };
                        let params: [&(dyn ToSql + Sync); 10] = [
                            &acc.ledger_id, &acc.project_id, &acc.episode_id, &acc.payee_user_id,
                            &acc.role_code, &acc.settlement_model, &acc.cuts_added, &initial_base,
                            &acc.royalty_bps, &acc.mg_advance_krw,
                        ];
                        tx.query_one(INSERT_ROYALTY_ROW_SQL, &params).await.map_err(map_pg_err)?
                    };
                    ledger_entry = royalty_from_row(&row)?;
                    ledger_accrued = true;
                }
            }
            Ok(json!({
                "inspection": inspection_from_row(&qa_row)?,
                "slice": slice_from_row(&slice_row)?,
                "ledgerEntry": ledger_entry,
                "ledgerAccrued": ledger_accrued,
            }))
        })
    })
}

pub fn count_active_locks(pool: &PgRwPool, project_id: &str, as_of_iso: Option<&str>) -> Result<i64, PgRwError> {
    let pid = project_id.to_string();
    let ts = match as_of_iso {
        Some(raw) if parse_iso8601_ms(raw).is_some() => raw.to_string(),
        Some(_) => return Err(PgRwError::BadRequest(BAD_REQ_MSG.into())),
        None => format_iso8601_utc(unix_timestamp_ms()),
    };
    pool.with_query_client(|client| {
        Box::pin(async move {
            client
                .query_opt(COUNT_ACTIVE_LOCKS_SQL, &[&pid, &ts])
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::Unavailable(crate::pg_rw::production_collaboration::division_os::UNAVAILABLE_MSG.into()))?
                .try_get(0)
                .map_err(decode_err)
        })
    })
}

pub fn list_project_royalty_ledger(pool: &PgRwPool, filter: RoyaltyLedgerFilter) -> Result<Vec<Value>, PgRwError> {
    if let Some(ref m) = filter.settlement_model {
        if !SETTLEMENT_MODELS.contains(&m.as_str()) {
            return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
        }
    }
    pool.with_query_client(|client| {
        Box::pin(async move {
            let params: [&(dyn ToSql + Sync); 4] = [
                &filter.project_id, &filter.episode_id, &filter.payee_user_id, &filter.settlement_model,
            ];
            client.query(LIST_PROJECT_ROYALTY_LEDGER_SQL, &params).await.map_err(map_pg_err)?.iter().map(royalty_from_row).collect()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::production_collaboration::division_os::assert_sequential_placeholders;

    const READ_ONLY_SQL: &[&str] = &[
        GET_BINARY_LOCK_RO_SQL, COUNT_ACTIVE_LOCKS_SQL, LIST_PROJECT_ROYALTY_LEDGER_SQL,
    ];
    const WRITE_SQL: &[&str] = &[
        LOCK_BINARY_KEY_SQL, LOCK_ROYALTY_EPISODE_SQL, LOCK_SLICE_BY_ID_SQL,
        LOCK_BINARY_FOR_UPDATE_SQL, UPSERT_BINARY_LOCK_SQL, DELETE_BINARY_LOCK_SQL,
        INSERT_QA_INSPECTION_SQL, UPDATE_SLICE_AFTER_QA_SQL, LOCK_ROYALTY_ROW_SQL,
        UPDATE_ROYALTY_ROW_SQL, INSERT_ROYALTY_ROW_SQL,
    ];

    #[test]
    fn locks_and_qa_sql_hygiene_and_advisory_locks() {
        let forbidden_ddl = ["CREATE TABLE", "CREATE INDEX", "ALTER TABLE", "DROP TABLE", "DROP TRIGGER", "TRUNCATE", "REVOKE ", "GRANT "];
        let ro_forbidden = ["FOR UPDATE", "FOR SHARE", "PG_ADVISORY_XACT_LOCK", "INSERT ", "UPDATE ", "DELETE "];
        for sql in READ_ONLY_SQL.iter().chain(WRITE_SQL.iter()) {
            let up = sql.to_ascii_uppercase();
            for pat in forbidden_ddl { assert!(!up.contains(pat), "DDL {pat} found in {sql}"); }
            assert_sequential_placeholders(sql);
        }
        for sql in READ_ONLY_SQL {
            let up = sql.to_ascii_uppercase();
            for pat in ro_forbidden { assert!(!up.contains(pat), "RO query contains {pat}: {sql}"); }
            let lower = sql.to_ascii_lowercase();
            assert!(!lower.contains("password") && !lower.contains("secret") && !lower.contains("token"));
        }
        assert!(LOCK_BINARY_KEY_SQL.contains("pg_advisory_xact_lock"));
        assert!(LOCK_ROYALTY_EPISODE_SQL.contains("pg_advisory_xact_lock"));
    }
}
