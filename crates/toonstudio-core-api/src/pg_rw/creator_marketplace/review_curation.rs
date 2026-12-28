#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 스태프 후기 큐레이션(0162, 2개 라우트) PG17 직접 읽기/쓰기 저장소.
//!
//! - `public.creator_marketplace_review_curation` 및
//!   `public.creator_marketplace_review_curation_audit`:
//!   **RLS ON, 정책 0개, `PUBLIC`/`anon`/`authenticated` `REVOKE ALL`**.
//!   런타임 DDL 없이 서버 권한 DB 롤에서만 접근한다.
//! - 두 테이블의 시각 컬럼(`updatedAt`, `createdAt`)은 **`timestamptz(3)`**이다:
//!   쓰기는 `now()`, 읽기는 `to_char((col AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`.
//! - `creator_marketplace_review_curation_audit`는 불변 append-only 감사 원장이다
//!   (트리거 `market_review_curation_audit_immutable`가 UPDATE/DELETE/TRUNCATE를 ERRCODE `55000`으로 차단).
//!   이 모듈은 감사 테이블에 `INSERT` 외 어떤 변경 SQL도 포함하지 않으며, 감사 실패는 상태 변경까지 롤백한다.
//! - **조회 주의:** NestJS `get()`은 `FOR SHARE`를 쓰지만, 이 저장소의 RO 경로(`get_review_curation`,
//!   `load_public_curations`)는 읽기 전용 풀/복제본 안전을 위해 무잠금 `with_query_client`를 사용한다.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};
use tokio_postgres::types::FromSql;
use tokio_postgres::{Error as PgError, Row};

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const SOCIAL_THREAD_PREFIX: &str = "toonspectrum:market-package:";
pub const CURATION_THREAD_PATTERN: &str = "toonspectrum:market-package:%";
pub const CURATION_PLACEMENTS: [&str; 3] = ["featured", "normal", "deprioritized"];
pub const CURATION_REVIEW_ID_MAX_CHARS: usize = 200;
pub const CURATION_REASON_MAX_CHARS: usize = 1_000;
pub const CURATION_MAX_REVISION: i32 = 2_147_483_647;
pub const CURATION_MAX_BATCH_IDS: usize = 500;

pub const ERR_CURATION_FORBIDDEN: &str = "market_review_curation_forbidden";
pub const ERR_CURATION_INVALID_ID: &str = "market_review_curation_invalid_id";
pub const ERR_CURATION_INVALID_INPUT: &str = "market_review_curation_invalid_input";
pub const ERR_CURATION_NOT_FOUND: &str = "market_review_not_found";
pub const ERR_CURATION_CONFLICT: &str = "market_review_curation_conflict";
pub const ERR_CURATION_BATCH_TOO_LARGE: &str = "market_review_curation_batch_too_large";
pub const ERR_CURATION_UNAVAILABLE: &str = "market_review_curation_unavailable";

pub const PROBE_CURATION_TABLES_SQL: &str = r#"SELECT
  CASE WHEN to_regclass('public.creator_marketplace_review_curation') IS NULL THEN false
       ELSE COALESCE(has_table_privilege(to_regclass('public.creator_marketplace_review_curation'), 'SELECT'), false) END,
  CASE WHEN to_regclass('public.creator_marketplace_review_curation_audit') IS NULL THEN false
       ELSE COALESCE(has_table_privilege(to_regclass('public.creator_marketplace_review_curation_audit'), 'INSERT'), false) END"#;

pub const SELECT_ADMIN_ACTOR_RO_SQL: &str = r#"SELECT "id"::text
FROM public."user"
WHERE "id" = $1::text
  AND "status" = 'active'
  AND "deletedAt" IS NULL
  AND "mergedIntoUserId" IS NULL
  AND LOWER("role") IN ('admin', 'operator')
LIMIT 1"#;

pub const LOCK_ADMIN_ACTOR_FOR_SHARE_SQL: &str = r#"SELECT "id"::text
FROM public."user"
WHERE "id" = $1::text
  AND "status" = 'active'
  AND "deletedAt" IS NULL
  AND "mergedIntoUserId" IS NULL
  AND LOWER("role") IN ('admin', 'operator')
FOR SHARE"#;

pub const SELECT_MARKET_REVIEW_RO_SQL: &str = r#"SELECT "id"::text, "titleId"::text
FROM public."review"
WHERE "id" = $1::text AND "titleId" LIKE $2::text
LIMIT 1"#;

