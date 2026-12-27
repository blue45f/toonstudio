#![forbid(unsafe_code)]
//! `me` 캐릭터·세계관 자료실 PG17 CAS 직접 읽기/쓰기 저장소.
//!
//! - `0159_character_canon_library.sql`, `0160_comic_world_library.sql`의 `"updatedAt"` 컬럼은
//!   `timestamptz NOT NULL DEFAULT clock_timestamp()`이므로 반드시
//!   `to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`로 읽는다.
//! - 런타임 역할 최소 권한(`SELECT`, `INSERT`, `UPDATE(revision, document, updatedAt)`)을 준수해
//!   `"ownerId"` 갱신이나 `DELETE`를 실행하지 않는다.

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::me_canon_world::normalize_comic_world_document;
use crate::storage_domain_types::{CanonSnapshotRecord, ComicWorldSnapshotRecord};
use crate::storage_types::StorageError;

use super::{map_me_unavailable, require_user_id, CANON_OWNER_LOGIN_MSG, WORLD_OWNER_LOGIN_MSG};

pub const MAX_BASE_REVISION: i64 = 2_147_483_646;

pub const SELECT_CANON_SQL: &str = r#"SELECT "ownerId"::text,
       revision::int4,
       document,
       to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.character_canon_library
WHERE "ownerId" = $1::text"#;

pub const INSERT_CANON_INITIAL_SQL: &str = r#"INSERT INTO public.character_canon_library ("ownerId", revision, document)
VALUES ($1::text, 1, $2::jsonb)
ON CONFLICT ("ownerId") DO NOTHING
RETURNING "ownerId"::text,
          revision::int4,
          document,
          to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const UPDATE_CANON_CAS_SQL: &str = r#"UPDATE public.character_canon_library
SET revision = revision + 1,
    document = $3::jsonb,
    "updatedAt" = clock_timestamp()
WHERE "ownerId" = $1::text
  AND revision = $2::int4
RETURNING "ownerId"::text,
          revision::int4,
          document,
          to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const SELECT_WORLD_SQL: &str = r#"SELECT "ownerId"::text,
       revision::int4,
       document,
       to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.comic_world_library
WHERE "ownerId" = $1::text"#;

pub const LOCK_WORLD_SQL: &str = r#"SELECT "ownerId"::text,
       revision::int4,
       document,
       to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.comic_world_library
WHERE "ownerId" = $1::text
FOR UPDATE"#;

pub const INSERT_WORLD_INITIAL_SQL: &str = r#"INSERT INTO public.comic_world_library ("ownerId", revision, document)
VALUES ($1::text, 1, $2::jsonb)
ON CONFLICT ("ownerId") DO NOTHING
RETURNING "ownerId"::text,
          revision::int4,
          document,
          to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const UPDATE_WORLD_CAS_SQL: &str = r#"UPDATE public.comic_world_library
SET revision = revision + 1,
    document = $3::jsonb,
    "updatedAt" = clock_timestamp()
WHERE "ownerId" = $1::text
  AND revision = $2::int4
RETURNING "ownerId"::text,
          revision::int4,
          document,
          to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const CANON_CONFLICT_CODE: &str = "canon_revision_conflict";
pub const CANON_CONFLICT_MSG: &str =
    "다른 화면에서 캐릭터 자료실이 변경됐어요. 보관할 버전을 선택해 주세요.";
pub const WORLD_CONFLICT_CODE: &str = "world_revision_conflict";
pub const WORLD_CONFLICT_MSG: &str =
    "다른 화면에서 세계관 자료실이 변경됐어요. 보관할 버전을 선택해 주세요.";

pub fn empty_canon_document() -> Value {
    json!({ "version": 1, "sheets": [], "usage": [] })
}

pub fn empty_comic_world_document() -> Value {
    json!({ "version": 1, "places": [], "rules": [] })
}

fn empty_canon_snapshot(owner_id: &str) -> CanonSnapshotRecord {
    CanonSnapshotRecord {
        owner_id: owner_id.to_string(),
        revision: 0,
        document: empty_canon_document(),
        updated_at: None,
    }
}

