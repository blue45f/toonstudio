#![forbid(unsafe_code)]
//! `me` 컬렉션 CRUD·병합(`POST /api/me/collection`, `merge_owned_collections`) PG17 저장소.
//!
//! - `create`/`rename`/`delete`/`set-item`/`toggle` 모두 NestJS `MeCollectionRepository`와 동등하다.
//! - `set-item`/`toggle`은 소유 `"collection"` 행을 `FOR UPDATE`로 잠근 뒤 변경한다.
//! - `merge_owned_collections`는 `pg_advisory_xact_lock(hashtextextended('toonspectrum:me-collection-merge:' || $1::text, 0))`로
//!   동일 사용자의 병합을 직렬화한다.

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::me_validation::{
    has_control_chars, normalize_collection_emoji, normalize_collection_name,
};
use crate::storage_domain_types::{CollectionMutationCommand, MeMergeCollectionInput};

use super::{map_me_unavailable, reject_reserved_market_id, require_user_id, LOGIN_REQUIRED_MSG};

pub const ADVISORY_LOCK_COLLECTION_MERGE_SQL: &str = r#"SELECT pg_advisory_xact_lock(
  hashtextextended('toonspectrum:me-collection-merge:' || $1::text, 0)
)"#;

pub const INSERT_COLLECTION_SQL: &str = r#"INSERT INTO public."collection" ("id", "userId", "name", "emoji", "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::text, (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("id") DO NOTHING
RETURNING "id"::text"#;

pub const SELECT_REPLAYED_COLLECTION_SQL: &str = r#"SELECT "id"::text
FROM public."collection"
WHERE "id" = $1::text
  AND "userId" = $2::text
  AND "name" = $3::text
  AND "emoji" = $4::text
LIMIT 1"#;

pub const SELECT_OWNED_COLLECTION_SQL: &str = r#"SELECT "id"::text
FROM public."collection"
WHERE "id" = $1::text
  AND "userId" = $2::text
LIMIT 1"#;

pub const LOCK_OWNED_COLLECTION_SQL: &str = r#"SELECT "id"::text
FROM public."collection"
WHERE "id" = $1::text
  AND "userId" = $2::text
LIMIT 1
FOR UPDATE"#;

pub const SELECT_USER_COLLECTIONS_FOR_MERGE_SQL: &str = r#"SELECT "id"::text, "name"::text
FROM public."collection"
WHERE "userId" = $1::text"#;

pub const RENAME_COLLECTION_SQL: &str = r#"UPDATE public."collection"
SET "name" = $3::text
WHERE "id" = $1::text
  AND "userId" = $2::text
RETURNING "id"::text"#;

pub const DELETE_COLLECTION_SQL: &str = r#"DELETE FROM public."collection"
WHERE "id" = $1::text
  AND "userId" = $2::text
RETURNING "id"::text"#;

pub const INSERT_COLLECTION_ITEM_SQL: &str = r#"INSERT INTO public."collection_item" ("collectionId", "titleId")
VALUES ($1::text, $2::text)
ON CONFLICT ("collectionId", "titleId") DO NOTHING"#;

pub const DELETE_COLLECTION_ITEM_SQL: &str = r#"DELETE FROM public."collection_item"
WHERE "collectionId" = $1::text
  AND "titleId" = $2::text"#;

pub const BULK_INSERT_COLLECTION_ITEMS_SQL: &str = r#"INSERT INTO public."collection_item" ("collectionId", "titleId")
SELECT $1::text, t.title_id
FROM UNNEST($2::text[]) AS t(title_id)
ON CONFLICT ("collectionId", "titleId") DO NOTHING"#;

const CREATE_CONFLICT_MSG: &str = "컬렉션 생성 요청이 기존 데이터와 충돌해요.";
const NO_PERMISSION_MSG: &str = "권한 없음";
const MERGE_ALLOC_FAILED_MSG: &str = "컬렉션 병합 ID를 할당하지 못했어요.";

enum CreateOwnedOutcome {
    Created(String),
    Replayed(String),
    Conflict,
}

fn require_collection_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || has_control_chars(trimmed) {
        return Err(PgRwError::BadRequest("컬렉션 id가 필요해요.".to_string()));
    }
    Ok(trimmed.to_string())
}

fn require_item_title_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::BadRequest("titleId가 필요해요.".to_string()));
    }
    reject_reserved_market_id(trimmed)?;
    Ok(trimmed.to_string())
}