pub const LOCK_MARKET_REVIEW_FOR_UPDATE_SQL: &str = r#"SELECT "id"::text, "titleId"::text
FROM public."review"
WHERE "id" = $1::text AND "titleId" LIKE $2::text
FOR UPDATE"#;

pub const SELECT_CURATION_STATE_SQL: &str = r#"SELECT
  "reviewId"::text, "placement"::text, "revision"::int4, "reason"::text, "updatedBy"::text,
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_marketplace_review_curation
WHERE "reviewId" = $1::text
LIMIT 1"#;

/// 공개 후기 배치 조회 전용: 사유(`reason`)·처리자(`updatedBy`)·감사 이력은 SELECT하지 않는다.
pub const SELECT_PUBLIC_CURATIONS_SQL: &str = r#"SELECT
  r."id"::text, COALESCE(c."placement", 'normal')::text, COALESCE(c."revision", 0)::int4
FROM public."review" AS r
LEFT JOIN public.creator_marketplace_review_curation AS c ON c."reviewId" = r."id"
WHERE r."id" = ANY($1::text[])
  AND r."hidden" = false
  AND r."titleId" LIKE $2::text"#;

pub const INSERT_CURATION_SQL: &str = r#"INSERT INTO public.creator_marketplace_review_curation (
  "reviewId", "placement", "revision", "reason", "updatedBy", "updatedAt"
) VALUES (
  $1::text, $2::text, $3::int4, $4::text, $5::text, now()
)
RETURNING "reviewId"::text, "placement"::text, "revision"::int4, "reason"::text, "updatedBy"::text,
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const UPDATE_CURATION_CAS_SQL: &str = r#"UPDATE public.creator_marketplace_review_curation
SET "placement" = $2::text,
    "revision" = $3::int4,
    "reason" = $4::text,
    "updatedBy" = $5::text,
    "updatedAt" = now()
WHERE "reviewId" = $1::text AND "revision" = $6::int4
RETURNING "reviewId"::text, "placement"::text, "revision"::int4, "reason"::text, "updatedBy"::text,
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

/// 불변 append-only 감사 INSERT (`creator_marketplace_review_curation_audit`, `timestamptz(3)`).
pub const INSERT_CURATION_AUDIT_SQL: &str = r#"INSERT INTO public.creator_marketplace_review_curation_audit (
  "id", "reviewId", "titleId", "previousPlacement", "placement",
  "previousRevision", "revision", "actorId", "reason", "createdAt"
) VALUES (
  $1::text, $2::text, $3::text, $4::text, $5::text,
  $6::int4, $7::int4, $8::text, $9::text, now()
)"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SetReviewCurationInput {
    pub placement: String,
    pub expected_revision: i32,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewCurationState {
    pub review_id: String,
    pub placement: String,
    pub revision: i32,
    pub reason: Option<String>,
    pub updated_by: Option<String>,
    pub updated_at: Option<String>,
}

impl ReviewCurationState {
    pub fn default_normal(review_id: &str) -> Self {
        Self {
            review_id: review_id.to_string(),
            placement: "normal".to_string(),
            revision: 0,
            reason: None,
            updated_by: None,
            updated_at: None,
        }
    }