fn empty_world_snapshot(owner_id: &str) -> ComicWorldSnapshotRecord {
    ComicWorldSnapshotRecord {
        owner_id: owner_id.to_string(),
        revision: 0,
        document: empty_comic_world_document(),
        updated_at: None,
    }
}

fn validate_base_revision(base_revision: i64) -> Result<i32, PgRwError> {
    if !(0..=MAX_BASE_REVISION).contains(&base_revision) {
        return Err(PgRwError::BadRequest(
            "baseRevision 범위를 확인해 주세요.".to_string(),
        ));
    }
    i32::try_from(base_revision)
        .map_err(|_| PgRwError::BadRequest("baseRevision 범위를 확인해 주세요.".to_string()))
}

fn decode_canon_row(row: &tokio_postgres::Row) -> Result<CanonSnapshotRecord, PgRwError> {
    let ctx = "me.canon.decode";
    let revision: i32 = row.try_get(1).map_err(|e| map_me_unavailable(ctx, e))?;
    Ok(CanonSnapshotRecord {
        owner_id: row.try_get(0).map_err(|e| map_me_unavailable(ctx, e))?,
        revision: i64::from(revision),
        document: row.try_get(2).map_err(|e| map_me_unavailable(ctx, e))?,
        updated_at: row.try_get(3).map_err(|e| map_me_unavailable(ctx, e))?,
    })
}

fn decode_world_row(row: &tokio_postgres::Row) -> Result<ComicWorldSnapshotRecord, PgRwError> {
    let ctx = "me.world.decode";
    let revision: i32 = row.try_get(1).map_err(|e| map_me_unavailable(ctx, e))?;
    Ok(ComicWorldSnapshotRecord {
        owner_id: row.try_get(0).map_err(|e| map_me_unavailable(ctx, e))?,
        revision: i64::from(revision),
        document: row.try_get(2).map_err(|e| map_me_unavailable(ctx, e))?,
        updated_at: row.try_get(3).map_err(|e| map_me_unavailable(ctx, e))?,
    })
}

fn canon_conflict(latest: CanonSnapshotRecord) -> PgRwError {
    PgRwError::Conflict {
        code: Some(CANON_CONFLICT_CODE.to_string()),
        message: CANON_CONFLICT_MSG.to_string(),
        details: Some(json!({ "latest": latest })),
    }
}

fn world_conflict(latest: ComicWorldSnapshotRecord) -> PgRwError {
    PgRwError::Conflict {
        code: Some(WORLD_CONFLICT_CODE.to_string()),
        message: WORLD_CONFLICT_MSG.to_string(),
        details: Some(json!({ "latest": latest })),
    }
}

enum WorldPutTxOutcome {
    Saved(ComicWorldSnapshotRecord),
    Conflict(Option<ComicWorldSnapshotRecord>),
}

/// `GET /api/me/canon-characters`: 계정 캐릭터 자료실 조회 (미생성 시 revision 0 빈 문서).
pub fn get_canon_characters(
    pool: &PgRwPool,
    owner_id: &str,
) -> Result<CanonSnapshotRecord, PgRwError> {
    let owner = require_user_id(owner_id, CANON_OWNER_LOGIN_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_CANON_SQL, &[&owner])
                .await
                .map_err(|e| map_me_unavailable("me.canon.get", e))?;
            match row {
                Some(r) => decode_canon_row(&r),
                None => Ok(empty_canon_snapshot(&owner)),
            }
        })
    })
}