async fn create_owned_tx(
    tx: &Transaction<'_>,
    client_id: Option<&str>,
    user_id: &str,
    name: &str,
    emoji: &str,
) -> Result<CreateOwnedOutcome, PgRwError> {
    let id = client_id.map_or_else(random_uuid_v4, str::to_string);
    let inserted = tx
        .query_opt(INSERT_COLLECTION_SQL, &[&id, &user_id, &name, &emoji])
        .await
        .map_err(|e| map_me_unavailable("me.collection.insert", e))?;
    if let Some(row) = inserted {
        let created_id: String = row
            .try_get(0)
            .map_err(|e| map_me_unavailable("me.collection.decode_id", e))?;
        return Ok(CreateOwnedOutcome::Created(created_id));
    }

    // 동일 소유자·동일 페이로드 재요청만 멱등 성공으로 보고, 타인 소유 충돌과 내용 불일치는 동일 409로 수렴시킨다.
    let replayed = tx
        .query_opt(
            SELECT_REPLAYED_COLLECTION_SQL,
            &[&id, &user_id, &name, &emoji],
        )
        .await
        .map_err(|e| map_me_unavailable("me.collection.check_replay", e))?;
    if let Some(row) = replayed {
        let replayed_id: String = row
            .try_get(0)
            .map_err(|e| map_me_unavailable("me.collection.decode_replay", e))?;
        return Ok(CreateOwnedOutcome::Replayed(replayed_id));
    }
    Ok(CreateOwnedOutcome::Conflict)
}

/// `POST /api/me/collection`: 5종 컬렉션 변경 액션 실행.
pub fn mutate_collection(
    pool: &PgRwPool,
    uid: &str,
    cmd: CollectionMutationCommand,
) -> Result<Value, PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    match cmd {
        CollectionMutationCommand::Create {
            client_id,
            name,
            emoji,
        } => {
            let clean_name = normalize_collection_name(&name);
            if clean_name.is_empty() {
                return Err(PgRwError::BadRequest("이름 필요".to_string()));
            }
            let clean_emoji = normalize_collection_emoji(Some(&emoji));
            let clean_client_id = match client_id {
                Some(raw) => Some(require_collection_id(&raw)?),
                None => None,
            };
            pool.with_rw_tx(move |tx| {
                Box::pin(async move {
                    match create_owned_tx(
                        tx,
                        clean_client_id.as_deref(),
                        &user_id,
                        &clean_name,
                        &clean_emoji,
                    )
                    .await?
                    {
                        CreateOwnedOutcome::Created(id) => {
                            Ok(json!({ "ok": true, "id": id, "created": true }))
                        }
                        CreateOwnedOutcome::Replayed(id) => {
                            Ok(json!({ "ok": true, "id": id, "created": false }))
                        }
                        CreateOwnedOutcome::Conflict => Err(PgRwError::Conflict {
                            code: None,
                            message: CREATE_CONFLICT_MSG.to_string(),
                            details: None,
                        }),
                    }
                })
            })
        }
        CollectionMutationCommand::Rename { id, name } => {
            let col_id = require_collection_id(&id)?;
            let clean_name = normalize_collection_name(&name);
            if clean_name.is_empty() {
                return Err(PgRwError::BadRequest("컬렉션 이름이 필요해요.".to_string()));
            }
            pool.with_rw_tx(move |tx| {
                Box::pin(async move {
                    tx.query_opt(RENAME_COLLECTION_SQL, &[&col_id, &user_id, &clean_name])
                        .await
                        .map_err(|e| map_me_unavailable("me.collection.rename", e))?;
                    Ok(json!({ "ok": true, "id": col_id }))
                })
            })
        }
        CollectionMutationCommand::Delete { id } => {
            let col_id = require_collection_id(&id)?;
            pool.with_rw_tx(move |tx| {
                Box::pin(async move {
                    tx.query_opt(DELETE_COLLECTION_SQL, &[&col_id, &user_id])
                        .await
                        .map_err(|e| map_me_unavailable("me.collection.delete", e))?;
                    Ok(json!({ "ok": true, "id": col_id }))
                })
            })
        }
        CollectionMutationCommand::SetItem {
            id,
            title_id,
            included,
        } => {
            let col_id = require_collection_id(&id)?;
            let tid = require_item_title_id(&title_id)?;
            pool.with_rw_tx(move |tx| {
                Box::pin(async move {
                    let owned = tx
                        .query_opt(LOCK_OWNED_COLLECTION_SQL, &[&col_id, &user_id])
                        .await
                        .map_err(|e| map_me_unavailable("me.collection.lock", e))?;
                    if owned.is_none() {
                        return Err(PgRwError::BadRequest(NO_PERMISSION_MSG.to_string()));
                    }
                    if included {
                        tx.execute(INSERT_COLLECTION_ITEM_SQL, &[&col_id, &tid])
                            .await
                            .map_err(|e| map_me_unavailable("me.collection.insert_item", e))?;
                    } else {
                        tx.execute(DELETE_COLLECTION_ITEM_SQL, &[&col_id, &tid])
                            .await
                            .map_err(|e| map_me_unavailable("me.collection.delete_item", e))?;
                    }
                    Ok(json!({ "ok": true, "id": col_id, "titleId": tid, "included": included }))
                })
            })
        }
        CollectionMutationCommand::Toggle { id, title_id } => {
            let col_id = require_collection_id(&id)?;
            let tid = require_item_title_id(&title_id)?;
            pool.with_rw_tx(move |tx| {
                Box::pin(async move {
                    let owned = tx
                        .query_opt(LOCK_OWNED_COLLECTION_SQL, &[&col_id, &user_id])
                        .await
                        .map_err(|e| map_me_unavailable("me.collection.lock", e))?;
                    if owned.is_none() {
                        return Err(PgRwError::BadRequest(NO_PERMISSION_MSG.to_string()));
                    }
                    let deleted = tx
                        .execute(DELETE_COLLECTION_ITEM_SQL, &[&col_id, &tid])
                        .await
                        .map_err(|e| map_me_unavailable("me.collection.delete_item", e))?;
                    let included = if deleted > 0 {
                        false
                    } else {
                        tx.execute(INSERT_COLLECTION_ITEM_SQL, &[&col_id, &tid])
                            .await
                            .map_err(|e| map_me_unavailable("me.collection.insert_item", e))?;
                        true
                    };
                    Ok(json!({ "ok": true, "id": col_id, "titleId": tid, "included": included }))
                })
            })
        }
    }
}