    pub fn to_admin_json(&self) -> Value {
        json!({
            "reviewId": self.review_id,
            "placement": self.placement,
            "revision": self.revision,
            "reason": self.reason,
            "updatedBy": self.updated_by,
            "updatedAt": self.updated_at,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PublicReviewCuration {
    pub placement: String,
    pub revision: i32,
}

impl PublicReviewCuration {
    pub fn to_public_json(&self) -> Value {
        json!({
            "placement": self.placement,
            "revision": self.revision,
        })
    }
}

fn map_pg_unavailable(context: &str, err: PgError) -> PgRwError {
    let reason = if let Some(db) = err.as_db_error() {
        format!("database error {}", db.code().code())
    } else {
        "database unavailable".to_string()
    };
    PgRwError::Unavailable(redact_pg_error_text(
        &format!("{ERR_CURATION_UNAVAILABLE}: {context}: {reason}"),
        "",
    ))
}

fn col<T: for<'a> FromSql<'a>>(row: &Row, idx: usize, ctx: &str) -> Result<T, PgRwError> {
    row.try_get(idx).map_err(|e| map_pg_unavailable(ctx, e))
}

fn curation_conflict(current_revision: i32) -> PgRwError {
    PgRwError::Conflict {
        code: Some(ERR_CURATION_CONFLICT.to_string()),
        message: "다른 변경이 먼저 반영되었어요. 최신 상태를 다시 확인해 주세요.".to_string(),
        details: Some(json!({ "currentRevision": current_revision })),
    }
}

fn require_actor_id(actor_id: Option<&str>) -> Result<String, PgRwError> {
    actor_id
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= CURATION_REVIEW_ID_MAX_CHARS)
        .map(str::to_string)
        .ok_or_else(|| PgRwError::Forbidden(ERR_CURATION_FORBIDDEN.to_string()))
}

pub fn validate_review_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > CURATION_REVIEW_ID_MAX_CHARS {
        return Err(PgRwError::BadRequest(ERR_CURATION_INVALID_ID.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn validate_set_curation_input(
    input: &SetReviewCurationInput,
) -> Result<SetReviewCurationInput, PgRwError> {
    let placement = input.placement.trim();
    if !CURATION_PLACEMENTS.contains(&placement) {
        return Err(PgRwError::BadRequest(ERR_CURATION_INVALID_INPUT.to_string()));
    }
    if !(0..=CURATION_MAX_REVISION).contains(&input.expected_revision) {
        return Err(PgRwError::BadRequest(ERR_CURATION_INVALID_INPUT.to_string()));
    }
    let reason = input.reason.trim();
    if reason.is_empty() || reason.chars().count() > CURATION_REASON_MAX_CHARS {
        return Err(PgRwError::BadRequest(ERR_CURATION_INVALID_INPUT.to_string()));
    }
    Ok(SetReviewCurationInput {
        placement: placement.to_string(),
        expected_revision: input.expected_revision,
        reason: reason.to_string(),
    })
}

pub fn placement_priority(placement: &str) -> u8 {
    match placement {
        "featured" => 0,
        "deprioritized" => 2,
        _ => 1,
    }
}

fn decode_curation_state(row: &Row) -> Result<ReviewCurationState, PgRwError> {
    Ok(ReviewCurationState {
        review_id: col(row, 0, "curation.review_id")?,
        placement: col(row, 1, "curation.placement")?,
        revision: col(row, 2, "curation.revision")?,
        reason: Some(col(row, 3, "curation.reason")?),
        updated_by: Some(col(row, 4, "curation.updated_by")?),
        updated_at: Some(col(row, 5, "curation.updated_at")?),
    })
}

/// `GET /api/creator/marketplace/reviews/:reviewId/curation` (관리자 전용, 무잠금 RO 조회).
pub fn get_review_curation(
    pool: &PgRwPool,
    actor_id: Option<&str>,
    review_id: &str,
) -> Result<ReviewCurationState, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let rid = validate_review_id(review_id)?;
    let pattern = CURATION_THREAD_PATTERN.to_string();

    pool.with_query_client(move |client| {
        Box::pin(async move {
            let is_admin = client
                .query_opt(SELECT_ADMIN_ACTOR_RO_SQL, &[&actor])
                .await
                .map_err(|e| map_pg_unavailable("curation.get.actor", e))?
                .is_some();
            if !is_admin {
                return Err(PgRwError::Forbidden(ERR_CURATION_FORBIDDEN.to_string()));
            }
            let review_exists = client
                .query_opt(SELECT_MARKET_REVIEW_RO_SQL, &[&rid, &pattern])
                .await
                .map_err(|e| map_pg_unavailable("curation.get.review", e))?
                .is_some();
            if !review_exists {
                return Err(PgRwError::NotFound(ERR_CURATION_NOT_FOUND.to_string()));
            }
            let row = client
                .query_opt(SELECT_CURATION_STATE_SQL, &[&rid])
                .await
                .map_err(|e| map_pg_unavailable("curation.get.state", e))?;
            match row {
                Some(r) => decode_curation_state(&r),
                None => Ok(ReviewCurationState::default_normal(&rid)),
            }
        })
    })
}

/// `PATCH /api/creator/marketplace/reviews/:reviewId/curation` (관리자 전용, CAS + 불변 감사).
pub fn set_review_curation(
    pool: &PgRwPool,
    actor_id: Option<&str>,
    review_id: &str,
    input: &SetReviewCurationInput,
) -> Result<ReviewCurationState, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let rid = validate_review_id(review_id)?;
    let clean = validate_set_curation_input(input)?;
    let audit_id = random_uuid_v4();
    let pattern = CURATION_THREAD_PATTERN.to_string();

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            // 1. 사용자 역할 행을 먼저 잠가 권한 철회 직후 쓰기가 커밋되지 않도록 차단한다.
            let is_admin = client
                .query_opt(LOCK_ADMIN_ACTOR_FOR_SHARE_SQL, &[&actor])
                .await
                .map_err(|e| map_pg_unavailable("curation.set.actor", e))?
                .is_some();
            if !is_admin {
                return Err(PgRwError::Forbidden(ERR_CURATION_FORBIDDEN.to_string()));
            }
            // 2. 후기 행을 배타 잠금하여 최초 지정 동시 경쟁도 직렬화한다.
            let review_row = client
                .query_opt(LOCK_MARKET_REVIEW_FOR_UPDATE_SQL, &[&rid, &pattern])
                .await
                .map_err(|e| map_pg_unavailable("curation.set.review", e))?
                .ok_or_else(|| PgRwError::NotFound(ERR_CURATION_NOT_FOUND.to_string()))?;
            let title_id: String = col(&review_row, 1, "curation.set.title_id")?;
            if !title_id.starts_with(SOCIAL_THREAD_PREFIX) {
                return Err(PgRwError::NotFound(ERR_CURATION_NOT_FOUND.to_string()));
            }

            let current_row = client
                .query_opt(SELECT_CURATION_STATE_SQL, &[&rid])
                .await
                .map_err(|e| map_pg_unavailable("curation.set.current", e))?;
            let current = match current_row {
                Some(r) => Some(decode_curation_state(&r)?),
                None => None,
            };
            let prev_revision = current.as_ref().map_or(0, |c| c.revision);
            let prev_placement = current
                .as_ref()
                .map_or_else(|| "normal".to_string(), |c| c.placement.clone());
            if clean.expected_revision != prev_revision || prev_revision == CURATION_MAX_REVISION {
                return Err(curation_conflict(prev_revision));
            }
            let next_revision = prev_revision + 1;

            let saved_row = if current.is_some() {
                client
                    .query_opt(
                        UPDATE_CURATION_CAS_SQL,
                        &[
                            &rid,
                            &clean.placement,
                            &next_revision,
                            &clean.reason,
                            &actor,
                            &prev_revision,
                        ],
                    )
                    .await
            } else {
                client
                    .query_opt(
                        INSERT_CURATION_SQL,
                        &[&rid, &clean.placement, &next_revision, &clean.reason, &actor],
                    )
                    .await
            }
            .map_err(|e| {
                if e.as_db_error().is_some_and(|db| db.code().code() == "23505") {
                    curation_conflict(prev_revision)
                } else {
                    map_pg_unavailable("curation.set.save", e)
                }
            })?
            .ok_or_else(|| curation_conflict(prev_revision))?;
            let saved = decode_curation_state(&saved_row)?;

            // 감사 기록 실패를 절대 삼키지 않는다. 오류가 반환되면 위 상태 변경도 함께 롤백된다.
            client
                .execute(
                    INSERT_CURATION_AUDIT_SQL,
                    &[
                        &audit_id,
                        &rid,
                        &title_id,
                        &prev_placement,
                        &saved.placement,
                        &prev_revision,
                        &saved.revision,
                        &actor,
                        &clean.reason,
                    ],
                )
                .await
                .map_err(|e| map_pg_unavailable("curation.set.audit", e))?;
            Ok(saved)
        })
    })
}