/// `PUT /api/me/canon-characters`: `baseRevision == 0` 최초 INSERT / `> 0` 조건부 UPDATE CAS.
/// 충돌 시 `409 canon_revision_conflict`와 최신 `latest` 스냅샷을 반환한다.
pub fn put_canon_characters(
    pool: &PgRwPool,
    owner_id: &str,
    base_revision: i64,
    document: Value,
) -> Result<CanonSnapshotRecord, PgRwError> {
    let owner = require_user_id(owner_id, CANON_OWNER_LOGIN_MSG)?;
    let base_rev = validate_base_revision(base_revision)?;
    let saved = {
        let owner_tx = owner.clone();
        pool.with_rw_tx(move |tx| {
            Box::pin(async move {
                let row = if base_rev == 0 {
                    tx.query_opt(INSERT_CANON_INITIAL_SQL, &[&owner_tx, &document])
                        .await
                        .map_err(|e| map_me_unavailable("me.canon.insert", e))?
                } else {
                    tx.query_opt(UPDATE_CANON_CAS_SQL, &[&owner_tx, &base_rev, &document])
                        .await
                        .map_err(|e| map_me_unavailable("me.canon.update", e))?
                };
                match row {
                    Some(r) => decode_canon_row(&r).map(Some),
                    None => Ok(None),
                }
            })
        })?
    };
    if let Some(snapshot) = saved {
        return Ok(snapshot);
    }
    let latest = get_canon_characters(pool, &owner)?;
    Err(canon_conflict(latest))
}

/// `GET /api/me/comic-world`: 계정 세계관 자료실 조회 (미생성 시 revision 0 빈 문서).
pub fn get_comic_world(
    pool: &PgRwPool,
    owner_id: &str,
) -> Result<ComicWorldSnapshotRecord, PgRwError> {
    let owner = require_user_id(owner_id, WORLD_OWNER_LOGIN_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_WORLD_SQL, &[&owner])
                .await
                .map_err(|e| map_me_unavailable("me.world.get", e))?;
            match row {
                Some(r) => decode_world_row(&r),
                None => Ok(empty_world_snapshot(&owner)),
            }
        })
    })
}