/// 사용자별 `pg_advisory_xact_lock` 아래에서 컬렉션 목록과 항목을 멱등 병합한다.
pub fn merge_owned_collections(
    pool: &PgRwPool,
    uid: &str,
    inputs: &[MeMergeCollectionInput],
) -> Result<BTreeMap<String, String>, PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    if inputs.is_empty() {
        return Ok(BTreeMap::new());
    }
    let normalized_inputs: Vec<MeMergeCollectionInput> = inputs
        .iter()
        .filter_map(|raw| {
            let name = normalize_collection_name(&raw.name);
            if name.is_empty() {
                return None;
            }
            let emoji = normalize_collection_emoji(Some(&raw.emoji));
            let client_id = raw
                .client_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty() && !has_control_chars(s))
                .map(str::to_string);
            let mut seen = BTreeSet::new();
            let mut title_ids = Vec::new();
            for t in &raw.title_ids {
                let tid = t.trim();
                if !tid.is_empty() && seen.insert(tid.to_string()) {
                    title_ids.push(tid.to_string());
                }
            }
            Some(MeMergeCollectionInput {
                client_id,
                name,
                emoji,
                title_ids,
            })
        })
        .collect();
    if normalized_inputs.is_empty() {
        return Ok(BTreeMap::new());
    }

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(ADVISORY_LOCK_COLLECTION_MERGE_SQL, &[&user_id])
                .await
                .map_err(|e| map_me_unavailable("me.collection_merge.advisory_lock", e))?;

            let rows = tx
                .query(SELECT_USER_COLLECTIONS_FOR_MERGE_SQL, &[&user_id])
                .await
                .map_err(|e| map_me_unavailable("me.collection_merge.select_existing", e))?;
            let mut by_name: BTreeMap<String, String> = BTreeMap::new();
            let mut owned_ids: BTreeSet<String> = BTreeSet::new();
            for row in rows {
                let ctx = "me.collection_merge.decode_existing";
                let id: String = row.try_get(0).map_err(|e| map_me_unavailable(ctx, e))?;
                let name: String = row.try_get(1).map_err(|e| map_me_unavailable(ctx, e))?;
                by_name.insert(name, id.clone());
                owned_ids.insert(id);
            }

            let mut id_map = BTreeMap::new();
            for entry in normalized_inputs {
                let existing_id = match entry.client_id.as_deref() {
                    Some(cid) => owned_ids.contains(cid).then(|| cid.to_string()),
                    None => by_name.get(&entry.name).cloned(),
                };
                let collection_id = if let Some(found) = existing_id {
                    found
                } else {
                    let allocated = match create_owned_tx(
                        tx,
                        entry.client_id.as_deref(),
                        &user_id,
                        &entry.name,
                        &entry.emoji,
                    )
                    .await?
                    {
                        CreateOwnedOutcome::Created(id) | CreateOwnedOutcome::Replayed(id) => id,
                        CreateOwnedOutcome::Conflict => {
                            let concurrently_owned = if let Some(cid) = entry.client_id.as_deref() {
                                tx.query_opt(SELECT_OWNED_COLLECTION_SQL, &[&cid, &user_id])
                                    .await
                                    .map_err(|e| {
                                        map_me_unavailable("me.collection_merge.check_owned", e)
                                    })?
                            } else {
                                None
                            };
                            if let Some(row) = concurrently_owned {
                                let owned_id: String = row.try_get(0).map_err(|e| {
                                    map_me_unavailable("me.collection_merge.decode_owned", e)
                                })?;
                                owned_id
                            } else {
                                match create_owned_tx(
                                    tx,
                                    None,
                                    &user_id,
                                    &entry.name,
                                    &entry.emoji,
                                )
                                .await?
                                {
                                    CreateOwnedOutcome::Created(id)
                                    | CreateOwnedOutcome::Replayed(id) => id,
                                    CreateOwnedOutcome::Conflict => {
                                        return Err(PgRwError::Unavailable(
                                            MERGE_ALLOC_FAILED_MSG.to_string(),
                                        ));
                                    }
                                }
                            }
                        }
                    };
                    by_name.insert(entry.name.clone(), allocated.clone());
                    owned_ids.insert(allocated.clone());
                    allocated
                };

                if let Some(cid) = entry.client_id {
                    id_map.insert(cid, collection_id.clone());
                }
                if !entry.title_ids.is_empty() {
                    tx.execute(
                        BULK_INSERT_COLLECTION_ITEMS_SQL,
                        &[&collection_id, &entry.title_ids],
                    )
                    .await
                    .map_err(|e| map_me_unavailable("me.collection_merge.insert_items", e))?;
                }
            }
            Ok(id_map)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::me::{assert_no_runtime_ddl, assert_sequential_placeholders};

    #[test]
    fn collection_sql_forbids_ddl_uses_advisory_lock_and_for_update() {
        let queries = [
            (ADVISORY_LOCK_COLLECTION_MERGE_SQL, 1),
            (INSERT_COLLECTION_SQL, 4),
            (SELECT_REPLAYED_COLLECTION_SQL, 4),
            (SELECT_OWNED_COLLECTION_SQL, 2),
            (LOCK_OWNED_COLLECTION_SQL, 2),
            (SELECT_USER_COLLECTIONS_FOR_MERGE_SQL, 1),
            (RENAME_COLLECTION_SQL, 3),
            (DELETE_COLLECTION_SQL, 2),
            (INSERT_COLLECTION_ITEM_SQL, 2),
            (DELETE_COLLECTION_ITEM_SQL, 2),
            (BULK_INSERT_COLLECTION_ITEMS_SQL, 2),
        ];
        for (sql, count) in queries {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, count);
            assert!(!sql.contains("::timestamptz"), "must not cast to timestamptz: {sql}");
            assert!(!sql.contains(r#"("createdAt" AT TIME ZONE"#), "timestamp without tz must not shift: {sql}");
        }
        assert!(INSERT_COLLECTION_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(ADVISORY_LOCK_COLLECTION_MERGE_SQL.contains(
            "pg_advisory_xact_lock(\n  hashtextextended('toonspectrum:me-collection-merge:' || $1::text, 0)"
        ));
        assert!(LOCK_OWNED_COLLECTION_SQL.contains("FOR UPDATE"));
        for conflict_sql in [
            INSERT_COLLECTION_SQL,
            INSERT_COLLECTION_ITEM_SQL,
            BULK_INSERT_COLLECTION_ITEMS_SQL,
        ] {
            assert!(conflict_sql.contains("ON CONFLICT"));
            assert!(conflict_sql.contains("DO NOTHING"));
        }
        assert!(require_collection_id("bad\nid").is_err());
        assert!(require_collection_id("  ").is_err());
        assert_eq!(require_collection_id("  col-1 ").unwrap(), "col-1");
        assert!(require_item_title_id("toonspectrum:market-package:1").is_err());
    }
}