/// 공개 후기 목록용 큐레이션 위치 배치 조회(무잠금 RO, 사유·처리자 미조회).
pub fn load_public_curations(
    pool: &PgRwPool,
    review_ids: &[String],
) -> Result<HashMap<String, PublicReviewCuration>, PgRwError> {
    if review_ids.len() > CURATION_MAX_BATCH_IDS {
        return Err(PgRwError::BadRequest(ERR_CURATION_BATCH_TOO_LARGE.to_string()));
    }
    let mut seen = HashSet::new();
    let mut ids = Vec::with_capacity(review_ids.len());
    for raw in review_ids {
        let id = validate_review_id(raw)?;
        if seen.insert(id.clone()) {
            ids.push(id);
        }
    }
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let pattern = CURATION_THREAD_PATTERN.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(SELECT_PUBLIC_CURATIONS_SQL, &[&ids, &pattern])
                .await
                .map_err(|e| map_pg_unavailable("curation.public_batch", e))?;
            let mut out = HashMap::with_capacity(rows.len());
            for row in rows {
                let rid: String = col(&row, 0, "curation.batch.id")?;
                let placement: String = col(&row, 1, "curation.batch.placement")?;
                let revision: i32 = col(&row, 2, "curation.batch.revision")?;
                if !CURATION_PLACEMENTS.contains(&placement.as_str())
                    || (revision == 0 && placement != "normal")
                {
                    return Err(PgRwError::Unavailable(ERR_CURATION_UNAVAILABLE.to_string()));
                }
                out.insert(rid, PublicReviewCuration { placement, revision });
            }
            Ok(out)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_no_ddl_and_sequential_params(sql: &str, expected: usize) {
        let upper = sql.to_ascii_uppercase();
        for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
            assert!(!upper.contains(kw), "runtime DDL forbidden ({kw}): {sql}");
        }
        let mut seen = HashSet::new();
        let bytes = sql.as_bytes();
        let mut i = 0_usize;
        while i < bytes.len() {
            if bytes[i] == b'$' {
                let mut end = i + 1;
                while end < bytes.len() && bytes[end].is_ascii_digit() { end += 1; }
                if end > i + 1 {
                    seen.insert(sql[i + 1..end].parse::<usize>().expect("placeholder int"));
                    i = end;
                    continue;
                }
            }
            i += 1;
        }
        assert_eq!(seen.len(), expected, "placeholder mismatch: {sql}");
        for idx in 1..=expected { assert!(seen.contains(&idx), "missing ${idx}: {sql}"); }
    }

    #[test]
    fn curation_sql_enforces_timestamptz3_immutable_audit_ro_and_secret_omission() {
        for (sql, count) in [
            (PROBE_CURATION_TABLES_SQL, 0),
            (SELECT_ADMIN_ACTOR_RO_SQL, 1),
            (LOCK_ADMIN_ACTOR_FOR_SHARE_SQL, 1),
            (SELECT_MARKET_REVIEW_RO_SQL, 2),
            (LOCK_MARKET_REVIEW_FOR_UPDATE_SQL, 2),
            (SELECT_CURATION_STATE_SQL, 1),
            (SELECT_PUBLIC_CURATIONS_SQL, 2),
            (INSERT_CURATION_SQL, 5),
            (UPDATE_CURATION_CAS_SQL, 6),
            (INSERT_CURATION_AUDIT_SQL, 9),
        ] {
            assert_no_ddl_and_sequential_params(sql, count);
        }
        for ro in [
            PROBE_CURATION_TABLES_SQL,
            SELECT_ADMIN_ACTOR_RO_SQL,
            SELECT_MARKET_REVIEW_RO_SQL,
            SELECT_CURATION_STATE_SQL,
            SELECT_PUBLIC_CURATIONS_SQL,
        ] {
            assert!(!ro.contains("FOR UPDATE") && !ro.contains("FOR SHARE"), "RO lock-free: {ro}");
        }
        for sql in [SELECT_CURATION_STATE_SQL, INSERT_CURATION_SQL, UPDATE_CURATION_CAS_SQL] {
            assert!(sql.contains(r#"("updatedAt" AT TIME ZONE 'UTC')"#));
            assert!(!sql.contains("(now() AT TIME ZONE 'UTC')"));
        }
        assert!(INSERT_CURATION_AUDIT_SQL.contains("now()"));
        assert!(!INSERT_CURATION_AUDIT_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        let audit_upper = INSERT_CURATION_AUDIT_SQL.to_ascii_uppercase();
        assert!(!audit_upper.contains("UPDATE ") && !audit_upper.contains("DELETE ") && !audit_upper.contains("TRUNCATE "));
        for (idx, secret) in ["reason", "updatedBy", "actorId", "audit"].iter().enumerate() {
            assert!(!SELECT_PUBLIC_CURATIONS_SQL.contains(secret), "public SQL leaked forbidden field #{idx}");
        }
        let pub_dto = PublicReviewCuration { placement: "featured".into(), revision: 2 }.to_public_json();
        assert_eq!(pub_dto.as_object().unwrap().len(), 2);
        assert!(pub_dto.get("reason").is_none() && pub_dto.get("updatedBy").is_none());
        let def = ReviewCurationState::default_normal("rv-1").to_admin_json();
        assert_eq!(def["revision"], 0);
        assert_eq!(def["placement"], "normal");
        assert!(def["reason"].is_null() && def["updatedBy"].is_null() && def["updatedAt"].is_null());
        assert_eq!(placement_priority("featured"), 0);
        assert_eq!(placement_priority("normal"), 1);
        assert_eq!(placement_priority("deprioritized"), 2);
        assert!(validate_set_curation_input(&SetReviewCurationInput {
            placement: "featured".into(), expected_revision: 0, reason: "   ".into(),
        }).is_err());
        assert!(validate_set_curation_input(&SetReviewCurationInput {
            placement: "invalid".into(), expected_revision: 0, reason: "ok".into(),
        }).is_err());
    }
}