/// `PUT /api/me/comic-world`: `FOR UPDATE` 트랜잭션 안에서 CAS와 장소 정본 메타데이터를 함께 갱신한다.
/// 충돌 시 `409 world_revision_conflict`와 최신 `latest` 스냅샷을 반환한다.
pub fn put_comic_world(
    pool: &PgRwPool,
    owner_id: &str,
    base_revision: i64,
    document: Value,
) -> Result<ComicWorldSnapshotRecord, PgRwError> {
    let owner = require_user_id(owner_id, WORLD_OWNER_LOGIN_MSG)?;
    let base_rev = validate_base_revision(base_revision)?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let outcome = {
        let owner_tx = owner.clone();
        pool.with_rw_tx(move |tx| {
            Box::pin(async move {
                let existing = match tx
                    .query_opt(LOCK_WORLD_SQL, &[&owner_tx])
                    .await
                    .map_err(|e| map_me_unavailable("me.world.lock", e))?
                {
                    Some(r) => Some(decode_world_row(&r)?),
                    None => None,
                };
                let current_rev = existing.as_ref().map_or(0, |s| s.revision);
                if current_rev != i64::from(base_rev) {
                    let latest = existing.unwrap_or_else(|| empty_world_snapshot(&owner_tx));
                    return Ok(WorldPutTxOutcome::Conflict(Some(latest)));
                }
                let previous = existing
                    .as_ref()
                    .map(|s| &s.document)
                    .cloned()
                    .unwrap_or_else(empty_comic_world_document);
                let normalized = normalize_comic_world_document(&document, &previous, &now_iso)
                    .map_err(|err| match err {
                        StorageError::BadRequest(msg) => PgRwError::BadRequest(msg),
                        other => PgRwError::Unavailable(other.to_string()),
                    })?;
                let saved_row = if existing.is_some() {
                    tx.query_opt(UPDATE_WORLD_CAS_SQL, &[&owner_tx, &base_rev, &normalized])
                        .await
                        .map_err(|e| map_me_unavailable("me.world.update", e))?
                } else {
                    tx.query_opt(INSERT_WORLD_INITIAL_SQL, &[&owner_tx, &normalized])
                        .await
                        .map_err(|e| map_me_unavailable("me.world.insert", e))?
                };
                match saved_row {
                    Some(r) => decode_world_row(&r).map(WorldPutTxOutcome::Saved),
                    None => Ok(WorldPutTxOutcome::Conflict(None)),
                }
            })
        })?
    };

    match outcome {
        WorldPutTxOutcome::Saved(snapshot) => Ok(snapshot),
        WorldPutTxOutcome::Conflict(Some(latest)) => Err(world_conflict(latest)),
        WorldPutTxOutcome::Conflict(None) => Err(world_conflict(get_comic_world(pool, &owner)?)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::me::{assert_no_runtime_ddl, assert_sequential_placeholders};

    #[test]
    fn canon_and_world_sql_use_timestamptz_utc_and_preserve_cas_and_acl() {
        let queries = [
            (SELECT_CANON_SQL, 1),
            (INSERT_CANON_INITIAL_SQL, 2),
            (UPDATE_CANON_CAS_SQL, 3),
            (SELECT_WORLD_SQL, 1),
            (LOCK_WORLD_SQL, 1),
            (INSERT_WORLD_INITIAL_SQL, 2),
            (UPDATE_WORLD_CAS_SQL, 3),
        ];
        for (sql, count) in queries {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, count);
            assert!(
                sql.contains(r#"to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#),
                "timestamptz column must convert to UTC before to_char: {sql}"
            );
            assert!(!sql.contains("DELETE "), "runtime role forbids DELETE: {sql}");
        }
        assert!(INSERT_CANON_INITIAL_SQL.contains(r#"ON CONFLICT ("ownerId") DO NOTHING"#));
        assert!(UPDATE_CANON_CAS_SQL.contains("revision = revision + 1"));
        assert!(UPDATE_CANON_CAS_SQL.contains(r#"AND revision = $2::int4"#));
        assert!(!UPDATE_CANON_CAS_SQL.contains(r#"SET "ownerId""#));
        assert!(LOCK_WORLD_SQL.contains("FOR UPDATE"));
        assert!(INSERT_WORLD_INITIAL_SQL.contains(r#"ON CONFLICT ("ownerId") DO NOTHING"#));
        assert!(UPDATE_WORLD_CAS_SQL.contains("revision = revision + 1"));
        assert!(!UPDATE_WORLD_CAS_SQL.contains(r#"SET "ownerId""#));
    }

    #[test]
    fn revision_bounds_empty_snapshots_and_conflict_payloads_match_nestjs() {
        assert_eq!(validate_base_revision(0).unwrap(), 0);
        assert_eq!(validate_base_revision(MAX_BASE_REVISION).unwrap(), i32::MAX - 1);
        assert!(validate_base_revision(-1).is_err());
        assert!(validate_base_revision(MAX_BASE_REVISION + 1).is_err());

        let canon_empty = empty_canon_snapshot("owner-a");
        assert_eq!(canon_empty.revision, 0);
        assert_eq!(canon_empty.updated_at, None);
        assert_eq!(canon_empty.document, json!({ "version": 1, "sheets": [], "usage": [] }));
        match canon_conflict(canon_empty) {
            PgRwError::Conflict {
                code,
                message,
                details,
            } => {
                assert_eq!(code.as_deref(), Some("canon_revision_conflict"));
                assert_eq!(message, CANON_CONFLICT_MSG);
                assert_eq!(details.unwrap()["latest"]["revision"], 0);
            }
            other => panic!("expected Conflict, got {other:?}"),
        }

        let world_empty = empty_world_snapshot("owner-b");
        assert_eq!(world_empty.revision, 0);
        assert_eq!(world_empty.updated_at, None);
        assert_eq!(world_empty.document, json!({ "version": 1, "places": [], "rules": [] }));
        match world_conflict(world_empty) {
            PgRwError::Conflict {
                code,
                message,
                details,
            } => {
                assert_eq!(code.as_deref(), Some("world_revision_conflict"));
                assert_eq!(message, WORLD_CONFLICT_MSG);
                assert_eq!(details.unwrap()["latest"]["ownerId"], "owner-b");
            }
            other => panic!("expected Conflict, got {other:?}"),
        }
    }
}
